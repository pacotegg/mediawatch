package casa.tvwatch.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TransicionTest {
  private fun canales(c: Int) = listOf(c shr 16 and 255, c shr 8 and 255, c and 255)
  private fun lleno(vararg c: Long) = IntArray(400) { c[it % c.size].toInt() }

  @Test fun elGrisSeQuedaComoSiempre() = assertEquals(0xFF09090C.toInt(), tintar(lleno(0xFF808080, 0xFF202020)))

  @Test fun mandaElColorAunqueSeaPoco() {
    val (r, g, b) = canales(tintar(lleno(0xFF101010, 0xFF101010, 0xFFC02020)))
    assertTrue("$r $g $b", r > g && r > b)
  }

  @Test fun ningunCartelAclaraElFondo() {
    for (c in listOf(0xFFFFFF00, 0xFF00FF00, 0xFFFF0000, 0xFF0000FF, 0xFFFFC0A0)) {
      val (r, g, b) = canales(tintar(lleno(c)))
      assertTrue("$r $g $b", 0.2126 * r + 0.7152 * g + 0.0722 * b <= 20.5 && maxOf(r, g, b) <= 30)
    }
  }
}
