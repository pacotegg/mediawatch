package casa.tvwatch.datos

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VistoTest {
  private val ficha = Ficha(
    id = 1, title = "x", kind = "movie",
    progress = listOf(Progreso(null, 1523.0, 6008.0, 0), Progreso(7, 40.0, 100.0, 0), Progreso(8, 0.0, 100.0, 1)),
  )

  @Test fun `marcar vista y quitarla deja la pelicula como si no se hubiera empezado`() {
    val f = ficha.conVisto(null, true).conVisto(null, false)
    assertTrue(f.progress.none { it.episodioId == null })
    assertEquals(2, f.progress.size)
  }

  @Test fun `un episodio cambia sin tocar los demas`() {
    assertEquals(1, ficha.conVisto(7, true).progress.single { it.episodioId == 7 }.watched)
    val f = ficha.conVisto(8, false)
    assertTrue(f.progress.none { it.episodioId == 8 })
    assertEquals(1523.0, f.progress.single { it.episodioId == null }.position, 0.0)
  }
}
