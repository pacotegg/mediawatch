package casa.tvwatch.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.datos.Calidad
import casa.tvwatch.datos.InfoReproduccion
import casa.tvwatch.datos.Registro
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Lo que va entrando por la red. No vale `bufferedPosition`: un vídeo convertido llega en bloques de 5 s con el sonido al
 * final, y hasta tener el bloque entero dice que no hay nada cargado (medido el 24/12/2026 a 2 Mb/s).
 */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
object BytesRecibidos : TransferListener {
  private val cuenta = java.util.concurrent.atomic.AtomicLong()
  val total: Long get() = cuenta.get()
  override fun onTransferInitializing(s: DataSource, d: DataSpec, red: Boolean) = Unit
  override fun onTransferStart(s: DataSource, d: DataSpec, red: Boolean) = Unit
  override fun onBytesTransferred(s: DataSource, d: DataSpec, red: Boolean, bytes: Int) { cuenta.addAndGet(bytes.toLong()) }
  override fun onTransferEnd(s: DataSource, d: DataSpec, red: Boolean) = Unit
}

/** Lo que se enseña encima del vídeo si se pide en el menú, y los cortes contados de esta reproducción. */
object DatosEnPantalla {
  var visibles by mutableStateOf(false)
  var cortes by mutableIntStateOf(0)
  var aviso by mutableStateOf("")
}

/** La calidad siguiente que de verdad aligera este fichero, o null si no hay: pedir 8 Mb/s de uno de 7 no cambia nada. */
internal fun calidadMasLigera(actual: Calidad, bitrate: Long): Calidad? =
  // De las de siempre: las intermedias son para elegirlas a mano, y bajar a pasitos serían más cortes.
  listOf(Calidad.ALTA, Calidad.MEDIA, Calidad.BAJA, Calidad.MINIMA).filter { it.ordinal > actual.ordinal }.firstOrNull { bitrate <= 0 || it.kbps * 1000L < bitrate * 0.85 }

/**
 * Se queda sin vídeo a media película. Se sirve siempre la calidad elegida (de fábrica, la original); solo si hay cortes de
 * verdad —dos en tres minutos, o uno de más de ocho segundos— se avisa, o se baja sola si así se ha pedido en Ajustes.
 * Al abrir o tras un salto se dan quince segundos.
 */
@Composable
internal fun VigilarLinea(
  reproductor: Player,
  fileId: Int,
  calidad: Calidad,
  info: InfoReproduccion?,
  alBajar: (Calidad) -> Unit,
) {
  val ambito = rememberCoroutineScope()
  val calidadViva by rememberUpdatedState(calidad)
  val infoViva by rememberUpdatedState(info)
  fun avisar(texto: String) { ambito.launch { DatosEnPantalla.aviso = texto; delay(9_000); if (DatosEnPantalla.aviso == texto) DatosEnPantalla.aviso = "" } }
  val bajar by rememberUpdatedState(alBajar)
  DisposableEffect(reproductor, fileId) {
    DatosEnPantalla.cortes = 0
    DatosEnPantalla.aviso = ""
    var listoDesde = 0L
    /** Para el informe: desde cuándo se espera la imagen (al abrir o saltar) y desde cuándo está parado. */
    var abriendo = System.currentTimeMillis()
    var parado = 0L
    var avisado = false
    var espera: Job? = null
    val recientes = ArrayDeque<Long>()
    fun actuar() {
      recientes.clear()
      val modo = Ajustes.lineaJusta
      if (modo == "nada" || (modo == "avisar" && avisado)) return
      val menor = calidadMasLigera(calidadViva, infoViva?.bitrate ?: 0) ?: return
      avisado = true
      if (modo == "bajar") {
        avisar("La conexión no llega: sigo en ${menor.etiqueta}")
        bajar(menor)
      } else {
        avisar("La conexión se queda corta. Si se repite, con ▼ puedes bajar la calidad a ${menor.etiqueta}")
      }
    }
    val oyente = object : Player.Listener {
      override fun onPositionDiscontinuity(a: Player.PositionInfo, b: Player.PositionInfo, motivo: Int) { listoDesde = 0; parado = 0; abriendo = System.currentTimeMillis(); espera?.cancel() }
      override fun onMediaItemTransition(m: androidx.media3.common.MediaItem?, motivo: Int) { listoDesde = 0; espera?.cancel() }
      override fun onPlaybackStateChanged(estado: Int) {
        val ahora = System.currentTimeMillis()
        if (estado != Player.STATE_BUFFERING) {
          espera?.cancel()
          if (estado == Player.STATE_READY && listoDesde == 0L) {
            listoDesde = ahora
            Registro.i("reproductor", "con imagen en ${ahora - abriendo} ms")
          } else if (estado == Player.STATE_READY && parado > 0) {
            Registro.w("reproductor", "parón de ${ahora - parado} ms en el segundo ${reproductor.currentPosition / 1000}")
          }
          parado = 0
          return
        }
        if (listoDesde == 0L) {
          // Abriendo o tras un salto: se da por corta si a los quince segundos llega vídeo pero no basta para empezar.
          espera?.cancel()
          val antes = BytesRecibidos.total
          espera = ambito.launch { delay(15_000); if (BytesRecibidos.total > antes) actuar() }
          return
        }
        if (!reproductor.playWhenReady) return
        DatosEnPantalla.cortes++
        parado = ahora
        recientes.addLast(ahora)
        while (recientes.isNotEmpty() && ahora - recientes.first() > 180_000) recientes.removeFirst()
        if (recientes.size >= 2) actuar()
        else espera = ambito.launch { delay(8_000); actuar() }
      }
    }
    reproductor.addListener(oyente)
    onDispose { espera?.cancel(); reproductor.removeListener(oyente) }
  }
}

/** Lo que va encima del vídeo: los datos, si se han pedido, y el aviso de que la conexión no llega. */
@Composable
internal fun BoxScope.CapaDeLinea(reproductor: Player, info: InfoReproduccion?, calidad: Calidad) {
  if (DatosEnPantalla.visibles) {
    PanelDeDatos(reproductor, info, calidad, Modifier.align(Alignment.TopStart).padding(start = 32.dp, top = 72.dp))
  }
  if (DatosEnPantalla.aviso.isNotEmpty()) {
    Text(
      DatosEnPantalla.aviso, color = Color.White, fontSize = 15.sp,
      modifier = Modifier.align(Alignment.TopCenter).padding(top = 64.dp)
        .background(Color(0xCC000000), RoundedCornerShape(14.dp)).padding(horizontal = 22.dp, vertical = 12.dp),
    )
  }
}

/** Qué se está viendo de verdad: códec, tamaño, si va original o convertido, búfer, velocidad medida y cortes. */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
@Composable
internal fun PanelDeDatos(reproductor: Player, info: InfoReproduccion?, calidad: Calidad, modifier: Modifier = Modifier) {
  val contexto = LocalContext.current
  var lineas by remember { mutableStateOf(listOf<String>()) }
  LaunchedEffect(reproductor, info, calidad) {
    while (true) {
      val v = formatoElegido(reproductor, C.TRACK_TYPE_VIDEO)
      val a = formatoElegido(reproductor, C.TRACK_TYPE_AUDIO)
      val medida = DefaultBandwidthMeter.getSingletonInstance(contexto).bitrateEstimate
      val bufer = (reproductor.bufferedPosition - reproductor.currentPosition).coerceAtLeast(0) / 1000
      lineas = listOfNotNull(
        v?.let {
          val hdr = when (it.colorInfo?.colorTransfer) { C.COLOR_TRANSFER_ST2084 -> " · HDR10"; C.COLOR_TRANSFER_HLG -> " · HLG"; else -> "" }
          "Vídeo: ${corto(it.sampleMimeType)} · ${it.width}×${it.height}$hdr"
        },
        a?.let { "Audio: ${corto(it.sampleMimeType)} · ${it.channelCount} canales" },
        info?.let {
          if (it.plan.videoAction == "encode") "Convertido por el servidor: " + it.plan.reasons.filterNot { r -> r.startsWith("contenedor") }.joinToString("; ").ifEmpty { "este aparato no lo lee" }
          else "Vídeo original, sin convertir"
        },
        info?.takeIf { it.bitrate > 0 }?.let { "Fichero: " + megas(it.bitrate) + " · calidad pedida: " + calidad.etiqueta },
        "Velocidad medida: " + megas(medida),
        "Por delante: $bufer s · cortes: ${DatosEnPantalla.cortes}",
      )
      delay(1_000)
    }
  }
  Column(modifier.widthIn(max = 460.dp).background(Color(0xB3000000), RoundedCornerShape(10.dp)).padding(horizontal = 14.dp, vertical = 10.dp)) {
    lineas.forEach { Text(it, color = Color.White, fontSize = 12.sp, lineHeight = 17.sp) }
  }
}

private fun megas(bps: Long) = String.format(java.util.Locale("es", "ES"), "%.1f Mb/s", bps / 1_000_000.0)

private fun corto(mime: String?) = when (val m = mime?.substringAfter('/').orEmpty()) {
  "avc" -> "H.264"
  "av01" -> "AV1"
  "eac3", "eac3-joc" -> "Dolby Digital+"
  "ac3" -> "Dolby Digital"
  "true-hd" -> "TrueHD"
  "mp4a-latm" -> "AAC"
  else -> m.uppercase()
}

private fun formatoElegido(p: Player, tipo: Int): Format? {
  for (g in p.currentTracks.groups) {
    if (g.type != tipo) continue
    for (i in 0 until g.length) if (g.isTrackSelected(i)) return g.getTrackFormat(i)
  }
  return null
}
