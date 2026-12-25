package casa.tvwatch.datos

import org.junit.Assert.assertEquals
import org.junit.Test

class PantallaTest {
  @Test
  fun `cuentan las lineas de un 16 por 9 a todo lo ancho, en vertical o apaisado`() {
    assertEquals(1440, Capacidades.lineasDePantalla(1600, 2560))
    assertEquals(1350, Capacidades.lineasDePantalla(1080, 2400))
    assertEquals(1080, Capacidades.lineasDePantalla(1920, 1200))
    assertEquals(2160, Capacidades.lineasDePantalla(3840, 2160))
  }
}
