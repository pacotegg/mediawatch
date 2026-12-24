package casa.tvwatch.tele

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import casa.tvwatch.datos.Api
import casa.tvwatch.datos.HistorialRespuesta
import casa.tvwatch.datos.MasVisto
import casa.tvwatch.ui.Curiosidades
import casa.tvwatch.ui.Estadisticas
import casa.tvwatch.ui.FilaVisto
import casa.tvwatch.ui.Fondo
import casa.tvwatch.ui.FondoTarjeta
import casa.tvwatch.ui.Imagen
import casa.tvwatch.ui.Realce
import casa.tvwatch.ui.Texto
import casa.tvwatch.ui.TextoSuave
import casa.tvwatch.ui.TextoTenue
import casa.tvwatch.ui.recordarUrl
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Lo visto por este perfil, sea o no administrador: cifras a la izquierda, lo más visto y lo último a la derecha. */
@Composable
fun HistorialTele(alAbrirFicha: (Int) -> Unit, alPerderSesion: () -> Unit) {
  var datos by remember { mutableStateOf<HistorialRespuesta?>(null) }
  var fallo by remember { mutableStateOf("") }
  LaunchedEffect(Unit) {
    try { datos = withContext(Dispatchers.IO) { Api.historial(Api.yo().id) } }
    catch (e: Api.SinSesion) { alPerderSesion() }
    catch (e: Exception) { fallo = e.message ?: "No se pudo cargar." }
  }
  Column(Modifier.fillMaxSize().background(Fondo).padding(start = AireTele.lado, top = AireTele.arriba)) {
    Text("Mi historial", color = Texto, fontSize = 26.sp, fontWeight = FontWeight.Bold)
    Spacer(Modifier.height(14.dp))
    val d = datos
    when {
      fallo.isNotEmpty() -> AvisoTele(fallo)
      d == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Realce) }
      d.items.isEmpty() -> AvisoTele("Aún no hay nada registrado.")
      else -> Contenido(d, alAbrirFicha)
    }
  }
}

@Composable
private fun Contenido(d: HistorialRespuesta, alAbrirFicha: (Int) -> Unit) {
  val primero = remember { FocusRequester() }
  LaunchedEffect(Unit) { runCatching { primero.requestFocus() } }
  val vistos = remember(d) { d.resumen.masVistos.take(20) }
  Row(Modifier.fillMaxSize()) {
    Column(Modifier.width(330.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
      Estadisticas(d.resumen)
      Curiosidades(d.resumen.curiosidades)
    }
    LazyColumn(
      Modifier.weight(1f),
      contentPadding = PaddingValues(start = 28.dp, end = AireTele.lado, bottom = 60.dp),
      verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
      if (vistos.isNotEmpty()) {
        item { Titulillo("Lo más visto") }
        item {
          LazyRow(contentPadding = PaddingValues(horizontal = 6.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            itemsIndexed(vistos, key = { _, m -> m.itemId }) { i, m ->
              TarjetaVisto(m, if (i == 0) Modifier.focusRequester(primero) else Modifier) { alAbrirFicha(m.itemId) }
            }
          }
        }
      }
      item { Titulillo("Visto recientemente") }
      items(d.items, key = { it.id }) { f ->
        Box(
          (if (vistos.isEmpty() && f.id == d.items.first().id) Modifier.focusRequester(primero) else Modifier)
            .enfocable(RoundedCornerShape(12.dp), escala = 1.0f) { alAbrirFicha(f.itemId) }
            .padding(8.dp),
        ) { FilaVisto(f) }
      }
    }
  }
}

@Composable
private fun Titulillo(texto: String) =
  Text(texto.uppercase(), color = Realce, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(start = 6.dp, top = 6.dp))

@Composable
private fun TarjetaVisto(m: MasVisto, modifier: Modifier, alPulsar: () -> Unit) {
  Column(Modifier.width(96.dp)) {
    Box(
      modifier.fillMaxWidth().aspectRatio(2f / 3f).enfocable(RoundedCornerShape(12.dp), alPulsar = alPulsar)
        .clip(RoundedCornerShape(12.dp)).background(FondoTarjeta),
    ) { Imagen(recordarUrl(m.itemId, "poster", 300), m.titulo, Modifier.fillMaxSize()) }
    Spacer(Modifier.height(7.dp))
    Text(m.titulo, color = TextoSuave, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    Text(
      if (m.episodios != null) "${m.episodios} episodios" else if (m.veces == 1) "1 vez" else "${m.veces} veces",
      color = TextoTenue, fontSize = 11.sp, maxLines = 1,
    )
  }
}

/** Tres barras, como un gráfico. */
@Composable
internal fun IconoHistorial(color: Color) {
  Canvas(Modifier.size(22.dp)) {
    val u = size.width / 22f
    listOf(4f to 8f, 10f to 14f, 16f to 11f).forEach { (x, alto) ->
      drawRoundRect(color, Offset(x * u, (19f - alto) * u), Size(3f * u, alto * u), CornerRadius(1.2f * u))
    }
  }
}
