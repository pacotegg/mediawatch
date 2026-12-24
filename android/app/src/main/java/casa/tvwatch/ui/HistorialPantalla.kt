package casa.tvwatch.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import casa.tvwatch.datos.Api
import casa.tvwatch.datos.CuriosidadesHistorial
import casa.tvwatch.datos.FilaHistorial
import casa.tvwatch.datos.HistorialRespuesta
import casa.tvwatch.datos.MasVisto
import casa.tvwatch.R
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
      if (d.resumen.masVistos.isNotEmpty()) item { MasVistos(d.resumen.masVistos) }
      item { Text("VISTO RECIENTEMENTE", color = Realce, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
      if (d.items.isEmpty()) item { Text("Aún no hay nada registrado.", color = TextoTenue, fontSize = 13.sp) }
      items(d.items, key = { it.id }) { FilaVisto(it) }
    }
  }
}

@Composable
internal fun Estadisticas(resumen: casa.tvwatch.datos.ResumenHistorial) {
  Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    listOf(
      resumen.peliculas.toString() to "películas",
      resumen.series.toString() to "series",
      resumen.episodios.toString() to "episodios",
      decimal(resumen.diasVistos) to "días vistos",
    ).forEach { (valor, etiqueta) ->
      Column(
        Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(FondoTarjeta).padding(vertical = 14.dp, horizontal = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
      ) {
        Text(valor, color = Texto, fontSize = 24.sp, fontFamily = Nunito, fontWeight = FontWeight.ExtraBold, maxLines = 1, textAlign = TextAlign.Center)
        Text(etiqueta, color = TextoTenue, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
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
internal fun Curiosidades(c: CuriosidadesHistorial) {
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

/*
 * Nunito (redondeada, licencia OFL: assets/licencias/nunito-OFL.txt) para las cifras. Es una fuente variable: cada peso
 * sale del mismo fichero con su eje «wght».
 */
@OptIn(androidx.compose.ui.text.ExperimentalTextApi::class)
private val Nunito = FontFamily(
  Font(R.font.nunito, FontWeight.Bold, variationSettings = FontVariation.Settings(FontVariation.weight(700))),
  Font(R.font.nunito, FontWeight.ExtraBold, variationSettings = FontVariation.Settings(FontVariation.weight(800))),
)

/** «Lo más visto», plegable como los de Tautulli: 10 al abrir y «Ver más» hasta los 50 que manda el servidor. */
@Composable
private fun MasVistos(lista: List<MasVisto>) {
  var abierto by remember { mutableStateOf(false) }
  var cuantos by remember { mutableStateOf(10) }
  Column(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(FondoTarjeta),
  ) {
    Row(
      Modifier.fillMaxWidth().clickable { abierto = !abierto }.padding(14.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      Text("LO MÁS VISTO", color = Realce, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
      Text(if (abierto) "▴" else "▾", color = TextoSuave, fontSize = 16.sp)
    }
    if (abierto) {
      lista.take(cuantos).forEachIndexed { n, m ->
        Row(
          Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 6.dp),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Text(
            "${n + 1}", color = TextoTenue, fontSize = 15.sp, fontFamily = Nunito, fontWeight = FontWeight.Bold,
            modifier = Modifier.width(28.dp),
          )
          Imagen(recordarUrl(m.itemId, "poster", 90), m.titulo, Modifier.width(34.dp).height(50.dp).clip(RoundedCornerShape(5.dp)))
          Spacer(Modifier.width(10.dp))
          Column(Modifier.weight(1f)) {
            Text(m.titulo, color = Texto, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val detalle = if (m.episodios != null) {
              "${m.episodios} ${if (m.episodios == 1) "episodio" else "episodios"}"
            } else "película"
            Text(detalle, color = TextoTenue, fontSize = 12.sp)
          }
          Text(
            "× ${m.veces}", color = Realce, fontSize = 18.sp, fontFamily = Nunito, fontWeight = FontWeight.ExtraBold,
          )
        }
      }
      if (lista.size > cuantos) {
        Text(
          "Ver más",
          color = Realce,
          fontSize = 13.sp,
          fontWeight = FontWeight.Bold,
          textAlign = TextAlign.Center,
          modifier = Modifier.fillMaxWidth().clickable { cuantos = 50 }.padding(12.dp),
        )
      } else {
        Spacer(Modifier.height(8.dp))
      }
    }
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
internal fun FilaVisto(f: FilaHistorial) {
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
