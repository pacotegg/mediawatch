package casa.tvwatch.datos

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.pow

/**
 * Los modos de escucha, hechos en el aparato sobre el sonido ya descodificado.
 *
 * El menú los ofrecía desde hace versiones pero la elección no llegaba a ningún sitio: ni se mandaba al servidor ni se
 * aplicaba aquí (visto el 23/12/2026). En el aparato valen también para las descargas, cambian al instante y no obligan al
 * servidor a convertir nada.
 */
class Escucha(private val canales: Int, frecuencia: Int) {
  private var nivel = 0f
  private val subida = 1f - exp(-1f / (0.010f * frecuencia))
  private val bajada = 1f - exp(-1f / (0.300f * frecuencia))

  /** Un instante de sonido, un valor de -1 a 1 por canal. Se cambia en el sitio. */
  fun procesar(m: FloatArray, modo: String) {
    when (modo) {
      "night" -> {
        var pico = 0f
        for (i in 0 until canales) pico = maxOf(pico, abs(m[i]))
        nivel += (pico - nivel) * (if (pico > nivel) subida else bajada)
        // Por encima del umbral, 4 a 1; y todo sube 7 dB, que es lo que rescata los diálogos.
        val freno = if (nivel > UMBRAL) (nivel / UMBRAL).pow(-0.75f) else 1f
        for (i in 0 until canales) m[i] = topar(m[i] * freno * 2.2f)
      }
      "dialogue" -> when {
        // El tercer canal es el central en 3.0, 5.0, 5.1 y 7.1: ahí van las voces.
        canales == 3 || canales >= 5 -> for (i in 0 until canales) m[i] = topar(m[i] * if (i == 2) 1.8f else 0.7f)
        // En estéreo las voces son lo que hay igual en los dos lados.
        canales == 2 -> {
          val centro = (m[0] + m[1]) / 2 * 1.4f
          val lados = (m[0] - m[1]) / 2 * 0.6f
          m[0] = topar(centro + lados)
          m[1] = topar(centro - lados)
        }
      }
    }
  }

  private companion object {
    const val UMBRAL = 0.05f // -26 dB

    /** Se redondea a partir de 0,8 en vez de cortar: un corte seco se oye como un chasquido. */
    fun topar(x: Float): Float {
      val a = abs(x)
      if (a <= 0.8f) return x
      val y = 0.8f + 0.2f * (1f - exp(-(a - 0.8f) / 0.2f))
      return if (x < 0) -y else y
    }
  }
}
