package casa.tvwatch.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Lo de todos los días, siempre a un toque: abajo en vertical y en una columna a la izquierda con el móvil de lado. Lo
 * demás (bibliotecas, sagas, plataformas, ajustes) sigue en el menú de las tres rayas; en pantallas anchas el menú está
 * siempre puesto y esto no sale.
 */
@Composable
fun BarraDeNavegacion(rutaActual: String?, vertical: Boolean, modifier: Modifier = Modifier, alIr: (Destino) -> Unit) {
  @Composable
  fun Boton(texto: String, ruta: String, destino: Destino, m: Modifier, icono: @Composable (Color, Boolean) -> Unit) {
    val activa = rutaActual == ruta
    val color = if (activa) Realce else TextoSuave
    Column(
      m
        .semantics(mergeDescendants = true) { role = Role.Tab; selected = activa }
        .pulsable(remember { MutableInteractionSource() }) { if (!activa) alIr(destino) },
      horizontalAlignment = Alignment.CenterHorizontally,
      verticalArrangement = Arrangement.Center,
    ) {
      icono(color, activa)
      Spacer(Modifier.height(4.dp))
      Text(texto, color = color, fontSize = 10.5.sp, fontWeight = if (activa) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1)
    }
  }

  @Composable
  fun Botones(m: Modifier) {
    Boton("Inicio", "portada", Destino.Inicio, m) { c, _ -> IconoInicio(c) }
    Boton("Buscar", "buscar", Destino.Buscar, m) { c, _ -> IconoBuscar(c) }
    Boton("Descargas", "descargas", Destino.Descargas, m) { c, _ -> IconoDescarga(c, 20.dp) }
    Boton("Mi lista", "watchlist", Destino.Watchlist, m) { c, a -> IconoMarcador(c, rellena = a, tamano = 20.dp) }
  }

  if (vertical) {
    Column(
      modifier
        .background(Fondo)
        .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Start + WindowInsetsSides.Vertical))
        .fillMaxHeight()
        .width(Formato.ANCHO_COLUMNA.dp),
      verticalArrangement = Arrangement.SpaceEvenly,
    ) { Botones(Modifier.fillMaxWidth().height(64.dp)) }
  } else {
    Row(
      modifier
        .fillMaxWidth()
        .background(Color(0xF709090C))
        .drawBehind { drawLine(Linea, Offset.Zero, Offset(size.width, 0f), 1f) }
        .navigationBarsPadding()
        .height(Formato.ALTO_BARRA.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) { Botones(Modifier.weight(1f).fillMaxHeight()) }
  }
}
