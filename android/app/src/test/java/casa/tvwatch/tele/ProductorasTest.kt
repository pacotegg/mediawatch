package casa.tvwatch.tele

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Los logos de estudio se ajustan al hueco de debajo del estuche: antes lo agrandaban y separaban los botones de la sinopsis. */
class ProductorasTest {
  private fun alto(filas: List<List<LogoPuesto>>) = filas.sumOf { f -> f.maxOf { it.alto } } + ENTRE_FILAS_DE_LOGOS * (filas.size - 1)
  private fun ancho(fila: List<LogoPuesto>) = fila.sumOf { it.ancho } + ENTRE_LOGOS * (fila.size - 1)

  @Test fun `nunca se salen del hueco`() {
    for (n in 1..9) for (aspecto in listOf(0.7, 1.0, 2.5, 6.0)) for (hueco in listOf(20.0, 42.0, 60.0, 120.0)) {
      val filas = repartirLogos(List(n) { aspecto }, 236.0, hueco)
      if (filas.isEmpty()) continue
      assertTrue("$n de $aspecto en $hueco: ${alto(filas)}", alto(filas) <= hueco)
      assertTrue(filas.all { ancho(it) <= 236.0 })
    }
  }

  @Test fun `con sitio salen todos y a su tamaño`() {
    val filas = repartirLogos(listOf(2.5, 1.0), 236.0, 60.0)
    assertEquals(listOf(0, 1), filas.flatten().map { it.i })
    assertEquals(1, filas.size)
    assertTrue(filas[0][1].alto >= 40.0)
  }

  @Test fun `siete logos llenan el hueco que hay hasta los botones`() {
    val filas = repartirLogos(listOf(3.0, 3.6, 3.6, 1.35, 1.5, 1.5, 7.0), 236.0, 118.0)
    assertEquals(7, filas.flatten().size)
    assertTrue("${alto(filas)}", alto(filas) > 118.0 * 0.75)
  }

  @Test fun `si hay poco sitio salen menos, no diminutos`() {
    val filas = repartirLogos(List(7) { 1.5 }, 236.0, 40.0)
    assertTrue(filas.flatten().size < 7)
    assertTrue(filas.flatten().all { it.alto >= 28.0 })
  }

  @Test fun `si no caben, se queda la principal`() {
    assertEquals(0, repartirLogos(List(9) { 1.0 }, 236.0, 34.0).flatten().first().i)
  }
}
