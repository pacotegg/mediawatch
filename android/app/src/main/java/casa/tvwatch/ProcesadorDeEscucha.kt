package casa.tvwatch

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.datos.Escucha
import java.nio.ByteBuffer

/**
 * Mete los modos de escucha en la salida de sonido del reproductor. Con el Dolby saliendo entero hacia una barra o un
 * receptor no pasa por aquí: ese sonido no se descodifica en el aparato y el modo de noche lo pone la propia barra.
 */
@UnstableApi
class ProcesadorDeEscucha : BaseAudioProcessor() {
  private var escucha: Escucha? = null
  private var marco = FloatArray(0)

  override fun onConfigure(formato: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
    if (formato.encoding != C.ENCODING_PCM_16BIT) return AudioProcessor.AudioFormat.NOT_SET
    return formato
  }

  override fun onFlush() {
    // Lo pueden vaciar sin formato puesto (canales = -1), al reabrir el flujo: reservar esa memoria tumbaba la reproducción.
    if (inputAudioFormat.channelCount <= 0) {
      escucha = null
      marco = FloatArray(0)
      return
    }
    escucha = Escucha(inputAudioFormat.channelCount, inputAudioFormat.sampleRate)
    marco = FloatArray(inputAudioFormat.channelCount)
  }

  override fun queueInput(entrada: ByteBuffer) {
    // Llegan bloques vacíos, y copiar uno así sobre sí mismo tumbaba la reproducción (visto en el emulador).
    if (!entrada.hasRemaining()) return
    val salida = replaceOutputBuffer(entrada.remaining())
    val e = escucha
    val modo = Ajustes.modoAudioVivo
    if (modo == "normal" || e == null) {
      salida.put(entrada)
    } else {
      while (entrada.remaining() >= marco.size * 2) {
        for (i in marco.indices) marco[i] = entrada.short / 32768f
        e.procesar(marco, modo)
        for (v in marco) salida.putShort((v * 32767f).toInt().coerceIn(-32768, 32767).toShort())
      }
    }
    salida.flip()
  }
}
