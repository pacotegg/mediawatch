package casa.tvwatch.tele

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/*
 * Android TV lleva lo enfocado al 30 % de la zona que se desplaza. En las filas eso deshacía el sitio que les da la app:
 * quedaban arriba los títulos de la fila anterior y se cortaban por abajo los de la enfocada (visto en un Fire TV, 25/12/2026).
 */

/** Para una lista de filas que ya coloca la app: a lo ancho, dentro de cada fila, manda lo de siempre. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun FilasFijas(contenido: @Composable (aLoAncho: @Composable (@Composable () -> Unit) -> Unit) -> Unit) {
  val normal = LocalBringIntoViewSpec.current
  CompositionLocalProvider(LocalBringIntoViewSpec provides Quieta) {
    contenido { fila -> CompositionLocalProvider(LocalBringIntoViewSpec provides normal, content = fila) }
  }
}

/** Para una rejilla: la fila enfocada, entera y arriba del todo. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun RejillaPorFilas(margen: Dp = 12.dp, contenido: @Composable () -> Unit) {
  val px = with(LocalDensity.current) { margen.toPx() }
  val arriba = remember(px) {
    object : BringIntoViewSpec {
      override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float) = offset - px
    }
  }
  CompositionLocalProvider(LocalBringIntoViewSpec provides arriba, content = contenido)
}

/** Para el menú lateral: se mueve de entrada en entrada, dejando ver la siguiente, y así ninguna sale a medias. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun MenuPorEntradas(paso: Dp, contenido: @Composable () -> Unit) {
  val px = with(LocalDensity.current) { paso.toPx() }
  val justo = remember(px) {
    object : BringIntoViewSpec {
      override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float) = when {
        offset < px -> offset - px
        offset + size + px > containerSize -> offset + size + px - containerSize
        else -> 0f
      }
    }
  }
  CompositionLocalProvider(LocalBringIntoViewSpec provides justo, content = contenido)
}

/** El alto que haya, recortado a entradas enteras. */
fun Modifier.entradasEnteras(paso: Dp, hueco: Dp) = layout { medible, limites ->
  val n = ((limites.maxHeight + hueco.roundToPx()) / paso.roundToPx()).coerceAtLeast(1)
  val p = medible.measure(limites.copy(minHeight = 0, maxHeight = n * paso.roundToPx() - hueco.roundToPx()))
  layout(p.width, limites.maxHeight) { p.place(0, 0) }
}

/** En la última fila, ▼ no hace nada: sin esto el foco se iba a «Ajustes», en el menú lateral, que queda más abajo. */
@OptIn(ExperimentalComposeUiApi::class)
fun Modifier.sinSalirPorAbajo() = this
  .focusProperties { exit = { if (it == FocusDirection.Down) FocusRequester.Cancel else FocusRequester.Default } }
  .focusGroup()

@OptIn(ExperimentalFoundationApi::class)
private object Quieta : BringIntoViewSpec {
  override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float) = 0f
}
