package casa.tvwatch

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.graphics.drawable.DrawableCompat
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.datos.Api
import casa.tvwatch.datos.EleccionDePistas
import casa.tvwatch.datos.Pistas
import casa.tvwatch.datos.Registro
import casa.tvwatch.datos.Servidor
import com.google.android.gms.cast.MediaInfo
import com.google.android.gms.cast.MediaLoadRequestData
import com.google.android.gms.cast.MediaMetadata
import com.google.android.gms.cast.framework.CastButtonFactory
import com.google.android.gms.cast.framework.CastContext
import com.google.android.gms.cast.framework.CastOptions
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.OptionsProvider
import com.google.android.gms.cast.framework.SessionProvider
import com.google.android.gms.cast.framework.media.CastMediaOptions
import com.google.android.gms.cast.framework.media.NotificationOptions
import com.google.android.gms.cast.framework.media.RemoteMediaClient
import com.google.android.gms.cast.framework.media.widget.ExpandedControllerActivity
import com.google.android.gms.common.images.WebImage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/*
 * Chromecast.
 *
 * Se usa el receptor por defecto de Google, que reproduce HLS con H.264 y AAC:
 * justo lo que el servidor ya sirve en `/hls/master.m3u8` para ver fuera de
 * casa desde el navegador. Así el Chromecast no necesita nada nuestro
 * instalado y funciona igual en la tele de un amigo.
 *
 * El aparato pide los trozos directamente al servidor, así que el token va en
 * la URL (el servidor lo acepta ahí desde la aplicación de la tele) y la
 * dirección tiene que ser una que el Chromecast alcance: en casa la local, y
 * fuera la pública.
 *
 * Subtítulos: el receptor por defecto acepta pistas WebVTT aparte, así que se
 * le pasan las mismas que usa la aplicación y se eligen desde su pantalla de
 * control. Sonido: por defecto AAC estéreo, que suena en cualquier sitio; con
 * «5.1» activado el servidor manda AC3/DD+ tal cual (con su Atmos si lo trae)
 * y el Chromecast lo pasa por HDMI. Si la tele o la barra no lo descodifican,
 * silencio: por eso es una opción y no lo normal.
 */

/** Lo que el SDK de Cast lee al arrancar, por el `meta-data` del manifiesto. */
class OpcionesDeCast : OptionsProvider {
  override fun getCastOptions(context: Context): CastOptions {
    val aviso = NotificationOptions.Builder()
      .setTargetActivityClassName(ControlDeCast::class.java.name)
      .build()
    val medios = CastMediaOptions.Builder()
      .setNotificationOptions(aviso)
      .setExpandedControllerActivityClassName(ControlDeCast::class.java.name)
      .build()
    return CastOptions.Builder()
      .setReceiverApplicationId("CC1AD845") // el receptor de medios por defecto
      .setCastMediaOptions(medios)
      .setStopReceiverApplicationWhenEndingSession(true)
      .build()
  }

  override fun getAdditionalSessionProviders(context: Context): List<SessionProvider>? = null
}

/** La pantalla de control mientras se emite: la del SDK, con nuestro tema. */
class ControlDeCast : ExpandedControllerActivity() {

  override fun onCreate(savedInstanceState: android.os.Bundle?) {
    super.onCreate(savedInstanceState)
    // El segundo hueco de botones es el de audio (res/values/cast.xml). Los
    // subtítulos ya los trae el SDK; el audio no, porque el HLS que sirve el
    // servidor lleva una sola pista y el receptor no tiene otra que ofrecer.
    try {
      val boton = getButtonImageViewAt(1)
      boton.setImageResource(R.drawable.ic_audio_cast)
      boton.contentDescription = "Audio"
      boton.setOnClickListener { elegirAudio() }
    } catch (e: Exception) {
      Registro.w("cast", "no se pudo preparar el botón de audio: ${e.javaClass.simpleName}: ${e.message}")
    }
    try {
      val boton = getButtonImageViewAt(2)
      boton.setImageResource(R.drawable.ic_saltar_cast)
      boton.contentDescription = "Saltar o siguiente"
      boton.setOnClickListener { Cast.saltar(this) }
    } catch (e: Exception) {
      Registro.w("cast", "no se pudo preparar el botón de saltar: ${e.javaClass.simpleName}: ${e.message}")
    }
  }

  private fun elegirAudio() {
    val emision = Cast.emision ?: return
    CoroutineScope(Dispatchers.Main).launch {
      val info = try {
        withContext(Dispatchers.IO) { Api.infoDeReproduccion(emision.fileId) }
      } catch (e: Exception) {
        null
      }
      if (info == null || info.audio.isEmpty()) {
        android.widget.Toast.makeText(this@ControlDeCast, "No se pudo leer las pistas de audio", android.widget.Toast.LENGTH_LONG).show()
        return@launch
      }
      if (info.audio.size < 2) {
        android.widget.Toast.makeText(this@ControlDeCast, "Este fichero solo trae una pista de audio", android.widget.Toast.LENGTH_SHORT).show()
        return@launch
      }
      val etiquetas = info.audio.map { casa.tvwatch.ui.etiquetaAudio(it) }.toTypedArray()
      val actual = info.audio.indexOfFirst { it.id == emision.audioId }.coerceAtLeast(0)
      androidx.appcompat.app.AlertDialog.Builder(this@ControlDeCast)
        .setTitle("Audio")
        .setSingleChoiceItems(etiquetas, actual) { dialogo, cual ->
          dialogo.dismiss()
          if (info.audio[cual].id != emision.audioId) Cast.cambiarAudio(this@ControlDeCast, info.audio[cual].id)
        }
        .setNegativeButton("Cancelar", null)
        .show()
    }
  }
}

object Cast {

  /** La sesión de Chromecast en curso, si la hay. */
  fun sesion(context: Context): CastSession? = try {
    CastContext.getSharedInstance(context).sessionManager.currentCastSession?.takeIf { it.isConnected }
  } catch (e: Exception) {
    // Sin servicios de Google (una tableta china, un emulador pelado) no hay Cast.
    null
  }

  fun emitiendo(context: Context): Boolean = sesion(context) != null

  /** Lo que se está emitiendo ahora, para poder recargarlo con otro audio. */
  data class Emision(val fileId: Int, val itemId: Int, val episodioId: Int?, val titulo: String, val audioId: Int?, val subtituloId: String? = null, val original: Boolean = false)

  @Volatile var emision: Emision? = null

  /** Los `id` de los subtítulos en el orden de las pistas de Cast (pista n = posición n-1). */
  @Volatile private var idsSubtitulos: List<String> = emptyList()

  private var vigilante: RemoteMediaClient.Callback? = null

  /** Tramos de intro, resumen y créditos del fichero que se emite (los mismos que usa el reproductor de aquí). */
  @Volatile private var saltos: List<casa.tvwatch.datos.RangoSalto> = emptyList()

  /** Última posición conocida, para guardarla aunque la sesión se corte entre dos avisos de progreso. */
  @Volatile private var ultimaPosicion: Pair<Long, Long>? = null

  /**
   * «Saltar / siguiente»: dentro de un tramo de intro, resumen o créditos, al final del tramo; fuera de tramo (o en los
   * créditos de un episodio con siguiente), el episodio siguiente.
   */
  fun saltar(context: Context) {
    val e = emision ?: return
    val cliente = sesion(context)?.remoteMediaClient ?: return
    val ahora = cliente.approximateStreamPosition / 1000.0
    val tramo = saltos.firstOrNull { ahora >= it.desde - 1 && ahora < it.hasta - 1 }
    if (tramo != null && !(tramo.kind == "credits" && e.episodioId != null)) {
      Registro.i("cast", "saltar ${tramo.kind}: ${ahora.toInt()} → ${tramo.hasta.toInt()} s")
      cliente.seek(com.google.android.gms.cast.MediaSeekOptions.Builder().setPosition((tramo.hasta * 1000).toLong()).build())
      return
    }
    if (e.episodioId != null) emitirSiguiente(context.applicationContext, e) else
      android.widget.Toast.makeText(context, "Aquí no hay nada que saltar", android.widget.Toast.LENGTH_SHORT).show()
  }

  /** El episodio siguiente con fichero, en el mismo Chromecast, desde el principio. */
  private fun emitirSiguiente(context: Context, e: Emision) {
    val epId = e.episodioId ?: return
    CoroutineScope(Dispatchers.Main).launch {
      val sig = try {
        val ficha = withContext(Dispatchers.IO) { Api.ficha(e.itemId) }
        val orden = ficha.episodes.sortedWith(compareBy({ it.season }, { it.episode }))
        val i = orden.indexOfFirst { it.id == epId }
        if (i < 0) null else orden.drop(i + 1).firstOrNull { it.ficheroId != null }
      } catch (ex: Exception) {
        Registro.w("cast", "no se pudo pedir el episodio siguiente: ${ex.javaClass.simpleName}: ${ex.message}")
        null
      }
      if (sig == null) {
        Registro.i("cast", "no hay episodio siguiente")
        return@launch
      }
      // Dar por visto el que acaba: el último aviso de progreso puede haber quedado lejos del final.
      try {
        withContext(Dispatchers.IO) { Api.guardarProgreso(e.itemId, epId, 0.0, null, vista = true) }
      } catch (ex: Exception) { /* el servidor lo marcará por el progreso, si llegó */ }
      Registro.i("cast", "encadenando el episodio ${sig.season}x${sig.episode}")
      val titulo = e.titulo
      emitir(context, sig.ficheroId!!, e.itemId, sig.id, titulo, 0.0, abrirControl = false)
    }
  }

  /**
   * Cambiar la pista de audio mientras se emite: se vuelve a cargar la misma
   * película con `&audio=<id>` en el segundo en que va y con el mismo subtítulo
   * activo. Se nota un corte de un par de segundos: el servidor recodifica el
   * audio de la pista nueva, y el receptor de Google no sabe cambiar de pista
   * dentro de un HLS que lleva una sola.
   */
  fun cambiarAudio(context: Context, audioId: Int) {
    val e = emision ?: return
    val cliente = sesion(context)?.remoteMediaClient ?: return
    val posicion = cliente.approximateStreamPosition / 1000.0
    val subtitulo = cliente.mediaStatus?.activeTrackIds?.firstOrNull()
    Registro.i("cast", "cambio de audio a $audioId en el segundo ${posicion.toInt()}")
    emitir(context, e.fileId, e.itemId, e.episodioId, e.titulo, posicion, audioId, subtitulo, abrirControl = false)
  }

  /**
   * Mandar una película o episodio al Chromecast desde `desde` segundos, y
   * abrir la pantalla de control. El progreso se va apuntando en el servidor
   * cada quince segundos mientras la aplicación siga abierta.
   */
  fun emitir(
    context: Context,
    fileId: Int,
    itemId: Int,
    episodioId: Int?,
    titulo: String,
    desde: Double,
    audioId: Int? = null,
    subtituloPuesto: Long? = null,
    abrirControl: Boolean = true,
    forzarHls: Boolean = false,
  ) {
    val s = sesion(context) ?: return
    val cliente = s.remoteMediaClient ?: return
    val base = Servidor.baseParaCast()
    val token = Ajustes.token ?: return
    val surround = Ajustes.castCincoUno
    /*
     * Tope de calidad: la que hayas elegido (ajuste de casa o de fuera, o el menú «Calidad» del reproductor).
     * «Original» no pone tope. Fuera de casa, 1080p tardó 14,6 s en mandar el primer trozo y se paraba (20/11).
     */
    val elegida = casa.tvwatch.datos.Calidad.elegidaPara(itemId)
    val tope = (elegida ?: casa.tvwatch.datos.Calidad.actual()).altura

    // La lista de subtítulos se pide al servidor: fuera del hilo principal.
    CoroutineScope(Dispatchers.Main).launch {
    // Los subtítulos, como pistas aparte. Si esto falla no se emite sin ellos
    // en silencio: se emite igual, que es lo que importa.
    // Una sola consulta: de ella salen los subtítulos y la pista de audio.
    val infoPistas = try {
      withContext(Dispatchers.IO) { Api.infoDeReproduccion(fileId) }
    } catch (e: Exception) {
      Registro.w("cast", "no se pudo pedir la lista de pistas: ${e.javaClass.simpleName}: ${e.message}")
      null
    }
    // Cast manda siempre el audio reconvertido por el servidor: aquí manda el
    // idioma, no si el móvil sabe leer el códec.
    val eleccion = EleccionDePistas.tomar(fileId)
    val audioDeseado = eleccion?.audioId ?: audioId ?: infoPistas?.savedAudio?.toIntOrNull()
    val audio = infoPistas?.let { Pistas.elegirAudio(it.audio, audioDeseado, soloLasQueSeLeen = false, idioma = EleccionDePistas.serieDe(itemId)?.audioIdioma) }
    // Los subtítulos de Cast se numeran por posición (1, 2, ...), igual que más abajo.
    val subtituloActivo = subtituloPuesto ?: (eleccion?.subtitulo ?: EleccionDePistas.serieDe(itemId)?.subtitulo)?.let { s ->
      val lista = infoPistas?.subtitles
      val parecido = lista?.let { Pistas.subtituloParecido(it, s) }
      lista?.indexOfFirst { it.id == parecido?.id }?.takeIf { it >= 0 }?.let { (it + 1).toLong() }
    } ?: run {
      if (infoPistas?.savedSubtitle != null && infoPistas.savedSubtitle != "off") {
        infoPistas.subtitles.indexOfFirst { it.id == infoPistas.savedSubtitle }.takeIf { it >= 0 }?.let { (it + 1).toLong() }
      } else null
    }
    val subtituloIdStr = subtituloActivo?.let { idx -> infoPistas?.subtitles?.getOrNull((idx - 1).toInt())?.id } ?: "off"
    // «Original» (sin tope) y un fichero que el Chromecast puede leer tal cual: se manda sin recodificar.
    val original = !forzarHls && tope == 0 && infoPistas != null && sePuedeMandarOriginal(infoPistas, audio, s.castDevice?.modelName)
    emision = Emision(fileId, itemId, episodioId, titulo, audio?.id, subtituloIdStr, original)
    idsSubtitulos = infoPistas?.subtitles?.map { it.id } ?: emptyList()
    saltos = infoPistas?.skip ?: emptyList()
    if (infoPistas != null) Registro.i("pistas", "cast: " + Pistas.describir(infoPistas.audio, audio))
    val pistas = try {
      infoPistas!!.subtitles.mapIndexed { i, st ->
        val nombre = casa.tvwatch.ui.idiomaLegible(st.language) +
          (st.title?.takeIf { it.isNotBlank() }?.let { " · $it" } ?: "") +
          (if (st.forced) " (forzados)" else "")
        com.google.android.gms.cast.MediaTrack.Builder((i + 1).toLong(), com.google.android.gms.cast.MediaTrack.TYPE_TEXT)
          .setSubtype(com.google.android.gms.cast.MediaTrack.SUBTYPE_SUBTITLES)
          .setName(nombre)
          .setLanguage(st.language ?: "und")
          .setContentType("text/vtt")
          .setContentId("$base/api/play/$fileId/subtitle/${st.id}.vtt?token=$token")
          .build()
      }
    } catch (e: Exception) {
      emptyList()
    }

    val meta = MediaMetadata(MediaMetadata.MEDIA_TYPE_MOVIE).apply {
      putString(MediaMetadata.KEY_TITLE, titulo)
      addImage(WebImage(Uri.parse("$base/api/items/$itemId/poster?w=600&token=$token")))
      addImage(WebImage(Uri.parse("$base/api/items/$itemId/fanart?w=1280&token=$token")))
    }
    val info = MediaInfo.Builder(
      if (original) "$base/api/play/$fileId/stream?raw=1&token=$token"
      else "$base/api/play/$fileId/hls/master.m3u8?token=$token" +
        (if (surround) "&surround=1" else "") +
        (if (tope > 0) "&max=$tope" else "") +
        // Solo la elegida en la ficha fija la tasa; con la general, el Chromecast sigue eligiendo según la línea.
        (elegida?.kbps?.takeIf { it > 0 }?.let { "&kbps=$it" } ?: "") +
        (audio?.let { "&audio=${it.id}" } ?: ""),
    )
      .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED)
      .setContentType(if (!original) "application/x-mpegURL" else if (infoPistas?.container?.contains("mp4") == true) "video/mp4" else "video/x-matroska")
      .setMetadata(meta)
      .setMediaTracks(pistas)
      .setTextTrackStyle(
        com.google.android.gms.cast.TextTrackStyle().apply {
          foregroundColor = 0xFFFFFFFF.toInt()
          backgroundColor = 0x66000000
          edgeType = com.google.android.gms.cast.TextTrackStyle.EDGE_TYPE_DROP_SHADOW
          fontScale = 1.1f
        },
      )
      .build()

    // Qué tele es y a qué se le manda (sin el token), para poder leerlo en el registro si algo falla.
    val tele = s.castDevice
    Registro.i("cast", "${if (original) "ORIGINAL ${infoPistas?.video?.codec} ${infoPistas?.video?.height}p ${audio?.codec}" else "recodificado"} · tope ${if (tope > 0) "${tope}p" else "ninguno"} · emitiendo a «${tele?.friendlyName}» (${tele?.modelName}) · fichero=$fileId desde=${desde.toInt()}s · servidor=$base")
    cliente.load(
      MediaLoadRequestData.Builder()
        .setMediaInfo(info)
        .setAutoplay(true)
        .setCurrentTime((desde * 1000).toLong())
        .apply { if (subtituloActivo != null) setActiveTrackIds(longArrayOf(subtituloActivo)) }
        .build(),
    ).setResultCallback { r ->
      if (r.status.isSuccess) {
        Registro.i("cast", "la tele aceptó el contenido")
      } else {
        Registro.e("cast", "la tele NO aceptó el contenido: código ${r.status.statusCode} ${r.status.statusMessage ?: ""}", null)
        if (original) {
          volverARecodificar(context, desde)
          return@setResultCallback
        }
        android.widget.Toast.makeText(context, "La tele no ha aceptado el vídeo (código ${r.status.statusCode})", android.widget.Toast.LENGTH_LONG).show()
      }
    }
    // Si la tele lo acepta pero no consigue ponerlo, el receptor lo dice al quedarse parado por error.
    // Uno solo: antes cada carga (y cada cambio de audio) dejaba otro enganchado para siempre.
    vigilante?.let { cliente.unregisterCallback(it) }
    val nuevoVigilante = object : RemoteMediaClient.Callback() {
      override fun onStatusUpdated() {
        val st = cliente.mediaStatus ?: return
        if (st.playerState == com.google.android.gms.cast.MediaStatus.PLAYER_STATE_IDLE &&
          st.idleReason == com.google.android.gms.cast.MediaStatus.IDLE_REASON_FINISHED
        ) {
          // Acabado de verdad (no parado ni cambiado): en una serie, el siguiente.
          cliente.unregisterCallback(this)
          vigilante = null
          emision?.takeIf { it.episodioId != null && it.fileId == fileId }?.let { emitirSiguiente(context.applicationContext, it) }
          return
        }
        if (st.playerState == com.google.android.gms.cast.MediaStatus.PLAYER_STATE_IDLE &&
          st.idleReason == com.google.android.gms.cast.MediaStatus.IDLE_REASON_ERROR
        ) {
          Registro.e("cast", "la tele no ha podido reproducirlo (receptor parado por error)", null)
          cliente.unregisterCallback(this)
          vigilante = null
          if (original) volverARecodificar(context, ultimaPosicion?.first?.let { it / 1000.0 } ?: desde)
        }
      }
    }
    vigilante = nuevoVigilante
    cliente.registerCallback(nuevoVigilante)
    apuntarProgreso(cliente, fileId, itemId, episodioId)
    vigilarFinDeSesion(context.applicationContext)
    if (abrirControl) context.startActivity(Intent(context, ControlDeCast::class.java))
    }
  }

  private var oyente: RemoteMediaClient.ProgressListener? = null

  /**
   * ¿Puede el Chromecast leer el fichero tal cual? Sin probar en ningún aparato (no hay uno a mano): por eso, si falla,
   * `volverARecodificar` lo manda otra vez por el HLS de siempre en el mismo segundo.
   *  - Vídeo H.264 o HEVC en MKV o MP4. El receptor por defecto no anuncia MKV, pero los Google TV lo suelen leer.
   *  - Audio AAC, AC3 o E-AC3 (con o sin Atmos): el Chromecast pasa AC3/E-AC3 por HDMI a la tele o la barra.
   *  - La pista elegida es la PRIMERA del fichero: otra obliga al servidor a rehacer el MKV por tubería, sin Range,
   *    y el Chromecast no podría saltar. Con otra pista se va por HLS (que sí cambia de idioma).
   *  - El «Chromecast HD» no decodifica 4K: un fichero de más de 1080p va recodificado a 1080p.
   * Un Chromecast que no lea HEVC (3.ª gen) da error y cae al HLS solo.
   */
  private fun sePuedeMandarOriginal(info: casa.tvwatch.datos.InfoReproduccion, audio: casa.tvwatch.datos.PistaAudio?, modelo: String?): Boolean {
    val v = info.video ?: return false
    if (v.codec !in setOf("h264", "hevc")) return false
    // `container` es el format_name de ffprobe: «matroska,webm» o «mov,mp4,m4a,3gp,3g2,mj2» (probe.ts:168).
    if (!(info.container.contains("matroska") || info.container.contains("mp4"))) return false
    if (audio == null || audio.id != info.audio.firstOrNull()?.id) return false
    val c = audio.codec.lowercase()
    if (!(c == "aac" || c == "ac3" || c.startsWith("eac3"))) return false
    if (modelo.equals("Chromecast HD", ignoreCase = true) && v.height > 1100) return false
    return true
  }

  /** El original no ha funcionado en este Chromecast: lo mismo por HLS recodificado, desde el mismo sitio. */
  private fun volverARecodificar(context: Context, desde: Double) {
    val e = emision ?: return
    Registro.w("cast", "el original no va en este Chromecast: paso a recodificado en ${desde.toInt()} s")
    android.widget.Toast.makeText(context, "Este Chromecast no lee el original: se manda recodificado", android.widget.Toast.LENGTH_SHORT).show()
    emitir(context, e.fileId, e.itemId, e.episodioId, e.titulo, desde, e.audioId, abrirControl = false, forzarHls = true)
  }

  private var oyenteSesion: com.google.android.gms.cast.framework.SessionManagerListener<CastSession>? = null

  /**
   * Al cortar la emisión (desde el móvil, la notificación o el propio Chromecast) se guarda la última posición
   * conocida: el aviso de progreso va cada 15 s y lo de entre medias se perdía. Se registra una sola vez.
   */
  private fun vigilarFinDeSesion(context: Context) {
    if (oyenteSesion != null) return
    val gestor = try { CastContext.getSharedInstance(context).sessionManager } catch (e: Exception) { return }
    val o = object : com.google.android.gms.cast.framework.SessionManagerListener<CastSession> {
      override fun onSessionEnding(session: CastSession) {
        val e = emision ?: return
        val (pos, dur) = session.remoteMediaClient?.let { c ->
          val p = c.approximateStreamPosition
          val d = c.streamDuration
          if (p > 5_000 && d > 0) p to d else null
        } ?: ultimaPosicion ?: return
        Registro.i("cast", "fin de la emisión: guardo ${pos / 1000} s")
        CoroutineScope(Dispatchers.IO).launch {
          try {
            Api.guardarProgreso(e.itemId, e.episodioId, pos / 1000.0, dur / 1000.0, audio = e.audioId?.toString(), subtitulo = e.subtituloId ?: "off", extraId = casa.tvwatch.datos.extraDe(e.fileId))
          } catch (ex: Exception) { /* sin red no hay nada que hacer */ }
        }
      }
      override fun onSessionStarting(session: CastSession) {}
      override fun onSessionStarted(session: CastSession, sessionId: String) {}
      override fun onSessionStartFailed(session: CastSession, error: Int) {}
      override fun onSessionEnded(session: CastSession, error: Int) {}
      override fun onSessionResuming(session: CastSession, sessionId: String) {}
      override fun onSessionResumed(session: CastSession, wasSuspended: Boolean) {}
      override fun onSessionResumeFailed(session: CastSession, error: Int) {}
      override fun onSessionSuspended(session: CastSession, reason: Int) {}
    }
    gestor.addSessionManagerListener(o, CastSession::class.java)
    oyenteSesion = o
  }

  private fun apuntarProgreso(cliente: RemoteMediaClient, fileId: Int, itemId: Int, episodioId: Int?) {
    oyente?.let { cliente.removeProgressListener(it) }
    val nuevo = RemoteMediaClient.ProgressListener { posicionMs, duracionMs ->
      if (posicionMs > 5_000 && duracionMs > 0) ultimaPosicion = posicionMs to duracionMs
      if (posicionMs > 5_000 && duracionMs > 0) {
        // El subtítulo que se ve AHORA (puede haberse cambiado en la pantalla de control), leído en el hilo principal.
        val activo = cliente.mediaStatus?.activeTrackIds?.firstOrNull()
        val subtitulo = activo?.let { idsSubtitulos.getOrNull((it - 1).toInt()) } ?: "off"
        emision = emision?.copy(subtituloId = subtitulo)
        CoroutineScope(Dispatchers.IO).launch {
          try {
            Api.guardarProgreso(itemId, episodioId, posicionMs / 1000.0, duracionMs / 1000.0, audio = emision?.audioId?.toString(), subtitulo = subtitulo, extraId = casa.tvwatch.datos.extraDe(fileId))
          } catch (e: Exception) { /* al siguiente */ }
        }
      }
    }
    oyente = nuevo
    cliente.addProgressListener(nuevo, 15_000)
  }
}

/**
 * El botón de Cast. Es una vista clásica del SDK —la de Compose no existe— y
 * se esconde sola cuando no hay ningún Chromecast en la red, así que no
 * estorba en casa de nadie que no tenga uno.
 */
@Composable
fun BotonDeCast(modifier: Modifier = Modifier, color: Color = Color.White) {
  // En una tele con Google TV la app ya está en la pantalla grande: no hay nada a donde enviar.
  if (casa.tvwatch.tele.Tele.es(androidx.compose.ui.platform.LocalContext.current)) return
  AndroidView(
    modifier = modifier,
    factory = { ctx ->
      BotonDeEnvio(ctx).also { boton ->
        try {
          CastButtonFactory.setUpMediaRouteButton(ctx.applicationContext, boton)
          // El icono del SDK sale gris oscuro; sobre negro no se ve. Blanco.
          androidx.core.content.ContextCompat.getDrawable(ctx, androidx.mediarouter.R.drawable.mr_button_dark)?.let { d ->
            val teñido = DrawableCompat.wrap(d.mutate())
            DrawableCompat.setTint(teñido, color.toArgb())
            boton.setRemoteIndicatorDrawable(teñido)
          }
        } catch (e: Exception) {
          boton.visibility = android.view.View.GONE
        }
      }
    },
  )
}
