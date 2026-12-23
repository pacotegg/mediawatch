package casa.tvwatch.datos

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ProximoTest {
  private fun ficha(vararg progreso: Progreso, conFichero: Boolean = true) = Ficha(
    id = 1, kind = "show", title = "Prueba", progress = progreso.toList(),
    // Desordenados y con un especial, como pueden venir del servidor.
    episodes = listOf(12 to (1 to 2), 1 to (0 to 1), 21 to (2 to 1), 11 to (1 to 1)).map { (id, te) ->
      Episodio(id = id, season = te.first, episode = te.second, ficheroId = if (conFichero) id * 10 else null)
    },
  )
  private fun visto(id: Int) = Progreso(episodioId = id, watched = 1)

  @Test fun sinVerNadaElPrimeroYNoElEspecial() = assertEquals(11, proximoEpisodio(ficha())?.id)
  @Test fun elSiguienteAlUltimoVistoAunqueCambieLaTemporada() = assertEquals(21, proximoEpisodio(ficha(visto(11), visto(12)))?.id)
  @Test fun elQueEstaAMediasManda() = assertEquals(12, proximoEpisodio(ficha(visto(11), Progreso(episodioId = 12, position = 300.0)))?.id)
  @Test fun vistoElUltimoElQueFalte() = assertEquals(11, proximoEpisodio(ficha(visto(21)))?.id)
  @Test fun todaVistaElPrimero() = assertEquals(11, proximoEpisodio(ficha(visto(11), visto(12), visto(21)))?.id)
  @Test fun sinFicherosNada() = assertNull(proximoEpisodio(ficha(conFichero = false)))
}
