package casa.tvwatch

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import org.junit.Assert.assertTrue
import org.junit.Test

/** El reproductor lo vacía a veces sin haberle dado formato (24/12/2026): con canales = -1 lanzaba NegativeArraySizeException. */
class ProcesadorDeEscuchaTest {
  @Test fun `vaciarlo sin formato no falla`() = ProcesadorDeEscucha().flush()

  @Test fun `vaciarlo tras reiniciarlo tampoco`() {
    val p = ProcesadorDeEscucha()
    p.configure(AudioProcessor.AudioFormat(48_000, 6, C.ENCODING_PCM_16BIT))
    p.flush()
    assertTrue(p.isActive)
    p.reset()
    p.flush()
  }
}
