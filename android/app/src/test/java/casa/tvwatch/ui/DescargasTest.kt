package casa.tvwatch.ui

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DescargasTest {
  @Test fun unTituloDentroDeOtroNoEsElMismo() {
    assertFalse(mismoTitulo("Aliens: El regreso", "Alien³"))
    assertFalse(mismoTitulo("Agárralo como puedas", "Agárralo como puedas 33 1/3: el insulto final"))
    assertFalse(mismoTitulo("Friends T1E01", "Friends T1E02"))
  }

  @Test fun elNombreDelFicheroSigueCasandoConSuTitulo() {
    // Como lo construye la ficha: lo que no es letra, cifra, punto o guion pasa a «_» y detrás va el perfil.
    fun fichero(t: String, perfil: String) = t.replace(Regex("[^a-zA-Z0-9.-]"), "_") + "_" + perfil
    for (t in listOf("F/X: Efectos mortales", "Agárralo como puedas", "Alien³", "Friends T1E01"))
      for (p in listOf("original", "fhd", "tablet", "movil", "baja")) assertTrue("$t $p", mismoTitulo(t, fichero(t, p)))
  }
}
