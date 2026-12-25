package casa.tvwatch.tele

import org.junit.Assert.assertEquals
import org.junit.Test

class FluidezTest {
  private fun pantalla(vararg cuantos: Pair<Int, Int>) = IntArray(500).also { for ((ms, n) in cuantos) it[ms] = n }

  @Test fun `una linea con cada pantalla por separado`() = assertEquals(
    "portada 100 fotogramas: p50=16 ms p90=16 ms p99=50 ms, de más de 33 ms 10 % | ficha 200 fotogramas: p50=20 ms p90=20 ms p99=20 ms, de más de 33 ms 0 %",
    Fluidez.resumen(linkedMapOf("portada" to pantalla(16 to 90, 50 to 10), "ficha" to pantalla(20 to 200))),
  )

  @Test fun `con pocos fotogramas no se saca cifra`() = assertEquals("", Fluidez.resumen(mapOf("buscar" to pantalla(16 to 59))))
}
