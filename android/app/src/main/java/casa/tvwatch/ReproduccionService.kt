package casa.tvwatch

import android.app.PendingIntent
import android.content.Intent
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceBitmapLoader
import androidx.media3.session.CacheBitmapLoader
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.datos.Capacidades
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.MoreExecutors
import java.util.concurrent.Executors
import com.google.common.util.concurrent.ListenableFuture

/**
 * Los decodificadores: los del aparato y los propios (AAR de FFmpeg: AC3, DD+, TrueHD y DTS).
 *
 * Con `ON`, el propio entra solo donde el aparato no sabe: un móvil sin licencia Dolby lo descodifica la aplicación, y uno
 * que sí la tiene usa la suya, que es la que saca Atmos o manda el Dolby entero a la barra. Con `PREFER` (hasta la 4.7) el
 * propio iba siempre delante y ese sonido se perdía. Sin `ON` ni `PREFER` el AAR viajaría en el APK sin usarse. Lo busca
 * por reflexión: si el `.so` no estuviera, se queda con los del sistema.
 */
@UnstableApi
fun decodificadores(contexto: android.content.Context): DefaultRenderersFactory =
  object : DefaultRenderersFactory(contexto) {
    override fun buildAudioSink(c: android.content.Context, conDecimales: Boolean, velocidadDelSistema: Boolean): AudioSink =
      DefaultAudioSink.Builder(c)
        .setEnableFloatOutput(conDecimales)
        .setEnableAudioTrackPlaybackParams(velocidadDelSistema)
        .setAudioProcessors(arrayOf(ProcesadorDeEscucha()))
        .build()
  }.setExtensionRendererMode(
    if (Ajustes.dolbyDelAparato) DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON
    else DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER,
  )

/**
 * El reproductor de verdad.
 *
 * Antes vivía dentro de la pantalla de reproducción y moría con ella: al
 * apagar la pantalla o cambiar de aplicación la película se paraba, y el
 * sistema no sabía que se estaba viendo nada, así que no había controles en la
 * pantalla de bloqueo ni en la notificación. Para conciertos y documentales de
 * fondo eso es «la aplicación no sirve».
 *
 * Ahora el ExoPlayer vive aquí, en un servicio de sesión de medios. La
 * pantalla se conecta con un `MediaController` y lo maneja igual que antes;
 * el sistema ve la sesión y pone los controles donde toca —bloqueo, ajustes
 * rápidos, reloj, auriculares— sin que haya que dibujar nada.
 */
@UnstableApi
class ReproduccionService : MediaSessionService() {

  private var sesion: MediaSession? = null

  override fun onCreate() {
    super.onCreate()
    Ajustes.iniciar(this)
    Capacidades.iniciar(this)

    /*
     * La sesión va en la cabecera de cada petición, también en las de las
     * carátulas de la notificación. Se construye la fuente cada vez para que
     * un cambio de perfil no deje el servicio con el token viejo.
     */
    val fuente = DataSource.Factory {
      DefaultHttpDataSource.Factory()
        .setAllowCrossProtocolRedirects(true)
        .setConnectTimeoutMs(15_000)
        .setReadTimeoutMs(30_000)
        .setTransferListener(casa.tvwatch.ui.BytesRecibidos)
        .setDefaultRequestProperties(buildMap { Ajustes.token?.let { put("Authorization", "Bearer $it") } })
        .createDataSource()
    }

    /*
     * Buffer de 2 minutos máximo con protección para 4K:
     * - minBufferMs = 60_000: si el colchón baja de 1 minuto, empieza a precargar.
     * - maxBufferMs = 120_000: precarga hasta 2 minutos máximo.
     * - setTargetBufferBytes: 150 MB como mucho, y nunca más de un tercio de la memoria que Android deja a la app. Con 150 fijos,
     *   un aparato modesto se quedaba sin memoria (dos cierres por «poca memoria» en el registro: 29/10 y 10/12/2026).
     * - prioritizeTimeOverSizeThresholds(false): el tope de tamaño manda sobre el tiempo.
     */
    val memoria = getSystemService(android.app.ActivityManager::class.java).largeMemoryClass
    val topeBufer = (memoria / 3).coerceIn(48, 150) * 1024 * 1024
    val controlBuffer = DefaultLoadControl.Builder()
      .setBufferDurationsMs(
        /* minBufferMs = */ 60_000,
        /* maxBufferMs = */ 120_000,
        /* bufferForPlaybackMs = */ 2_500,
        /* bufferForPlaybackAfterRebufferMs = */ 5_000,
      )
      .setTargetBufferBytes(topeBufer)
      .setPrioritizeTimeOverSizeThresholds(false)
      .build()

    val politicaReintentos = DefaultLoadErrorHandlingPolicy(/* minLoadableRetryCount = */ 10)

    val reproductor = ExoPlayer.Builder(this)
      .setLoadControl(controlBuffer)
      .setRenderersFactory(decodificadores(this))
      .setMediaSourceFactory(
        DefaultMediaSourceFactory(fuente)
          .setLoadErrorHandlingPolicy(politicaReintentos),
      )
      .setSeekBackIncrementMs(10_000)
      .setSeekForwardIncrementMs(30_000)
      // Que pare cuando suena una llamada o se quitan los auriculares, y que
      // el resto de aplicaciones bajen el volumen mientras: es lo que espera
      // cualquiera de un reproductor.
      .setAudioAttributes(
        AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(),
        true,
      )
      .setHandleAudioBecomingNoisy(true)
      .setWakeMode(C.WAKE_MODE_NETWORK)
      .build()

    // Al tocar la notificación se vuelve a la aplicación.
    val volver = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    sesion = MediaSession.Builder(this, reproductor)
      // Con memoria: sin ella, el cartel se volvía a pedir en cada cambio de estado (30 veces en minuto y medio, 24/12/2026).
      .setBitmapLoader(CacheBitmapLoader(DataSourceBitmapLoader(MoreExecutors.listeningDecorator(Executors.newSingleThreadExecutor()), fuente)))
      .setCallback(object : MediaSession.Callback {
        // Los elementos llegan con su URL desde la pantalla; se aceptan tal cual.
        override fun onAddMediaItems(
          mediaSession: MediaSession,
          controller: MediaSession.ControllerInfo,
          mediaItems: MutableList<MediaItem>,
        ): ListenableFuture<MutableList<MediaItem>> = Futures.immediateFuture(mediaItems)
      })
      .apply { if (volver != null) setSessionActivity(volver) }
      .build()
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = sesion

  /** Si se quita la aplicación de las recientes sin nada sonando, fuera. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    val r = sesion?.player
    if (r == null || !r.playWhenReady || r.mediaItemCount == 0) stopSelf()
  }

  override fun onDestroy() {
    sesion?.run {
      player.release()
      release()
    }
    sesion = null
    super.onDestroy()
  }
}
