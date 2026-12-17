package casa.mwscraper

import org.junit.Assert.assertEquals
import org.junit.Test

class NovedadesTest {
  @Test fun `cada titulo se avisa una vez y el mismo nombre en otra carpeta es otro`() {
    val ahora = listOf("Videos" to "Dune (2021)", "Videos" to "Heat (1995)", "Otra" to "Dune (2021)")
    assertEquals(listOf("Videos" to "Heat (1995)", "Otra" to "Dune (2021)"), Novedades.sinVer(ahora, listOf("Videos|Dune (2021)")))
    assertEquals(emptyList<Pair<String, String>>(), Novedades.sinVer(ahora, ahora.map { it.first + "|" + it.second }))
  }
}
