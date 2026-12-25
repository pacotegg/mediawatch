package casa.tvwatch.tele

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import casa.tvwatch.datos.Api
import casa.tvwatch.datos.LogoEstudio
import casa.tvwatch.ui.Imagen
import casa.tvwatch.ui.Realce
import casa.tvwatch.ui.Texto
import casa.tvwatch.ui.TextoSuave
import casa.tvwatch.ui.TextoTenue
import casa.tvwatch.ui.medidaDeLogo
import casa.tvwatch.ui.recordarUrl
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val ANCHO_DERECHA = 236.dp

/** Con menos alto que esto, bajo el estuche no caben ni los logos pequeños. */
private val ALTO_MINIMO_DERECHA = 270.dp

/**
 * La cabecera de la ficha: textos a la izquierda, estuche y productoras a la derecha y los botones pegados a los textos.
 *
 * Los botones iban debajo de las dos columnas: con varios logos de estudio, la derecha crecía y dejaba un hueco vacío entre
 * la sinopsis y «Reproducir». Aquí manda la izquierda, y la derecha se ajusta al alto que haya: hasta el pie de los botones,
 * o hasta la sinopsis si los botones son tantos (un administrador tiene más) que llegan debajo de ella.
 */
@Composable
fun CabeceraFicha(
  modifier: Modifier,
  izquierda: @Composable () -> Unit,
  derecha: @Composable () -> Unit,
  botones: @Composable () -> Unit,
) {
  Layout(contents = listOf(izquierda, derecha, botones), modifier = modifier) { (izq, der, bot), limites ->
    val ancho = limites.maxWidth
    val anchoDer = ANCHO_DERECHA.roundToPx()
    val a = izq.first().measure(Constraints(maxWidth = ancho - anchoDer - 28.dp.roundToPx()))
    val c = bot.first().measure(Constraints(maxWidth = ancho))
    val alLado = c.width <= ancho - anchoDer - 28.dp.roundToPx()
    val libre = maxOf(if (alLado) a.height + c.height else a.height, ALTO_MINIMO_DERECHA.roundToPx())
    val b = der.first().measure(Constraints(minWidth = anchoDer, maxWidth = anchoDer, maxHeight = libre))
    val arriba = if (alLado) a.height else maxOf(a.height, b.height)
    layout(ancho, maxOf(arriba + c.height, b.height)) {
      a.place(0, 0)
      b.place(ancho - anchoDer, 0)
      c.place(0, arriba)
    }
  }
}

/**
 * Android TV lleva lo enfocado al 30 % de la pantalla: al ir a los botones o a la sinopsis, el logo y el estuche se salían por
 * arriba. Con el foco en la cabecera, la ficha se queda en su principio; en el resto manda lo de siempre.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun CabeceraALaVista(lista: LazyListState, enCabecera: () -> Boolean, contenido: @Composable () -> Unit) {
  val normal = LocalBringIntoViewSpec.current
  val propia = remember(normal, lista) {
    object : BringIntoViewSpec {
      override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float) =
        if (enCabecera() && lista.firstVisibleItemIndex == 0) -lista.firstVisibleItemScrollOffset.toFloat()
        else normal.calculateScrollDistance(offset, size, containerSize)
    }
  }
  CompositionLocalProvider(LocalBringIntoViewSpec provides propia, content = contenido)
}

/** Un logo colocado: su puesto en la lista y su medida en dp. */
internal class LogoPuesto(val i: Int, val ancho: Double, val alto: Double)

internal const val ENTRE_LOGOS = 14.0
internal const val ENTRE_FILAS_DE_LOGOS = 8.0

/**
 * Reparte los logos en filas para llenar `ancho` × `alto` (dp): al mayor tamaño que quepa. Por debajo del 70 % no se
 * distinguen, así que antes de encogerlos más se quedan fuera los últimos: el primero es la productora principal.
 */
internal fun repartirLogos(aspectos: List<Double>, ancho: Double, alto: Double): List<List<LogoPuesto>> {
  for (cuantos in aspectos.size downTo 1) {
    for (decimas in 13 downTo 7) {
      val escala = decimas / 10.0
      val filas = mutableListOf(mutableListOf<LogoPuesto>())
      for (i in 0 until cuantos) {
        val (w, h) = medidaDeLogo(aspectos[i], solo = aspectos.size == 1)
        val l = LogoPuesto(i, w * escala, h * escala)
        val ocupado = filas.last().sumOf { it.ancho + ENTRE_LOGOS }
        if (filas.last().isNotEmpty() && ocupado + l.ancho > ancho) filas.add(mutableListOf())
        filas.last().add(l)
      }
      val total = filas.sumOf { f -> f.maxOf { it.alto } } + ENTRE_FILAS_DE_LOGOS * (filas.size - 1)
      if (total <= alto && filas.all { f -> f.sumOf { it.ancho } + ENTRE_LOGOS * (f.size - 1) <= ancho }) return filas
    }
  }
  return emptyList()
}

/** Las productoras, en el hueco que quede bajo el estuche. */
@Composable
fun ProductorasTele(itemId: Int, modifier: Modifier = Modifier) {
  var logos by remember(itemId) { mutableStateOf<List<LogoEstudio>>(emptyList()) }
  LaunchedEffect(itemId) {
    logos = withContext(Dispatchers.IO) { runCatching { Api.logosDeEstudios(itemId).logos }.getOrDefault(emptyList()) }
  }
  if (logos.isEmpty()) return
  BoxWithConstraints(modifier) {
    val rotulo = 20.dp
    val libre = if (maxHeight.value.isInfinite()) 120.dp else maxHeight - rotulo
    val filas = remember(logos, maxWidth, libre) { repartirLogos(logos.map { it.aspecto }, maxWidth.value.toDouble(), libre.value.toDouble()) }
    if (filas.isEmpty()) return@BoxWithConstraints
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
      Text("Producida por", color = TextoTenue, fontSize = 10.sp, lineHeight = 12.sp, maxLines = 1, modifier = Modifier.height(rotulo))
      filas.forEachIndexed { n, fila ->
        if (n > 0) Spacer(Modifier.height(ENTRE_FILAS_DE_LOGOS.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(ENTRE_LOGOS.dp), verticalAlignment = Alignment.CenterVertically) {
          fila.forEach { l ->
            val logo = logos[l.i]
            Imagen(Api.logoDeEstudio(logo.nombre), logo.nombre, Modifier.size(l.ancho.dp, l.alto.dp), escala = ContentScale.Fit)
          }
        }
      }
    }
  }
}

/**
 * La sinopsis de la ficha, recortada. Si no cabe entera, se sube a ella con ▲ y OK la abre, como en la app de la Samsung; si
 * cabe, no coge el foco.
 */
@Composable
fun SinopsisTele(texto: String, lineas: Int, foco: FocusRequester, debajo: FocusRequester, alAbrir: () -> Unit) {
  var cortada by remember(texto) { mutableStateOf(false) }
  var enfocada by remember { mutableStateOf(false) }
  Box(
    Modifier
      .then(
        if (!cortada) Modifier
        else Modifier
          .focusRequester(foco)
          // Sin esto, ▼ caía en el botón que quedara debajo del centro («marcar vista»), no en el principal.
          .focusProperties { down = debajo }
          .onFocusChanged { enfocada = it.isFocused }
          .clickable(remember { MutableInteractionSource() }, indication = null, onClick = alAbrir),
      )
      .drawBehind {
        if (!enfocada) return@drawBehind
        val x = 11.dp.toPx()
        val y = 5.dp.toPx()
        val sitio = Offset(-x, -y)
        val medida = Size(size.width + x * 2, size.height + y * 2)
        val radio = CornerRadius(9.dp.toPx())
        drawRoundRect(Color(0x1AFFFFFF), sitio, medida, radio)
        drawRoundRect(Realce.copy(alpha = 0.75f), sitio, medida, radio, Stroke(2.dp.toPx()))
      },
  ) {
    Text(
      texto,
      color = TextoSuave,
      fontSize = 15.sp,
      lineHeight = 22.sp,
      maxLines = lineas,
      overflow = TextOverflow.Ellipsis,
      onTextLayout = { cortada = it.hasVisualOverflow },
    )
    if (enfocada) {
      Text(
        "OK · leer entera",
        color = Color(0xFF16171C),
        fontSize = 11.sp,
        lineHeight = 14.sp,
        fontWeight = FontWeight.SemiBold,
        modifier = Modifier
          .align(Alignment.BottomEnd)
          .offset(x = 4.dp, y = 14.dp)
          .clip(RoundedCornerShape(99.dp))
          .background(Realce)
          .padding(horizontal = 10.dp, vertical = 2.dp),
      )
    }
  }
}

/** La sinopsis entera sobre la ficha. Si aun así no cabe, arriba y abajo la deslizan. */
@Composable
fun SinopsisEntera(itemId: Int, conCartel: Boolean, titulo: String, datos: String, texto: String, pie: String, alCerrar: () -> Unit) {
  BackHandler { alCerrar() }
  val foco = remember { FocusRequester() }
  LaunchedEffect(Unit) { runCatching { foco.requestFocus() } }
  val desliza = rememberScrollState()
  val ambito = rememberCoroutineScope()
  val paso = with(LocalDensity.current) { 72.dp.toPx() }
  Box(
    Modifier
      .fillMaxSize()
      .background(Color(0xF508090C))
      .focusRequester(foco)
      .onPreviewKeyEvent { e ->
        // Ninguna flecha sale de aquí: detrás sigue la ficha, con sus botones.
        val sentido = when (e.key) {
          Key.DirectionDown -> 1
          Key.DirectionUp -> -1
          Key.DirectionLeft, Key.DirectionRight -> 0
          else -> return@onPreviewKeyEvent false
        }
        if (sentido != 0 && e.type == KeyEventType.KeyDown) ambito.launch { desliza.animateScrollBy(sentido * paso) }
        true
      }
      .clickable(remember { MutableInteractionSource() }, indication = null, onClick = alCerrar),
    contentAlignment = Alignment.Center,
  ) {
    Row(Modifier.width(if (conCartel) 750.dp else 550.dp), verticalAlignment = Alignment.CenterVertically) {
      if (conCartel) {
        Imagen(recordarUrl(itemId, "poster", 500), null, Modifier.size(200.dp, 300.dp).clip(RoundedCornerShape(10.dp)))
        Spacer(Modifier.width(38.dp))
      }
      Column(Modifier.weight(1f)) {
        Text(titulo, color = Color.White, fontSize = 23.sp, lineHeight = 27.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
        Spacer(Modifier.height(7.dp))
        Text(datos, color = Realce, fontSize = 13.sp)
        Spacer(Modifier.height(15.dp))
        Box(Modifier.heightIn(max = 286.dp)) {
          Text(texto, color = Texto, fontSize = 16.sp, lineHeight = 24.sp, modifier = Modifier.verticalScroll(desliza))
          if (desliza.canScrollBackward) Desvanecido(Modifier.align(Alignment.TopCenter), haciaAbajo = false)
          if (desliza.canScrollForward) Desvanecido(Modifier.align(Alignment.BottomCenter), haciaAbajo = true)
        }
        if (pie.isNotEmpty()) {
          Spacer(Modifier.height(13.dp))
          Text(pie, color = TextoSuave, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Spacer(Modifier.height(15.dp))
        Text(
          (if (desliza.maxValue in 1 until Int.MAX_VALUE) "▲ ▼ para seguir leyendo · " else "") + "OK o Atrás para cerrar",
          color = TextoTenue,
          fontSize = 11.sp,
        )
      }
    }
  }
}

@Composable
private fun Desvanecido(modifier: Modifier, haciaAbajo: Boolean) {
  val tapa = Color(0xFF08090C)
  val colores = listOf(tapa.copy(alpha = 0f), tapa)
  Box(modifier.fillMaxWidth().height(40.dp).background(Brush.verticalGradient(if (haciaAbajo) colores else colores.reversed())))
}
