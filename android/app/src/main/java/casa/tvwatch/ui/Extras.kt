package casa.tvwatch.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import casa.tvwatch.datos.Api
import casa.tvwatch.datos.Extra

/** Los extras de un título: featurettes, «cómo se hizo», escenas eliminadas. Se ven en el reproductor de siempre. */

private fun seccionDe(e: Extra) = if (e.grupo != null) "${e.tipo} · ${e.grupo}" else e.tipo

private fun minutos(segundos: Double?): String {
  if (segundos == null || segundos <= 0) return ""
  val m = Math.round(segundos / 60).toInt()
  return if (m >= 60) "${m / 60} h ${m % 60} min" else "$m min"
}

@Composable
fun SeccionExtras(
  extras: List<Extra>,
  alVerExtra: (Extra) -> Unit,
  modifier: Modifier = Modifier,
) {
  var seccion by remember { mutableStateOf<String?>(null) }
  val secciones = remember(extras) { extras.map { seccionDe(it) }.distinct() }
  val visibles = remember(seccion, extras) {
    val s = seccion
    if (s == null) extras else extras.filter { seccionDe(it) == s }
  }

  Column(modifier = modifier.fillMaxWidth()) {
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .padding(horizontal = 16.dp, vertical = 6.dp),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.SpaceBetween,
    ) {
      Text(
        "Material adicional y Extras",
        color = Texto,
        fontSize = 16.sp,
        fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold,
      )
      Text(
        "${extras.size}",
        color = TextoTenue,
        fontSize = 12.sp,
        modifier = Modifier
          .clip(RoundedCornerShape(10.dp))
          .background(Color(0x22FFFFFF))
          .padding(horizontal = 8.dp, vertical = 2.dp),
      )
    }

    if (secciones.size > 1) {
      androidx.compose.foundation.lazy.LazyRow(
        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.padding(vertical = 8.dp),
      ) {
        item {
          val activo = seccion == null
          Text(
            "Todos (${extras.size})",
            color = if (activo) Color(0xFF15100A) else Texto,
            fontSize = 12.sp,
            modifier = Modifier
              .clip(RoundedCornerShape(14.dp))
              .background(if (activo) Realce else FondoTarjeta)
              .clickable { seccion = null }
              .padding(horizontal = 12.dp, vertical = 6.dp),
          )
        }
        items(secciones) { nombre ->
          val activo = seccion == nombre
          val cuantos = extras.count { seccionDe(it) == nombre }
          Text(
            "$nombre ($cuantos)",
            color = if (activo) Color(0xFF15100A) else Texto,
            fontSize = 12.sp,
            modifier = Modifier
              .clip(RoundedCornerShape(14.dp))
              .background(if (activo) Realce else FondoTarjeta)
              .clickable { seccion = nombre }
              .padding(horizontal = 12.dp, vertical = 6.dp),
          )
        }
      }
    }

    androidx.compose.foundation.lazy.LazyRow(
      contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp),
      horizontalArrangement = Arrangement.spacedBy(12.dp),
      modifier = Modifier.padding(vertical = 6.dp),
    ) {
      items(visibles, key = { it.id }) { e ->
        Column(
          modifier = Modifier
            .width(190.dp)
            .clickable { alVerExtra(e) },
        ) {
          Box(
            modifier = Modifier
              .fillMaxWidth()
              .aspectRatio(16f / 9f)
              .clip(RoundedCornerShape(10.dp))
              .background(MaterialTheme.colorScheme.surfaceVariant),
          ) {
            Imagen(
              Api.miniaturaDeExtra(e.id),
              e.titulo,
              Modifier.fillMaxSize(),
              escala = ContentScale.Crop,
            )
            Box(
              modifier = Modifier
                .align(Alignment.TopStart)
                .padding(6.dp)
                .clip(RoundedCornerShape(5.dp))
                .background(Color(0xCC0E0F16))
                .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
              Text(
                e.tipo,
                color = Color(0xEEFFFFFF),
                fontSize = 9.5.sp,
                fontWeight = androidx.compose.ui.text.font.FontWeight.Medium,
              )
            }
            val total = e.duration ?: 0.0
            if (e.punto > 0 && total > 0) {
              Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(3.dp).background(Color(0x55FFFFFF))) {
                Box(Modifier.fillMaxWidth((e.punto / total).coerceIn(0.0, 1.0).toFloat()).height(3.dp).background(Realce))
              }
            }
            val dur = minutos(e.duration)
            if (dur.isNotEmpty()) {
              Box(
                modifier = Modifier
                  .align(Alignment.BottomEnd)
                  .padding(6.dp)
                  .clip(RoundedCornerShape(5.dp))
                  .background(Color(0xCC000000))
                  .padding(horizontal = 5.dp, vertical = 2.dp),
              ) {
                Text(
                  dur,
                  color = Color(0xDDFFFFFF),
                  fontSize = 9.sp,
                )
              }
            }
          }
          Spacer(Modifier.height(6.dp))
          Text(
            e.titulo,
            color = Texto,
            fontSize = 12.sp,
            maxLines = 2,
            lineHeight = 15.sp,
            overflow = TextOverflow.Ellipsis,
          )
          if (e.grupo != null) {
            Text(
              e.grupo,
              color = TextoTenue,
              fontSize = 10.5.sp,
              maxLines = 1,
            )
          }
        }
      }
    }
  }
}
