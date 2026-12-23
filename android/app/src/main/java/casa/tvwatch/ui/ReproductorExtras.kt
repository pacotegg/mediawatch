package casa.tvwatch.ui

import android.app.Activity
import android.content.Context
import android.media.AudioManager
import android.view.WindowManager
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.media3.common.Player
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.tele.resaltarFoco
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.delay

/* ---------------------------------------------------------------- gestos */

/** Lo que se está ajustando con el dedo, para enseñarlo: brillo o volumen, de 0 a 1. */
class EstadoDeGestos(private val contexto: Context) {
  var rotulo by mutableStateOf<String?>(null)
  var nivel by mutableFloatStateOf(0f)
  /** Con el dedo quieto encima del vídeo va al doble; mientras, los otros gestos no actúan. */
  var rapido by mutableStateOf(false)

  private val sonido = contexto.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val tope = sonido.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
  private val ventana get() = (contexto as? Activity)?.window

  fun leer(volumen: Boolean): Float = if (volumen) {
    sonido.getStreamVolume(AudioManager.STREAM_MUSIC) / tope.toFloat()
  } else {
    ventana?.attributes?.screenBrightness?.takeIf { it >= 0 }
      ?: (android.provider.Settings.System.getInt(contexto.contentResolver, android.provider.Settings.System.SCREEN_BRIGHTNESS, 128) / 255f)
  }

  fun poner(volumen: Boolean, v: Float) {
    nivel = v
    rotulo = if (volumen) "Volumen" else "Brillo"
    if (volumen) {
      val paso = (v * tope).roundToInt()
      // Android puede negarse (No molestar); entonces no pasa nada.
      if (paso != sonido.getStreamVolume(AudioManager.STREAM_MUSIC)) runCatching { sonido.setStreamVolume(AudioManager.STREAM_MUSIC, paso, 0) }
    } else {
      ventana?.let { w -> w.attributes = w.attributes.apply { screenBrightness = v.coerceAtLeast(0.01f) } }
    }
  }

  /** El brillo es solo para el vídeo: al salir manda otra vez el del sistema. */
  fun soltarBrillo() {
    ventana?.let { w -> w.attributes = w.attributes.apply { screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE } }
  }
}

/**
 * Arriba y abajo con un dedo: brillo a la izquierda, volumen a la derecha. Pellizcar: rellenar la pantalla o volver al
 * tamaño original. Va DESPUÉS del detector de toques en la cadena, para poder quitarle el gesto en cuanto es un arrastre.
 */
fun Modifier.gestosDeVideo(estado: EstadoDeGestos, alPellizcar: (rellenar: Boolean) -> Unit): Modifier =
  pointerInput(estado) {
    val umbral = viewConfiguration.touchSlop * 1.5f
    // Junto a los bordes manda Android: de ahí salen la cortina de avisos y el gesto de ir al inicio.
    val borde = 40.dp.toPx()
    awaitEachGesture {
      val dedo = awaitFirstDown(requireUnconsumed = false)
      val fuera = dedo.position.y < borde || dedo.position.y > size.height - borde
      val volumen = dedo.position.x > size.width / 2f
      var dx = 0f
      var dy = 0f
      var zoom = 1f
      var modo = 0 // 1: arrastre; 2: pellizco
      var partida = 0f
      do {
        val ev = awaitPointerEvent()
        val dedos = ev.changes.count { it.pressed }
        if (dedos >= 2 && modo != 1) {
          modo = 2
          zoom *= ev.calculateZoom()
          ev.changes.forEach { it.consume() }
        } else if (modo != 2 && !fuera && !estado.rapido) {
          ev.changes.firstOrNull { it.id == dedo.id }?.let {
            dx += it.positionChange().x
            dy += it.positionChange().y
          }
          if (modo == 0 && abs(dy) > umbral && abs(dy) > abs(dx) * 2) {
            modo = 1
            dy = 0f
            partida = estado.leer(volumen)
          }
          if (modo == 1) {
            estado.poner(volumen, (partida - dy / (size.height * 0.7f)).coerceIn(0f, 1f))
            ev.changes.forEach { it.consume() }
          }
        }
      } while (ev.changes.any { it.pressed })
      if (modo == 2 && (zoom > 1.12f || zoom < 0.89f)) alPellizcar(zoom > 1f)
    }
  }

/** El nivel que se está poniendo, o que va al doble. */
@Composable
fun BoxScope.AvisoDeGesto(estado: EstadoDeGestos) {
  DisposableEffect(Unit) { onDispose { estado.soltarBrillo() } }
  if (estado.rapido) {
    Text(
      "2×  ▶▶",
      color = Color.White,
      fontSize = 15.sp,
      fontWeight = FontWeight.SemiBold,
      modifier = Modifier.align(Alignment.TopCenter).padding(top = 28.dp)
        .background(Color(0x99000000), RoundedCornerShape(100.dp)).padding(horizontal = 18.dp, vertical = 8.dp),
    )
  }
  val rotulo = estado.rotulo ?: return
  LaunchedEffect(estado.nivel, rotulo) {
    delay(900)
    estado.rotulo = null
  }
  Column(
    Modifier
      // En el lado contrario al dedo, que si no lo tapa la mano.
      .align(if (rotulo == "Volumen") Alignment.CenterStart else Alignment.CenterEnd)
      .padding(horizontal = 40.dp)
      .background(Color(0x99000000), RoundedCornerShape(18.dp))
      .padding(horizontal = 14.dp, vertical = 14.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
  ) {
    Box(
      Modifier.width(6.dp).height(120.dp).clip(RoundedCornerShape(3.dp)).background(Color(0x40FFFFFF)),
      contentAlignment = Alignment.BottomCenter,
    ) {
      Box(Modifier.fillMaxWidth().fillMaxHeight(estado.nivel).background(Realce))
    }
    Spacer(Modifier.height(10.dp))
    Text("${(estado.nivel * 100).roundToInt()} %", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
    Text(rotulo, color = TextoSuave, fontSize = 11.sp)
  }
}

/* ----------------------------------------------------------- temporizador */

/** Parar solo: a los minutos que se diga o al acabar lo que se está viendo. Uno para toda la app; se quita al salir del vídeo. */
object Temporizador {
  var minutos by mutableStateOf<Int?>(null)
    private set
  var fin by mutableLongStateOf(0L)
    private set
  val alAcabar get() = minutos == 0

  /** `null` lo quita; 0 es «al acabar». */
  fun poner(m: Int?) {
    minutos = m
    fin = if (m != null && m > 0) System.currentTimeMillis() + m * 60_000L else 0L
  }
}

/** Mientras hay vídeo: baja el volumen los últimos diez segundos, pausa y deja que la pantalla se apague. */
@Composable
fun VigilarTemporizador(reproductor: Player) {
  val ventana = (androidx.compose.ui.platform.LocalContext.current as? Activity)?.window
  DisposableEffect(Unit) { onDispose { Temporizador.poner(null) } }
  LaunchedEffect(Temporizador.fin) {
    val fin = Temporizador.fin
    if (fin == 0L) return@LaunchedEffect
    try {
      while (true) {
        val resta = fin - System.currentTimeMillis()
        if (resta <= 0) break
        if (resta < 10_000) reproductor.volume = resta / 10_000f
        delay(if (resta > 11_000) 1_000 else 200)
      }
      reproductor.pause()
      ventana?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      Temporizador.poner(null)
    } finally {
      reproductor.volume = 1f
    }
  }
}

/* ------------------------------------------------------- lo del menú */

/** Velocidad, temporizador y modo de escucha: lo que vale igual para lo de red y lo descargado. */
@Composable
fun OpcionesDeEscucha(reproductor: Player) {
  var velocidad by remember { mutableFloatStateOf(reproductor.playbackParameters.speed) }
  var modo by remember { mutableStateOf(Ajustes.modoAudio) }

  FilaDeOpciones("Velocidad", listOf(0.75f to "0,75×", 1f to "Normal", 1.25f to "1,25×", 1.5f to "1,5×", 2f to "2×"), velocidad) {
    velocidad = it
    reproductor.setPlaybackSpeed(it)
  }
  FilaDeOpciones(
    "Temporizador",
    listOf<Pair<Int?, String>>(null to "Apagado", 15 to "15 min", 30 to "30 min", 45 to "45 min", 60 to "1 hora", 0 to "Al acabar"),
    Temporizador.minutos,
  ) { Temporizador.poner(it) }
  FilaDeOpciones("Modo de escucha", listOf("normal" to "Normal", "night" to "Noche", "dialogue" to "Voces claras"), modo) {
    modo = it
    Ajustes.modoAudio = it
  }
  Text(
    when (modo) {
      "night" -> "Baja las explosiones y sube los diálogos."
      "dialogue" -> "Sube las voces por encima de la música y los efectos."
      else -> "El sonido tal como es."
    },
    color = TextoTenue,
    fontSize = 11.sp,
  )
}

@Composable
private fun <T> FilaDeOpciones(titulo: String, opciones: List<Pair<T, String>>, elegida: T, alElegir: (T) -> Unit) {
  Spacer(Modifier.height(14.dp))
  Text(titulo, color = Texto, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
  Spacer(Modifier.height(8.dp))
  Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    for ((clave, texto) in opciones) {
      val es = clave == elegida
      Text(
        texto,
        color = if (es) SobreRealce else Texto,
        fontSize = 13.sp,
        fontWeight = if (es) FontWeight.SemiBold else FontWeight.Normal,
        modifier = Modifier
          .resaltarFoco(RoundedCornerShape(100.dp))
          .clip(RoundedCornerShape(100.dp))
          .background(if (es) Realce else Color(0x18FFFFFF))
          .clickable { alElegir(clave) }
          .padding(horizontal = 14.dp, vertical = 9.dp),
      )
    }
  }
}
