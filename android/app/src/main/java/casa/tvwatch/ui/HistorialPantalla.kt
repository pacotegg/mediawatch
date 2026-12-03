package casa.tvwatch.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import casa.tvwatch.datos.Api
import casa.tvwatch.datos.CuriosidadesHistorial
import casa.tvwatch.datos.FilaHistorial
import casa.tvwatch.datos.HistorialRespuesta
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Historial de visionado del perfil con la sesión activa, estilo Plex: estadísticas,
 * curiosidades y la lista cronológica. Un administrador también ve aquí lo suyo; el de
 * otros perfiles se mira desde la web (Ajustes → Mi historial, con el selector de perfil).
 */
@Composable
fun PantallaHistorial() {
  var datos by remember { mutableStateOf<HistorialRespuesta?>(null) }
  var fallo by remember { mutableStateOf<String?>(null) }

  LaunchedEffect(Unit) {
    try {
      val yo = withContext(Dispatchers.IO) { Api.yo() }
      datos = withContext(Dispatchers.IO) { Api.historial(yo.id) }
    } catch (e: Exception) {
      fallo = e.message ?: "No se pudo cargar el historial"
    }
  }

  Column(Modifier.fillMaxSize().padding(16.dp)) {
    if (fallo != null) {
      Text(fallo ?: "", color = TextoSuave, fontSize = 14.sp)
      return@Column
    }
    val d = datos ?: run { Text("Cargando…", color = TextoSuave, fontSize = 14.sp); return@Column }

    LazyColumn(verticalArrangement = Arrangement.spacedBy(14.dp)) {
      item { Estadisticas(d.resumen) }
      item { Curiosidades(d.resumen.curiosidades) }
      item { Text("VISTO RECIENTEMENTE", color = Realce, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
      if (d.items.isEmpty()) item { Text("Aún no hay nada registrado.", color = TextoTenue, fontSize = 13.sp) }
      items(d.items, key = { it.id }) { FilaVisto(it) }
    }
  }
}

@Composable
private fun Estadisticas(resumen: casa.tvwatch.datos.ResumenHistorial) {
  Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    listOf(
      resumen.peliculas.toString() to "películas",
      resumen.series.toString() to "series",
      resumen.episodios.toString() to "episodios",
      decimal(resumen.diasVistos) to "días vistos",
    ).forEach { (valor, etiqueta) ->
      Column(
        Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(FondoTarjeta).padding(vertical = 14.dp, horizontal = 10.dp),
      ) {
        Text(valor, color = Texto, fontSize = 20.sp, fontWeight = FontWeight.Bold, maxLines = 1)
        Text(etiqueta, color = TextoTenue, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
      }
    }
  }
}

private val FRANJA_TEXTO = mapOf(
  "madrugada" to "de madrugada",
  "mañana" to "por la mañana",
  "tarde" to "por la tarde",
  "noche" to "por la noche",
)

@Composable
private fun Curiosidades(c: CuriosidadesHistorial) {
  val notas = buildList {
    c.generoFavorito?.let { add("Tu género favorito es ${it.nombre.lowercase()}: ${decimal(it.horas)} horas.") }
    c.maraton?.let { add("Tu mayor maratón: ${it.episodios} episodios de ${it.titulo} el mismo día.") }
    c.franjaFavorita?.let { add("Ves más contenido ${FRANJA_TEXTO[it.franja] ?: it.franja} (${decimal(it.horas)} horas).") }
    if (c.rachaDias >= 2) add("Tu mejor racha: ${c.rachaDias} días seguidos viendo algo.")
  }
  if (notas.isEmpty()) return

  Column(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(FondoTarjeta).padding(14.dp),
    verticalArrangement = Arrangement.spacedBy(6.dp),
  ) {
    Text("CURIOSIDADES", color = Realce, fontSize = 12.sp, fontWeight = FontWeight.Bold)
    notas.forEach { Text("✨ $it", color = TextoSuave, fontSize = 13.sp) }
  }
}

private val ES = java.util.Locale("es", "ES")
private val FORMATO_FECHA = DateTimeFormatter.ofPattern("d MMM yyyy", ES)

private fun decimal(v: Double): String =
  if (v % 1.0 == 0.0) v.toLong().toString() else String.format(ES, "%.1f", v)

private fun fecha(iso: String): String = try {
  Instant.parse(iso).atZone(ZoneId.systemDefault()).format(FORMATO_FECHA)
} catch (e: Exception) { iso }

@Composable
private fun FilaVisto(f: FilaHistorial) {
  Row(Modifier.fillMaxWidth(), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
    Imagen(
      recordarUrl(f.itemId, "poster", 90),
      f.titulo,
      Modifier.width(44.dp).height(64.dp).clip(RoundedCornerShape(6.dp)),
    )
    Spacer(Modifier.width(10.dp))
    Column(Modifier.fillMaxWidth()) {
      val titulo = if (f.episodio != null) {
        "${f.titulo} · ${f.temporada}x${f.episodio.toString().padStart(2, '0')}" +
          (f.tituloEpisodio?.let { " — $it" } ?: "")
      } else f.titulo
      Text(titulo, color = Texto, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
      Text(
        fecha(f.cuando) + if (!f.terminado) " · sin terminar" else "",
        color = TextoTenue,
        fontSize = 12.sp,
      )
    }
  }
}
