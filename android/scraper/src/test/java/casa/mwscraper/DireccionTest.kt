package casa.mwscraper

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DireccionTest {
  @Test fun `la direccion se completa sola`() {
    assertEquals("http://192.168.1.10:8730", Conexion.normalizar(" 192.168.1.10 "))
    assertEquals("http://10.0.2.2:8731", Conexion.normalizar("10.0.2.2:8731/"))
    assertEquals("https://tv.ejemplo.org", Conexion.normalizar("tv.ejemplo.org"))
    assertEquals("https://tv.ejemplo.org", Conexion.normalizar("https://tv.ejemplo.org/scraper"))
    assertEquals("http://htpc:8730", Conexion.normalizar("htpc"))
    assertEquals("", Conexion.normalizar("no vale/&"))
  }

  @Test fun `las versiones se comparan como numeros`() {
    assertTrue(Actualizador.esMasNueva("1.10", "1.9"))
    assertFalse(Actualizador.esMasNueva("1.0", "1.0"))
    assertFalse(Actualizador.esMasNueva("", "1.0"))
  }
}
