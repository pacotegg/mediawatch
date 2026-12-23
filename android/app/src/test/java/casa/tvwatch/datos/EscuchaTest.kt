package casa.tvwatch.datos

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EscuchaTest {
  /** El pico de un tono de 440 Hz tras medio segundo pasando por el modo. */
  private fun pico(amplitud: Float, modo: String, canales: Int = 2, canal: Int = 0): Float {
    val e = Escucha(canales, 48_000)
    var p = 0f
    for (n in 0 until 48_000) {
      val m = FloatArray(canales) { (amplitud * sin(2 * PI * 440 * n / 48_000)).toFloat() }
      e.procesar(m, modo)
      if (n > 24_000) p = maxOf(p, abs(m[canal]))
    }
    return p
  }

  @Test fun normalNoTocaNada() {
    val m = floatArrayOf(0.3f, -0.9f)
    Escucha(2, 48_000).procesar(m, "normal")
    assertArrayEquals(floatArrayOf(0.3f, -0.9f), m, 0f)
  }

  @Test fun deNocheLoFuerteBajaYLoFlojoSube() {
    assertTrue(pico(0.95f, "night") < 0.4f)
    assertEquals(0.01f * 2.2f, pico(0.01f, "night"), 0.002f)
  }

  @Test fun lasVocesSubenYLoDemasBaja() {
    assertTrue(pico(0.2f, "dialogue", canales = 6, canal = 2) > 0.3f)
    assertTrue(pico(0.2f, "dialogue", canales = 6, canal = 0) < 0.15f)
  }

  @Test fun nuncaSePasaDelTope() {
    for (modo in listOf("night", "dialogue")) for (c in listOf(1, 2, 6, 8)) assertTrue(pico(1f, modo, c, minOf(2, c - 1)) <= 1f)
  }
}
