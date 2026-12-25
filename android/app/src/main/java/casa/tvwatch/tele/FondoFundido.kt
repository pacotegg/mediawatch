package casa.tvwatch.tele

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import casa.tvwatch.ui.Fondo
import coil.size.Size
import coil.transform.Transformation

/**
 * El fotograma de fondo ya oscurecido.
 *
 * Las capas oscuras eran dos degradados a pantalla completa encima de la imagen, y se volvían a mezclar en cada
 * fotograma de cada animación. Aquí se mezclan una vez, al cargar la imagen, y a partir de ahí se pinta solo ella.
 * `alto`: la parte de arriba que se ve; por debajo el degradado ya es el color del fondo y no hace falta pintarla.
 */
class FondoFundido(
  private val nombre: String,
  val alto: Float,
  private val aLoAncho: Array<Pair<Float, Color>>,
  private val aLoAlto: Array<Pair<Float, Color>>,
) : Transformation {
  override val cacheKey = "fundido-$nombre"

  override suspend fun transform(input: Bitmap, size: Size): Bitmap {
    val w = input.width
    val h = (input.height * alto).toInt().coerceAtLeast(1)
    val salida = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val lienzo = Canvas(salida)
    lienzo.drawBitmap(input, 0f, 0f, null)
    fun capa(x: Float, y: Float, puntos: Array<Pair<Float, Color>>) = lienzo.drawRect(
      0f, 0f, w.toFloat(), h.toFloat(),
      Paint(Paint.DITHER_FLAG).apply {
        shader = LinearGradient(
          0f, 0f, x, y,
          IntArray(puntos.size) { puntos[it].second.toArgb() },
          FloatArray(puntos.size) { puntos[it].first },
          Shader.TileMode.CLAMP,
        )
      },
    )
    capa(w.toFloat(), 0f, aLoAncho)
    capa(0f, input.height.toFloat(), aLoAlto)
    return salida
  }

  companion object {
    // El negro transparente de Compose, con el color del fondo: un degradado de Android hacia Transparent pasa por gris.
    private val Nada = Fondo.copy(alpha = 0f)
    val Portada = FondoFundido(
      "portada", 0.62f,
      arrayOf(0f to Fondo, 0.45f to Color(0xCC09090C), 1f to Color(0x3309090C)),
      arrayOf(0f to Nada, 0.45f to Color(0x8809090C), 0.62f to Fondo),
    )
    val Ficha = FondoFundido(
      "ficha", 1f,
      arrayOf(0f to Fondo, 0.5f to Color(0xCC09090C), 1f to Color(0x2209090C)),
      arrayOf(0.4f to Nada, 1f to Fondo),
    )
  }
}
