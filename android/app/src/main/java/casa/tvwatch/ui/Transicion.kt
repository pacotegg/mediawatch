package casa.tvwatch.ui

import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.core.graphics.drawable.toBitmap
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.datos.Api
import coil.imageLoader
import coil.request.CachePolicy
import coil.request.ImageRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Lo que hace falta para que un cartel se convierta en la cabecera de su ficha. Nulo en aparatos justos: allí solo hay fundido. */
@OptIn(ExperimentalSharedTransitionApi::class)
class Compartido(val transicion: SharedTransitionScope, val pantalla: AnimatedVisibilityScope)

/** El lienzo por el que viaja el cartel de una pantalla a otra. */
@OptIn(ExperimentalSharedTransitionApi::class)
val LocalLienzo = compositionLocalOf<SharedTransitionScope?> { null }

/** Para que un visor a pantalla completa quite la barra de arriba (volver y Cast), que se pinta encima de la pantalla. */
val LocalSinBarra = compositionLocalOf<androidx.compose.runtime.MutableState<Boolean>?> { null }

val LocalCompartido = compositionLocalOf<Compartido?> { null }

/** De qué cartel salió cada ficha. Por cartel y no por título: el mismo puede estar en dos filas a la vez. */
object CartelesPulsados {
  private val de = mutableStateMapOf<Int, String>()
  operator fun get(id: Int) = de[id]
  operator fun set(id: Int, cartel: String) { de[id] = cartel }
}

@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun Modifier.compartido(clave: String?): Modifier {
  val c = LocalCompartido.current
  if (c == null || clave == null) return this
  return with(c.transicion) {
    this@compartido.sharedBounds(
      rememberSharedContentState(clave),
      c.pantalla,
      enter = fadeIn(tween(220)),
      exit = fadeOut(tween(220)),
      boundsTransform = { _, _ -> Movimiento.aparecer(320) },
      resizeMode = SharedTransitionScope.ResizeMode.RemeasureToBounds,
      clipInOverlayDuringTransition = OverlayClip(RoundedCornerShape(Esquinas.tarjeta)),
    )
  }
}

/** Mientras el cartel crece no se monta la ficha entera: es lo más pesado de la app y se notaría justo en ese momento. */
@Composable
fun abriendose(id: Int): Boolean {
  val c = LocalCompartido.current
  var abierta by rememberSaveable(id) { mutableStateOf(false) }
  if (c == null || abierta || CartelesPulsados[id] == null) return false
  val llego = c.pantalla.transition.currentState == EnterExitState.Visible
  LaunchedEffect(llego) { if (llego) abierta = true }
  return !llego
}

/** El color de fondo de cada ficha, sacado de su cartel. */
object Tintes {
  private val de = mutableStateMapOf<Int, Color>()
  operator fun get(id: Int): Color = de[id] ?: Fondo
  fun falta(id: Int) = id !in de
  fun poner(id: Int, c: Color) { de[id] = c }
}

@Composable
fun tinteDeFicha(id: Int): Color {
  val ctx = LocalContext.current
  val f = formato()
  LaunchedEffect(id) {
    if (!Tintes.falta(id)) return@LaunchedEffect
    // El mismo cartel que ya se ha visto en la lista, leído del disco y a 24 píxeles: no se baja nada.
    val r = ImageRequest.Builder(ctx)
      .data(Api.imagen(id, "poster", f.poster))
      .diskCacheKey(claveDeImagen(Api.imagen(id, "poster", f.poster)))
      .memoryCachePolicy(CachePolicy.DISABLED)
      .apply { Ajustes.token?.let { addHeader("Authorization", "Bearer $it") } }
      .size(24)
      .allowHardware(false)
      .build()
    val b = ctx.imageLoader.execute(r).drawable?.toBitmap() ?: return@LaunchedEffect
    val puntos = withContext(Dispatchers.Default) {
      IntArray(b.width * b.height).also { b.getPixels(it, 0, b.width, 0, 0, b.width, b.height) }
    }
    Tintes.poner(id, Color(tintar(puntos)))
  }
  if (f.modesto) return Tintes[id]
  val c by animateColorAsState(Tintes[id], tween(400), label = "tinte")
  return c
}

/**
 * Un fondo muy oscuro con el color dominante de la imagen. Los puntos con color pesan más que los grises, y el resultado
 * tiene un tope de luz para que el texto más tenue se siga leyendo igual sobre cualquier cartel.
 */
fun tintar(puntos: IntArray): Int {
  var r = 0.0; var g = 0.0; var b = 0.0; var peso = 0.0
  for (p in puntos) {
    val pr = p shr 16 and 255; val pg = p shr 8 and 255; val pb = p and 255
    val color = (maxOf(pr, pg, pb) - minOf(pr, pg, pb)).toDouble()
    r += pr * color; g += pg * color; b += pb * color; peso += color
  }
  val alto = maxOf(r, g, b)
  // Un cartel en blanco y negro se queda con el fondo de siempre.
  if (puntos.isEmpty() || peso / puntos.size < 12 || alto == 0.0) return 0xFF09090C.toInt()
  // Al 55 % de su saturación: puro, un cartel rojo dejaba la pantalla entera granate.
  val c = doubleArrayOf(r, g, b).map { 1 - (1 - it / alto) * 0.55 }
  val luz = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  val escala = minOf(30.0, 20.0 / luz)
  val (tr, tg, tb) = c.map { (it * escala).toInt().coerceIn(0, 255) }
  return (0xFF shl 24) or (tr shl 16) or (tg shl 8) or tb
}
