package casa.tvwatch.datos

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PendientesTest {
  private fun visto(pos: Double, acabado: Boolean = false) = VistoSinConexion("a.mp4", pos, 1200.0, acabado)
  private fun ep(id: Int, t: Int, n: Int, fichero: Int?) = Episodio(id, t, n, ficheroId = fichero)
  private fun serie(vararg e: Episodio) = Ficha(id = 1, kind = "show", title = "x", episodes = e.toList())
  private fun titulo(id: Int) = Titulo(id, title = "t$id")
  private fun fila(k: String, vararg ids: Int) = FilaPortada(k, k, "poster", ids.map(::titulo))

  @Test fun loVistoEnLaTeleDespuesNoSePisa() {
    assertFalse(hayQueContarlo(Progreso(position = 900.0), visto(600.0)))
    assertFalse(hayQueContarlo(Progreso(watched = 1), visto(600.0, acabado = true)))
  }

  @Test fun loVistoEnElAvionSeCuenta() {
    assertTrue(hayQueContarlo(null, visto(600.0)))
    assertTrue(hayQueContarlo(Progreso(position = 100.0), visto(600.0)))
    assertTrue(hayQueContarlo(Progreso(position = 900.0), visto(1190.0, acabado = true)))
    assertFalse(hayQueContarlo(null, visto(10.0)))
  }

  @Test fun elSiguientePasaDeTemporadaYSaltaLosQueNoTienenFichero() {
    val f = serie(ep(3, 2, 1, 30), ep(1, 1, 9, 10), ep(2, 1, 10, null))
    assertEquals(3, siguienteDe(f, 10)?.id)
    assertNull(siguienteDe(f, 30))
  }

  @Test fun unaPeliculaNoTieneSiguiente() = assertNull(siguienteDe(serie(), 10))

  @Test fun alAbrirNoSaltaLoQueSaleAlAzarPeroEntraLoNuevo() {
    val vieja = Portada(listOf(titulo(1)), listOf(fila("continue", 5), fila("lib-1", 7, 8)))
    val nueva = Portada(listOf(titulo(2)), listOf(fila("continue", 6), fila("recent", 9), fila("lib-1", 3, 4)))
    val m = mezclarPortada(vieja, nueva)
    assertEquals(listOf(1), m.hero.map { it.id })
    assertEquals(listOf("continue", "recent", "lib-1"), m.rows.map { it.key })
    assertEquals(listOf(6), m.rows[0].items.map { it.id })
    assertEquals(listOf(7, 8), m.rows[2].items.map { it.id })
  }
}
