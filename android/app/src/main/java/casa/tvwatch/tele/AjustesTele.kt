package casa.tvwatch.tele

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.mutableIntStateOf
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.datos.Api
import casa.tvwatch.datos.Calidad
import casa.tvwatch.datos.Registro
import casa.tvwatch.datos.Servidor
import casa.tvwatch.datos.VersionApp
import casa.tvwatch.ui.DialogoActualizacion
import casa.tvwatch.ui.DialogoHistorialCompleto
import casa.tvwatch.ui.FilaEscaneoBiblioteca
import casa.tvwatch.ui.FilasReinicioServidor
import casa.tvwatch.ui.esMasNueva
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import casa.tvwatch.ui.Fondo
import casa.tvwatch.ui.FondoTarjeta
import casa.tvwatch.ui.Realce
import casa.tvwatch.ui.Texto
import casa.tvwatch.ui.TextoTenue

/**
 * Ajustes en Android TV: las preferencias que ya guarda la app (las mismas que la pantalla del móvil), cada una en una fila que
 * se cambia con OK. Sin deslizadores: con mando, una fila = una pulsación. Lo del móvil que aquí no pinta nada (descargas,
 * datos móviles, Chromecast) no está.
 */
@Composable
fun AjustesTele() {
  val contexto = LocalContext.current
  val version = remember {
    try { contexto.packageManager.getPackageInfo(contexto.packageName, 0).versionName ?: "" } catch (_: Exception) { "" }
  }
  var idioma by remember { mutableStateOf(if (Ajustes.idiomaAudioPreferido == "spa") "spa" else "orig") }
  var maraton by remember { mutableStateOf(Ajustes.modoMaraton) }
  var musica by remember { mutableStateOf(Ajustes.musicaCabecera) }
  var informes by remember { mutableStateOf(Ajustes.informesTecnicos) }
  var calidad by remember { mutableStateOf(Calidad.actual()) }
  var encaje by remember { mutableStateOf(Ajustes.encajeVideo) }
  var escucha by remember { mutableStateOf(Ajustes.modoAudio) }
  var dolby by remember { mutableStateOf(Ajustes.dolbyDelAparato) }
  var estuche by remember { mutableStateOf(Ajustes.estuche3D) }
  var linea by remember { mutableStateOf(Ajustes.lineaJusta) }
  var datos by remember { mutableStateOf(casa.tvwatch.ui.DatosEnPantalla.visibles) }
  var historial by remember { mutableStateOf(false) }
  var enviado by remember { mutableStateOf(false) }

  if (historial) DialogoHistorialCompleto(alCerrar = { historial = false })

  val primero = remember { FocusRequester() }
  LaunchedEffect(Unit) { runCatching { primero.requestFocus() } }

  Column(
    Modifier
      .fillMaxSize()
      .background(Fondo)
      .verticalScroll(rememberScrollState())
      .padding(start = AireTele.lado, end = AireTele.lado, top = 40.dp, bottom = 40.dp),
    verticalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    Text("Ajustes", color = Texto, fontSize = 28.sp, fontWeight = FontWeight.Bold)

    FilaActualizacion(version, Modifier.focusRequester(primero))

    Seccion("Reproducción")
    FilaAjuste(
      "Calidad", if (Servidor.enCasa()) "La de casa. «Original» no convierte nada si la tele lo admite" else "La de fuera de casa",
      calidad.etiqueta,
    ) {
      calidad = siguienteDe(Calidad.entries, calidad)
      Calidad.recordar(calidad)
    }
    FilaAjuste("Si la conexión no llega", "Solo si hay cortes. «Bajar sola» vale para esa película; tu calidad no cambia", LINEAS.first { it.first == linea }.second) {
      linea = siguienteDe(LINEAS.map { it.first }, linea)
      Ajustes.lineaJusta = linea
    }
    FilaVelocidad()
    FilaAjuste("Tamaño de pantalla", "Rellenar recorta los bordes; Estirar deforma la imagen", ENCAJES.first { it.first == encaje }.second) {
      encaje = siguienteDe(ENCAJES.map { it.first }, encaje)
      Ajustes.encajeVideo = encaje
    }
    FilaAjuste(
      "Idioma de audio preferido", "Se elige solo cuando la película tiene esa pista",
      if (idioma == "spa") "Castellano" else "Original",
    ) {
      idioma = if (idioma == "spa") "orig" else "spa"
      Ajustes.idiomaAudioPreferido = idioma
    }
    FilaAjuste("Modo maratón", "Salta cabecera y resumen al encadenar episodios", if (maraton) "Sí" else "No") {
      maraton = !maraton
      Ajustes.modoMaraton = maraton
    }

    FilaAjuste("Datos sobre el vídeo", "Si va original o convertido, velocidad, búfer y cortes", if (datos) "Sí" else "No") {
      datos = !datos
      casa.tvwatch.ui.DatosEnPantalla.visibles = datos
    }

    Seccion("Sonido")
    FilaAjuste("Modo de escucha", "Noche baja las explosiones; Voces claras realza los diálogos", ESCUCHAS.first { it.first == escucha }.second) {
      escucha = siguienteDe(ESCUCHAS.map { it.first }, escucha)
      Ajustes.modoAudio = escucha
    }
    FilaAjuste("Dolby y DTS del aparato", "Apágalo si alguna película no suena. Vale al volver a abrir la app", if (dolby) "Sí" else "No") {
      dolby = !dolby
      Ajustes.dolbyDelAparato = dolby
    }
    FilaAjuste("Música de cabecera", "Suena la sintonía de la serie en su ficha", if (musica) "Sí" else "No") {
      musica = !musica
      Ajustes.musicaCabecera = musica
    }

    Seccion("Aplicación")
    FilaAjuste("Estuche 3D", "El cartel como caja con su disco en la ficha", if (estuche) "Sí" else "No") {
      estuche = !estuche
      Ajustes.estuche3D = estuche
    }
    FilaImagenes()
    FilaAjuste("Historial de versiones", "Qué trae cada versión", "Ver") { historial = true }
    FilaAjuste("Enviar informes técnicos", "Ayuda a encontrar fallos de la app", if (informes) "Sí" else "No") {
      informes = !informes
      Ajustes.informesTecnicos = informes
    }
    if (informes) {
      FilaAjuste("Enviar el registro ahora", "Por si algo falla y quieres que se mire", if (enviado) "Enviado" else "Enviar") {
        Registro.enviarAhora()
        enviado = true
      }
    }

    if (Ajustes.esAdmin) {
      Seccion("Servidor")
      Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(FondoTarjeta).padding(horizontal = 20.dp, vertical = 8.dp),
      ) {
        FilaEscaneoBiblioteca()
        FilasReinicioServidor()
      }
    }

    Spacer(Modifier.height(10.dp))
    Text(
      "Media Watch v$version" + if (Ajustes.perfil.isNotEmpty()) "  ·  ${Ajustes.perfil}" else "",
      color = TextoTenue,
      fontSize = 13.sp,
    )
  }
}

private val ENCAJES = listOf("AJUSTAR" to "Original", "RELLENAR" to "Rellenar", "ESTIRAR" to "Estirar")
private val LINEAS = listOf("avisar" to "Avisar", "bajar" to "Bajar sola", "nada" to "Nada")
private val ESCUCHAS = listOf("normal" to "Normal", "night" to "Noche", "dialogue" to "Voces claras")

private fun <T> siguienteDe(lista: List<T>, actual: T): T = lista[(lista.indexOf(actual) + 1) % lista.size]

@Composable
private fun Seccion(titulo: String) {
  Text(titulo.uppercase(), color = Realce, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 14.dp, start = 4.dp))
}

/** Lo que llega de verdad del servidor a este aparato, bajando durante cinco segundos el propio instalador de la app. */
@Composable
private fun FilaVelocidad() {
  var intento by remember { mutableIntStateOf(0) }
  var texto by remember { mutableStateOf("Probar") }
  LaunchedEffect(intento) {
    if (intento == 0) return@LaunchedEffect
    texto = "Midiendo…"
    val megas = withContext(Dispatchers.IO) { runCatching { medirVelocidad() }.getOrNull() }
    texto = if (megas == null || megas <= 0) "No se pudo medir" else String.format(java.util.Locale("es", "ES"), "%.0f Mb/s", megas)
  }
  FilaAjuste("Velocidad con el servidor", "Una película 1080p original pide unos 5-15 Mb/s; un 4K, bastante más", texto) {
    if (texto != "Midiendo…") intento++
  }
}

private fun medirVelocidad(): Double {
  val url = Servidor.base().trimEnd('/') + "/MediaWatch.apk"
  val bufer = ByteArray(64 * 1024)
  val inicio = System.nanoTime()
  var bytes = 0L
  fun pasado() = (System.nanoTime() - inicio) / 1e9
  while (pasado() < 5) {
    Api.http.newCall(okhttp3.Request.Builder().url(url).build()).execute().use { r ->
      if (!r.isSuccessful) throw java.io.IOException("${r.code}")
      val entrada = r.body!!.byteStream()
      while (pasado() < 5) { val n = entrada.read(bufer); if (n < 0) break; bytes += n }
    }
  }
  return bytes * 8 / 1e6 / pasado()
}

/** Los carteles guardados en el aparato: cuánto ocupan, y vaciarlos si anda justo de espacio. Se vuelven a bajar solos. */
@OptIn(coil.annotation.ExperimentalCoilApi::class)
@Composable
private fun FilaImagenes() {
  val cargador = androidx.compose.ui.platform.LocalContext.current.let { coil.Coil.imageLoader(it) }
  var megas by remember { mutableStateOf(-1L) }
  var vaciar by remember { mutableIntStateOf(0) }
  LaunchedEffect(vaciar) {
    withContext(Dispatchers.IO) {
      if (vaciar > 0) { cargador.memoryCache?.clear(); cargador.diskCache?.clear() }
      megas = (cargador.diskCache?.size ?: 0) / 1_000_000
    }
  }
  FilaAjuste("Vaciar imágenes guardadas", "Carteles y fondos en este aparato. Se vuelven a bajar solos", if (megas < 0) "…" else "$megas MB") { vaciar++ }
}

/** Al entrar mira si hay versión nueva y lo dice; OK la instala, o vuelve a mirar. */
@Composable
private fun FilaActualizacion(version: String, modifier: Modifier) {
  var intento by remember { mutableIntStateOf(0) }
  var buscando by remember { mutableStateOf(true) }
  var remota by remember { mutableStateOf<VersionApp?>(null) }
  var dialogo by remember { mutableStateOf(false) }
  /** Android la está interpretando porque se instaló sin su perfil (por adb o desde una versión vieja). */
  var sinCompilar by remember { mutableStateOf(false) }
  LaunchedEffect(Unit) { sinCompilar = withContext(Dispatchers.IO) { Fluidez.sinCompilar() } }
  LaunchedEffect(intento) {
    buscando = true
    remota = withContext(Dispatchers.IO) { Api.versionApp() }
    buscando = false
  }
  val nueva = remota?.version?.takeIf { esMasNueva(it, version) }
  val optimizar = nueva == null && sinCompilar && remota?.version == version
  FilaAjuste(
    if (optimizar) "Optimizar la app" else "Actualizar la app",
    if (optimizar) "Tienes la $version, sin preparar para este aparato: así va más lenta" else "Tienes la $version",
    when {
      buscando -> "Comprobando…"
      nueva != null -> "Instalar la $nueva"
      optimizar -> "Optimizar"
      remota?.version.isNullOrEmpty() -> "No se pudo comprobar"
      else -> "Al día"
    },
    modifier,
  ) {
    if (nueva != null || optimizar) dialogo = true else if (!buscando) intento++
  }
  remota?.let { v -> if (dialogo) DialogoActualizacion(v, version, alCerrar = { dialogo = false }, optimizar = optimizar) }
}

@Composable
private fun FilaAjuste(titulo: String, detalle: String, valor: String, modifier: Modifier = Modifier, alPulsar: () -> Unit) {
  Row(
    modifier
      .fillMaxWidth()
      .enfocable(RoundedCornerShape(14.dp), escala = 1.0f, alPulsar = alPulsar)
      .clip(RoundedCornerShape(14.dp))
      .background(FondoTarjeta)
      .padding(horizontal = 20.dp, vertical = 14.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Column(Modifier.weight(1f)) {
      Text(titulo, color = Texto, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
      Text(detalle, color = TextoTenue, fontSize = 13.sp)
    }
    Text(valor, color = Realce, fontSize = 17.sp, fontWeight = FontWeight.Bold)
  }
}
