package casa.tvwatch.ui

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import android.content.pm.ActivityInfo
import android.view.ViewGroup
import android.view.WindowManager
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.foundation.focusable
import casa.tvwatch.tele.resaltarFoco
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Settings
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.core.graphics.drawable.toBitmap
import coil.compose.AsyncImagePainter
import coil.compose.rememberAsyncImagePainter
import coil.request.ImageRequest
import casa.tvwatch.datos.Capitulo
import casa.tvwatch.datos.TrickplayManifest
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Path
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import casa.tvwatch.BotonDeCast
import casa.tvwatch.ReproduccionService
import com.google.common.util.concurrent.MoreExecutors
import casa.tvwatch.Cast
import com.google.android.gms.cast.framework.SessionManagerListener
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.CastContext
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.datos.Calidad
import casa.tvwatch.datos.Servidor
import casa.tvwatch.datos.Api
import casa.tvwatch.datos.Cache
import casa.tvwatch.datos.Capacidades
import casa.tvwatch.datos.Episodio
import casa.tvwatch.datos.extraDe
import casa.tvwatch.datos.Ficha
import casa.tvwatch.datos.InfoReproduccion
import casa.tvwatch.datos.EleccionDePistas
import casa.tvwatch.datos.PistaSubtitulo
import casa.tvwatch.datos.CandidatoSubtitulo
import casa.tvwatch.datos.Pistas
import casa.tvwatch.datos.Registro
import casa.tvwatch.datos.RangoSalto
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * El reproductor.
 *
 * Esta es la pieza que justifica que TvWatch sea una aplicación y no una página
 * web con un icono. ExoPlayer descodifica Matroska, HEVC y —si el aparato trae
 * el decodificador— AC3 y DD+, así que **el servidor manda el fichero original
 * y no transcodifica nada**: ni gasta CPU ni pierde calidad. Un navegador no
 * abre un MKV, y ahí no hay vuelta de hoja.
 *
 * Dos decisiones que no son evidentes:
 *
 * 1. **Se busca dentro del flujo, no reabriendo.** El fichero se pide entero y
 *    ExoPlayer pide el trozo que necesita por rangos HTTP. En la televisión hay
 *    que hacerlo al revés —AVPlay no sabe buscar en un MKV servido por HTTP— y
 *    cada salto cuesta reabrir; aquí sería estropear lo que ya funciona.
 * 2. **Salvo cuando hay que convertir el audio.** Si el aparato no lee la pista
 *    (un DTS, un TrueHD), el flujo viene de una tubería de ffmpeg, que no
 *    admite rangos: entonces sí, buscar significa volver a pedirlo desde el
 *    segundo que toque. Se nota, y por eso solo se hace cuando no queda otra.
 */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
@Composable
fun PantallaReproductor(
  fileId: Int,
  itemId: Int,
  episodioId: Int?,
  desdeSegundos: Double,
  alSalir: () -> Unit,
) {
  val contexto = LocalContext.current

  /*
   * Qué se está viendo. Empieza siendo lo que llegó por la ruta y cambia al
   * encadenar episodios. Se hace aquí, sin navegar: navegando, la pantalla
   * vieja se deshacía **después** de que la nueva arrancara y le paraba el
   * reproductor y le devolvía la orientación a vertical.
   */
  var actual by remember { mutableStateOf(Triple(fileId, episodioId, desdeSegundos)) }
  // El título cambia al pasar a la siguiente película de la saga.
  var itemActual by remember { mutableStateOf(itemId) }
  // El episodio de ahora llegó encadenado del anterior (acabó o se pulsó «Siguiente episodio» en los créditos): es lo
  // único que activa el modo maratón. Abrirlo a mano o pasar de episodio a mitad no cuenta.
  var encadenado by remember { mutableStateOf(false) }

  /*
   * El reproductor vive en `ReproduccionService`; aquí se pide un mando para
   * él. Es lo que hace que la película siga con la pantalla apagada y que el
   * sistema pinte los controles en la pantalla de bloqueo. Tarda unos
   * milisegundos en llegar; mientras, negro.
   */
  var mando by remember { mutableStateOf<MediaController?>(null) }
  DisposableEffect(Unit) {
    val futuro = MediaController.Builder(
      contexto,
      SessionToken(contexto, ComponentName(contexto, ReproduccionService::class.java)),
    ).buildAsync()
    futuro.addListener({ mando = runCatching { futuro.get() }.getOrNull() }, MoreExecutors.directExecutor())
    onDispose {
      // Salir de la pantalla es dejar de ver: se para y se suelta el mando.
      // El servicio sigue vivo por si se vuelve a dar a reproducir.
      mando?.let { it.setPlaybackSpeed(1f); it.stop(); it.clearMediaItems() }
      MediaController.releaseFuture(futuro)
      mando = null
    }
  }

  // En Android 13 y posteriores la notificación con los controles necesita
  // permiso. Sin él la película se ve igual; solo falta la notificación.
  val pedirAviso = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
  LaunchedEffect(Unit) {
    if (Build.VERSION.SDK_INT >= 33 &&
      ContextCompat.checkSelfPermission(contexto, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) {
      pedirAviso.launch(Manifest.permission.POST_NOTIFICATIONS)
    }
  }

  val r = mando
  if (r == null) {
    Box(Modifier.fillMaxSize().background(Color.Black))
    return
  }
  // `key`: otra película empieza con todo el estado de la pantalla limpio.
  androidx.compose.runtime.key(itemActual) {
    val alVerDeSaga = { fichero: Int, item: Int, desde: Double ->
      encadenado = false
      actual = Triple(fichero, null, desde)
      itemActual = item
    }
    Reproduciendo(r, actual.first, itemActual, actual.second, actual.third, encadenado, alSalir, alVerDeSaga) { fichero, episodio, porEncadenado ->
      encadenado = porEncadenado
      actual = Triple(fichero, episodio, 0.0)
    }
  }
}

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
@Composable
private fun Reproduciendo(
  reproductor: Player,
  fileId: Int,
  itemId: Int,
  episodioId: Int?,
  desdeSegundos: Double,
  encadenado: Boolean,
  alSalir: () -> Unit,
  alVerDeSaga: (fileId: Int, itemId: Int, desde: Double) -> Unit,
  alSiguiente: (fileId: Int, episodioId: Int, encadenado: Boolean) -> Unit,
) {
  val contexto = LocalContext.current
  val actividad = contexto as? Activity

  /*
   * El episodio que viene después, si esto es una serie. Se busca en la ficha
   * —que casi siempre está ya en memoria— por temporada y número: el
   * siguiente con fichero. Con él, «Saltar créditos» pasa a ser «Siguiente
   * episodio» y al acabar se encadena solo, como en cualquier plataforma.
   */
  var siguiente by remember(fileId) { mutableStateOf<Episodio?>(null) }
  /** Y el de antes, para el botón de «anterior» de los controles. */
  var anterior by remember(fileId) { mutableStateOf<Episodio?>(null) }
  /** Si el título tiene disco (la carátula redonda), para enseñarlo en la pausa. */
  var tieneDisco by remember(itemId) { mutableStateOf(fileId > 0 && Cache.fichaGuardada(itemId)?.tieneDisco == 1) }
  /** La película que va detrás en la saga (vienen por orden de estreno). No arranca sola: se ofrece. */
  var saga by remember(fileId) { mutableStateOf<Ficha?>(null) }
  var finDeSaga by remember(fileId) { mutableStateOf(false) }
  LaunchedEffect(fileId) {
    try {
      val ficha = Cache.fichaGuardada(itemId) ?: withContext(Dispatchers.IO) { Api.ficha(itemId) }.also { Cache.guardarFicha(it) }
      // Un extra no tiene disco, saga ni episodio siguiente.
      tieneDisco = ficha.tieneDisco == 1 && fileId > 0
      if (fileId < 0) return@LaunchedEffect
      if (episodioId == null) {
        val lista = ficha.coleccionItems
        val n = lista.indexOfFirst { it.id == itemId }
        if (ficha.kind == "movie" && n >= 0 && n + 1 < lista.size) {
          saga = withContext(Dispatchers.IO) { Api.ficha(lista[n + 1].id) }.also { Cache.guardarFicha(it) }
        }
        return@LaunchedEffect
      }
      val orden = ficha.episodes.sortedWith(compareBy({ it.season }, { it.episode }))
      val i = orden.indexOfFirst { it.id == episodioId }
      if (i >= 0) {
        siguiente = orden.drop(i + 1).firstOrNull { it.ficheroId != null }
        anterior = orden.take(i).lastOrNull { it.ficheroId != null }
      }
    } catch (e: Exception) { /* sin episodios vecinos ni disco, y ya */ }
  }
  /** Segundos que faltan para encadenar; nulo mientras no ha terminado. */
  var cuentaAtras by remember(fileId) { mutableStateOf<Int?>(null) }

  var info by remember(fileId) { mutableStateOf<InfoReproduccion?>(null) }
  var fallo by remember(fileId) { mutableStateOf("") }
  // Lo elegido en la ficha para esta película (audio y subtítulos). Se recoge una sola vez.
  val eleccion = remember(fileId) { EleccionDePistas.tomar(fileId) }
  var pistaAudio by remember(fileId) { mutableStateOf<Int?>(eleccion?.audioId) }
  var menuAbierto by remember { mutableStateOf(false) }
  var bandejaCapitulosAbierta by remember { mutableStateOf(false) }
  var trickplay by remember(fileId) { mutableStateOf<TrickplayManifest?>(null) }
  /*
   * Cómo encaja el vídeo. Sin clave en el `remember` y guardado en Ajustes:
   * es una manía de la persona, no de la película. Quien elige «rellenar»
   * para quitarse las bandas negras lo quiere en la siguiente también, y en
   * el episodio que encadena detrás.
   */
  var encaje by remember { mutableStateOf(Encaje.guardado()) }
  var tramoALaVista by remember { mutableStateOf<RangoSalto?>(null) }
  // Salto que pide el modo maratón; lo hace irA() (definida más abajo), que sabe saltar también en la tubería.
  var saltoMaraton by remember(fileId) { mutableStateOf<Double?>(null) }
  var controlesVisibles by remember { mutableStateOf(true) }
  /** Cada toque en los controles vuelve a contar los 5 s antes de esconderlos. */
  var ultimoToque by remember { mutableStateOf(0L) }
  var enMarcha by remember { mutableStateOf(false) }
  var cargando by remember { mutableStateOf(true) }
  // Imagen sobre imagen: solo en el móvil y con el vídeo en marcha; la ventanita no lleva controles.
  run {
    val actividad = generateSequence(contexto) { (it as? android.content.ContextWrapper)?.baseContext }.firstOrNull { it is casa.tvwatch.Principal } as? casa.tvwatch.Principal
    androidx.compose.runtime.LaunchedEffect(enMarcha) {
      casa.tvwatch.EstadoPip.listo = enMarcha && !casa.tvwatch.tele.Tele.es(contexto)
      actividad?.actualizarPip()
    }
    androidx.compose.runtime.DisposableEffect(Unit) {
      onDispose { casa.tvwatch.EstadoPip.listo = false; actividad?.actualizarPip() }
    }
    androidx.compose.runtime.LaunchedEffect(casa.tvwatch.EstadoPip.activo) {
      if (casa.tvwatch.EstadoPip.activo) controlesVisibles = false
    }
  }
  /** La posición en segundos de película entera, para la barra. */
  var posicionUi by remember { mutableStateOf(0.0) }
  /** Mientras se arrastra la barra: a dónde se va a ir, en segundos. */
  var arrastre by remember { mutableStateOf<Double?>(null) }

  fun tocar() { ultimoToque = System.currentTimeMillis(); controlesVisibles = true }
  /** Lado (true = atrás) y segundos acumulados del último doble toque, para el aviso «-10 s». */
  var indicadorSalto by remember { mutableStateOf<Pair<Boolean, Int>?>(null) }
  val tramosSaltados = remember(fileId) { mutableSetOf<String>() }
  /** En la tele: el mando maneja el reproductor (ver `teclaTele`). */
  val esTele = remember { casa.tvwatch.tele.Tele.es(contexto) }
  val focoVideo = remember { FocusRequester() }
  val gestos = remember { EstadoDeGestos(contexto) }
  VigilarTemporizador(reproductor)
  /** En la tele, OK pulsa «Saltar cabecera» mientras este está enfocado. */
  var tramoEnfocado by remember { mutableStateOf(false) }
  /** En la tele: icono de arriba en el que está el mando (0 el primero), o null si está en el vídeo. */
  var iconoTele by remember { mutableStateOf<Int?>(null) }

  /*
   * Desfase de subtítulos, en milisegundos y con signo. Lo aplica el servidor
   * al generar el VTT, así que va en la URL: cambiarlo obliga a rehacer el
   * `MediaItem`, igual que cambiar de calidad. Por eso no se recarga en cada
   * pulsación sino cuando se deja de tocar (ver el `LaunchedEffect` de más
   * abajo). Es por fichero, no una manía de la persona como el encaje: un
   * `.srt` va corrido o no va corrido.
   */
  var retardoSubsMs by remember(fileId) { mutableStateOf(0) }
  var dialogoCandidatosVisible by remember { mutableStateOf(false) }
  var cargandoCandidatos by remember { mutableStateOf(false) }
  var listaCandidatos by remember { mutableStateOf<List<CandidatoSubtitulo>>(emptyList()) }
  var descargandoCandidatoId by remember { mutableStateOf<String?>(null) }
  var hudSincroniaVisible by remember { mutableStateOf(false) }

  /** Con el audio o el vídeo convertidos el flujo no admite rangos: buscar es reabrir. */
  var porTuberia by remember(fileId) { mutableStateOf(false) }
  /** En qué segundo empieza el flujo por tubería que está sonando: su posición 0. */
  var desdeDeLaTuberia by remember(fileId) { mutableStateOf(desdeSegundos) }
  /** El vídeo se puede pedir tal cual; falso obliga a que el servidor lo recodifique. */
  var videoEnCrudo by remember(fileId) { mutableStateOf(true) }
  /** Cuántas veces se ha reintentado bajando de exigencia tras un fallo. */
  var rescates by remember(fileId) { mutableStateOf(0) }
  /** Se le ha dicho al servidor que aquí no se lee HEVC, para que lo recodifique. */
  var sinHevc by remember(fileId) { mutableStateOf(false) }
  /** La calidad pedida a mano: la elegida en la ficha o, si no, la de casa o la de fuera, según por dónde se entró. */
  var calidad by remember(fileId) { mutableStateOf(Calidad.para(itemId)) }

  /**
   * Lo que se manda al reproductor: la URL y, con ella, el título y la
   * carátula, que es lo que el sistema enseña en la pantalla de bloqueo.
   *
   * Y los subtítulos, aparte. Solo cuando el vídeo se recodifica: ahí el
   * servidor los quita (`-sn`) y hay que pedirlos uno a uno como WebVTT. Las
   * tuberías que copian el vídeo —cambiar el audio, cortar en un segundo— los
   * llevan dentro (`-map 0:s?`), así que pedirlos era pagar dos veces: cada
   * uno obliga al servidor a recorrer el MKV entero (medido: 106 s en un 4K)
   * y ExoPlayer no arranca hasta que bajan todos.
   *
   * `desde` sí depende de la tubería, no de la recodificación: un flujo
   * cortado empieza en cero y los .srt de al lado irían adelantados.
   */
  fun elemento(url: String): MediaItem {
    val subs = (info?.subtitles ?: emptyList())
      // Solo subtítulos externos (ficheros .srt sueltos). Los incrustados en el MKV
      // los lee ExoPlayer directamente del contenedor si va en crudo; si va por
      // tubería, pedir 10+ pistas incrustadas obligaba al servidor a lanzar 10 ffmpeg
      // simultáneos para extraerlas todas antes de poder empezar el vídeo (4 min de espera).
      .filter { it.source == "external" }
      .map { st ->
        val desde = if (porTuberia) desdeDeLaTuberia.toInt() else 0
        MediaItem.SubtitleConfiguration.Builder(Uri.parse(Api.urlDeSubtitulo(fileId, st.id, desde, retardoSubsMs)))
          .setMimeType(MimeTypes.TEXT_VTT)
          .setLanguage(st.language)
          .setLabel(idiomaLegible(st.language) + (if (st.forced) " (forzados)" else "") + (if (st.source == "external") " · fichero" else ""))
          .setSelectionFlags(if (st.forced) C.SELECTION_FLAG_FORCED else 0)
          .build()
      }
    return MediaItem.Builder()
      .setUri(url)
      .setSubtitleConfigurations(subs)
      .setMediaMetadata(
        MediaMetadata.Builder()
          .setTitle(info?.title ?: "Media Watch")
          .setArtist("Media Watch")
          .setArtworkUri(Uri.parse(Api.imagen(itemId, "poster", 400)))
          .build(),
      )
      .build()
  }

  /* --------------------------------------------- pantalla y orientación */

  DisposableEffect(Unit) {
    val ventana = actividad?.window
    ventana?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    actividad?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    val controlador = ventana?.let { WindowInsetsControllerCompat(it, it.decorView) }
    controlador?.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    controlador?.hide(WindowInsetsCompat.Type.systemBars())
    onDispose {
      ventana?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      actividad?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
      controlador?.show(WindowInsetsCompat.Type.systemBars())
    }
  }

  /* ----------------------------------------------------------- arrancar */

  /**
   * Preguntar al servidor cómo va a servir el fichero con lo que se le pide
   * ahora (códecs, HEVC sí o no, calidad) y arrancar desde `desde`. Se usa al
   * empezar y cada vez que se cambia la calidad, que puede convertir un flujo
   * directo en uno por tubería o al revés.
   */
  suspend fun cargar(desde: Double) {
    try {
      var i = withContext(Dispatchers.IO) { Api.infoDeReproduccion(fileId, sinHevc, calidad) }

      /*
       * HEVC de 10 bits en un aparato que solo tiene el perfil de 8.
       *
       * Es el caso de casi todo el 4K de la biblioteca, y no se ve venir por la
       * altura ni por la lista de códecs: el decodificador está y dice que
       * llega a 4K, pero rechaza el perfil. Se mira aquí, con el fichero ya
       * identificado, y si toca se vuelve a preguntar diciendo que no hay HEVC
       * para que el servidor lo recodifique de una vez, en vez de arrancar,
       * fallar y arrancar otra vez.
       */
      val diezBits = i.video?.let { v ->
        v.codec == "hevc" && (v.profile?.contains("10") == true || v.hdr != null || !Capacidades.hevcDiezBits)
      } ?: false
      if (diezBits && !Capacidades.hevcDiezBits && !sinHevc) {
        sinHevc = true
        i = withContext(Dispatchers.IO) { Api.infoDeReproduccion(fileId, sinHevc = true, calidad = calidad) }
      }
      i.ocupado?.let { fallo = it; return }
      info = i
      trickplay = withContext(Dispatchers.IO) { Api.trickplay(fileId) }
      // La pista que se pone al empezar: la primera que el aparato sepa leer.
      // Si ninguna vale, la primera y que el servidor la convierta. Al
      // recargar por un cambio de calidad se conserva la que ya estaba.
      val savedAudioId = i.savedAudio?.toIntOrNull()
      val audioDeseado = pistaAudio ?: savedAudioId
      val elegida = Pistas.elegirAudio(i.audio, audioDeseado, idioma = EleccionDePistas.serieDe(itemId)?.audioIdioma)
      Registro.i("pistas", "reproductor: " + Pistas.describir(i.audio, elegida))
      Registro.i("reproductor", "fichero=$fileId ${i.video?.codec} ${i.video?.height}p ${i.video?.hdr ?: "SDR"} -> ${i.plan.mode} (${i.plan.reasons.joinToString("; ")}) · ${Capacidades.resumen}")
      pistaAudio = elegida?.id
      /*
       * El servidor ya ha decidido, con lo que este aparato le ha contado de
       * sus decodificadores, si el vídeo le vale tal cual. Si no —un HEVC 4K en
       * un móvil que solo llega a 1080p— se le pide recodificado, y entonces el
       * flujo sale por tubería: no admite rangos y buscar obliga a reabrir.
       */
      videoEnCrudo = i.plan.videoDirecto
      porTuberia = Pistas.hayQueAbrirPorTuberia(videoEnCrudo, i.audio, elegida)

      desdeDeLaTuberia = desde
      val url = Api.urlDeFlujo(fileId, elegida?.id, if (porTuberia) desde else 0.0, videoEnCrudo, sinHevc, calidad)
      /*
       * «Reanudar» arrancaba siempre desde el principio. Causa: `seekTo()`
       * justo después de `prepare()` compite con el propio `MatroskaExtractor`,
       * que en cuanto ve el primer Cluster salta él solo al final del fichero
       * a por el `Cues` y vuelve —el mismo mecanismo de MEDIAWATCH-PROYECTO.md
       * §4—; nuestro salto llegaba antes de que hubiera un mapa de búsqueda de
       * verdad y se perdía. `setMediaItem(item, posición)` es la forma oficial
       * de decir dónde empezar: el reproductor la incorpora al preparar el
       * período, no como una corrección a destiempo.
       */
      if (!porTuberia && desde > 1) {
        reproductor.setMediaItem(elemento(url), (desde * 1000).toLong())
      } else {
        reproductor.setMediaItem(elemento(url))
      }
      reproductor.trackSelectionParameters = reproductor.trackSelectionParameters
        .buildUpon()
        .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
        .build()
      reproductor.prepare()
      reproductor.playWhenReady = true
    } catch (e: Exception) {
      fallo = e.message ?: "No se pudo empezar."
    }
  }

  LaunchedEffect(fileId) { cargar(desdeSegundos) }

  /*
   * Distingue «el usuario ha movido el desfase» de «acabo de abrir la
   * película» o «he leído el desfase guardado». Sin esto, el efecto de más
   * abajo recargaría la película para dejarla como ya estaba.
   */
  var primeraPasada by remember(fileId) { mutableStateOf(true) }

  /*
   * El desfase que se dejó guardado la última vez, antes de que nadie toque
   * nada. Si hay varias pistas con desfase se coge el mayor en valor
   * absoluto: casi siempre hay una sola, y equivocarse aquí solo significa
   * que el usuario lo reajusta.
   */
  LaunchedEffect(fileId) {
    val guardados = withContext(Dispatchers.IO) { Api.desfasesDeSubtitulos(fileId) }
    val mayor = guardados.values.maxByOrNull { kotlin.math.abs(it) } ?: 0
    if (mayor != 0) {
      // Cargar lo guardado no es que el usuario haya tocado nada: sin volver a
      // armar `primeraPasada`, el efecto de abajo lo tomaría por un cambio y
      // recargaría la película entera a los 700 ms de abrirla, para dejarla
      // exactamente como ya estaba.
      primeraPasada = true
      retardoSubsMs = mayor
    }
  }

  /*
   * Aplicar el desfase cuando se deja de tocar, no en cada pulsación: cambia
   * la URL del subtítulo y eso obliga a rehacer el `MediaItem`, que
   * rebufferiza. Con 700 ms se puede ajustar de seguido y solo recarga una
   * vez al final.
   */
  LaunchedEffect(retardoSubsMs) {
    if (primeraPasada) { primeraPasada = false; return@LaunchedEffect }
    delay(700)
    val donde = (if (porTuberia) desdeDeLaTuberia else 0.0) + reproductor.currentPosition / 1000.0
    cargar(donde)
    // Que se recuerde para la próxima. Si no es administrador el servidor lo
    // rechaza y no pasa nada: el desfase sigue puesto en esta reproducción.
    val pista = info?.subtitles?.firstOrNull { it.source == "external" }?.id
    if (pista != null) withContext(Dispatchers.IO) { Api.guardarDesfaseSubtitulo(fileId, pista, retardoSubsMs) }
  }

  /*
   * Selección inteligente de subtítulos al empezar:
   * - Modo auto con audio en español: SOLO si hay pista forzada; si no, apagados.
   * - Modo auto con audio extranjero: completos en español.
   * - Modo never: apagados.
   * - Modo always: completos en español.
   */
  var autoSubAplicado by remember(fileId) { mutableStateOf(false) }
  LaunchedEffect(reproductor.currentTracks, pistaAudio, fileId) {
    if (autoSubAplicado) return@LaunchedEffect
    val pistas = reproductor.currentTracks
    val listaSubs = pistasDeTexto(pistas)
    if (listaSubs.isEmpty()) return@LaunchedEffect
    autoSubAplicado = true

    // Por defecto los subtítulos empiezan apagados siempre
    reproductor.trackSelectionParameters = reproductor.trackSelectionParameters
      .buildUpon()
      .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
      .build()

    // ...salvo que en la ficha se haya elegido uno o esté guardado en el servidor.
    val querido = eleccion?.subtitulo ?: EleccionDePistas.serieDe(itemId)?.subtitulo ?: run {
      val i = info
      if (i?.savedSubtitle != null && i.savedSubtitle != "off") {
        i.subtitles.firstOrNull { it.id == i.savedSubtitle }
      } else null
    }
    if (querido != null) {
      val pista = buscarSubtitulo(pistas, querido)
      if (pista != null) {
        reproductor.trackSelectionParameters = reproductor.trackSelectionParameters
          .buildUpon()
          .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
          .setOverrideForType(TrackSelectionOverride(pista.first.mediaTrackGroup, pista.second))
          .build()
        Registro.i("pistas", "subtítulo de la ficha puesto: idioma=${querido.language} forzado=${querido.forced}")
      } else {
        Registro.w("pistas", "el reproductor no tiene el subtítulo elegido en la ficha: idioma=${querido.language} forzado=${querido.forced}")
      }
    }
  }

  /* ------------------------------------- guardar el progreso y los saltos */

  val duracionConocida = info?.duration ?: 0.0
  val desfase = if (porTuberia) desdeDeLaTuberia else 0.0

  fun subtituloPuesto(): String {
    val tracks = reproductor.currentTracks
    val i = info ?: return "off"
    for (grupo in tracks.groups) {
      if (grupo.type != C.TRACK_TYPE_TEXT || !grupo.isSelected) continue
      for (idx in 0 until grupo.length) {
        if (grupo.isTrackSelected(idx)) {
          val f = grupo.getTrackFormat(idx)
          val forzado = (f.selectionFlags and C.SELECTION_FLAG_FORCED) != 0
          val mat = i.subtitles.firstOrNull { s ->
            // ExoPlayer dice «es» y el servidor «spa»: solo con las dos primeras letras, el español se guardaba como «off».
            val langMatch = Pistas.mismoIdioma(s.language, f.language) ||
              s.language?.take(2)?.equals(f.language?.take(2), ignoreCase = true) == true
            langMatch && s.forced == forzado
          }
          if (mat != null) return mat.id
        }
      }
    }
    return "off"
  }

  LaunchedEffect(fileId, porTuberia) {
    while (true) {
      delay(5_000)
      // En vivo, no `desfase`/`duracionConocida`: se fijaron al lanzar el efecto y un salto por la tubería cambia el
      // desfase sin relanzarlo (medido: guardaba 20 s con el episodio en el 150).
      val desfaseVivo = if (porTuberia) desdeDeLaTuberia else 0.0
      val enSegundos = desfaseVivo + reproductor.currentPosition / 1000.0
      if (reproductor.isPlaying && enSegundos > 5) {
        // Cada quince segundos, no cada uno: es lo que basta para no perder el
        // sitio y no llena la base de escrituras.
        if (((enSegundos.toInt()) % 15) < 6) {
          try {
            // ExoPlayer solo se puede leer desde el hilo principal: dentro de Dispatchers.IO lanzaba IllegalStateException,
            // el catch se la tragaba y el progreso NUNCA llegaba al servidor (desde el 11/10, c013f0d).
            val sub = subtituloPuesto()
            withContext(Dispatchers.IO) {
              Api.guardarProgreso(itemId, episodioId, enSegundos, info?.duration ?: duracionConocida, audio = pistaAudio?.toString(), subtitulo = sub, extraId = extraDe(fileId))
            }
          } catch (e: Exception) { /* ya se reintentará al siguiente */ }
        }
      }
      // ¿Estamos dentro de una cabecera o de los créditos detectados?
      val i = info
      val deLosDetectados = i?.skip?.firstOrNull { r ->
        enSegundos >= r.desde && enSegundos < r.hasta - 1 && (r.kind + r.desde) !in tramosSaltados
      }
      // Solo el 60 % de los episodios tiene el tramo de créditos detectado. Sin él, en una serie con episodio siguiente,
      // los últimos 40 s hacen de créditos para ofrecer igualmente «Siguiente episodio» (misma regla que la tele y la web).
      // La duración se lee de `i` y no de `duracionConocida`: esa se fijó al lanzar el efecto, con `info` aún sin cargar (0.0).
      val duracionViva = i?.duration ?: 0.0
      val respaldoDeCreditos = if (
        deLosDetectados == null && siguiente != null && i != null && duracionViva > 300 &&
        i.skip.none { it.kind == "credits" } &&
        enSegundos >= duracionViva - 55 && enSegundos < duracionViva - 1 &&
        ("credits" + (duracionViva - 55)) !in tramosSaltados
      ) RangoSalto("credits", duracionViva - 55, duracionViva) else null
      val dentro = deLosDetectados ?: respaldoDeCreditos
      if (dentro != null && encadenado && Ajustes.modoMaraton && (dentro.kind == "intro" || dentro.kind == "recap")) {
        // Modo maratón: solo en un episodio encadenado (ver Ajustes.modoMaraton).
        tramosSaltados.add(dentro.kind + dentro.desde)
        // Con seekTo no saltaba nada si el episodio iba por la tubería (flujo convertido, no se puede buscar en él):
        // medido en el emulador, seguía en el segundo 18 de una cabecera de 0 a 128 s.
        saltoMaraton = dentro.hasta
        tramoALaVista = null
      } else {
        tramoALaVista = dentro
      }
    }
  }

  val alSalirActual by rememberUpdatedState(alSalir)
  val ambito = androidx.compose.runtime.rememberCoroutineScope()

  fun salir() {
    val enSegundos = desfase + reproductor.currentPosition / 1000.0
    val total = duracionConocida
    reproductor.pause()
    if (enSegundos > 5) {
      ambito.launch {
        try {
          val sub = subtituloPuesto()
          withContext(Dispatchers.IO) {
            Api.guardarProgreso(itemId, episodioId, enSegundos, total, audio = pistaAudio?.toString(), subtitulo = sub, extraId = extraDe(fileId))
          }
        } catch (e: Exception) { /* da igual: se sale igualmente */ }
        alSalirActual()
      }
    } else {
      alSalirActual()
    }
  }

  // Al acabar un extra se vuelve a la ficha. Aquí y no en el oyente: aquel se queda con el `salir` de la primera pasada.
  var finDeExtra by remember(fileId) { mutableStateOf(false) }
  LaunchedEffect(finDeExtra) { if (finDeExtra) salir() }

  /*
   * Darle al icono de Cast con la película ya en marcha en el móvil conectaba con la tele y
   * nada más: el diálogo de Google decía «No se ha seleccionado contenido» y en la tele no salía
   * nada (un LG, 09/10/2026). Ahora, al conectarse una sesión estando aquí, se manda la película
   * a la tele desde donde va y se sale del reproductor del móvil.
   */
  val posicionActual by rememberUpdatedState { desfase + reproductor.currentPosition / 1000.0 }
  DisposableEffect(fileId) {
    val gestor = try { CastContext.getSharedInstance(contexto).sessionManager } catch (e: Exception) { null }
    val oyente = object : SessionManagerListener<CastSession> {
      override fun onSessionStarted(s: CastSession, id: String) {
        val donde = posicionActual()
        Registro.i("cast", "sesión nueva con la película en marcha: se pasa a la tele desde el segundo ${donde.toInt()}")
        val titulo = Cache.fichaGuardada(itemId)?.title ?: "Media Watch"
        Cast.emitir(contexto, fileId, itemId, episodioId, titulo, donde)
        salir()
      }
      override fun onSessionStarting(s: CastSession) {}
      override fun onSessionStartFailed(s: CastSession, error: Int) {
        Registro.w("cast", "no se pudo conectar con la tele (código $error)")
      }
      override fun onSessionEnding(s: CastSession) {}
      override fun onSessionEnded(s: CastSession, error: Int) {}
      override fun onSessionResuming(s: CastSession, id: String) {}
      override fun onSessionResumed(s: CastSession, wasSuspended: Boolean) {}
      override fun onSessionResumeFailed(s: CastSession, error: Int) {}
      override fun onSessionSuspended(s: CastSession, reason: Int) {}
    }
    gestor?.addSessionManagerListener(oyente, CastSession::class.java)
    onDispose { gestor?.removeSessionManagerListener(oyente, CastSession::class.java) }
  }

  // Lo mismo si con la película en marcha se elige un aparato DLNA.
  LaunchedEffect(fileId) {
    if (casa.tvwatch.Dlna.estado.value.aparato != null) return@LaunchedEffect
    casa.tvwatch.Dlna.estado.first { it.aparato != null }
    casa.tvwatch.Dlna.emitir(contexto, fileId, itemId, episodioId, Cache.fichaGuardada(itemId)?.title ?: "Media Watch", posicionActual())
    contexto.startActivity(android.content.Intent(contexto, casa.tvwatch.ControlDlna::class.java))
    salir()
  }

  /*
   * Avisos del administrador: un mensaje que se enseña ocho segundos, o
   * «para», que saca del reproductor. Se pregunta cada cinco segundos; sin
   * red no pasa nada.
   */
  var mensajeAdmin by remember { mutableStateOf("") }
  val ciclo = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
  LaunchedEffect(fileId) {
    // Sin red la espera se dobla hasta 2 min: viendo una descarga sin conexión, una tablet dejó 2.400 fallos en dos días.
    var espera = 5_000L
    while (true) {
      delay(espera)
      // En pausa y con la app fuera de la vista no hay a quién avisar: una tablet estuvo preguntando toda una noche.
      if (!reproductor.isPlaying && !ciclo.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED)) continue
      try {
        val a = withContext(Dispatchers.IO) { Api.avisos() }
        espera = 5_000L
        if (!a.mensaje.isNullOrBlank()) {
          mensajeAdmin = a.mensaje
          launch { delay(8_000); mensajeAdmin = "" }
        }
        if (a.parar) {
          mensajeAdmin = ""
          // Si la parada trae motivo (p. ej. «Se ha acabado el tiempo de hoy»), ese; si no, la del administrador.
          val motivo = a.mensaje?.takeIf { it.isNotBlank() } ?: "El administrador ha parado la reproducción"
          android.widget.Toast.makeText(contexto, motivo, android.widget.Toast.LENGTH_LONG).show()
          salir()
        }
      } catch (e: Exception) { espera = minOf(espera * 2, 120_000L) /* sin red, sin avisos */ }
    }
  }

  /** Dar por visto este episodio y pasar al siguiente. */
  var encadenando by remember(fileId) { mutableStateOf(false) }
  fun pasarAlSiguiente() {
    val sig = siguiente ?: return
    val fichero = sig.ficheroId ?: return
    if (encadenando) return
    encadenando = true
    cuentaAtras = null
    reproductor.pause()
    ambito.launch {
      try {
        val sub = subtituloPuesto()
        withContext(Dispatchers.IO) { Api.guardarProgreso(itemId, episodioId, duracionConocida, duracionConocida, vista = true, audio = pistaAudio?.toString(), subtitulo = sub) }
      } catch (e: Exception) { /* se pasa igual */ }
      alSiguiente(fichero, sig.id, true)
    }
  }

  /** Dar por vista esta película y poner la siguiente de la saga. */
  fun verDeSaga() {
    val otra = saga ?: return
    val fichero = otra.files.firstOrNull { it.episodioId == null } ?: return
    if (encadenando) return
    encadenando = true
    reproductor.pause()
    ambito.launch {
      try {
        val sub = subtituloPuesto()
        withContext(Dispatchers.IO) { Api.guardarProgreso(itemId, null, duracionConocida, duracionConocida, vista = true, audio = pistaAudio?.toString(), subtitulo = sub) }
      } catch (e: Exception) { /* se pasa igual */ }
      val p = otra.progress.firstOrNull { it.episodioId == null }
      alVerDeSaga(fichero.id, otra.id, if (p != null && p.watched == 0) p.position else 0.0)
    }
  }

  /** En unos créditos que llegan hasta el final y con película detrás, el botón lleva a ella. */
  fun llevaALaSaga(tramo: RangoSalto) =
    tramo.kind == "credits" && saga != null && (info?.duration ?: 0.0) - tramo.hasta <= 20

  /**
   * Cambiar de episodio a mano, con los botones de los controles.
   *
   * No es `pasarAlSiguiente`: aquel da el episodio por visto, que es lo
   * correcto cuando se acaba solo o se saltan los créditos. Pulsar «siguiente»
   * a los diez minutos no significa haberlo visto, así que aquí solo se guarda
   * por dónde ibas y se cambia.
   */
  fun irAEpisodio(ep: Episodio?) {
    val destino = ep ?: return
    val fichero = destino.ficheroId ?: return
    if (encadenando) return
    encadenando = true
    cuentaAtras = null
    val donde = desfase + reproductor.currentPosition / 1000.0
    val yaVisto = duracionConocida > 0 && donde >= duracionConocida * 0.88
    reproductor.pause()
    ambito.launch {
      try {
        val sub = subtituloPuesto()
        withContext(Dispatchers.IO) { Api.guardarProgreso(itemId, episodioId, donde, duracionConocida, vista = yaVisto, audio = pistaAudio?.toString(), subtitulo = sub) }
      } catch (e: Exception) { /* se cambia igual */ }
      alSiguiente(fichero, destino.id, false)
    }
  }

  LaunchedEffect(cuentaAtras) {
    val c = cuentaAtras ?: return@LaunchedEffect
    if (c <= 0) { pasarAlSiguiente(); return@LaunchedEffect }
    delay(1_000)
    if (cuentaAtras == c) cuentaAtras = c - 1
  }

  /** Volver a pedir la película por tubería cortada en `segundos`. */
  fun reabrir(segundos: Double) {
    desdeDeLaTuberia = segundos
    cargando = true
    reproductor.setMediaItem(elemento(Api.urlDeFlujo(fileId, pistaAudio, segundos, videoEnCrudo, sinHevc, calidad)))
    reproductor.prepare()
    reproductor.playWhenReady = true
  }

  /**
   * Por tubería, saltar es reabrir, y reabrir es arrancar un ffmpeg en el
   * servidor. Tres toques seguidos en «+30» eran tres ffmpeg en dos segundos y
   * el reproductor ahogándose entre ellos: se espera medio segundo de calma y
   * se reabre una sola vez en el punto final.
   */
  var saltoPendiente by remember(fileId) { mutableStateOf<Double?>(null) }
  fun aplicarSalto() {
    val destino = saltoPendiente ?: return
    saltoPendiente = null
    // En la tele también se acumulan los saltos del vídeo directo, y esos no hace falta reabrirlos.
    if (!porTuberia && reproductor.isCurrentMediaItemSeekable) {
      reproductor.seekTo((destino * 1000).toLong())
      return
    }
    porTuberia = true
    reabrir(destino)
  }
  LaunchedEffect(saltoPendiente) {
    if (saltoPendiente == null) return@LaunchedEffect
    // Con el mando se pulsa más despacio que con el dedo: con 450 ms, cada pulsación era un ffmpeg nuevo, y cada uno
    // tarda 2-4 s en dar imagen (Chromecast HD, 24/12/2026: cinco reaperturas en nueve segundos). Si aún está cargando
    // el salto anterior es que se sigue buscando, y se espera más. OK salta sin esperar.
    delay(if (!esTele) 450 else if (cargando) 1_300 else 800)
    aplicarSalto()
  }

  /**
   * Llevar a un punto por el camino que funcione con este flujo.
   *
   * Los MKV de la biblioteca sí traen `Cues` —`mkvinfo` sin `-v` los oculta
   * por colocarse al final del fichero, después del primer `Cluster`, donde
   * deja de listar; comprobado recorriendo el EBML a mano, no con esa salida
   * (MEDIAWATCH-PROYECTO.md §4)—, así que en el caso normal `isCurrentMediaItemSeekable`
   * da `true` en cuanto el extractor termina su propio salto de ida y vuelta al
   * `Cues`. Esto es la red de seguridad para cuando no: un fichero sin índice,
   * o un salto pedido antes de que ese viaje haya terminado. Ahí ExoPlayer da
   * el flujo por no-buscable y un salto reiniciaría la lectura desde el
   * principio; se pide al servidor ya cortado, igual que en la tele. Desde ese
   * momento el flujo es una tubería de verdad (`copia-desde`), así que las
   * posiciones pasan a ir con desfase.
   */
  fun irA(segundos: Double) {
    if (!porTuberia && reproductor.isCurrentMediaItemSeekable) {
      reproductor.seekTo((segundos * 1000).toLong())
      return
    }
    saltoPendiente = segundos
  }

  LaunchedEffect(saltoMaraton) {
    val destino = saltoMaraton ?: return@LaunchedEffect
    saltoMaraton = null
    irA(destino)
  }

  /** Doble toque: 10 s atrás o adelante desde la posición que se ve, sin pasar de los extremos. */
  fun saltar(atras: Boolean) {
    val tope = if (duracionConocida > 0.0) duracionConocida else Double.MAX_VALUE
    irA((posicionUi + if (atras) -10.0 else 10.0).coerceIn(0.0, tope))
    val previo = indicadorSalto?.takeIf { it.first == atras }?.second ?: 0
    indicadorSalto = atras to previo + 10
  }

  /*
   * Vigilante. Si tras reabrir el flujo se queda cargando más de veinte
   * segundos —el ffmpeg no arrancó, la red se cortó a medias— se reintenta
   * una vez en el mismo punto, y a la segunda se dice claramente en vez de
   * dejar la pantalla en negro.
   */
  var reintentosDeCarga by remember(fileId) { mutableStateOf(0) }
  LaunchedEffect(cargando, desdeDeLaTuberia) {
    if (!cargando) return@LaunchedEffect
    // Mientras siga llegando vídeo, aunque sea despacio, se espera: reabrir tiraba lo cargado y con poca línea no arrancaba nunca.
    delay(2_000)
    var cargado = BytesRecibidos.total
    while (true) {
      delay(18_000)
      if (!cargando || fallo.isNotEmpty()) return@LaunchedEffect
      if (BytesRecibidos.total <= cargado) break
      cargado = BytesRecibidos.total
    }
    if (reintentosDeCarga < 1) {
      reintentosDeCarga++
      val donde = if (porTuberia) desdeDeLaTuberia else reproductor.currentPosition / 1000.0
      if (porTuberia) reabrir(donde) else { reproductor.prepare(); reproductor.playWhenReady = true }
    } else {
      fallo = "El servidor no manda vídeo. Puede estar ocupado o sin red."
    }
  }

  /*
   * Red de seguridad.
   *
   * Por bien que se pregunte al aparato, siempre habrá un fichero que el
   * decodificador rechace: un perfil raro, un HDR que no traga, un fallo del
   * propio códec. Antes de dejar al usuario mirando una pantalla negra con un
   * error en inglés, se vuelve a pedir la película recodificada por el
   * servidor, que es algo que cualquier aparato reproduce. Solo una vez: si
   * también falla eso, entonces sí hay algo que contar.
   */
  DisposableEffect(reproductor, fileId) {
    val oyente = object : Player.Listener {
      override fun onPlaybackStateChanged(estado: Int) {
        cargando = estado == Player.STATE_BUFFERING
        // Solo si lo que ha terminado es este fichero: al encadenar, el
        // «terminado» del anterior puede llegar con el siguiente ya puesto.
        val esEste = reproductor.currentMediaItem?.localConfiguration?.uri?.toString()?.contains("/play/$fileId/") == true
        if (estado == Player.STATE_ENDED && esEste && siguiente != null && cuentaAtras == null && !Temporizador.alAcabar) cuentaAtras = 5
        if (estado == Player.STATE_ENDED && esEste && saga != null && !Temporizador.alAcabar) finDeSaga = true
        // «Al acabar»: ni siguiente ni nada, y la pantalla se puede apagar.
        if (estado == Player.STATE_ENDED && esEste && Temporizador.alAcabar) {
          Temporizador.poner(null)
          actividad?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        if (estado == Player.STATE_ENDED && esEste && fileId < 0) finDeExtra = true
      }
      override fun onIsPlayingChanged(isPlaying: Boolean) {
        enMarcha = isPlaying
        if (isPlaying) actividad?.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      }
      /*
       * Un salto mueve la barra en el acto, sin esperar al siguiente tic del
       * reloj. Son 250 ms de nada, pero al arrastrar se notan: sueltas el dedo
       * y el número tiene que estar ya donde lo has dejado.
       */
      override fun onPositionDiscontinuity(
        anterior: Player.PositionInfo,
        nueva: Player.PositionInfo,
        motivo: Int,
      ) {
        if (arrastre == null && saltoPendiente == null) {
          posicionUi = (if (porTuberia) desdeDeLaTuberia else 0.0) + nueva.positionMs / 1000.0
        }
      }
      override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
        // En vivo y no `desfase`, que aquí se quedó con el 0 de cuando se abrió: con el vídeo convertido, cualquier error
        // devolvía la película al principio (24/12/2026).
        val donde = (if (porTuberia) desdeDeLaTuberia else 0.0) + reproductor.currentPosition / 1000.0
        if (rescates == 0) {
          /*
           * Quitar `raw=1` no basta: si el servidor cree que el vídeo va
           * directo, lo sirve tal cual igualmente. Hay que decirle además que
           * este aparato no lee HEVC, y entonces sí lo recodifica.
           */
          rescates = 1
          sinHevc = true
          videoEnCrudo = false
          porTuberia = true
          reabrir(donde)
          return
        }
        fallo = if (error.errorCode == androidx.media3.common.PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS)
          "El servidor no puede dar este vídeo ahora mismo. Prueba en unos minutos."
        else "Este aparato no puede con este vídeo: " + (error.errorCodeName ?: "fallo del reproductor")
      }
    }
    reproductor.addListener(oyente)
    onDispose { reproductor.removeListener(oyente) }
  }

  /*
   * En la tele, como en la Samsung: un Atrás esconde los controles y otro sale.
   * Así una pulsación sin querer no saca de la película.
   */
  androidx.activity.compose.BackHandler {
    when {
      menuAbierto -> menuAbierto = false
      bandejaCapitulosAbierta -> bandejaCapitulosAbierta = false
      hudSincroniaVisible -> hudSincroniaVisible = false
      esTele && iconoTele != null -> iconoTele = null
      esTele && tramoEnfocado -> tramoEnfocado = false
      esTele && controlesVisibles -> controlesVisibles = false
      else -> salir()
    }
  }

  /*
   * El mando de la tele. OK pausa, ◀ ▶ saltan 10 s atrás y 30 s adelante (lo
   * de Plex y lo mismo que los botones del móvil), ▼ o Menú abren las pistas,
   * ▲ sube a los iconos de arriba (◀ ▶ entre ellos, OK abre, ▼ vuelve). Mientras
   * está el botón de saltar cabecera, OK lo pulsa; cualquier flecha lo suelta.
   * Con un menú, los capítulos, la cuenta atrás o un fallo a la vista, las
   * flechas son del foco normal y no se tocan aquí.
   *
   * Los saltos se acumulan y se hace uno solo, como en la Samsung.
   */
  val conCapitulos = (info?.chapters?.size ?: 0) > 1
  val ultimoIcono = if (conCapitulos) 1 else 0
  fun saltarTele(seg: Double) {
    tocar()
    tramoEnfocado = false
    val base = saltoPendiente ?: (desfase + reproductor.currentPosition / 1000.0)
    val destino = (base + seg).coerceIn(0.0, maxOf(0.0, duracionConocida - 2))
    posicionUi = destino
    saltoPendiente = destino
    val atras = seg < 0
    indicadorSalto = atras to ((indicadorSalto?.takeIf { it.first == atras }?.second ?: 0) + kotlin.math.abs(seg).toInt())
  }
  fun teclaTele(e: androidx.compose.ui.input.key.KeyEvent): Boolean {
    if (e.type != KeyEventType.KeyDown) return false
    // Atrás se atiende aquí: con el foco dentro de un panel, Compose se queda la primera pulsación para soltar el foco.
    if (e.key == Key.Back && (menuAbierto || bandejaCapitulosAbierta || hudSincroniaVisible)) {
      menuAbierto = false; bandejaCapitulosAbierta = false; hudSincroniaVisible = false
      return true
    }
    if (menuAbierto || bandejaCapitulosAbierta || hudSincroniaVisible || dialogoCandidatosVisible) return false
    if (cuentaAtras != null || finDeSaga || fallo.isNotEmpty()) return false
    val icono = iconoTele
    if (icono != null) {
      tocar()
      when (e.key) {
        Key.DirectionLeft -> { iconoTele = maxOf(0, icono - 1); return true }
        Key.DirectionRight -> { iconoTele = minOf(ultimoIcono, icono + 1); return true }
        Key.DirectionUp -> return true
        Key.DirectionDown -> { iconoTele = null; return true }
        Key.DirectionCenter, Key.Enter, Key.NumPadEnter -> {
          iconoTele = null
          if (conCapitulos && icono == 0) bandejaCapitulosAbierta = true else menuAbierto = true
          return true
        }
        else -> iconoTele = null
      }
    }
    when (e.key) {
      Key.DirectionCenter, Key.Enter, Key.NumPadEnter -> {
        val tramo = tramoALaVista
        if (saltoPendiente != null) {
          tocar()
          aplicarSalto()
        } else if (tramoEnfocado && tramo != null) {
          val encadena = tramo.kind == "credits" && siguiente != null
          tramosSaltados += tramo.kind + tramo.desde
          tramoALaVista = null
          tramoEnfocado = false
          if (encadena) pasarAlSiguiente() else if (llevaALaSaga(tramo)) verDeSaga() else irA(tramo.hasta)
        } else {
          tocar()
          if (reproductor.isPlaying) reproductor.pause() else reproductor.play()
        }
      }
      Key.MediaPlayPause -> { tocar(); if (reproductor.isPlaying) reproductor.pause() else reproductor.play() }
      Key.MediaPlay -> { tocar(); reproductor.play() }
      Key.MediaPause -> { tocar(); reproductor.pause() }
      Key.MediaStop -> salir()
      Key.DirectionLeft, Key.MediaRewind -> saltarTele(-10.0)
      Key.DirectionRight, Key.MediaFastForward -> saltarTele(30.0)
      Key.MediaNext -> { if (siguiente != null) irAEpisodio(siguiente) }
      Key.MediaPrevious -> { if (anterior != null) irAEpisodio(anterior) }
      Key.DirectionDown, Key.Menu -> { tramoEnfocado = false; menuAbierto = true }
      Key.DirectionUp -> {
        tocar()
        if (tramoALaVista != null && !tramoEnfocado) tramoEnfocado = true
        else { tramoEnfocado = false; iconoTele = ultimoIcono }
      }
      else -> return false
    }
    return true
  }
  // Tras cerrar el menú, la cuenta atrás o un fallo, el foco vuelve al vídeo:
  // sin él, las teclas no llegarían a nadie.
  val algoEncima = menuAbierto || bandejaCapitulosAbierta || hudSincroniaVisible || dialogoCandidatosVisible
  LaunchedEffect(algoEncima, cuentaAtras == null, fallo.isEmpty()) {
    if (esTele && !algoEncima && cuentaAtras == null && fallo.isEmpty()) runCatching { focoVideo.requestFocus() }
  }
  LaunchedEffect(controlesVisibles) { if (!controlesVisibles) iconoTele = null }
  LaunchedEffect(tramoALaVista) { if (esTele) tramoEnfocado = tramoALaVista != null }

  // Se esconden solos a los 5 s del último toque, como en la tele, y solo si
  // está sonando: en pausa se quedan, que es cuando uno quiere verlos.
  LaunchedEffect(controlesVisibles, ultimoToque, enMarcha) {
    if (!controlesVisibles || !enMarcha) return@LaunchedEffect
    delay(5_000)
    if (arrastre == null) controlesVisibles = false
  }
  /*
   * El reloj de la barra. Corre **siempre**, no solo mientras se ven los
   * controles.
   *
   * Atado a `controlesVisibles` se quedaba clavado después de un salto: los
   * controles seguían en pantalla, pero la barra y el tiempo no se movían
   * hasta esconderlos y volver a sacarlos, que era lo que arrancaba otro
   * bucle. Lo más probable es que al tocar justo cuando tocaba esconderlos,
   * el estado iba a `false` y volvía a `true` dentro del mismo fotograma:
   * Compose junta las dos en una, la clave del efecto no cambia y la corrutina
   * se queda cancelada con los controles a la vista. Corriendo siempre no hay
   * forma de que pase, y lo que cuesta es leer una posición cada 250 ms.
   *
   * El desfase se lee aquí dentro y no fuera: si se captura al arrancar, un
   * cambio a tubería lo deja con el valor viejo y la barra miente.
   *
   * Con clave `fileId`: con `Unit` el bucle era el del primer episodio y seguía leyendo SU `desdeDeLaTuberia`
   * (los estados son `remember(fileId)`): al encadenar, el reloj del siguiente sumaba el punto donde se había
   * retomado el anterior (medido: 24:30 en un episodio de 24:08).
   */
  LaunchedEffect(fileId) {
    while (true) {
      // Con un salto a medias, la barra se queda donde se va a ir: si no, volvía atrás entre pulsaciones.
      if (arrastre == null && saltoPendiente == null) {
        val ahora = (if (porTuberia) desdeDeLaTuberia else 0.0) + reproductor.currentPosition / 1000.0
        // En la tele, solo al cambiar de segundo: en un Fire TV repintar los controles cuesta 54 ms y se hacía cuatro veces.
        if (!esTele || ahora.toInt() != posicionUi.toInt()) posicionUi = ahora
      }
      delay(250)
    }
  }

  if (esTele) {
    VigilarLinea(
      reproductor, fileId, calidad, info,
      // Solo para esta reproducción: la calidad guardada no se toca.
      alBajar = { c ->
        val donde = desfase + reproductor.currentPosition / 1000.0
        calidad = c
        ambito.launch { cargar(donde) }
      },
    )
  }

  /* ------------------------------------------------------------ pantalla */

  Box(
    Modifier
      .fillMaxSize()
      .background(Color.Black)
      .then(if (esTele) Modifier.focusRequester(focoVideo).onPreviewKeyEvent { teclaTele(it) }.focusable() else Modifier),
  ) {
    AndroidView(
      modifier = Modifier.fillMaxSize(),
      factory = { ctx ->
        PlayerView(ctx).apply {
          player = reproductor
          /*
           * Sin los controles de ExoPlayer: los de aquí abajo son propios.
           * No es por estética (también): cuando el vídeo sale por tubería
           * ExoPlayer no sabe cuánto dura, y su barra de tiempo se queda muerta.
           * Los nuestros saben la duración por el servidor y en qué segundo
           * empieza la tubería, así que se puede saltar a cualquier punto.
           */
          useController = false
          // Al reabrir el flujo (saltar por tubería, cambiar calidad) se
          // queda el último fotograma en vez de un negro hasta que llega el
          // primero del nuevo. Con la ruleta encima, se entiende que carga.
          setKeepContentOnPlayerReset(true)
          layoutParams = ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
          )
        }
      },
      // El encaje se aplica aquí y no en `factory`: la vista se crea una vez
      // y esto tiene que volver a pasar cada vez que se elige otro en el menú.
      update = { vista -> vista.resizeMode = encaje.modo },
    )

    // Un toque en el vídeo enseña o esconde los controles; dos seguidos a un lado saltan 10 s.
    Box(
      Modifier
        .fillMaxSize()
        .pointerInput(duracionConocida) {
          detectTapGestures(
            onTap = { if (controlesVisibles) controlesVisibles = false else tocar() },
            onDoubleTap = { punto -> saltar(atras = punto.x < size.width / 2f) },
            // Dedo quieto encima: al doble mientras no se levante.
            onLongPress = { if (reproductor.isPlaying) { gestos.rapido = true; reproductor.setPlaybackSpeed(2f) } },
            onPress = {
              val antes = reproductor.playbackParameters.speed
              tryAwaitRelease()
              if (gestos.rapido) { gestos.rapido = false; reproductor.setPlaybackSpeed(antes) }
            },
          )
        }
        .gestosDeVideo(gestos) { rellenar ->
          encaje = if (rellenar) Encaje.RELLENAR else Encaje.AJUSTAR
          Encaje.recordar(encaje)
        },
    )
    AvisoDeGesto(gestos)

    indicadorSalto?.let { (atras, segundos) ->
      LaunchedEffect(indicadorSalto) {
        delay(800)
        indicadorSalto = null
      }
      Text(
        if (atras) "-$segundos s" else "+$segundos s",
        color = Color.White,
        fontWeight = FontWeight.Bold,
        fontSize = 20.sp,
        modifier = Modifier
          .align(if (atras) Alignment.CenterStart else Alignment.CenterEnd)
          .padding(horizontal = 48.dp)
          .background(Color.Black.copy(alpha = 0.45f), RoundedCornerShape(12.dp))
          .padding(horizontal = 14.dp, vertical = 8.dp),
      )
    }

    if (esTele) CapaDeLinea(reproductor, info, calidad)

    AnimatedVisibility(
      visible = mensajeAdmin.isNotEmpty(),
      enter = fadeIn(Movimiento.aparecer(250)),
      exit = fadeOut(Movimiento.aparecer(300)),
      modifier = Modifier.align(Alignment.TopCenter).padding(top = 56.dp),
    ) {
      Column(
        Modifier
          .clip(RoundedCornerShape(16.dp))
          .background(Color(0xCC000000))
          .padding(horizontal = 22.dp, vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
      ) {
        Text("MENSAJE DEL ADMINISTRADOR", color = Realce, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(4.dp))
        Text(mensajeAdmin, color = Color.White, fontSize = 16.sp)
      }
    }

    if ((cargando || saltoPendiente != null) && fallo.isEmpty()) {
      if (esTele) RuedaLigera(Modifier.align(Alignment.Center).size(44.dp))
      else CircularProgressIndicator(color = Realce, modifier = Modifier.align(Alignment.Center).size(44.dp), strokeWidth = 3.dp)
    }

    AnimatedVisibility(
      visible = controlesVisibles && !hudSincroniaVisible && !casa.tvwatch.EstadoPip.activo,
      enter = fadeIn(Movimiento.aparecer(200)),
      exit = fadeOut(Movimiento.aparecer(250)),
      modifier = Modifier.fillMaxSize(),
    ) {
      Controles(
        disco = if (tieneDisco && !cargando && cuentaAtras == null) recordarUrl(itemId, "discart", 600) else null,
        enMarcha = enMarcha,
        posicion = arrastre ?: posicionUi,
        duracion = duracionConocida,
        alPausar = { tocar(); if (reproductor.isPlaying) reproductor.pause() else reproductor.play() },
        alSaltar = { seg ->
          tocar()
          val base = saltoPendiente ?: (desfase + reproductor.currentPosition / 1000.0)
          val destino = (base + seg).coerceIn(0.0, maxOf(0.0, duracionConocida - 2))
          posicionUi = destino
          irA(destino)
        },
        alArrastrar = { seg -> tocar(); arrastre = seg },
        // Nunca al segundo exacto del final: por tubería eso es pedir un
        // flujo vacío. Dos segundos antes se ve el final y termina solo.
        alSoltar = { val destino = arrastre; arrastre = null; if (destino != null) irA(destino.coerceAtMost(maxOf(0.0, duracionConocida - 2))) },
        /*
         * En un episodio, los botones de los lados cambian de episodio; en una
         * película saltan 10 s y 30 s. Poner anterior/siguiente en una
         * película sería dejar dos botones muertos, y poner ±30 en una serie
         * obliga a salir para cambiar de capítulo.
         */
        esEpisodio = episodioId != null,
        alAnterior = if (anterior != null) ({ tocar(); irAEpisodio(anterior) }) else null,
        alSiguienteEpisodio = if (siguiente != null) ({ tocar(); irAEpisodio(siguiente) }) else null,
        capitulos = info?.chapters ?: emptyList(),
      )
      if (esTele) saltoPendiente?.let { PreviaDeSalto(fileId, trickplay, it, duracionConocida) }
    }

    /*
     * Arriba a la izquierda, la flecha de salir y el titulo; a la derecha,
     * Pistas. Aparecen y se van con los controles del reproductor, con el
     * mismo fundido, para que sean una sola cosa y no dos capas.
     *
     * La flecha hace lo mismo que Atras del sistema, pero esta a la vista: con
     * los gestos de Android escondidos en pantalla completa, no todo el mundo
     * sabe que deslizar desde el borde sale del video.
     */
    AnimatedVisibility(
      visible = controlesVisibles && !hudSincroniaVisible && !casa.tvwatch.EstadoPip.activo,
      enter = fadeIn(Movimiento.aparecer(200)),
      exit = fadeOut(Movimiento.aparecer(250)),
      modifier = Modifier.align(Alignment.TopStart),
    ) {
      Row(
        Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        // En la tele se sale con Atrás: una flecha a la que no se llega con el mando sobra.
        if (esTele) Spacer(Modifier.width(24.dp)) else Box(
          Modifier
            .size(48.dp)
            .clip(RoundedCornerShape(24.dp))
            .clickable { salir() },
          contentAlignment = Alignment.Center,
        ) {
          Text("‹", color = Color.White, fontSize = 36.sp)
        }
        Text(
          info?.title ?: "",
          color = Color.White,
          fontSize = 15.sp,
          fontWeight = FontWeight.SemiBold,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis,
          modifier = Modifier.weight(1f).padding(end = 12.dp),
        )
        if (esTele) IconosDeArribaTele(conCapitulos, iconoTele)
        if (!esTele && conCapitulos) {
          Box(
            Modifier
              .padding(end = 4.dp)
              .size(48.dp)
              .clip(RoundedCornerShape(100.dp))
              .clickable { bandejaCapitulosAbierta = !bandejaCapitulosAbierta },
            contentAlignment = Alignment.Center,
          ) {
            Icon(
              Icons.AutoMirrored.Filled.List,
              contentDescription = "Capítulos",
              tint = if (bandejaCapitulosAbierta) Realce else Color.White,
              modifier = Modifier.size(24.dp),
            )
          }
        }
        BotonDeCast(Modifier.size(40.dp).padding(end = 4.dp))
        // La rueda dentada de siempre, sin pastilla ni texto: es el gesto que
        // ya está aprendido y deja el hueco para el título, que es lo que
        // interesa leer. Zona de toque de 48 dp aunque el dibujo mida 24.
        if (!esTele) Box(
          Modifier
            .padding(end = 4.dp)
            .size(48.dp)
            .clip(RoundedCornerShape(100.dp))
            .clickable { menuAbierto = true },
          contentAlignment = Alignment.Center,
        ) {
          Icon(
            Icons.Default.Settings,
            contentDescription = "Opciones",
            tint = Color.White,
            modifier = Modifier.size(24.dp),
          )
        }
      }
    }

    /*
     * Saltar cabecera. Aparece solo dentro del tramo detectado y se quita al
     * pulsarlo, que es el gesto que la gente ya tiene aprendido de Netflix.
     */
    tramoALaVista?.let { tramo ->
      val encadena = tramo.kind == "credits" && siguiente != null
      val sig = siguiente
      if (encadena && sig != null) {
        sig.let { ep ->
          TarjetaSiguienteEpisodio(
            ep,
            tramoEnfocado,
            Modifier.align(Alignment.BottomEnd),
            alVerAhora = {
              tramosSaltados += tramo.kind + tramo.desde
              tramoALaVista = null
              pasarAlSiguiente()
            },
            alVerCreditos = {
              tramosSaltados += tramo.kind + tramo.desde
              tramoALaVista = null
            },
          )
        }
      } else {
        Text(
          if (llevaALaSaga(tramo)) "Siguiente de la saga: ${saga?.title}" else if (tramo.kind == "credits") "Saltar créditos" else if (tramo.kind == "recap") "Saltar resumen" else "Saltar cabecera",
          color = Color.Black,
          fontSize = 15.sp,
          fontWeight = FontWeight.SemiBold,
          modifier = Modifier
            .align(Alignment.BottomEnd)
            .padding(end = 24.dp, bottom = 96.dp)
            .then(if (tramoEnfocado) Modifier.border(3.dp, Realce, RoundedCornerShape(10.dp)) else Modifier)
            .clip(RoundedCornerShape(10.dp))
            .background(Color.White)
            .clickable {
              tramosSaltados += tramo.kind + tramo.desde
              tramoALaVista = null
              if (llevaALaSaga(tramo)) verDeSaga() else irA(tramo.hasta)
            }
            .padding(horizontal = 20.dp, vertical = 12.dp),
        )
      }
    }

    if (finDeSaga) saga?.let { FinDeSaga(it, esTele, alVer = { verDeSaga() }, alVolver = { salir() }) }

    cuentaAtras?.let { c ->
      val sig = siguiente
      Box(Modifier.fillMaxSize().background(Color(0xAA000000)), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
          Text("Siguiente episodio", color = TextoSuave, fontSize = 13.sp)
          Spacer(Modifier.height(6.dp))
          Text(
            if (sig != null) "T${sig.season}E${sig.episode}" + (sig.title?.let { " \u00b7 $it" } ?: "") else "",
            color = Color.White,
            fontSize = 18.sp,
            fontWeight = FontWeight.SemiBold,
          )
          Spacer(Modifier.height(18.dp))
          val focoYa = remember { FocusRequester() }
          LaunchedEffect(Unit) { if (esTele) runCatching { focoYa.requestFocus() } }
          Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(
              "Reproducir ya \u00b7 $c",
              color = Color.Black,
              fontSize = 15.sp,
              fontWeight = FontWeight.SemiBold,
              modifier = Modifier
                .focusRequester(focoYa)
                .resaltarFoco(RoundedCornerShape(10.dp))
                .clip(RoundedCornerShape(10.dp))
                .background(Realce)
                .clickable { pasarAlSiguiente() }
                .padding(horizontal = 20.dp, vertical = 12.dp),
            )
            Text(
              "Quedarme",
              color = Color.White,
              fontSize = 15.sp,
              modifier = Modifier
                .clip(RoundedCornerShape(10.dp))
                .resaltarFoco(RoundedCornerShape(10.dp))
                .background(Color(0x33FFFFFF))
                .clickable { cuentaAtras = null }
                .padding(horizontal = 20.dp, vertical = 12.dp),
            )
          }
        }
      }
    }

    if (fallo.isNotEmpty()) {
      Box(Modifier.fillMaxSize().background(Color(0xF2000000)), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
          Text(fallo, color = Color.White, fontSize = 15.sp)
          Spacer(Modifier.height(16.dp))
          Text(
            "Reintentar",
            color = Realce,
            fontSize = 15.sp,
            modifier = Modifier.resaltarFoco().clickable {
              fallo = ""
              reintentosDeCarga = 0
              val donde = if (porTuberia) desdeDeLaTuberia else reproductor.currentPosition / 1000.0
              // Sin ficha no llegó a abrirse (servidor ocupado o sin red): se empieza de nuevo.
              if (info == null) { cargando = true; ambito.launch { cargar(desdeSegundos) } }
              else if (porTuberia) reabrir(donde) else { reproductor.prepare(); reproductor.playWhenReady = true }
            }.padding(12.dp),
          )
          Text(
            "Volver",
            color = Realce,
            fontSize = 15.sp,
            modifier = Modifier.resaltarFoco().clickable { salir() }.padding(12.dp),
          )
        }
      }
    }

    if (menuAbierto) {
      MenuDePistas(
        info = info,
        reproductor = reproductor,
        pistaAudioActual = pistaAudio,
        alElegirAudio = { id, compatible ->
          menuAbierto = false
          if (id != pistaAudio) {
            val donde = desfase + reproductor.currentPosition / 1000.0
            pistaAudio = id
            porTuberia = !compatible || Pistas.hayQueAbrirPorTuberia(videoEnCrudo, info?.audio.orEmpty(), info?.audio?.firstOrNull { it.id == id })
            desdeDeLaTuberia = donde
            // Mismo motivo que en cargar(): setMediaItem(item, posición), no
            // seekTo() después de prepare().
            val elem = elemento(Api.urlDeFlujo(fileId, id, if (porTuberia) donde else 0.0, videoEnCrudo, sinHevc, calidad))
            if (!porTuberia && donde > 1) {
              reproductor.setMediaItem(elem, (donde * 1000).toLong())
            } else {
              reproductor.setMediaItem(elem)
            }
            reproductor.prepare()
            reproductor.playWhenReady = true
          }
        },
        encajeActual = encaje,
        alElegirEncaje = { encaje = it; Encaje.recordar(it) },
        calidadActual = calidad,
        alElegirCalidad = { c ->
          menuAbierto = false
          if (c != calidad) {
            val donde = desfase + reproductor.currentPosition / 1000.0
            calidad = c
            Calidad.recordar(c)
            Calidad.elegirPara(itemId, null)
            ambito.launch { cargar(donde) }
          }
        },
        retardoSubsMs = retardoSubsMs,
        // El menú no se cierra: así se ve el número moverse y se puede
        // ajustar de seguido. La recarga la dispara el efecto con retardo.
        alCambiarRetardoSubs = { retardoSubsMs = it },
        alBuscarSubtitulos = {
          menuAbierto = false
          dialogoCandidatosVisible = true
          cargandoCandidatos = true
          listaCandidatos = emptyList()
          ambito.launch {
            val res = withContext(Dispatchers.IO) { Api.buscarCandidatosSubtitulos(fileId, "es,en") }
            listaCandidatos = res
            cargandoCandidatos = false
          }
        },
        alAbrirSyncEnVivo = {
          menuAbierto = false
          controlesVisibles = false
          if (reproductor.isPlaying) reproductor.pause()
          hudSincroniaVisible = true
        },
        posicionActualSeg = (if (porTuberia) desdeDeLaTuberia else 0.0) + reproductor.currentPosition / 1000.0,
        esSerie = episodioId != null,
        esExtra = fileId < 0,
        alMarcarTramo = { tipo ->
          val donde = (if (porTuberia) desdeDeLaTuberia else 0.0) + reproductor.currentPosition / 1000.0
          val tiempoTxt = tiempo(donde)
          ambito.launch {
            val ok = withContext(Dispatchers.IO) { Api.marcarTramo(fileId, tipo, donde) }
            if (ok) {
              mensajeAdmin = when (tipo) {
                "intro_inicio" -> "Inicio de cabecera marcado en " + tiempoTxt
                "intro_fin" -> "Fin de cabecera marcado en " + tiempoTxt
                "creditos_inicio" -> "Inicio de créditos marcado en " + tiempoTxt
                "creditos_fin" -> "Fin de créditos marcado en " + tiempoTxt
                "post_creditos" -> "Escena post-créditos marcada en " + tiempoTxt
                "borrar" -> "Marcas eliminadas para este título"
                else -> "Tramo guardado con éxito"
              }
              runCatching {
                val nuevaInfo = withContext(Dispatchers.IO) { Api.infoDeReproduccion(fileId, sinHevc, calidad) }
                info = nuevaInfo
              }
            } else {
              mensajeAdmin = "No se pudo guardar el tramo"
            }
            delay(4000)
            mensajeAdmin = ""
          }
        },
        alIrA = { irA(it) },
        alCerrar = { menuAbierto = false },
      )
    }

    if (dialogoCandidatosVisible) {
      DialogoSelectorSubtitulos(
        cargando = cargandoCandidatos,
        candidatos = listaCandidatos,
        descargandoId = descargandoCandidatoId,
        alElegir = { c ->
          descargandoCandidatoId = c.id
          ambito.launch {
            val ok = withContext(Dispatchers.IO) { Api.descargarCandidatoSubtitulo(fileId, c) }
            descargandoCandidatoId = null
            dialogoCandidatosVisible = false
            if (ok) {
              mensajeAdmin = "Subtítulo descargado con éxito"
              val donde = (if (porTuberia) desdeDeLaTuberia else 0.0) + reproductor.currentPosition / 1000.0
              cargar(donde)
            } else {
              mensajeAdmin = "No se pudo descargar el subtítulo"
            }
            delay(4000)
            mensajeAdmin = ""
          }
        },
        alCerrar = { dialogoCandidatosVisible = false },
      )
    }

    if (hudSincroniaVisible) {
      HudSincroniaSubtitulos(
        retardoMs = retardoSubsMs,
        alCambiar = { retardoSubsMs = it.coerceIn(-10_000, 10_000) },
        alGuardar = {
          val pista = info?.subtitles?.firstOrNull { it.source == "external" }?.id
            ?: info?.subtitles?.firstOrNull()?.id
          if (pista != null) {
            ambito.launch {
              withContext(Dispatchers.IO) { Api.guardarDesfaseSubtitulo(fileId, pista, retardoSubsMs) }
              mensajeAdmin = "Sincronía guardada"
              delay(3000)
              mensajeAdmin = ""
            }
          }
          hudSincroniaVisible = false
        },
        alCerrar = { hudSincroniaVisible = false },
      )
    }

    AnimatedVisibility(
      visible = bandejaCapitulosAbierta && !casa.tvwatch.EstadoPip.activo,
      enter = fadeIn(Movimiento.aparecer(200)),
      exit = fadeOut(Movimiento.aparecer(250)),
      modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 16.dp),
    ) {
      info?.chapters?.let { caps ->
        BandejaCapitulos(
          capitulos = caps,
          posicionActual = arrastre ?: posicionUi,
          duracion = duracionConocida,
          trickplay = trickplay,
          fileId = fileId,
          alElegir = { seg ->
            bandejaCapitulosAbierta = false
            irA(seg)
          },
          alCerrar = { bandejaCapitulosAbierta = false },
        )
      }
    }
  }
}

/**
 * Los controles: pausa en el centro, y abajo la barra en una sola línea con el
 * tiempo a un lado y lo que queda al otro. Sin más botones: lo demás está en
 * «Pistas».
 *
 * Lo que hay a los lados de la pausa depende de qué se esté viendo: en una
 * película, saltar 10 s y 30 s; en un episodio, cambiar de episodio. Poner
 * anterior/siguiente en una película serían dos botones muertos, y poner ±30
 * en una serie obliga a salirse para cambiar de capítulo.
 */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
private fun Controles(
  /** La carátula redonda del disco, si la hay: se enseña quieta encima de la barra. */
  disco: String?,
  enMarcha: Boolean,
  posicion: Double,
  duracion: Double,
  alPausar: () -> Unit,
  alSaltar: (Double) -> Unit,
  alArrastrar: (Double) -> Unit,
  alSoltar: () -> Unit,
  esEpisodio: Boolean,
  alAnterior: (() -> Unit)?,
  alSiguienteEpisodio: (() -> Unit)?,
  capitulos: List<Capitulo> = emptyList(),
) {
  Box(Modifier.fillMaxSize()) {
    // Un velo suave arriba y abajo para que se lean los textos sobre cualquier fotograma.
    Box(
      Modifier.fillMaxSize().background(
        Brush.verticalGradient(0f to Color(0x88000000), 0.3f to Color.Transparent, 0.7f to Color.Transparent, 1f to Color(0xAA000000)),
      ),
    )

    /*
     * Los de los lados van sin el c\u00edrculo gris detr\u00e1s: el dibujo blanco sobre
     * el v\u00eddeo se lee igual y la pantalla queda mucho m\u00e1s limpia. La zona de
     * toque sigue siendo de 60 dp aunque el dibujo mida la mitad.
     */
    Row(
      Modifier.align(Alignment.Center),
      horizontalArrangement = Arrangement.spacedBy(48.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      if (esEpisodio) {
        BotonDeControl(activo = alAnterior != null, alPulsar = alAnterior ?: {}) {
          IconoEpisodio(haciaDelante = false, color = it, tamano = 30.dp)
        }
      } else {
        BotonDeControl(alPulsar = { alSaltar(-10.0) }) {
          Text("\u221210", color = it, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
        }
      }

      // El de en medio s\u00ed lleva aro: es el que se busca a ciegas.
      Box(
        Modifier
          .size(76.dp)
          .clip(RoundedCornerShape(100.dp))
          .border(2.dp, Color(0xE6FFFFFF), RoundedCornerShape(100.dp))
          .clickable(onClick = alPausar),
        contentAlignment = Alignment.Center,
      ) {
        if (enMarcha) {
          Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            Box(Modifier.size(6.dp, 26.dp).clip(RoundedCornerShape(2.dp)).background(Color.White))
            Box(Modifier.size(6.dp, 26.dp).clip(RoundedCornerShape(2.dp)).background(Color.White))
          }
        } else {
          Icon(Icons.Default.PlayArrow, contentDescription = "Reproducir", tint = Color.White, modifier = Modifier.size(40.dp))
        }
      }

      if (esEpisodio) {
        BotonDeControl(activo = alSiguienteEpisodio != null, alPulsar = alSiguienteEpisodio ?: {}) {
          IconoEpisodio(haciaDelante = true, color = it, tamano = 30.dp)
        }
      } else {
        BotonDeControl(alPulsar = { alSaltar(30.0) }) {
          Text("+30", color = it, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
        }
      }
    }

    Column(
      Modifier
        .align(Alignment.BottomCenter)
        .fillMaxWidth()
        .padding(horizontal = 16.dp, vertical = 14.dp),
    ) {
      // El disco, quieto y a la izquierda, justo encima de la barra: va y viene
      // con los controles y en pausa se queda con ellos. Girando distraía.
      if (disco != null) {
        Imagen(
          disco,
          null,
          Modifier.padding(start = 6.dp, bottom = 10.dp).size(116.dp).graphicsLayer { shadowElevation = 30f },
          escala = ContentScale.Fit,
        )
      }
      val tope = if (duracion > 0) duracion.toFloat() else 1f
      // Barra fina y un punto ámbar: la de Material es un dedo de gorda y
      // lleva un tope al final que no significa nada aquí.
      val fraccion = if (tope > 0) (posicion.toFloat().coerceIn(0f, tope) / tope) else 0f
      /*
       * Tiempo, barra y lo que queda, los tres en la misma línea y de lado a
       * lado. Antes la barra iba arriba y los tiempos debajo: ocupaba el doble
       * de alto y tapaba más película para decir lo mismo.
       */
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(tiempo(posicion), color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        Slider(
          value = posicion.toFloat().coerceIn(0f, tope),
          onValueChange = { alArrastrar(it.toDouble()) },
          onValueChangeFinished = alSoltar,
          valueRange = 0f..tope,
          enabled = duracion > 0,
          // La zona de arrastre es todo el alto del Slider, no el pulgar: con
          // los 48 dp de serie, en apaisado y tan abajo, se escapaba.
          modifier = Modifier.weight(1f).height(64.dp).padding(horizontal = 12.dp),
          thumb = {
            Box(Modifier.size(24.dp).clip(RoundedCornerShape(100.dp)).background(if (duracion > 0) Realce else Color.Transparent))
          },
          track = {
            Box(Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)).background(Color(0x55FFFFFF))) {
              Box(Modifier.fillMaxWidth(fraccion).height(4.dp).background(Realce))
              if (duracion > 0 && capitulos.size > 1) {
                Canvas(Modifier.fillMaxSize()) {
                  val ancho = size.width
                  val alto = size.height
                  for (cap in capitulos) {
                    if (cap.start > 0 && cap.start < duracion) {
                      val x = (cap.start / duracion).toFloat() * ancho
                      drawLine(
                        color = Color.Black,
                        start = Offset(x, 0f),
                        end = Offset(x, alto),
                        strokeWidth = 2.5.dp.toPx(),
                      )
                    }
                  }
                }
              }
            }
          },
        )
        Column(horizontalAlignment = Alignment.End) {
          Text(
            if (duracion > 0) "\u2212" + tiempo(duracion - posicion) else "",
            color = Color(0xCCFFFFFF),
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
          )
          if (duracion > 0) {
            val restanteSeg = (duracion - posicion).coerceAtLeast(0.0).toLong()
            val finMs = System.currentTimeMillis() + restanteSeg * 1000L
            val cal = java.util.Calendar.getInstance().apply { timeInMillis = finMs }
            val horaFin = String.format("%02d:%02d", cal.get(java.util.Calendar.HOUR_OF_DAY), cal.get(java.util.Calendar.MINUTE))
            Text(
              "Fin $horaFin",
              color = Color(0x99FFFFFF),
              fontSize = 10.sp,
            )
          }
        }
      }
    }
  }
}

/** Uno de los dos botones de los lados: dibujo blanco, sin fondo, y 60 dp de toque. */
@Composable
private fun BotonDeControl(
  activo: Boolean = true,
  alPulsar: () -> Unit,
  contenido: @Composable (Color) -> Unit,
) {
  Box(
    Modifier.size(60.dp).clip(RoundedCornerShape(100.dp)).clickable(enabled = activo, onClick = alPulsar),
    contentAlignment = Alignment.Center,
  ) {
    // Apagado en vez de escondido: en el primer y el último episodio el botón
    // sigue ahí y los tres del centro no bailan de sitio.
    contenido(if (activo) Color.White else Color(0x59FFFFFF))
  }
}

/**
 * Anterior y siguiente episodio: un triángulo y una barra.
 *
 * Dibujados y no `Icons.Default.SkipNext`, que **no existe**:
 * `material-icons-core` trae 50 iconos y ese no está. El paquete extendido son
 * megas para dos triángulos, y aquí no hay R8 que los pode
 * (`isMinifyEnabled = false`).
 */
@Composable
private fun IconoEpisodio(haciaDelante: Boolean, color: Color, tamano: androidx.compose.ui.unit.Dp) {
  Canvas(Modifier.size(tamano)) {
    val t = size.minDimension
    val alto = t * 0.62f
    val arriba = (t - alto) / 2f
    val barra = t * 0.13f
    val punta = Path()
    if (haciaDelante) {
      punta.moveTo(t * 0.12f, arriba)
      punta.lineTo(t * 0.66f, t / 2f)
      punta.lineTo(t * 0.12f, arriba + alto)
      drawRect(color, topLeft = Offset(t * 0.74f, arriba), size = Size(barra, alto))
    } else {
      punta.moveTo(t * 0.88f, arriba)
      punta.lineTo(t * 0.34f, t / 2f)
      punta.lineTo(t * 0.88f, arriba + alto)
      drawRect(color, topLeft = Offset(t * 0.13f, arriba), size = Size(barra, alto))
    }
    punta.close()
    drawPath(punta, color)
  }
}

private fun tiempo(seg: Double): String {
  val t = maxOf(0, seg.toInt())
  val h = t / 3600; val m = (t % 3600) / 60; val s = t % 60
  return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}

/**
 * Cómo se encaja el vídeo en la pantalla.
 *
 * Los tres que trae Media3 y que son los que ofrece cualquier reproductor.
 * «Ajustar» es lo correcto y lo que viene puesto: respeta la proporción y deja
 * las bandas negras que tenga. Los otros dos son para el que prefiere llenar
 * la pantalla del móvil a costa de algo, y conviene que el nombre lo diga:
 * uno recorta imagen y el otro deforma a la gente.
 */
private enum class Encaje(val etiqueta: String, val modo: Int) {
  // «Original» y no «Ajustar a la pantalla»: es el nombre que dice claramente
  // por dónde se vuelve después de probar Rellenar o Estirar.
  AJUSTAR("Original", AspectRatioFrameLayout.RESIZE_MODE_FIT),
  RELLENAR("Rellenar · recorta los bordes", AspectRatioFrameLayout.RESIZE_MODE_ZOOM),
  ESTIRAR("Estirar · deforma la imagen", AspectRatioFrameLayout.RESIZE_MODE_FILL);

  companion object {
    fun guardado(): Encaje = entries.firstOrNull { it.name == Ajustes.encajeVideo } ?: AJUSTAR
    fun recordar(e: Encaje) { Ajustes.encajeVideo = e.name }
  }
}

/**
 * Elegir pista de audio y de subtítulos.
 *
 * El audio se pide al servidor —puede haber pistas que el aparato no lee y hay
 * que convertirlas— mientras que los subtítulos ya vienen dentro del fichero y
 * los cambia ExoPlayer al vuelo, sin cortar la imagen.
 */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
@Composable
private fun MenuDePistas(
  info: InfoReproduccion?,
  reproductor: Player,
  pistaAudioActual: Int?,
  alElegirAudio: (Int, Boolean) -> Unit,
  calidadActual: Calidad,
  alElegirCalidad: (Calidad) -> Unit,
  encajeActual: Encaje,
  alElegirEncaje: (Encaje) -> Unit,
  retardoSubsMs: Int,
  alCambiarRetardoSubs: (Int) -> Unit,
  alBuscarSubtitulos: () -> Unit,
  alAbrirSyncEnVivo: () -> Unit,
  posicionActualSeg: Double = 0.0,
  esSerie: Boolean = false,
  alMarcarTramo: (String) -> Unit = {},
  esExtra: Boolean = false,
  alIrA: (Double) -> Unit,
  alCerrar: () -> Unit,
) {
  // En la tele el foco entra por la pista que suena; sin él, el mando no llega al menú.
  val focoInicial = remember { FocusRequester() }
  LaunchedEffect(Unit) { runCatching { focoInicial.requestFocus() } }
  Box(
    Modifier
      .fillMaxSize()
      .background(Color(0xCC000000))
      .clickable { alCerrar() },
    contentAlignment = Alignment.Center,
  ) {
    Column(
      Modifier
        .fillMaxWidth(0.72f)
        .clip(RoundedCornerShape(16.dp))
        .background(Color(0xFF16161C))
        .verticalScroll(rememberScrollState())
        .padding(20.dp),
      verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
      Text("Audio", color = Texto, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
      Spacer(Modifier.height(6.dp))
      info?.audio?.forEach { a ->
        val nombre = buildString {
          append(idiomaLegible(a.language))
          append(" · ")
          append(nombreCodecAudio(a.codec, a.atmos))
          when (a.channels) {
            8 -> append(" 7.1"); 6 -> append(" 5.1"); 2 -> append(" 2.0")
          }
        }
        Column(
          Modifier
            .fillMaxWidth()
            .then(if (a.id == pistaAudioActual) Modifier.focusRequester(focoInicial) else Modifier)
            .resaltarFoco()
            .clickable { alElegirAudio(a.id, a.compatible) }
            .padding(vertical = 9.dp),
        ) {
          Text(
            (if (a.id == pistaAudioActual) "✓  " else "     ") + nombre,
            color = if (a.id == pistaAudioActual) Realce else Texto,
            fontSize = 14.sp,
          )
          if (!a.compatible) {
            Text(
              "      este aparato no la lee: el servidor la convierte",
              color = TextoTenue,
              fontSize = 11.sp,
            )
          }
        }
      }

      Spacer(Modifier.height(14.dp))
      Text("Subtítulos", color = Texto, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
      Spacer(Modifier.height(6.dp))

      val subtitulos = remember(reproductor.currentTracks) { pistasDeTexto(reproductor.currentTracks) }
      Text(
        "     Desactivados",
        color = Texto,
        fontSize = 14.sp,
        modifier = Modifier
          .fillMaxWidth()
          .resaltarFoco()
          .clickable {
            reproductor.trackSelectionParameters = reproductor.trackSelectionParameters
              .buildUpon()
              .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
              .build()
            alCerrar()
          }
          .padding(vertical = 9.dp),
      )
      subtitulos.forEach { (grupo, indice, etiqueta) ->
        Text(
          "     $etiqueta",
          color = Texto,
          fontSize = 14.sp,
          modifier = Modifier
            .fillMaxWidth()
            .resaltarFoco()
            .clickable {
              reproductor.trackSelectionParameters = reproductor.trackSelectionParameters
                .buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                .setOverrideForType(TrackSelectionOverride(grupo.mediaTrackGroup, indice))
                .build()
              alCerrar()
            }
            .padding(vertical = 9.dp),
        )
      }
      if (subtitulos.isEmpty()) {
        Text("     Este fichero no trae ninguno", color = TextoTenue, fontSize = 12.sp)
      }
      Spacer(Modifier.height(4.dp))
      // Buscar y bajar subtítulos gasta el cupo diario de OpenSubtitles: solo el administrador.
      if (Ajustes.esAdmin && !esExtra) {
        Text(
          "     🔍 Buscar subtítulos en internet…",
          color = Realce,
          fontSize = 13.sp,
          fontWeight = FontWeight.Medium,
          modifier = Modifier
            .fillMaxWidth()
            .resaltarFoco()
            .clickable {
              alBuscarSubtitulos()
              alCerrar()
            }
            .padding(vertical = 8.dp),
        )
      }

      /*
       * Desfase. Solo se enseña si hay algún subtítulo en fichero aparte: los
       * incrustados viajan dentro del MKV cuando el vídeo va en crudo y el
       * servidor no los toca, así que enseñar el ajuste ahí sería ofrecer un
       * botón que no hace nada. Y es justo donde no hace falta: el que va
       * corrido casi siempre es el `.srt` descargado.
       */
      if (info?.subtitles?.any { it.source == "external" } == true) {
        Spacer(Modifier.height(10.dp))
        Row(
          Modifier.fillMaxWidth().padding(start = 18.dp, end = 4.dp),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Text("Desfase", color = TextoTenue, fontSize = 13.sp, modifier = Modifier.weight(1f))
          Text(
            "−",
            color = Texto,
            fontSize = 22.sp,
            modifier = Modifier
              .resaltarFoco()
              .clickable { alCambiarRetardoSubs((retardoSubsMs - 100).coerceAtLeast(-10_000)) }
              .padding(horizontal = 14.dp, vertical = 6.dp),
          )
          Text(
            if (retardoSubsMs == 0) "0,0 s" else String.format("%+.1f s", retardoSubsMs / 1000.0).replace('.', ','),
            color = if (retardoSubsMs == 0) TextoTenue else Realce,
            fontSize = 14.sp,
          )
          Text(
            "+",
            color = Texto,
            fontSize = 22.sp,
            modifier = Modifier
              .resaltarFoco()
              .clickable { alCambiarRetardoSubs((retardoSubsMs + 100).coerceAtMost(10_000)) }
              .padding(horizontal = 14.dp, vertical = 6.dp),
          )
        }
        Text(
          "     Si van adelantados, súbelo; si van atrasados, bájalo.",
          color = TextoTenue,
          fontSize = 11.sp,
        )
        Spacer(Modifier.height(4.dp))
        Text(
          "     ⏱️ Ajustar en vivo (sin tapar el vídeo)…",
          color = Realce,
          fontSize = 13.sp,
          fontWeight = FontWeight.Medium,
          modifier = Modifier
            .fillMaxWidth()
            .resaltarFoco()
            .clickable {
              alAbrirSyncEnVivo()
            }
            .padding(vertical = 6.dp),
        )
      }

      // Tamaño de pantalla. No toca el vídeo ni al servidor: solo cómo lo
      // encaja la vista, así que el cambio es instantáneo y no corta nada.
      Spacer(Modifier.height(14.dp))
      Text("Tamaño de pantalla", color = Texto, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
      Spacer(Modifier.height(6.dp))
      Encaje.entries.forEach { e ->
        Text(
          (if (e == encajeActual) "✓  " else "     ") + e.etiqueta,
          color = if (e == encajeActual) Realce else Texto,
          fontSize = 14.sp,
          modifier = Modifier
            .fillMaxWidth()
            .resaltarFoco()
            .clickable { alElegirEncaje(e); alCerrar() }
            .padding(vertical = 9.dp),
        )
      }

      /*
       * Calidad a mano. Lo que Plex llama «Original / 8 Mb/s / 4 Mb/s»: fuera
       * de casa, con datos, es la diferencia entre ver y esperar. Se recuerda
       * por separado para casa y para fuera.
       */
      Spacer(Modifier.height(14.dp))
      Text("Calidad", color = Texto, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
      Text(
        if (Servidor.enCasa()) "para cuando estás en casa" else "para cuando estás fuera",
        color = TextoTenue,
        fontSize = 11.sp,
      )
      Spacer(Modifier.height(6.dp))
      val utiles = info?.let { Calidad.utiles(it.video?.height ?: 0, it.video?.width ?: 0, it.bitrate) } ?: Calidad.entries
      (if (calidadActual in utiles) utiles else Calidad.entries.filter { it in utiles || it == calidadActual }).forEach { c ->
        Text(
          (if (c == calidadActual) "\u2713  " else "     ") + c.etiqueta,
          color = if (c == calidadActual) Realce else Texto,
          fontSize = 14.sp,
          modifier = Modifier
            .fillMaxWidth()
            .resaltarFoco()
            .clickable { alElegirCalidad(c) }
            .padding(vertical = 9.dp),
        )
      }
      info?.let { i ->
        if (i.bitrate > 0) {
          val alto = i.video?.let { v -> v.height.toString() + "p \u00b7 " } ?: ""
          Text(
            "     Este fichero: " + alto + String.format("%.1f Mb/s", i.bitrate / 1_000_000.0) +
              (if (i.plan.mode == "transcode") "  \u00b7  ahora recodificado" else "  \u00b7  ahora tal cual"),
            color = TextoTenue,
            fontSize = 11.sp,
          )
        }
      }

      OpcionesDeEscucha(reproductor)

      if (!info?.chapters.isNullOrEmpty()) {
        Spacer(Modifier.height(14.dp))
        Text("Capítulos", color = Texto, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(6.dp))
        info!!.chapters.forEachIndexed { idx, cap ->
          Row(
            Modifier
              .fillMaxWidth()
              .resaltarFoco()
              .clickable {
                alCerrar()
                // Por `irA` y no `seekTo`: con el vídeo convertido el flujo no admite saltos.
                alIrA(cap.start)
              }
              .padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
          ) {
            Text(
              "     " + (cap.title.ifEmpty { "Capítulo ${idx + 1}" }),
              color = Texto,
              fontSize = 14.sp,
              modifier = Modifier.weight(1f),
            )
            Text(
              tiempo(cap.start),
              color = TextoTenue,
              fontSize = 13.sp,
            )
          }
        }
      }

      val skips = info?.skip.orEmpty()
      val introCompleta = skips.any { it.kind == "intro" && it.confidence >= 100 }
      val creditosCompletos = skips.any { it.kind == "credits" && it.confidence >= 100 }
      val todoAl100 = if (esSerie) (introCompleta && creditosCompletos) else creditosCompletos

      if (Ajustes.esAdmin && !todoAl100 && !esExtra) {
        Spacer(Modifier.height(14.dp))
        Text("Marcar tramos (Administrador)", color = Texto, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(6.dp))
        val tiempoTxt = tiempo(posicionActualSeg)

        val opciones = mutableListOf<Pair<String, String>>()
        if (esSerie && !introCompleta) {
          opciones.add("intro_inicio" to ("Marcar inicio de cabecera (" + tiempoTxt + ")"))
          opciones.add("intro_fin" to ("Marcar fin de cabecera (" + tiempoTxt + ")"))
        }
        if (!creditosCompletos) {
          opciones.add("creditos_inicio" to ("Marcar inicio de créditos (" + tiempoTxt + ")"))
          opciones.add("creditos_fin" to ("Marcar fin de créditos (" + tiempoTxt + ")"))
        }
        // La escena post-créditos solo se marca en películas: el servidor la rechaza en episodios.
        if (!esSerie) opciones.add("post_creditos" to ("Marcar escena post-créditos (" + tiempoTxt + ")"))
        if (skips.isNotEmpty()) {
          opciones.add("borrar" to "Borrar marcas de este título")
        }

        opciones.forEach { (tipo, etiqueta) ->
          Text(
            "     " + (if (tipo == "borrar") "🗑️ " else "🏷️ ") + etiqueta,
            color = if (tipo == "borrar") Color(0xFFE57373) else Realce,
            fontSize = 13.sp,
            fontWeight = FontWeight.Medium,
            modifier = Modifier
              .fillMaxWidth()
              .resaltarFoco()
              .clickable {
                alMarcarTramo(tipo)
                alCerrar()
              }
              .padding(vertical = 7.dp),
          )
        }
      }

      Spacer(Modifier.height(14.dp))
      Text("Información técnica", color = Texto, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
      Spacer(Modifier.height(6.dp))
      if (casa.tvwatch.tele.Tele.es(LocalContext.current)) {
        Text(
          (if (DatosEnPantalla.visibles) "\u2713  " else "     ") + "Datos sobre el vídeo (original o convertido, velocidad, cortes)",
          color = if (DatosEnPantalla.visibles) Realce else Texto,
          fontSize = 14.sp,
          modifier = Modifier.fillMaxWidth().resaltarFoco()
            .clickable { DatosEnPantalla.visibles = !DatosEnPantalla.visibles; alCerrar() }
            .padding(vertical = 9.dp),
        )
      }
      info?.let { inf ->
        val lineas = listOfNotNull(
          "Contenedor" to inf.container.ifEmpty { "MKV" },
          if (inf.bitrate > 0) "Bitrate" to "${Math.round(inf.bitrate / 1000000.0)} Mb/s" else null,
          inf.video?.let { v -> "Vídeo" to "${v.codec?.uppercase() ?: ""} · ${v.width}×${v.height} ${v.hdr ?: ""}".trim() },
          if (inf.size > 0) "Tamaño" to "${(inf.size / (1024 * 1024 * 1024.0)).let { gb -> String.format(java.util.Locale.US, "%.2f GB", gb) }}" else null,
        )
        lineas.forEach { (eti, valo) ->
          Row(
            Modifier.fillMaxWidth().padding(vertical = 3.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
          ) {
            Text("     $eti", color = TextoTenue, fontSize = 13.sp)
            Text(valo, color = Texto, fontSize = 13.sp, fontWeight = FontWeight.Medium)
          }
        }
      }
    }
  }
}

/**
 * La pista de texto del reproductor que corresponde al subtítulo elegido en la
 * ficha. No hay un identificador común (las incrustadas del MKV y los ficheros
 * aparte llegan con ids distintos), así que se casa por idioma y, a igualdad, por
 * «forzados». Es una heurística: sirve para el caso normal (un idioma, uno
 * completo y uno forzado), no distingue dos pistas del mismo idioma y tipo.
 */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
private fun buscarSubtitulo(pistas: Tracks, elegido: PistaSubtitulo): Pair<Tracks.Group, Int>? {
  fun base(c: String?) = c?.lowercase()?.split('-', '_')?.firstOrNull().orEmpty()
  val querido = base(elegido.language)
  var mejor: Pair<Tracks.Group, Int>? = null
  for (grupo in pistas.groups) {
    if (grupo.type != C.TRACK_TYPE_TEXT) continue
    for (i in 0 until grupo.length) {
      if (!grupo.isTrackSupported(i)) continue
      val f = grupo.getTrackFormat(i)
      val idioma = base(f.language)
      val mismoIdioma = idioma.take(2) == querido.take(2) || (Pistas.esEspanol(idioma) && Pistas.esEspanol(querido))
      if (!mismoIdioma) continue
      val forzado = (f.selectionFlags and C.SELECTION_FLAG_FORCED) != 0
      if (forzado == elegido.forced) return grupo to i
      if (mejor == null) mejor = grupo to i
    }
  }
  return mejor
}

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
private fun pistasDeTexto(pistas: Tracks): List<Triple<Tracks.Group, Int, String>> {
  val salida = mutableListOf<Triple<Tracks.Group, Int, String>>()
  for (grupo in pistas.groups) {
    if (grupo.type != C.TRACK_TYPE_TEXT) continue
    for (i in 0 until grupo.length) {
      if (!grupo.isTrackSupported(i)) continue
      val f = grupo.getTrackFormat(i)
      val etiqueta = f.label ?: idiomaLegible(f.language)
      salida += Triple(grupo, i, etiqueta)
    }
  }
  return salida
}

/** Los códigos ISO que traen los ficheros, en castellano. */
fun idiomaLegible(codigo: String?): String {
  if (codigo.isNullOrBlank()) return "Sin marcar"
  return when (codigo.lowercase().take(3)) {
    "spa", "es", "esp" -> "Español"
    "eng", "en" -> "Inglés"
    "cat", "ca" -> "Catalán"
    "fre", "fra", "fr" -> "Francés"
    "ger", "deu", "de" -> "Alemán"
    "ita", "it" -> "Italiano"
    "por", "pt" -> "Portugués"
    "jpn", "ja" -> "Japonés"
    "rus", "ru" -> "Ruso"
    "chi", "zho", "zh" -> "Chino"
    "kor", "ko" -> "Coreano"
    else -> codigo
  }
}

/**
 * Reproductor local para ver descargas sin conexión a internet ni al servidor.
 *
 * Mismos controles que el de red —propios, no los de serie de Media3— para que
 * ver una descarga no se sienta como otra aplicación. Lo que no está es lo que
 * depende del servidor: no hay carátula de disco (la ruta solo trae la URI y el
 * título), ni encadenado de episodios, ni calidad, ni desfase de subtítulos. El
 * fichero es local, así que buscar es instantáneo y no hay tuberías: la posición
 * y la duración salen del propio ExoPlayer.
 */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
@Composable
fun PantallaReproductorLocal(
  uri: Uri,
  titulo: String,
  alSalir: () -> Unit,
) {
  val contexto = LocalContext.current
  val actividad = contexto as? Activity

  val fichero = remember(uri) { uri.lastPathSegment?.substringAfterLast('/') ?: uri.toString() }
  val player = remember {
    // Con los mismos decodificadores y el mismo trato del sonido que el reproductor de red. Iba pelado: en un móvil sin
    // Dolby una descarga original no tenía con qué sonar, y una llamada no la paraba.
    androidx.media3.exoplayer.ExoPlayer.Builder(contexto)
      .setRenderersFactory(casa.tvwatch.decodificadores(contexto))
      .setAudioAttributes(
        androidx.media3.common.AudioAttributes.Builder()
          .setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(),
        true,
      )
      .setHandleAudioBecomingNoisy(true)
      .build().apply {
        setMediaItem(MediaItem.fromUri(uri), (casa.tvwatch.datos.Ajustes.posicionDescarga(fichero) * 1000).toLong())
        prepare()
        playWhenReady = true
      }
  }

  /** Guarda por dónde va. Casi al final (o acabado) se borra la marca: la próxima vez, desde el principio. */
  fun recordarPosicion() {
    val d = player.duration
    val acabado = player.playbackState == Player.STATE_ENDED || (d != C.TIME_UNSET && d > 0 && player.currentPosition > d * 0.95)
    val donde = player.currentPosition / 1000.0
    casa.tvwatch.datos.Ajustes.guardarPosicionDescarga(fichero, if (acabado) 0.0 else donde)
    // Y se apunta para contárselo al servidor en cuanto haya red: así sigue en la tele por donde se dejó en el avión.
    if (d != C.TIME_UNSET && d > 0 && Ajustes.origenDescarga(fichero) != null) {
      Ajustes.guardarVisto(casa.tvwatch.datos.VistoSinConexion(fichero, donde, d / 1000.0, acabado))
    }
  }

  var encaje by remember { mutableStateOf(Encaje.guardado()) }
  var controlesVisibles by remember { mutableStateOf(true) }
  var ultimoToque by remember { mutableStateOf(0L) }
  var enMarcha by remember { mutableStateOf(false) }
  var cargando by remember { mutableStateOf(true) }
  var posicionUi by remember { mutableStateOf(0.0) }
  var duracion by remember { mutableStateOf(0.0) }
  var fallo by remember { mutableStateOf("") }
  val gestos = remember { EstadoDeGestos(contexto) }
  VigilarTemporizador(player)
  var arrastre by remember { mutableStateOf<Double?>(null) }
  var menuAbierto by remember { mutableStateOf(false) }
  var indicadorSalto by remember { mutableStateOf<Pair<Boolean, Int>?>(null) }

  fun tocar() { ultimoToque = System.currentTimeMillis(); controlesVisibles = true }

  /** Ir a un punto. Un fichero local siempre se puede buscar: no hay tubería que reabrir. */
  fun irA(segundos: Double) {
    val destino = segundos.coerceIn(0.0, if (duracion > 0) duracion else Double.MAX_VALUE)
    posicionUi = destino
    player.seekTo((destino * 1000).toLong())
  }

  /** Doble toque: 10 s atrás o adelante desde la posición que se ve. */
  fun saltar(atras: Boolean) {
    irA(posicionUi + if (atras) -10.0 else 10.0)
    val previo = indicadorSalto?.takeIf { it.first == atras }?.second ?: 0
    indicadorSalto = atras to previo + 10
  }

  DisposableEffect(player) {
    val ventana = actividad?.window
    ventana?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    actividad?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    val controlador = ventana?.let { WindowInsetsControllerCompat(it, it.decorView) }
    controlador?.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    controlador?.hide(WindowInsetsCompat.Type.systemBars())

    onDispose {
      ventana?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      actividad?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
      controlador?.show(WindowInsetsCompat.Type.systemBars())
      recordarPosicion()
      player.release()
      if (Ajustes.vistosSinConexion.isNotEmpty()) casa.tvwatch.Tareas.sinConexion(contexto)
    }
  }

  DisposableEffect(player) {
    val oyente = object : Player.Listener {
      override fun onPlaybackStateChanged(estado: Int) { cargando = estado == Player.STATE_BUFFERING }
      override fun onIsPlayingChanged(isPlaying: Boolean) { enMarcha = isPlaying; if (!isPlaying) recordarPosicion() }
      override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
        casa.tvwatch.datos.Registro.e("local", "no se pudo reproducir la descarga", error)
        fallo = "Este vídeo descargado no se puede reproducir (${error.errorCodeName})."
      }
      // Un salto mueve la barra en el acto, sin esperar al siguiente tic del reloj.
      override fun onPositionDiscontinuity(
        anterior: Player.PositionInfo,
        nueva: Player.PositionInfo,
        motivo: Int,
      ) {
        if (arrastre == null) posicionUi = nueva.positionMs / 1000.0
      }
    }
    player.addListener(oyente)
    onDispose { player.removeListener(oyente) }
  }

  // El reloj de la barra, y de paso la duración: ExoPlayer no la sabe hasta
  // haber leído las cabeceras, y `C.TIME_UNSET` mientras tanto.
  LaunchedEffect(Unit) {
    var vueltas = 0
    while (true) {
      if (arrastre == null) posicionUi = player.currentPosition / 1000.0
      val d = player.duration
      if (d != C.TIME_UNSET && d > 0) duracion = d / 1000.0
      // Cada diez segundos, por si Android cierra la app sin avisar.
      if (++vueltas % 40 == 0 && player.isPlaying) recordarPosicion()
      delay(250)
    }
  }

  // Se esconden solos a los 5 s del último toque, y solo si está sonando: en
  // pausa se quedan, que es cuando uno quiere verlos.
  LaunchedEffect(controlesVisibles, ultimoToque, enMarcha) {
    if (!controlesVisibles || !enMarcha) return@LaunchedEffect
    delay(5_000)
    if (arrastre == null) controlesVisibles = false
  }

  androidx.activity.compose.BackHandler {
    if (menuAbierto) {
      menuAbierto = false
    } else {
      player.stop()
      alSalir()
    }
  }

  Box(Modifier.fillMaxSize().background(Color.Black)) {
    AndroidView(
      modifier = Modifier.fillMaxSize(),
      factory = { ctx ->
        PlayerView(ctx).apply {
          this.player = player
          // Los de serie no: abajo van los propios, iguales que en el de red.
          useController = false
          layoutParams = ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
          )
        }
      },
      update = { vista -> vista.resizeMode = encaje.modo },
    )

    // Un toque en el vídeo enseña o esconde los controles; dos seguidos a un lado saltan 10 s.
    Box(
      Modifier
        .fillMaxSize()
        .pointerInput(duracion) {
          detectTapGestures(
            onTap = { if (controlesVisibles) controlesVisibles = false else tocar() },
            onDoubleTap = { punto -> saltar(atras = punto.x < size.width / 2f) },
            // Dedo quieto encima: al doble mientras no se levante.
            onLongPress = { if (player.isPlaying) { gestos.rapido = true; player.setPlaybackSpeed(2f) } },
            onPress = {
              val antes = player.playbackParameters.speed
              tryAwaitRelease()
              if (gestos.rapido) { gestos.rapido = false; player.setPlaybackSpeed(antes) }
            },
          )
        }
        .gestosDeVideo(gestos) { rellenar ->
          encaje = if (rellenar) Encaje.RELLENAR else Encaje.AJUSTAR
          Encaje.recordar(encaje)
        },
    )
    AvisoDeGesto(gestos)

    indicadorSalto?.let { (atras, segundos) ->
      LaunchedEffect(indicadorSalto) {
        delay(800)
        indicadorSalto = null
      }
      Text(
        if (atras) "-$segundos s" else "+$segundos s",
        color = Color.White,
        fontWeight = FontWeight.Bold,
        fontSize = 20.sp,
        modifier = Modifier
          .align(if (atras) Alignment.CenterStart else Alignment.CenterEnd)
          .padding(horizontal = 48.dp)
          .background(Color.Black.copy(alpha = 0.45f), RoundedCornerShape(12.dp))
          .padding(horizontal = 14.dp, vertical = 8.dp),
      )
    }

    if (cargando) {
      CircularProgressIndicator(color = Realce, modifier = Modifier.align(Alignment.Center).size(44.dp), strokeWidth = 3.dp)
    }

    AnimatedVisibility(
      visible = controlesVisibles,
      enter = fadeIn(Movimiento.aparecer(200)),
      exit = fadeOut(Movimiento.aparecer(250)),
      modifier = Modifier.fillMaxSize(),
    ) {
      Controles(
        // Sin itemId en la ruta no hay carátula que pedir, y aquí tampoco hay red.
        disco = null,
        enMarcha = enMarcha,
        posicion = arrastre ?: posicionUi,
        duracion = duracion,
        alPausar = { tocar(); if (player.isPlaying) player.pause() else player.play() },
        alSaltar = { seg -> tocar(); irA(posicionUi + seg) },
        alArrastrar = { seg -> tocar(); arrastre = seg },
        alSoltar = { val destino = arrastre; arrastre = null; if (destino != null) irA(destino) },
        esEpisodio = false,
        alAnterior = null,
        alSiguienteEpisodio = null,
      )
    }

    AnimatedVisibility(
      visible = controlesVisibles,
      enter = fadeIn(Movimiento.aparecer(200)),
      exit = fadeOut(Movimiento.aparecer(250)),
      modifier = Modifier.align(Alignment.TopStart),
    ) {
      Row(
        Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Box(
          Modifier
            .size(48.dp)
            .clip(RoundedCornerShape(24.dp))
            .clickable { player.stop(); alSalir() },
          contentAlignment = Alignment.Center,
        ) {
          Text("‹", color = Color.White, fontSize = 36.sp)
        }
        Text(
          titulo,
          color = Color.White,
          fontSize = 15.sp,
          fontWeight = FontWeight.SemiBold,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis,
          modifier = Modifier.weight(1f).padding(end = 12.dp),
        )
        Box(
          Modifier
            .padding(end = 4.dp)
            .size(48.dp)
            .clip(RoundedCornerShape(100.dp))
            .clickable { menuAbierto = true },
          contentAlignment = Alignment.Center,
        ) {
          Icon(
            Icons.Default.Settings,
            contentDescription = "Opciones",
            tint = Color.White,
            modifier = Modifier.size(24.dp),
          )
        }
      }
    }

    // Sin esto se quedaba parado sin decir nada.
    if (fallo.isNotEmpty()) {
      Text(
        "$fallo Toca para volver a intentarlo.",
        color = Color.White,
        fontSize = 15.sp,
        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        modifier = Modifier.align(Alignment.Center).background(Color(0xE6000000), RoundedCornerShape(14.dp))
          .clickable { fallo = ""; player.prepare(); player.play() }.padding(24.dp),
      )
    }

    if (menuAbierto) {
      MenuLocal(
        reproductor = player,
        encajeActual = encaje,
        alElegirEncaje = { encaje = it; Encaje.recordar(it) },
        alCerrar = { menuAbierto = false },
      )
    }
  }
}

/**
 * Pistas y tamaño de pantalla de una descarga.
 *
 * Aquí no hay servidor que convierta nada: lo que el fichero trae dentro es lo
 * que hay, y lo cambia ExoPlayer al vuelo. Por eso no está ni «Calidad» ni el
 * desfase de subtítulos, que son cosas del flujo de red.
 */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
@Composable
private fun MenuLocal(
  reproductor: Player,
  encajeActual: Encaje,
  alElegirEncaje: (Encaje) -> Unit,
  alCerrar: () -> Unit,
) {
  Box(
    Modifier
      .fillMaxSize()
      .background(Color(0xCC000000))
      .clickable { alCerrar() },
    contentAlignment = Alignment.Center,
  ) {
    Column(
      Modifier
        .fillMaxWidth(0.72f)
        .clip(RoundedCornerShape(16.dp))
        .background(Color(0xFF16161C))
        .verticalScroll(rememberScrollState())
        .padding(20.dp),
      verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
      val audios = remember(reproductor.currentTracks) { pistasDeAudio(reproductor.currentTracks) }
      if (audios.size > 1) {
        Text("Audio", color = Texto, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(6.dp))
        audios.forEach { (grupo, indice, etiqueta) ->
          val puesta = grupo.isTrackSelected(indice)
          Text(
            (if (puesta) "✓  " else "     ") + etiqueta,
            color = if (puesta) Realce else Texto,
            fontSize = 14.sp,
            modifier = Modifier
              .fillMaxWidth()
              .clickable {
                reproductor.trackSelectionParameters = reproductor.trackSelectionParameters
                  .buildUpon()
                  .setOverrideForType(TrackSelectionOverride(grupo.mediaTrackGroup, indice))
                  .build()
                alCerrar()
              }
              .padding(vertical = 9.dp),
          )
        }
        Spacer(Modifier.height(14.dp))
      }

      Text("Subtítulos", color = Texto, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
      Spacer(Modifier.height(6.dp))
      val subtitulos = remember(reproductor.currentTracks) { pistasDeTexto(reproductor.currentTracks) }
      Text(
        "     Desactivados",
        color = Texto,
        fontSize = 14.sp,
        modifier = Modifier
          .fillMaxWidth()
          .resaltarFoco()
          .clickable {
            reproductor.trackSelectionParameters = reproductor.trackSelectionParameters
              .buildUpon()
              .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
              .build()
            alCerrar()
          }
          .padding(vertical = 9.dp),
      )
      subtitulos.forEach { (grupo, indice, etiqueta) ->
        Text(
          "     $etiqueta",
          color = Texto,
          fontSize = 14.sp,
          modifier = Modifier
            .fillMaxWidth()
            .resaltarFoco()
            .clickable {
              reproductor.trackSelectionParameters = reproductor.trackSelectionParameters
                .buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                .setOverrideForType(TrackSelectionOverride(grupo.mediaTrackGroup, indice))
                .build()
              alCerrar()
            }
            .padding(vertical = 9.dp),
        )
      }
      if (subtitulos.isEmpty()) {
        Text("     Este fichero no trae ninguno", color = TextoTenue, fontSize = 12.sp)
      }

      Spacer(Modifier.height(14.dp))
      Text("Tamaño de pantalla", color = Texto, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
      Spacer(Modifier.height(6.dp))
      Encaje.entries.forEach { e ->
        Text(
          (if (e == encajeActual) "✓  " else "     ") + e.etiqueta,
          color = if (e == encajeActual) Realce else Texto,
          fontSize = 14.sp,
          modifier = Modifier
            .fillMaxWidth()
            .resaltarFoco()
            .clickable { alElegirEncaje(e); alCerrar() }
            .padding(vertical = 9.dp),
        )
      }
      OpcionesDeEscucha(reproductor)
    }
  }
}

/** Las pistas de audio que este aparato sabe leer, con idioma, códec y canales. */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
private fun pistasDeAudio(pistas: Tracks): List<Triple<Tracks.Group, Int, String>> {
  val salida = mutableListOf<Triple<Tracks.Group, Int, String>>()
  for (grupo in pistas.groups) {
    if (grupo.type != C.TRACK_TYPE_AUDIO) continue
    for (i in 0 until grupo.length) {
      if (!grupo.isTrackSupported(i)) continue
      val f = grupo.getTrackFormat(i)
      val canales = when (f.channelCount) { 8 -> " 7.1"; 6 -> " 5.1"; 2 -> " 2.0"; else -> "" }
      val codec = f.sampleMimeType?.substringAfterLast('/')?.uppercase() ?: ""
      salida += Triple(grupo, i, idiomaLegible(f.language) + (if (codec.isEmpty()) "" else " · $codec") + canales)
    }
  }
  return salida
}

@Composable
private fun DialogoSelectorSubtitulos(
  cargando: Boolean,
  candidatos: List<CandidatoSubtitulo>,
  descargandoId: String?,
  alElegir: (CandidatoSubtitulo) -> Unit,
  alCerrar: () -> Unit,
) {
  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(Color(0xCC000000))
      .clickable { alCerrar() },
    contentAlignment = Alignment.Center,
  ) {
    Column(
      modifier = Modifier
        .fillMaxWidth(0.85f)
        .fillMaxHeight(0.82f)
        .clip(RoundedCornerShape(16.dp))
        .background(Color(0xFF16161C))
        .clickable(enabled = false) {}
        .padding(20.dp),
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Text("Subtítulos en internet (ES / EN)", color = Texto, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Text(
          "Cerrar ✕",
          color = TextoTenue,
          fontSize = 13.sp,
          modifier = Modifier
            .resaltarFoco()
            .clickable { alCerrar() }
            .padding(4.dp),
        )
      }

      Spacer(Modifier.height(12.dp))

      if (cargando) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
          Column(horizontalAlignment = Alignment.CenterHorizontally) {
            CircularProgressIndicator(color = Realce, modifier = Modifier.size(36.dp))
            Spacer(Modifier.height(12.dp))
            Text("Buscando en SubSource y OpenSubtitles…", color = TextoTenue, fontSize = 13.sp)
          }
        }
      } else if (candidatos.isEmpty()) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
          Text("No se encontraron subtítulos para este título.", color = TextoTenue, fontSize = 13.sp)
        }
      } else {
        LazyColumn(
          modifier = Modifier.fillMaxSize(),
          verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
          items(candidatos) { c ->
            val estaDescargando = descargandoId == c.id
            Row(
              modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(Color(0xFF22232B))
                .resaltarFoco()
                .clickable(enabled = descargandoId == null) { alElegir(c) }
                .padding(12.dp),
              verticalAlignment = Alignment.CenterVertically,
            ) {
              val flag = if (c.language == "es") "🇪🇸" else "🇬🇧"
              Text(flag, fontSize = 20.sp)
              Spacer(Modifier.width(10.dp))
              Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                  Text(
                    c.language.uppercase() + (if (c.forced) " (forzados)" else "") + (if (c.hearingImpaired) " [SDH]" else ""),
                    color = Realce,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                  )
                  Spacer(Modifier.width(8.dp))
                  Text(
                    "[${c.provider}]",
                    color = TextoTenue,
                    fontSize = 11.sp,
                  )
                  if (c.rating > 0) {
                    Spacer(Modifier.width(8.dp))
                    Text("⭐ ${c.rating}", color = Color(0xFFFBBF24), fontSize = 11.sp)
                  }
                  if (c.downloads > 0) {
                    Spacer(Modifier.width(8.dp))
                    Text("📥 ${c.downloads}", color = TextoTenue, fontSize = 11.sp)
                  }
                }
                Spacer(Modifier.height(3.dp))
                Text(
                  c.release.ifBlank { c.comment.ifBlank { "Subtítulo estándar" } },
                  color = Texto,
                  fontSize = 13.sp,
                  maxLines = 2,
                  overflow = TextOverflow.Ellipsis,
                )
              }
              if (estaDescargando) {
                Spacer(Modifier.width(8.dp))
                CircularProgressIndicator(color = Realce, modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
              }
            }
          }
        }
      }
    }
  }
}

@Composable
private fun HudSincroniaSubtitulos(
  retardoMs: Int,
  alCambiar: (Int) -> Unit,
  alGuardar: () -> Unit,
  alCerrar: () -> Unit,
) {
  // Con el mando, el foco entra en «+250 ms»; en el móvil no hace nada.
  val foco = remember { FocusRequester() }
  LaunchedEffect(Unit) { runCatching { foco.requestFocus() } }
  Box(
    modifier = Modifier
      .fillMaxSize()
      .padding(top = 28.dp),
    contentAlignment = Alignment.TopCenter,
  ) {
    Column(
      modifier = Modifier
        .clip(RoundedCornerShape(16.dp))
        .background(Color(0xEE161822))
        .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(16.dp))
        .padding(horizontal = 20.dp, vertical = 12.dp),
      horizontalAlignment = Alignment.CenterHorizontally,
    ) {
      Text(
        "Sincronía de subtítulos (en vivo)",
        color = Texto,
        fontSize = 14.sp,
        fontWeight = FontWeight.SemiBold,
      )
      Spacer(Modifier.height(8.dp))
      Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
      ) {
        Text(
          "◀ −250 ms",
          color = Texto,
          fontSize = 13.sp,
          fontWeight = FontWeight.Medium,
          modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(Color(0x33FFFFFF))
            .resaltarFoco()
            .clickable { alCambiar(retardoMs - 250) }
            .padding(horizontal = 12.dp, vertical = 8.dp),
        )
        Text(
          text = if (retardoMs == 0) "0,00 s" else String.format("%+.2f s", retardoMs / 1000.0).replace('.', ','),
          color = if (retardoMs == 0) Texto else Realce,
          fontSize = 18.sp,
          fontWeight = FontWeight.Bold,
        )
        Text(
          "+250 ms ▶",
          color = Texto,
          fontSize = 13.sp,
          fontWeight = FontWeight.Medium,
          modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(Color(0x33FFFFFF))
            .focusRequester(foco)
            .resaltarFoco()
            .clickable { alCambiar(retardoMs + 250) }
            .padding(horizontal = 12.dp, vertical = 8.dp),
        )
      }
      Spacer(Modifier.height(10.dp))
      Row(
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Text(
          "Guardar",
          color = Color.Black,
          fontSize = 12.sp,
          fontWeight = FontWeight.Bold,
          modifier = Modifier
            .clip(RoundedCornerShape(6.dp))
            .background(Realce)
            .resaltarFoco()
            .clickable { alGuardar() }
            .padding(horizontal = 14.dp, vertical = 6.dp),
        )
        Text(
          "Cerrar",
          color = TextoTenue,
          fontSize = 12.sp,
          modifier = Modifier
            .clip(RoundedCornerShape(6.dp))
            .resaltarFoco()
            .clickable { alCerrar() }
            .padding(horizontal = 10.dp, vertical = 6.dp),
        )
      }
    }
  }
}

/**
 * Renderiza la miniatura del capítulo recortando el fotograma exacto de la hoja de
 * sprites de trickplay generada por el servidor, o muestra un icono de fallback si no hay trickplay.
 */
@Composable
private fun FotoCapituloTrickplay(
  fileId: Int,
  tiempo: Double,
  trickplay: TrickplayManifest?,
  modifier: Modifier = Modifier,
) {
  if (trickplay == null || trickplay.times.isEmpty()) {
    Box(
      modifier = modifier.background(Color(0xFF1B1D26)),
      contentAlignment = Alignment.Center,
    ) {
      Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = TextoSuave, modifier = Modifier.size(28.dp))
    }
    return
  }

  // Buscar índice de tiempo más cercano
  var mejorIdx = 0
  var menorDif = kotlin.math.abs(trickplay.times[0] - tiempo)
  for (i in 1 until trickplay.times.size) {
    val dif = kotlin.math.abs(trickplay.times[i] - tiempo)
    if (dif < menorDif) {
      menorDif = dif
      mejorIdx = i
    }
  }

  val porHoja = maxOf(1, trickplay.columns * trickplay.rows)
  val hoja = mejorIdx / porHoja
  val dentro = mejorIdx % porHoja
  val col = dentro % trickplay.columns
  val fila = dentro / trickplay.columns

  val urlHoja = remember(fileId, hoja) { Api.fotoTrickplayHoja(fileId, hoja) }
  val context = LocalContext.current
  val request = remember(urlHoja) {
    ImageRequest.Builder(context)
      .data(urlHoja)
      // Sin tamaño, Coil espera a que se pinte para saberlo, y aquí no se pinta hasta que está: no se veía ninguna.
      .size(coil.size.Size.ORIGINAL)
      .apply { Ajustes.token?.let { addHeader("Authorization", "Bearer $it") } }
      .build()
  }
  val painter = rememberAsyncImagePainter(request)
  val state = painter.state

  if (state is AsyncImagePainter.State.Success) {
    val bitmap = remember(state.result) { state.result.drawable.toBitmap().asImageBitmap() }
    val celdaAncho = bitmap.width / trickplay.columns
    val celdaAlto = bitmap.height / trickplay.rows
    Canvas(modifier = modifier) {
      val srcOffset = IntOffset(col * celdaAncho, fila * celdaAlto)
      val srcSize = IntSize(celdaAncho, celdaAlto)
      drawImage(
        image = bitmap,
        srcOffset = srcOffset,
        srcSize = srcSize,
        dstOffset = IntOffset.Zero,
        dstSize = IntSize(size.width.toInt(), size.height.toInt()),
      )
    }
  } else {
    Box(
      modifier = modifier.background(Color(0xFF1B1D26)),
      contentAlignment = Alignment.Center,
    ) {
      Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = TextoSuave, modifier = Modifier.size(24.dp))
    }
  }
}

/**
 * Carrusel interactivo horizontal de capítulos con miniaturas de trickplay reales.
 */
@Composable
private fun BandejaCapitulos(
  capitulos: List<Capitulo>,
  posicionActual: Double,
  duracion: Double,
  trickplay: TrickplayManifest?,
  fileId: Int,
  alElegir: (Double) -> Unit,
  alCerrar: () -> Unit,
  modifier: Modifier = Modifier,
) {
  // Determinar capítulo activo según la posición de reproducción
  val indiceActivo = remember(capitulos, posicionActual) {
    var idx = 0
    for (i in capitulos.indices) {
      if (posicionActual >= capitulos[i].start) {
        idx = i
      }
    }
    idx
  }

  val listState = rememberLazyListState()
  // En la tele el foco entra por el capítulo que suena; sin él, el mando no llega a la bandeja.
  val esTele = casa.tvwatch.tele.Tele.es(LocalContext.current)
  val focoActivo = remember { FocusRequester() }
  val alAbrir = remember { indiceActivo }
  LaunchedEffect(Unit) {
    if (!esTele) return@LaunchedEffect
    listState.scrollToItem(maxOf(0, alAbrir - 1))
    androidx.compose.runtime.withFrameNanos { }
    runCatching { focoActivo.requestFocus() }
  }
  LaunchedEffect(indiceActivo) {
    // Con el mando no: movería la lista mientras se busca otro capítulo.
    if (!esTele && indiceActivo in capitulos.indices) {
      listState.animateScrollToItem(maxOf(0, indiceActivo - 1))
    }
  }

  Box(
    modifier = modifier
      .fillMaxWidth()
      .padding(horizontal = 16.dp, vertical = 10.dp)
      .clip(RoundedCornerShape(20.dp))
      .background(Color(0xF210121A))
      .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(20.dp))
      .padding(14.dp),
  ) {
    Column {
      // Cabecera del carrusel
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
          Box(
            modifier = Modifier
              .size(28.dp)
              .clip(RoundedCornerShape(8.dp))
              .background(Realce.copy(alpha = 0.2f)),
            contentAlignment = Alignment.Center,
          ) {
            Icon(
              Icons.AutoMirrored.Filled.List,
              contentDescription = null,
              tint = Realce,
              modifier = Modifier.size(16.dp),
            )
          }
          Spacer(Modifier.width(10.dp))
          Text(
            "Capítulos",
            color = Color.White,
            fontSize = 15.sp,
            fontWeight = FontWeight.Bold,
          )
          Spacer(Modifier.width(8.dp))
          Text(
            "(${capitulos.size})",
            color = TextoSuave,
            fontSize = 13.sp,
          )
          if (indiceActivo in capitulos.indices) {
            Spacer(Modifier.width(8.dp))
            Text(
              "· Ahora: ${capitulos[indiceActivo].title.ifEmpty { "Capítulo ${indiceActivo + 1}" }}",
              color = Realce,
              fontSize = 13.sp,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis,
            )
          }
        }
        Box(
          modifier = Modifier
            .size(32.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(Color(0x22FFFFFF))
            .clickable { alCerrar() },
          contentAlignment = Alignment.Center,
        ) {
          Text("✕", color = Color.White, fontSize = 14.sp)
        }
      }

      Spacer(Modifier.height(12.dp))

      // Carrusel horizontal de tarjetas con miniaturas 16:9
      LazyRow(
        state = listState,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        modifier = Modifier.fillMaxWidth(),
      ) {
        itemsIndexed(capitulos) { idx, cap ->
          val esActivo = idx == indiceActivo
          val finCapitulo = if (cap.end > cap.start) cap.end else if (idx + 1 < capitulos.size) capitulos[idx + 1].start else duracion
          val durCap = maxOf(0.0, finCapitulo - cap.start)
          val progresoEnCap = maxOf(0.0, posicionActual - cap.start)
          val pct = if (durCap > 0.0) (progresoEnCap / durCap).coerceIn(0.0, 1.0) else 0.0

          Column(
            modifier = Modifier
              .width(200.dp)
              .clip(RoundedCornerShape(14.dp))
              .then(if (idx == alAbrir) Modifier.focusRequester(focoActivo) else Modifier)
              .resaltarFoco(RoundedCornerShape(14.dp))
              .clickable { alElegir(cap.start) }
          ) {
            // Marco de miniatura 16:9
            Box(
              modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(12.dp))
                .border(
                  width = if (esActivo) 2.dp else 1.dp,
                  color = if (esActivo) Realce else Color(0x2AFFFFFF),
                  shape = RoundedCornerShape(12.dp),
                )
            ) {
              FotoCapituloTrickplay(
                fileId = fileId,
                tiempo = cap.start,
                trickplay = trickplay,
                modifier = Modifier.fillMaxSize(),
              )

              if (esActivo) {
                Box(
                  modifier = Modifier
                    .padding(6.dp)
                    .align(Alignment.TopStart)
                    .clip(RoundedCornerShape(6.dp))
                    .background(Realce)
                    .padding(horizontal = 6.dp, vertical = 2.dp)
                ) {
                  Text(
                    "EN REPRODUCCIÓN",
                    color = SobreRealce,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.Bold,
                  )
                }
              }

              // Duración del capítulo
              if (durCap > 0.0) {
                Box(
                  modifier = Modifier
                    .padding(6.dp)
                    .align(Alignment.BottomStart)
                    .clip(RoundedCornerShape(4.dp))
                    .background(Color(0xCC000000))
                    .padding(horizontal = 4.dp, vertical = 2.dp)
                ) {
                  Text(
                    tiempo(durCap),
                    color = TextoSuave,
                    fontSize = 10.sp,
                    fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace,
                  )
                }
              }

              // Tiempo de inicio
              Box(
                modifier = Modifier
                  .padding(6.dp)
                  .align(Alignment.BottomEnd)
                  .clip(RoundedCornerShape(4.dp))
                  .background(Color(0xDD000000))
                  .padding(horizontal = 5.dp, vertical = 2.dp)
              ) {
                Text(
                  tiempo(cap.start),
                  color = Color.White,
                  fontSize = 11.sp,
                  fontWeight = FontWeight.SemiBold,
                  fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace,
                )
              }

              // Barra de progreso interior del capítulo activo
              if (esActivo) {
                Box(
                  modifier = Modifier
                    .fillMaxWidth()
                    .height(3.dp)
                    .align(Alignment.BottomCenter)
                    .background(Color(0x44FFFFFF))
                ) {
                  Box(
                    modifier = Modifier
                      .fillMaxWidth(pct.toFloat())
                      .height(3.dp)
                      .background(Realce)
                  )
                }
              }
            }

            Spacer(Modifier.height(6.dp))

            // Rótulo y minutaje
            Text(
              cap.title.ifEmpty { "Capítulo ${idx + 1}" },
              color = if (esActivo) Realce else Color.White,
              fontSize = 13.sp,
              fontWeight = FontWeight.Medium,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis,
            )
            Text(
              "${tiempo(cap.start)} – ${tiempo(finCapitulo)}",
              color = TextoTenue,
              fontSize = 11.sp,
              fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace,
            )
          }
        }
      }
    }
  }
}

/**
 * Capítulos y opciones, arriba a la derecha en la tele. Solo dibuja: quién manda es `teclaTele`. El que tiene el mando va
 * en blanco y con su nombre. Aparte de `Reproduciendo` por el tamaño de esa función (ver `TarjetaSiguienteEpisodio`).
 */
@Composable
private fun IconosDeArribaTele(conCapitulos: Boolean, enfocado: Int?) {
  val iconos = buildList {
    if (conCapitulos) add(Icons.AutoMirrored.Filled.List to "Capítulos")
    add(Icons.Default.Settings to "Audio, subtítulos y opciones")
  }
  Row(Modifier.padding(end = 24.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    iconos.forEachIndexed { i, (dibujo, nombre) ->
      val foco = i == enfocado
      val tinta = if (foco) Color(0xFF111114) else Color.White
      Row(
        Modifier
          .height(44.dp)
          .clip(RoundedCornerShape(100.dp))
          .background(if (foco) Color.White else Color(0x33FFFFFF))
          .padding(horizontal = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Icon(dibujo, contentDescription = nombre, tint = tinta, modifier = Modifier.size(22.dp))
        if (foco) {
          Spacer(Modifier.width(8.dp))
          Text(nombre, color = tinta, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
        }
      }
    }
  }
}

/**
 * La rueda de carga en la tele: doce puntos y once pasos por segundo. La de Material pinta a 60, y en un Fire TV eso eran 50 ms
 * por fotograma justo mientras el aparato tiene que abrir el vídeo (25/12/2026).
 */
@Composable
private fun RuedaLigera(modifier: Modifier) {
  var paso by remember { androidx.compose.runtime.mutableIntStateOf(0) }
  LaunchedEffect(Unit) { while (true) { delay(90); paso = (paso + 1) % 12 } }
  Canvas(modifier) {
    val r = size.minDimension / 2
    for (i in 0 until 12) {
      val a = Math.toRadians(i * 30.0)
      val atras = (paso - i + 12) % 12
      drawCircle(Realce.copy(alpha = 1f - atras * 0.075f), r * 0.11f, Offset(center.x + (r * 0.85f * Math.cos(a)).toFloat(), center.y + (r * 0.85f * Math.sin(a)).toFloat()))
    }
  }
}

/** En la tele, mientras se elige a dónde saltar: el fotograma y la hora, encima de la barra y a su altura. */
@Composable
private fun PreviaDeSalto(fileId: Int, trickplay: TrickplayManifest?, segundos: Double, duracion: Double) {
  if (duracion <= 0) return
  val fraccion = (segundos / duracion).coerceIn(0.0, 1.0).toFloat()
  Box(
    Modifier.fillMaxSize().padding(start = 80.dp, end = 80.dp, bottom = 84.dp),
    contentAlignment = androidx.compose.ui.BiasAlignment(fraccion * 2 - 1, 1f),
  ) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
      if (!trickplay?.times.isNullOrEmpty()) {
        FotoCapituloTrickplay(
          fileId, segundos, trickplay,
          Modifier.width(240.dp).aspectRatio(16f / 9f).clip(RoundedCornerShape(10.dp)).border(2.dp, Color.White, RoundedCornerShape(10.dp)),
        )
        Spacer(Modifier.height(6.dp))
      }
      Text(
        tiempo(segundos), color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold,
        modifier = Modifier.background(Color(0xCC000000), RoundedCornerShape(8.dp)).padding(horizontal = 10.dp, vertical = 4.dp),
      )
    }
  }
}

/** Al acabar una película con otra detrás en la saga. Aparte de `Reproduciendo`, como la tarjeta de episodios. */
@Composable
private fun FinDeSaga(otra: Ficha, esTele: Boolean, alVer: () -> Unit, alVolver: () -> Unit) {
  Box(Modifier.fillMaxSize().background(Color(0xDD000000)), contentAlignment = Alignment.Center) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
      Text("Siguiente de la saga", color = TextoSuave, fontSize = 13.sp)
      Spacer(Modifier.height(6.dp))
      Text(otra.title + (otra.year?.let { " ($it)" } ?: ""), color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
      Spacer(Modifier.height(18.dp))
      val focoYa = remember { FocusRequester() }
      LaunchedEffect(Unit) { if (esTele) runCatching { focoYa.requestFocus() } }
      Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
          "Ver ahora", color = Color.Black, fontSize = 15.sp, fontWeight = FontWeight.SemiBold,
          modifier = Modifier.focusRequester(focoYa).resaltarFoco(RoundedCornerShape(10.dp)).clip(RoundedCornerShape(10.dp))
            .background(Realce).clickable { alVer() }.padding(horizontal = 20.dp, vertical = 12.dp),
        )
        Text(
          "Volver", color = Color.White, fontSize = 15.sp,
          modifier = Modifier.resaltarFoco(RoundedCornerShape(10.dp)).clip(RoundedCornerShape(10.dp))
            .background(Color(0x33FFFFFF)).clickable { alVolver() }.padding(horizontal = 20.dp, vertical = 12.dp),
        )
      }
    }
  }
}

/*
 * La tarjeta «Siguiente episodio» de los créditos, aparte de `Reproduciendo`. Dentro, la función pasaba de cierto tamaño
 * y D8 (modo publicación, AGP 8.7.3) generaba `move-object v75, v14` con v14 = la constante 12: Android rechazaba la
 * clase entera (VerifyError) y la 3.71 se cerraba al abrir CUALQUIER ficha. La de depuración no lo hace (guarda las
 * variables y reparte los registros de otra forma): por eso no salió en el emulador. Medido el 19/10/2026 con dexdump.
 */
@Composable
private fun TarjetaSiguienteEpisodio(
  ep: Episodio,
  enfocado: Boolean,
  modifier: Modifier,
  alVerAhora: () -> Unit,
  alVerCreditos: () -> Unit,
) {
  Row(
    verticalAlignment = Alignment.CenterVertically,
    modifier = modifier
      .padding(end = 24.dp, bottom = 96.dp)
      .clip(RoundedCornerShape(18.dp))
      .background(Color(0xF012141D))
      .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(18.dp))
      .then(if (enfocado) Modifier.border(3.dp, Realce, RoundedCornerShape(18.dp)) else Modifier)
      .padding(12.dp)
  ) {
    if (ep.tieneFoto == 1) {
      Box(
        modifier = Modifier
          .size(width = 114.dp, height = 64.dp)
          .clip(RoundedCornerShape(10.dp))
          .background(Color.Black)
      ) {
        Imagen(Api.fotoDeEpisodio(ep.id, 320), ep.title, Modifier.fillMaxSize())
      }
      Spacer(Modifier.width(12.dp))
    }
    Column(modifier = Modifier.widthIn(max = 240.dp)) {
      Text(
        "SIGUIENTE EPISODIO",
        color = Realce,
        fontSize = 10.sp,
        fontWeight = FontWeight.Bold,
        letterSpacing = 1.sp
      )
      Text(
        ep.title ?: "Episodio ${ep.episode}",
        color = Color.White,
        fontSize = 14.sp,
        fontWeight = FontWeight.Bold,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis
      )
      Text(
        "Temporada ${ep.season} · Episodio ${ep.episode}",
        color = TextoSuave,
        fontSize = 11.sp
      )
      Spacer(Modifier.height(8.dp))
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(
          contentAlignment = Alignment.Center,
          modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(Realce)
            .clickable {
              alVerAhora()
            }
            .padding(horizontal = 12.dp, vertical = 6.dp)
        ) {
          Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = SobreRealce, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(4.dp))
            Text("Ver ahora", color = SobreRealce, fontSize = 12.sp, fontWeight = FontWeight.Bold)
          }
        }
        Box(
          contentAlignment = Alignment.Center,
          modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(Color(0x22FFFFFF))
            .clickable {
              alVerCreditos()
            }
            .padding(horizontal = 10.dp, vertical = 6.dp)
        ) {
          Text("Créditos", color = Color.White, fontSize = 11.sp)
        }
      }
    }
  }
}
