package casa.tvwatch

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.net.wifi.WifiManager
import android.os.IBinder
import android.os.PowerManager
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.datos.Api
import casa.tvwatch.datos.Calidad
import casa.tvwatch.datos.EleccionDePistas
import casa.tvwatch.datos.InfoReproduccion
import casa.tvwatch.datos.PistaAudio
import casa.tvwatch.datos.PistaSubtitulo
import casa.tvwatch.datos.Pistas
import casa.tvwatch.datos.Registro
import casa.tvwatch.datos.extraDe
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.IOException

/*
 * Enviar a un aparato DLNA (un decodificador, una tele antigua).
 *
 * El aparato reproduce y el móvil hace de mando y de puente (`PuenteDlna`). Dos maneras de mandarlo:
 *  - **Original**: el fichero tal cual; el aparato salta solo. DLNA no permite decirle qué idioma poner: pone el que quiera.
 *  - **Convertido**: H.264 y AAC en un TS seguido, lo que usan estos decodificadores para la televisión. Ahí sí va el idioma
 *    elegido; cada salto vuelve a empezar el envío en el punto pedido.
 * Se empieza por el original si el fichero es de los que suelen leerse y, si el aparato no puede, se pasa solo al convertido.
 */
object Dlna {

  data class Estado(
    val aparato: AparatoDlna? = null,
    val fileId: Int? = null,
    val itemId: Int = 0,
    val episodioId: Int? = null,
    val titulo: String = "",
    val detalle: String = "",
    val audios: List<PistaAudio> = emptyList(),
    val audioId: Int? = null,
    val subtitulos: List<PistaSubtitulo> = emptyList(),
    /** El que va dibujado sobre la imagen. */
    val subtituloId: String? = null,
    val original: Boolean = false,
    val cargando: Boolean = false,
    val enPausa: Boolean = false,
    val posicion: Double = 0.0,
    val duracion: Double = 0.0,
    val volumen: Int? = null,
    val fallo: String? = null,
  )

  private val _estado = MutableStateFlow(Estado())
  val estado: StateFlow<Estado> = _estado

  /** Los que contestaron la última vez, y por qué red: en otra wifi no valen. */
  @Volatile var encontrados: List<AparatoDlna> = emptyList()
    private set
  private var vistosEn = 0L
    private set
  @Volatile private var buscadoEn: Pair<String, Long>? = null
  private val buscando = Mutex()

  private val ambito = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val turno = Mutex()
  private var tarea: Job? = null
  private var puente: PuenteDlna? = null
  private var red: RedLocal? = null
  private var info: InfoReproduccion? = null
  /** En el convertido el reloj del aparato empieza en 0: esto es lo que hay que sumarle. */
  private var desfase = 0.0
  /** Hay aparatos que cuentan con la hora que va dentro del vídeo. Se decide con la primera posición de cada envío. */
  private var relojDelVideo: Boolean? = null
  /** Sube al empezar y al acabar cada cambio: lo que se preguntó antes del cambio no vale después. */
  @Volatile private var cambios = 0
  /** El aparato no pudo con el original de este fichero. */
  private var originalFallido: Int? = null
  /** Cómo se le manda. El convertido va seguido (sin tamaño, como sale) o con tamaño y por trozos, que es lo que piden algunos aparatos. */
  private enum class Manera { ORIGINAL, SEGUIDO, CON_TAMANO }
  private var manera = Manera.SEGUIDO
  /** La forma de convertido que ya funcionó con este aparato: la siguiente vez se empieza por ella. */
  private var laQueVale = Manera.SEGUIDO
  private val probadas = HashSet<Manera>()
  private var calidad = Calidad.ORIGINAL
  /** El fichero que el servidor está convirtiendo para este envío. */
  private var convirtiendo: Int? = null

  /** Busca si hace más de un minuto de la última vez o se ha cambiado de red. */
  fun buscar(c: Context, siempre: Boolean = false) {
    val app = c.applicationContext
    ambito.launch {
      if (!buscando.tryLock()) return@launch
      try {
        val r = AparatosDlna.redLocal(app)
        if (r == null) { encontrados = emptyList(); buscadoEn = null; return@launch }
        val aqui = r.ip.hostAddress.orEmpty() + r.red
        val antes = buscadoEn
        if (!siempre && antes != null && antes.first == aqui && System.currentTimeMillis() - antes.second < 60_000) return@launch
        if (antes?.first != aqui) encontrados = emptyList()
        var nuevos = AparatosDlna.buscar(r)
        if (nuevos.isEmpty() && encontrados.isEmpty()) nuevos = AparatosDlna.buscar(r)
        // En una wifi se pierden preguntas: por una búsqueda fallida no se olvida un aparato visto hace poco.
        if (nuevos.isNotEmpty()) vistosEn = System.currentTimeMillis()
        val lista = nuevos + if (System.currentTimeMillis() - vistosEn < 600_000) encontrados.filter { v -> nuevos.none { it.nombre == v.nombre && it.modelo == v.modelo } } else emptyList()
        if (lista.map { it.nombre } != encontrados.map { it.nombre }) Registro.i("dlna", "aparatos en la red: ${lista.joinToString { "${it.nombre} (${it.modelo})" }.ifEmpty { "ninguno" }}")
        encontrados = lista
        buscadoEn = aqui to System.currentTimeMillis()
      } catch (e: Exception) {
        Registro.w("dlna", "no se pudo buscar: ${e.javaClass.simpleName}: ${e.message}")
      } finally { buscando.unlock() }
    }
  }

  fun conectar(c: Context, a: AparatoDlna) {
    val app = c.applicationContext
    _estado.value = Estado(aparato = a)
    laQueVale = Manera.SEGUIDO
    ambito.launch {
      val r = AparatosDlna.redLocal(app) ?: return@launch
      red = r
      Registro.i("dlna", "elegido «${a.nombre}» (${a.modelo}) · dice leer: ${AparatosDlna.formatos(r, a).joinToString(" ").ifEmpty { "no lo dice" }.take(900)}")
      leerVolumen()
    }
  }

  /** Mandar una película o un episodio. `forzar`: true = tal cual, false = convertido, null = lo que convenga. */
  fun emitir(c: Context, fileId: Int, itemId: Int, episodioId: Int?, titulo: String, desde: Double, audioId: Int? = null, forzar: Boolean? = null, subtituloId: String? = null) {
    val app = c.applicationContext
    val a = _estado.value.aparato ?: return
    _estado.value = Estado(aparato = a, fileId = fileId, itemId = itemId, episodioId = episodioId, titulo = titulo, cargando = true, posicion = desde, volumen = _estado.value.volumen)
    // Al encadenar un episodio la app puede estar en segundo plano, y ahí Android no deja arrancarlo: ya está en marcha.
    if (!EnvioDlna.vivo) ContextCompat.startForegroundService(app, Intent(app, EnvioDlna::class.java))
    tarea?.cancel()
    tarea = ambito.launch {
      try {
        val r = AparatosDlna.redLocal(app) ?: throw IOException("El móvil no está en la wifi del aparato")
        if (r.ip != red?.ip) { puente?.cerrar(); puente = null }
        red = r
        val i = Api.infoDeReproduccion(fileId)
        info = i
        val eleccion = EleccionDePistas.tomar(fileId)
        val audio = Pistas.elegirAudio(i.audio, audioId ?: eleccion?.audioId ?: i.savedAudio?.toIntOrNull(), soloLasQueSeLeen = false, idioma = EleccionDePistas.serieDe(itemId)?.audioIdioma)
        // `subtituloId` viene del mando («off» = ninguno); si no, el de la ficha, el de la serie o el guardado.
        val sub = (if (subtituloId != null) i.subtitles.firstOrNull { it.id == subtituloId }
          else if (eleccion != null) eleccion.subtitulo?.let { Pistas.subtituloParecido(i.subtitles, it) }
          else EleccionDePistas.serieDe(itemId)?.subtitulo?.let { Pistas.subtituloParecido(i.subtitles, it) } ?: i.subtitles.firstOrNull { it.id == i.savedSubtitle })
        calidad = Calidad.para(itemId)
        _estado.update { it.copy(audios = i.audio, audioId = audio?.id, subtitulos = i.subtitles, subtituloId = sub?.id, duracion = i.duration) }
        probadas.clear()
        cargar(a, if (forzar ?: (sub == null && fileId != originalFallido && convieneOriginal(i, audio, calidad))) Manera.ORIGINAL else laQueVale, desde)
        vigilar(app, a, forzar == null)
      } catch (e: kotlinx.coroutines.CancellationException) {
        throw e
      } catch (e: Exception) {
        fallar(e.message ?: "No se ha podido enviar")
      }
    }
  }

  /** El mismo vídeo, en el mismo punto, de la otra manera o con otro sonido. */
  fun recargar(c: Context, audioId: Int? = _estado.value.audioId, forzar: Boolean? = null, subtituloId: String? = _estado.value.subtituloId) {
    val e = _estado.value
    emitir(c, e.fileId ?: return, e.itemId, e.episodioId, e.titulo, e.posicion, audioId, forzar, subtituloId ?: "off")
  }

  private suspend fun cargar(a: AparatoDlna, como: Manera, desde: Double) {
    cambios++
    manera = como
    probadas += como
    try { mandarContenido(a, como, desde) } finally { cambios++ }
  }

  private suspend fun mandarContenido(a: AparatoDlna, como: Manera, desde: Double) {
    val i = info ?: return
    val original = como == Manera.ORIGINAL
    relojDelVideo = null
    val r = red ?: throw IOException("El móvil no está en la wifi del aparato")
    val p = puente ?: PuenteDlna(r.ip).also { puente = it }
    val fileId = i.fileId
    val lee = AparatosDlna.formatos(r, a)
    val contenido = if (original) {
      desfase = 0.0
      val mp4 = i.container.contains("mp4")
      val tipo = if (mp4) "video/mp4" else listOf("video/x-matroska", "video/x-mkv").firstOrNull { it in lee } ?: "video/x-matroska"
      PuenteDlna.Contenido.Original(fileId, i.size, tipo, if (mp4) "mp4" else "mkv")
    } else {
      val (rutas, empieza, hueco) = trozosDesde(fileId, desde)
      desfase = empieza
      val tipos = if (como == Manera.SEGUIDO) listOf("video/mpeg", "video/vnd.dlna.mpeg-tts", "video/mp2t") else listOf("video/vnd.dlna.mpeg-tts", "video/mp2t", "video/mpeg")
      PuenteDlna.Contenido.Trozos(rutas, tipos.firstOrNull { it in lee } ?: "video/mpeg", if (como == Manera.CON_TAMANO) hueco else 0)
    }
    val v = i.video
    val detalle = if (original) "Original · ${v?.codec?.uppercase()} ${v?.height}p" + (if (_estado.value.subtituloId != null) " · sin los subtítulos elegidos" else "")
      else "Convertido · " + (if (calidad.kbps > 0) calidad.etiqueta else "H.264")
    _estado.update { it.copy(original = original, detalle = detalle, cargando = true, enPausa = false, posicion = desde, fallo = null) }
    Registro.i("dlna", "$detalle ($como) · audio ${_estado.value.audioId} · subtítulo ${_estado.value.subtituloId ?: "no"} · ${contenido.tipo} · a «${a.nombre}» desde ${desde.toInt()} s · fichero=$fileId")
    val url = p.servir(contenido)
    // La conversión de antes (con otro sonido, otros subtítulos o del episodio anterior) seguiría minuto y medio quitándole sitio a esta.
    convirtiendo?.let { try { Api.texto("/api/play/$it/hls/cerrar", "{}") } catch (x: Exception) { } }
    convirtiendo = if (original) null else fileId
    val bytes = if (original) i.size else (contenido as PuenteDlna.Contenido.Trozos).bytes.takeIf { it > 0 }
    val ficha = Didl.de(_estado.value.titulo, url, contenido.tipo, if (bytes != null) (if (original) Didl.ORIGINAL else Didl.CON_TAMANO) else Didl.CONVERTIDO, bytes, i.duration - desfase)
    // El servidor tarda unos segundos en convertir el principio. Se espera aquí: hay aparatos que se rinden si al pedirlo no les llega nada.
    if (contenido is PuenteDlna.Contenido.Trozos && !p.tenerListo(contenido)) throw IOException(p.fallo ?: "El servidor no ha podido convertirlo")
    turno.withLock {
      try { avt(a, "Stop") } catch (e: IOException) { /* ya estaba parado */ }
      delay(300)
      try {
        avt(a, "SetAVTransportURI", "CurrentURI" to url, "CurrentURIMetaData" to ficha)
      } catch (e: FalloDlna) {
        // Hay aparatos que no quieren la ficha: sin ella, a ver.
        Registro.w("dlna", "no acepta la ficha (${e.codigo} ${e.message}): va sin ella")
        avt(a, "SetAVTransportURI", "CurrentURI" to url, "CurrentURIMetaData" to "")
      }
      reintentar(5) { avt(a, "Play", "Speed" to "1") }
    }
    if (original && desde > 5) {
      // Solo se puede saltar cuando ya está en marcha.
      val limite = System.currentTimeMillis() + 30_000
      var parado = 0
      while (System.currentTimeMillis() < limite && parado < 6) {
        val s = situacion(a)
        if (s == "PLAYING" || s == "ERROR") break
        if (s == "STOPPED" || s == "NO_MEDIA_PRESENT") parado++
        delay(700)
      }
      // Si no ha arrancado, `vigilar` decidirá; la posición de partida se conserva.
      if (situacion(a) != "PLAYING") return
      try { reintentar(6) { avt(a, "Seek", "Unit" to "REL_TIME", "Target" to horaDe(desde)) } } catch (e: IOException) {
        Registro.w("dlna", "con el original no deja empezar en ${desde.toInt()} s (${e.message}): va convertido")
        manera = laQueVale
        mandarContenido(a, laQueVale, desde)
      }
    }
  }

  /** Los trozos del convertido desde el que contiene `desde`, y en qué segundo empieza. */
  private fun trozosDesde(fileId: Int, desde: Double): Triple<List<String>, Double, Int> {
    val tope = calidad.altura
    val sub = _estado.value.subtituloId
    val mas = _estado.value.audioId?.let { "&audio=$it" }.orEmpty() + (if (calidad.kbps > 0) "&kbps=${calidad.kbps}" else "") + (if (sub != null) "&quemar=$sub&desde=${desde.toInt()}" else "")
    val maestra = Api.texto("/api/play/$fileId/hls/master.m3u8?" + (if (tope in 1..1080) "max=$tope" else "max=1080") + mas, topeSegundos = 40)
    val variante = mejorVariante(maestra) ?: throw IOException("El servidor no ofrece este vídeo convertido")
    // Un servidor sin actualizar no los conoce y los ignora en silencio.
    if (sub != null && !variante.contains("quemar=")) Registro.w("dlna", "este servidor todavía no sabe dibujar subtítulos")
    val lista = resolver("/api/play/$fileId/hls/master.m3u8", variante)
    val trozos = leerLista(Api.texto(lista))
    if (trozos.isEmpty()) throw IOException("El servidor no ofrece este vídeo convertido")
    var t = 0.0
    var n = 0
    while (n < trozos.size - 1 && t + trozos[n].second <= desde) { t += trozos[n].second; n++ }
    return Triple(trozos.drop(n).map { resolver(lista, it.first) }, t, huecoPara(maestra, variante, trozos.maxOf { it.second }))
  }

  private suspend fun reintentar(veces: Int, que: () -> Unit) {
    for (n in 1..veces) {
      try { return que() } catch (e: FalloDlna) { if (n == veces) throw e }
      delay(1_000)
    }
  }

  private fun avt(a: AparatoDlna, accion: String, vararg datos: Pair<String, String>): String =
    AparatosDlna.orden(red ?: throw IOException("El móvil no está en la wifi del aparato"), a.avt, "AVTransport", accion, "InstanceID" to "0", *datos)

  private var ultimoError: String? = null

  private fun situacion(a: AparatoDlna): String? = try {
    val x = avt(a, "GetTransportInfo")
    val como = etiqueta(x, "CurrentTransportState")
    val error = etiqueta(x, "CurrentTransportStatus")?.takeIf { it != "OK" && it.isNotBlank() }
    if (error != null && error != ultimoError) Registro.w("dlna", "el aparato dice $error estando en $como")
    ultimoError = error
    if (error == "ERROR_OCCURRED") "ERROR" else como
  } catch (e: IOException) { null }

  /** Sigue al aparato hasta que acaba: posición, pausa, errores, y el progreso al servidor cada 15 s. */
  private suspend fun vigilar(app: Context, a: AparatoDlna, puedeCambiar: Boolean) {
    var haSonado = false
    var parado = 0
    var mudo = 0
    var limite = System.currentTimeMillis() + 45_000
    var inicio = _estado.value.posicion
    var guardado = System.currentTimeMillis()
    var antes: String? = null
    var reloj = System.currentTimeMillis()
    var aCero = 0
    var errores = 0
    while (true) {
      delay(1_000)
      val cambio = cambios
      if (cambio % 2 != 0) continue
      val (sit, pos) = turno.withLock {
        val s = situacion(a)
        s to (if (s == "PLAYING" || s == "PAUSED_PLAYBACK") try { segundosDe(etiqueta(avt(a, "GetPositionInfo"), "RelTime")) } catch (e: IOException) { null } else null)
      }
      val pasado = (System.currentTimeMillis() - reloj) / 1000.0
      reloj = System.currentTimeMillis()
      if (cambio != cambios) continue
      if (sit != antes) { Registro.i("dlna", "el aparato está en ${sit ?: "silencio"}${pos?.let { " (${it.toInt()} s)" } ?: ""}"); antes = sit }
      mudo = if (sit == null) mudo + 1 else 0
      if (mudo >= 12) { guardar(); return fallar("El aparato ha dejado de contestar. ¿Sigues en su wifi?") }
      if (sit == null) continue
      if (_estado.value.cargando && sit != "PLAYING" && sit != "PAUSED_PLAYBACK") {
        // Un salto en el convertido (o el arranque): todavía no ha empezado.
        // Un error suelto al abrir puede ser del envío anterior: cuenta si se repite.
        errores = if (sit == "ERROR") errores + 1 else 0
        if (errores >= 3 || System.currentTimeMillis() > limite) {
          if (otraManera(a, puedeCambiar)) { errores = 0; parado = 0; limite = System.currentTimeMillis() + 60_000; haSonado = false; continue }
          return fallar(puente?.fallo ?: "El aparato no ha podido reproducirlo")
        }
        if (sit == "STOPPED" || sit == "NO_MEDIA_PRESENT") parado++ else parado = 0
        if (parado == 8 && otraManera(a, puedeCambiar)) { parado = 0; limite = System.currentTimeMillis() + 60_000 }
        else if (parado >= 25) return fallar(puente?.fallo ?: "El aparato no ha podido reproducirlo")
        continue
      }
      when (sit) {
        "PLAYING", "PAUSED_PLAYBACK" -> {
          parado = 0
          limite = System.currentTimeMillis() + 60_000
          if (!haSonado) { haSonado = true; inicio = _estado.value.posicion }
          if (manera != Manera.ORIGINAL && _estado.value.posicion - inicio > 8) laQueVale = manera
          if (pos != null && relojDelVideo == null) relojDelVideo = esRelojDelVideo(pos, desfase)
          aCero = if (pos == 0.0 && sit == "PLAYING") aCero + 1 else 0
          // Sin posición (o clavada en cero), se cuenta con el reloj del móvil.
          val sinReloj = pos == null || aCero > 8
          _estado.update {
            val donde = if (!sinReloj) pos!! + (if (relojDelVideo == true) 0.0 else desfase) else if (sit == "PLAYING" && !it.cargando) it.posicion + pasado else it.posicion
            it.copy(cargando = false, enPausa = sit == "PAUSED_PLAYBACK", posicion = donde)
          }
          if (sit == "PLAYING" && System.currentTimeMillis() - guardado >= 15_000) { guardado = System.currentTimeMillis(); guardar() }
        }
        "STOPPED", "NO_MEDIA_PRESENT", "ERROR" -> if (++parado >= 2) {
          val e = _estado.value
          val acabado = e.duracion > 0 && e.posicion >= e.duracion - maxOf(20.0, e.duracion * 0.01)
          if (acabado) return terminar(app)
          // Abrió y se paró enseguida: no puede con el fichero.
          if (e.posicion - inicio < 8 && otraManera(a, puedeCambiar)) { errores = 0; parado = 0; haSonado = false; limite = System.currentTimeMillis() + 60_000; continue }
          guardar()
          Registro.i("dlna", "parado desde el aparato en ${e.posicion.toInt()} s")
          return soltar(puente?.fallo)
        }
      }
    }
  }

  /** El aparato no ha podido: se prueba de la siguiente forma que quede. El original, si no tocaba, es lo último (un HDR puede salir apagado). */
  private suspend fun otraManera(a: AparatoDlna, conOriginal: Boolean): Boolean {
    val i = info ?: return false
    if (manera == Manera.ORIGINAL && !conOriginal) return false
    if (manera == Manera.ORIGINAL) originalFallido = _estado.value.fileId
    val sePuede = conOriginal && i.size > 0 && i.video?.codec in setOf("h264", "hevc") && (i.container.contains("matroska") || i.container.contains("mp4"))
    val siguiente = (listOf(laQueVale, Manera.SEGUIDO, Manera.CON_TAMANO) + if (sePuede) listOf(Manera.ORIGINAL) else emptyList()).firstOrNull { it !in probadas } ?: return false
    Registro.w("dlna", "el aparato no puede con $manera: pruebo $siguiente")
    cargar(a, siguiente, _estado.value.posicion)
    return true
  }

  private suspend fun terminar(app: Context) {
    val e = _estado.value
    Registro.i("dlna", "ha llegado al final")
    try { Api.guardarProgreso(e.itemId, e.episodioId, 0.0, null, vista = true, extraId = e.fileId?.let(::extraDe)) } catch (x: Exception) { }
    val sig = if (e.episodioId == null || (e.fileId ?: 0) < 0) null else try {
      val orden = Api.ficha(e.itemId).episodes.sortedWith(compareBy({ it.season }, { it.episode }))
      val n = orden.indexOfFirst { it.id == e.episodioId }
      if (n < 0) null else orden.drop(n + 1).firstOrNull { it.ficheroId != null }
    } catch (x: Exception) { null }
    if (sig == null) return soltar(null)
    Registro.i("dlna", "encadenando el episodio ${sig.season}x${sig.episode}")
    withContext(Dispatchers.Main) { emitir(app, sig.ficheroId!!, e.itemId, sig.id, e.titulo, 0.0) }
  }

  private fun guardar() {
    val e = _estado.value
    if (e.fileId == null || e.posicion <= 5) return
    try {
      Api.guardarProgreso(e.itemId, e.episodioId, e.posicion, e.duracion.takeIf { it > 0 }, audio = e.audioId?.toString(), subtitulo = e.subtituloId ?: "off", extraId = extraDe(e.fileId))
    } catch (x: Exception) { /* al siguiente */ }
  }

  private fun fallar(motivo: String) {
    Registro.w("dlna", "no se pudo: $motivo")
    soltar(motivo)
  }

  /** Nada en marcha, pero el aparato sigue elegido. */
  private fun soltar(fallo: String?) {
    val e = _estado.value
    // Que el servidor deje ya de convertir, y no cuando se canse de esperar.
    if (e.fileId != null && !e.original) try { Api.texto("/api/play/${e.fileId}/hls/cerrar", "{}") } catch (x: Exception) { }
    puente?.cerrar()
    puente = null
    _estado.update { Estado(aparato = it.aparato, volumen = it.volumen, fallo = fallo) }
    Registro.enviarAhora()
  }

  private fun mandar(que: suspend (AparatoDlna) -> Unit) {
    val a = _estado.value.aparato ?: return
    ambito.launch {
      try { que(a) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
        Registro.w("dlna", "orden rechazada: ${e.message}")
        _estado.update { it.copy(fallo = "El aparato no ha hecho caso") }
      }
    }
  }

  fun pausaOSigue() = mandar { a ->
    val pausar = !_estado.value.enPausa
    turno.withLock { if (pausar) avt(a, "Pause") else avt(a, "Play", "Speed" to "1") }
    _estado.update { it.copy(enPausa = pausar, fallo = null) }
  }

  fun saltarA(s: Double) = mandar { a ->
    val e = _estado.value
    if (e.fileId == null || e.cargando) return@mandar
    val destino = s.coerceIn(0.0, maxOf(0.0, e.duracion - 5))
    Registro.i("dlna", "salto de ${e.posicion.toInt()} a ${destino.toInt()} s")
    if (e.original) {
      turno.withLock { avt(a, "Seek", "Unit" to "REL_TIME", "Target" to horaDe(destino)) }
      _estado.update { it.copy(posicion = destino, fallo = null) }
    } else {
      _estado.update { it.copy(cargando = true, posicion = destino) }
      cargar(a, manera, destino)
    }
  }

  private fun leerVolumen() {
    val a = _estado.value.aparato ?: return
    try {
      val v = AparatosDlna.orden(red ?: return, a.volumen ?: return, "RenderingControl", "GetVolume", "InstanceID" to "0", "Channel" to "Master")
      _estado.update { it.copy(volumen = etiqueta(v, "CurrentVolume")?.toIntOrNull()) }
    } catch (e: IOException) { /* no todos dejan */ }
  }

  fun volumen(cuanto: Int) = mandar { a ->
    val v = ((_estado.value.volumen ?: return@mandar) + cuanto).coerceIn(0, 100)
    AparatosDlna.orden(red ?: return@mandar, a.volumen ?: return@mandar, "RenderingControl", "SetVolume", "InstanceID" to "0", "Channel" to "Master", "DesiredVolume" to "$v")
    _estado.update { it.copy(volumen = v) }
  }

  /** Parar. Con `desconectar`, además, lo siguiente vuelve a verse en el móvil. */
  fun parar(desconectar: Boolean = false) {
    val a = _estado.value.aparato ?: return
    val habia = _estado.value.fileId != null
    tarea?.cancel()
    ambito.launch {
      if (habia) { guardar(); try { avt(a, "Stop") } catch (e: IOException) { } }
      soltar(null)
      if (desconectar) _estado.value = Estado()
    }
  }
}

/** ¿Vale la pena probar con el fichero tal cual? Una tele por DLNA no avisa de que no sabe HDR: sale gris, y eso no se detecta. */
internal fun convieneOriginal(i: InfoReproduccion, audio: PistaAudio?, calidad: Calidad): Boolean {
  val v = i.video ?: return false
  if (i.size <= 0 || v.codec !in setOf("h264", "hevc") || !v.hdr.isNullOrEmpty()) return false
  if (!(i.container.contains("matroska") || i.container.contains("mp4"))) return false
  if (calidad.altura > 0 && v.height > calidad.altura * 1.08) return false
  if (calidad.kbps > 0 && i.bitrate > calidad.kbps * 1150L) return false
  val c = audio?.codec?.lowercase() ?: return false
  // No se le puede decir qué idioma poner; con el primero del fichero lo normal es que acierte.
  return audio.id == i.audio.firstOrNull()?.id && (c == "aac" || c == "ac3" || c == "mp3" || c.startsWith("eac3"))
}

/** Recién empezado, el aparato dice unos pocos segundos; si dice ya los del punto pedido, está leyendo la hora del vídeo. */
internal fun esRelojDelVideo(primera: Double, desfase: Double) = desfase > 30 && primera >= desfase - 5

/** La variante de más resolución de una lista maestra. */
internal fun mejorVariante(m3u8: String): String? {
  val l = m3u8.lines().map { it.trim() }
  return l.indices.filter { l[it].startsWith("#EXT-X-STREAM-INF") && it + 1 < l.size }
    .maxByOrNull { Regex("[:,]BANDWIDTH=(\\d+)").find(l[it])?.groupValues?.get(1)?.toLong() ?: 0 }?.let { l[it + 1] }
}

/** Sitio de sobra para un trozo, en bytes y en paquetes enteros de TS: lo que pesa a la velocidad máxima anunciada, con margen. */
internal fun huecoPara(maestra: String, variante: String, dura: Double): Int {
  val l = maestra.lines().map { it.trim() }
  val bits = l.getOrNull(l.indexOf(variante) - 1)?.let { Regex("[:,]BANDWIDTH=(\\d+)").find(it) }?.groupValues?.get(1)?.toDoubleOrNull() ?: 12_000_000.0
  return (bits / 8 * dura * 1.7 / 188).toInt().coerceAtLeast(2_000) * 188
}

internal fun leerLista(m3u8: String): List<Pair<String, Double>> {
  val r = ArrayList<Pair<String, Double>>()
  var dura = 0.0
  for (x in m3u8.lines().map { it.trim() }) when {
    x.startsWith("#EXTINF:") -> dura = x.drop(8).substringBefore(',').toDoubleOrNull() ?: 0.0
    x.isNotEmpty() && !x.startsWith("#") -> r.add(x to dura)
  }
  return r
}

internal fun resolver(lista: String, ruta: String): String =
  if (ruta.startsWith("http") || ruta.startsWith("/")) ruta else java.net.URI("http://x$lista").resolve(ruta).let { it.rawPath + (it.rawQuery?.let { q -> "?$q" } ?: "") }

/** Mantiene vivo el puente con la pantalla apagada: sin esto Android corta la red a los pocos minutos y la tele se para. */
class EnvioDlna : Service() {
  private val ambito = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private var despierto: PowerManager.WakeLock? = null
  private var wifi: WifiManager.WifiLock? = null

  override fun onBind(i: Intent?): IBinder? = null

  @Suppress("DEPRECATION")
  override fun onCreate() {
    super.onCreate()
    vivo = true
    Ajustes.iniciar(this)
    getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CANAL, "Enviando a la tele", NotificationManager.IMPORTANCE_LOW))
    alFrente(aviso(Dlna.estado.value))
    despierto = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mediawatch:dlna").apply { acquire(6 * 3600_000L) }
    wifi = applicationContext.getSystemService(WifiManager::class.java).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "mediawatch:dlna").apply { acquire() }
    ambito.launch {
      var antes: Triple<String, Boolean, Boolean>? = null
      Dlna.estado.collect { e ->
        if (e.fileId == null) { stopSelf(); return@collect }
        val ahora = Triple(e.titulo, e.enPausa, e.cargando)
        if (ahora != antes) { antes = ahora; getSystemService(NotificationManager::class.java).notify(AVISO, aviso(e)) }
      }
    }
  }

  private fun alFrente(n: Notification) =
    ServiceCompat.startForeground(this, AVISO, n, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)

  private fun aviso(e: Dlna.Estado): Notification {
    val quietos = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    fun boton(accion: String) = PendingIntent.getService(this, accion.hashCode(), Intent(this, EnvioDlna::class.java).setAction(accion), quietos)
    return NotificationCompat.Builder(this, CANAL)
      .setSmallIcon(R.drawable.ic_aviso)
      .setContentTitle(e.titulo.ifEmpty { "Media Watch" })
      .setContentText((if (e.cargando) "Abriendo en " else if (e.enPausa) "En pausa en " else "Viéndose en ") + (e.aparato?.nombre ?: "la tele"))
      .setContentIntent(PendingIntent.getActivity(this, 0, Intent(this, ControlDlna::class.java), quietos))
      .addAction(0, if (e.enPausa) "Seguir" else "Pausa", boton(PAUSA))
      .addAction(0, "Parar", boton(PARAR))
      .setOngoing(true).setSilent(true).setOnlyAlertOnce(true)
      .build()
  }

  override fun onStartCommand(i: Intent?, marcas: Int, id: Int): Int {
    alFrente(aviso(Dlna.estado.value))
    when (i?.action) {
      PAUSA -> Dlna.pausaOSigue()
      PARAR -> Dlna.parar()
    }
    // Si Android mata el proceso se ha perdido el puente: no hay nada que retomar.
    if (Dlna.estado.value.fileId == null) stopSelf()
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    vivo = false
    ambito.coroutineContext[Job]?.cancel()
    try { despierto?.release() } catch (e: RuntimeException) { }
    try { wifi?.release() } catch (e: RuntimeException) { }
    super.onDestroy()
  }

  companion object {
    @Volatile var vivo = false
      private set
    private const val CANAL = "envio"
    private const val AVISO = 4102
    private const val PAUSA = "casa.tvwatch.dlna.PAUSA"
    private const val PARAR = "casa.tvwatch.dlna.PARAR"
  }
}

/**
 * El botón de enviar. Es el de Google; si en la red hay aparatos DLNA, antes pregunta a cuál. Sin ninguno se comporta
 * exactamente igual que siempre.
 */
class BotonDeEnvio(contexto: Context) : androidx.mediarouter.app.MediaRouteButton(contexto) {
  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    Dlna.buscar(context)
  }

  override fun performClick(): Boolean {
    val e = Dlna.estado.value
    val lista = Dlna.encontrados
    if (e.aparato == null && (lista.isEmpty() || Cast.emitiendo(context))) { Dlna.buscar(context, siempre = true); return super.performClick() }
    if (e.fileId != null) { context.startActivity(Intent(context, ControlDlna::class.java)); return true }
    val nombres = lista.filter { it.avt != e.aparato?.avt }
    val opciones = (if (e.aparato != null) listOf("Dejar de enviar a ${e.aparato.nombre}") else emptyList()) + nombres.map { "${it.nombre} (DLNA)" } + "Chromecast…"
    androidx.appcompat.app.AlertDialog.Builder(context)
      .setTitle("Ver en otra pantalla")
      .setItems(opciones.toTypedArray()) { _, n ->
        val k = if (e.aparato != null) n - 1 else n
        when {
          k < 0 -> Dlna.parar(desconectar = true)
          k < nombres.size -> {
            Dlna.conectar(context, nombres[k])
            Toast.makeText(context, "Lo que reproduzcas se verá en ${nombres[k].nombre}", Toast.LENGTH_LONG).show()
          }
          else -> { if (e.aparato != null) Dlna.parar(desconectar = true); super.performClick() }
        }
      }
      .setNegativeButton("Cancelar", null)
      .show()
    Dlna.buscar(context, siempre = true)
    return true
  }
}
