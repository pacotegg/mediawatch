package casa.tvwatch

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.ui.Fondo
import casa.tvwatch.ui.Realce
import casa.tvwatch.ui.SobreRealce
import casa.tvwatch.ui.TemaTvWatch
import casa.tvwatch.ui.Texto
import casa.tvwatch.ui.TextoSuave
import casa.tvwatch.ui.TextoTenue
import casa.tvwatch.ui.etiquetaAudio
import casa.tvwatch.ui.etiquetaSubtitulo

/** El mando mientras se ve en un aparato DLNA. */
class ControlDlna : AppCompatActivity() {
  override fun onCreate(guardado: Bundle?) {
    super.onCreate(guardado)
    Ajustes.iniciar(this)
    enableEdgeToEdge()
    setContent { TemaTvWatch { Mando() } }
  }

  @Composable
  private fun Mando() {
    val e by Dlna.estado.collectAsStateWithLifecycle()
    // Sin nada en marcha ni nada que contar, esta pantalla sobra.
    LaunchedEffect(e.fileId, e.fallo) { if (e.fileId == null && e.fallo == null) finish() }
    var arrastrando by remember { mutableStateOf<Float?>(null) }

    Column(
      Modifier.fillMaxSize().background(Fondo).safeDrawingPadding().verticalScroll(rememberScrollState()).padding(24.dp),
      horizontalAlignment = Alignment.CenterHorizontally,
      verticalArrangement = Arrangement.spacedBy(18.dp, Alignment.CenterVertically),
    ) {
      Text(e.aparato?.nombre.orEmpty(), color = Realce, fontSize = 14.sp)
      Text(e.titulo.ifEmpty { "No se ha podido ver" }, color = Texto, fontSize = 24.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
      e.fallo?.let { Text(it, color = TextoSuave, fontSize = 15.sp, textAlign = TextAlign.Center) }
      if (e.fileId == null) {
        OutlinedButton(onClick = { finish() }) { Text("Cerrar", color = Texto) }
        return@Column
      }
      Text(e.detalle, color = TextoTenue, fontSize = 13.sp)

      val total = e.duracion.toFloat().coerceAtLeast(1f)
      val punto = arrastrando ?: e.posicion.toFloat()
      Column(Modifier.fillMaxWidth()) {
        Slider(
          value = punto.coerceIn(0f, total), valueRange = 0f..total, enabled = !e.cargando,
          onValueChange = { arrastrando = it },
          onValueChangeFinished = { arrastrando?.let { Dlna.saltarA(it.toDouble()) }; arrastrando = null },
          colors = SliderDefaults.colors(thumbColor = Realce, activeTrackColor = Realce),
        )
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
          Text(horaDe(punto.toDouble()), color = TextoSuave, fontSize = 13.sp)
          Text(horaDe(e.duracion), color = TextoSuave, fontSize = 13.sp)
        }
      }

      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        OutlinedButton(enabled = !e.cargando, onClick = { Dlna.saltarA(e.posicion - 10) }) { Text("−10 s") }
        if (e.cargando) CircularProgressIndicator(Modifier.size(44.dp), color = Realce)
        else Button(onClick = { Dlna.pausaOSigue() }, colors = ButtonDefaults.buttonColors(containerColor = Realce, contentColor = SobreRealce)) {
          Text(if (e.enPausa) "Seguir" else "Pausa", fontWeight = FontWeight.SemiBold)
        }
        OutlinedButton(enabled = !e.cargando, onClick = { Dlna.saltarA(e.posicion + 30) }) { Text("+30 s") }
      }

      if (e.volumen != null) Row(verticalAlignment = Alignment.CenterVertically) {
        TextButton(onClick = { Dlna.volumen(-5) }) { Text("−", fontSize = 24.sp) }
        Text("Volumen ${e.volumen}", color = TextoSuave)
        TextButton(onClick = { Dlna.volumen(5) }) { Text("+", fontSize = 24.sp) }
      }

      Spacer(Modifier.height(4.dp))
      if (e.audios.size > 1) OutlinedButton(enabled = !e.cargando, onClick = { elegirAudio(e) }) {
        Text("Audio: " + (e.audios.firstOrNull { it.id == e.audioId }?.let(::etiquetaAudio) ?: "el del aparato"), color = Texto)
      }
      if (e.subtitulos.isNotEmpty()) OutlinedButton(enabled = !e.cargando, onClick = { elegirSubtitulo(e) }) {
        Text("Subtítulos: " + (e.subtitulos.firstOrNull { it.id == e.subtituloId }?.let(::etiquetaSubtitulo) ?: "no"), color = Texto)
      }
      // Con subtítulos va siempre convertido: el servidor los dibuja sobre la imagen.
      if (e.original || e.subtituloId == null) OutlinedButton(enabled = !e.cargando, onClick = { Dlna.recargar(this@ControlDlna, forzar = !e.original) }) {
        Text(if (e.original) "¿Se ve o se oye mal? Enviar convertido" else "Probar con el original", color = Texto)
      }
      TextButton(onClick = { Dlna.parar() }) { Text("Parar", color = Realce) }
      Text("El móvil le va pasando el vídeo: no cierres la app ni salgas de esta wifi.", color = TextoTenue, fontSize = 12.sp, textAlign = TextAlign.Center)
    }
  }

  private fun elegirSubtitulo(e: Dlna.Estado) {
    val ids = listOf("off") + e.subtitulos.map { it.id }
    androidx.appcompat.app.AlertDialog.Builder(this)
      .setTitle("Subtítulos")
      .setSingleChoiceItems((listOf("Desactivados") + e.subtitulos.map { etiquetaSubtitulo(it) }).toTypedArray(), ids.indexOf(e.subtituloId ?: "off")) { d, n ->
        d.dismiss()
        if (ids[n] != (e.subtituloId ?: "off")) Dlna.recargar(this, subtituloId = ids[n])
      }
      .setNegativeButton("Cancelar", null)
      .show()
  }

  private fun elegirAudio(e: Dlna.Estado) {
    androidx.appcompat.app.AlertDialog.Builder(this)
      .setTitle("Audio")
      .setSingleChoiceItems(e.audios.map { etiquetaAudio(it) }.toTypedArray(), e.audios.indexOfFirst { it.id == e.audioId }) { d, n ->
        d.dismiss()
        // El original no deja elegir: con otro idioma va convertido, que lleva solo el que se pide.
        if (e.audios[n].id != e.audioId) Dlna.recargar(this, audioId = e.audios[n].id, forzar = false)
      }
      .setNegativeButton("Cancelar", null)
      .show()
  }
}
