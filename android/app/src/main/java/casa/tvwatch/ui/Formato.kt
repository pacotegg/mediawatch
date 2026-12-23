package casa.tvwatch.ui

import android.app.ActivityManager
import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Qué aparato hay delante, en un solo sitio.
 *
 * Se decide por el hueco que hay y no por «es una tablet»: un plegable abierto, una ventana partida o un móvil de lado son
 * casos distintos del mismo aparato y cambian con la app abierta.
 */
class Formato(val ancho: Int, val alto: Int, val modesto: Boolean, private val densidad: Float) {
  /** Móvil de lado: casi no hay alto, así que la navegación va en una columna y las cabeceras se encogen. */
  val bajo = alto < 480

  /** Sobra ancho: el menú se queda puesto. */
  val menuFijo = !bajo && ancho >= 1000

  /** Ficha a dos columnas: botones y sinopsis a un lado, estuche y estudios al otro. */
  val dosColumnas = (if (menuFijo) ancho - ANCHO_MENU else ancho) >= 700

  /** Lo que ocupa la navegación fija, para que las pantallas le dejen sitio. */
  val margenIzquierdo: Dp = if (menuFijo) ANCHO_MENU.dp else if (bajo) ANCHO_COLUMNA.dp else 0.dp
  val margenInferior: Dp = if (menuFijo || bajo) 0.dp else ALTO_BARRA.dp

  // Las dos cabeceras llegan hasta el borde de arriba: su alto incluye la barra de título.
  val altoDestacado: Dp = if (bajo) 300.dp else (alto * 0.58f).coerceIn(380f, 520f).dp
  val altoCabecera: Dp = if (bajo) 200.dp else (alto * 0.5f).coerceIn(340f, 430f).dp

  /** Carteles de las filas y de las rejillas. */
  val cartel = if (ancho >= 700 && !bajo) 148 else 128
  val rejilla: Dp = if (ancho >= 700 && !bajo) 132.dp else 100.dp

  /** Ancho en píxeles que se pide al servidor (que da 1.920 como mucho). */
  val fanart = if (modesto) 960 else if (ancho * densidad > 1700) 1920 else 1280
  val poster = if (modesto) 240 else 360

  companion object {
    const val ANCHO_MENU = 280
    const val ANCHO_COLUMNA = 76
    const val ALTO_BARRA = 62
  }
}

@Volatile private var esModesto: Boolean? = null

/**
 * ¿Va justo de memoria? Con 3 GB o menos (o si Android lo declara de gama baja) se quitan los adornos en movimiento y se piden
 * imágenes más pequeñas. Es la tablet de casa la que se cerraba por memoria, no un móvil teórico.
 */
fun aparatoModesto(ctx: Context): Boolean = esModesto ?: run {
  val gestor = ctx.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
  val m = ActivityManager.MemoryInfo().also { gestor.getMemoryInfo(it) }
  (gestor.isLowRamDevice || m.totalMem < 3_300_000_000L).also { esModesto = it }
}

@Composable
fun formato(): Formato {
  val c = LocalConfiguration.current
  val ctx = LocalContext.current
  return remember(c.screenWidthDp, c.screenHeightDp, c.densityDpi) {
    Formato(c.screenWidthDp, c.screenHeightDp, aparatoModesto(ctx), c.densityDpi / 160f)
  }
}
