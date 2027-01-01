package casa.tvwatch

import casa.tvwatch.datos.Ajustes
import casa.tvwatch.datos.Api
import casa.tvwatch.datos.Registro
import casa.tvwatch.datos.Servidor
import okhttp3.Request
import okhttp3.Response
import java.io.BufferedInputStream
import java.io.IOException
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit

/*
 * El puente entre el servidor y un aparato DLNA.
 *
 * Un decodificador viejo no entiende `https` y su dirección viaja sin cifrar, así que ni puede pedirle el vídeo al servidor
 * ni se le puede dar la sesión. El móvil abre un servidor mínimo en la wifi, con una ruta al azar, y va pasando lo que pide
 * el aparato. No se guarda nada en el móvil.
 */

/** «bytes=a-b» sobre un fichero de `total` bytes; null si no se puede servir. */
internal fun leerRango(cabecera: String, total: Long): LongRange? {
  val m = Regex("^bytes=(\\d*)-(\\d*)$").find(cabecera.trim()) ?: return null
  val (a, b) = m.destructured
  if (a.isEmpty()) {
    val n = b.toLongOrNull() ?: return null
    return if (n <= 0 || total <= 0) null else maxOf(0L, total - n) until total
  }
  val desde = a.toLongOrNull() ?: return null
  val hasta = if (b.isEmpty()) total - 1 else minOf(b.toLongOrNull() ?: return null, total - 1)
  return if (desde >= total || hasta < desde) null else desde..hasta
}

/** El trozo en un sitio de tamaño fijo: lo que sobra, paquetes vacíos de TS, que los reproductores ignoran. `hueco` es múltiplo de 188. */
internal fun rellenar(trozo: ByteArray, hueco: Int): ByteArray {
  val b = trozo.copyOf(hueco)
  var p = minOf(trozo.size, hueco)
  while (p < hueco) {
    b[p] = 0x47; b[p + 1] = 0x1F; b[p + 2] = 0xFF.toByte(); b[p + 3] = 0x10
    b.fill(0xFF.toByte(), p + 4, p + 188)
    p += 188
  }
  return b
}

class PuenteDlna(private val ip: InetAddress) {

  /** Lo que se está sirviendo. Solo uno: al cambiar, lo anterior deja de contestar. */
  sealed class Contenido(val tipo: String, val extension: String) {
    val ruta = "/" + UUID.randomUUID().toString().replace("-", "") + "." + extension

    /** El fichero tal cual: se puede pedir por trozos, y el aparato salta solo. */
    class Original(val fileId: Int, val bytes: Long, tipo: String, extension: String) : Contenido(tipo, extension)

    /**
     * Convertido: los trozos del HLS uno detrás de otro forman un TS seguido. Para saltar se vuelve a empezar.
     * Con `hueco`, cada trozo ocupa justo esos bytes (lo que sobra son paquetes vacíos de TS): así tiene un tamaño conocido de antemano y se
     * puede pedir desde cualquier byte, como si fuera un fichero.
     */
    class Trozos(val rutas: List<String>, tipo: String, val hueco: Int = 0) : Contenido(tipo, "ts") {
      val bytes: Long get() = hueco.toLong() * rutas.size
      val bajando = java.util.concurrent.ConcurrentHashMap<Int, Future<ByteArray?>>()
    }
  }

  private val http = Api.http.newBuilder().readTimeout(60, TimeUnit.SECONDS).build()
  private val hilos = Executors.newCachedThreadPool { r -> Thread(r, "puente-dlna").apply { isDaemon = true } }
  private val escucha = ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress(ip, 0)) }

  @Volatile private var actual: Contenido? = null
  @Volatile private var cerrado = false

  /** Lo último que salió mal al pedírselo al servidor, para decirlo en pantalla. */
  @Volatile var fallo: String? = null
    private set

  init {
    hilos.execute {
      while (!cerrado) {
        val s = try { escucha.accept() } catch (e: IOException) { break }
        hilos.execute { s.use { try { atender(it) } catch (e: Exception) { /* el aparato colgó: lo normal al saltar o parar */ } } }
      }
    }
  }

  fun servir(c: Contenido): String {
    fallo = null
    actual = c
    return "http://${ip.hostAddress}:${escucha.localPort}${c.ruta}"
  }

  fun cerrar() {
    cerrado = true
    actual = null
    try { escucha.close() } catch (e: IOException) { }
    hilos.shutdownNow()
  }

  private fun atender(s: Socket) {
    s.soTimeout = 15_000
    val lineas = leerCabeceras(BufferedInputStream(s.getInputStream())) ?: return
    val salida = s.getOutputStream()
    val peticion = lineas.first().split(" ")
    val cab = lineas.drop(1).mapNotNull { l -> l.indexOf(':').takeIf { it > 0 }?.let { l.take(it).trim().lowercase() to l.drop(it + 1).trim() } }.toMap()
    val c = actual
    if (peticion.size < 2 || c == null || peticion[1] != c.ruta) return responder(salida, "404 Not Found")
    val soloCabeceras = peticion[0] == "HEAD"
    if (!soloCabeceras && peticion[0] != "GET") return responder(salida, "405 Method Not Allowed")
    val otras = cab.filterKeys { it !in setOf("range", "user-agent", "host", "connection") }.entries.joinToString(" ") { "${it.key}=${it.value.take(40)}" }
    Registro.i("dlna", "el aparato pide ${peticion[0]} ${cab["range"] ?: "todo"} · ${cab["user-agent"]?.take(60) ?: "sin nombre"}" + if (otras.isEmpty()) "" else " · $otras")
    when (c) {
      is Contenido.Original -> original(c, cab["range"], soloCabeceras, salida)
      is Contenido.Trozos -> trozos(c, cab["range"], soloCabeceras, salida)
    }
  }

  private fun leerCabeceras(e: BufferedInputStream): List<String>? {
    val b = StringBuilder()
    while (b.length < 16_384) {
      val c = e.read()
      if (c < 0) return null
      b.append(c.toChar())
      if (b.endsWith("\r\n\r\n")) return b.toString().trim().split("\r\n")
    }
    return null
  }

  private fun responder(o: OutputStream, estado: String, vararg cabeceras: String) {
    val texto = buildString {
      append("HTTP/1.1 ").append(estado).append("\r\nConnection: close\r\nServer: Android UPnP/1.0 MediaWatch\r\n")
      for (c in cabeceras) append(c).append("\r\n")
      if (estado[0] == '4' || estado[0] == '5') append("Content-Length: 0\r\n")
      append("\r\n")
    }
    o.write(texto.toByteArray(Charsets.ISO_8859_1))
    o.flush()
  }

  private fun pedir(ruta: String, rango: String? = null): Response =
    http.newCall(
      Request.Builder().url(if (ruta.startsWith("http")) ruta else Servidor.base() + ruta)
        .apply {
          Ajustes.token?.let { header("Authorization", "Bearer $it") }
          if (rango != null) header("Range", rango)
        }.build(),
    ).execute()

  private fun original(c: Contenido.Original, rango: String?, soloCabeceras: Boolean, o: OutputStream) {
    val r = if (rango == null) 0 until c.bytes else leerRango(rango, c.bytes)
      ?: return responder(o, "416 Range Not Satisfiable", "Content-Range: bytes */${c.bytes}")
    val cabeceras = arrayOf(
      "Content-Type: ${c.tipo}", "Accept-Ranges: bytes", "Content-Length: ${r.last - r.first + 1}",
      "transferMode.dlna.org: Streaming", "contentFeatures.dlna.org: ${Didl.ORIGINAL}",
    ) + (if (rango != null) arrayOf("Content-Range: bytes ${r.first}-${r.last}/${c.bytes}") else emptyArray())
    val estado = if (rango != null) "206 Partial Content" else "200 OK"
    if (soloCabeceras) return responder(o, estado, *cabeceras)

    var sitio = r.first
    var intentos = 0
    var empezado = false
    val trozo = ByteArray(128 * 1024)
    while (sitio <= r.last && actual === c) {
      val antes = sitio
      try {
        pedir("/api/play/${c.fileId}/stream?raw=1", "bytes=$sitio-${r.last}").use { resp ->
          // Sin 206 no es el fichero, sino algo rehecho por tubería: las cuentas de los trozos no valdrían.
          if (resp.code != 206) {
            fallo = mensajeDe(resp)
            Registro.w("dlna", "el servidor contesta ${resp.code} al original: $fallo")
            if (!empezado) responder(o, "503 Service Unavailable")
            return
          }
          if (!empezado) { responder(o, estado, *cabeceras); empezado = true }
          val e = resp.body!!.byteStream()
          while (actual === c) {
            val n = e.read(trozo)
            if (n < 0) break
            try { o.write(trozo, 0, n) } catch (x: IOException) { return }
            sitio += n
          }
        }
      } catch (e: IOException) {
        Registro.w("dlna", "se cortó la línea con el servidor en el byte $sitio: ${e.javaClass.simpleName}")
      }
      // Se sigue donde iba; solo se cuenta como intento fallido si no ha avanzado nada.
      intentos = if (sitio > antes) 0 else intentos + 1
      if (sitio <= r.last) {
        if (intentos >= 6) { fallo = "Se ha perdido la conexión con el servidor"; if (!empezado) responder(o, "503 Service Unavailable"); return }
        Thread.sleep(700)
      }
    }
    o.flush()
  }

  /** El trozo `i`, bajado una sola vez. Se guardan el primero (hay aparatos que miran el principio y vuelven a empezar) y los de alrededor. */
  private fun trozo(c: Contenido.Trozos, i: Int): Future<ByteArray?> {
    c.bajando.keys.filter { it != 0 && (it < i - 1 || it > i + 1) }.forEach { c.bajando.remove(it) }
    return c.bajando.computeIfAbsent(i) { n -> hilos.submit(Callable { bajar(c, n) }) }
  }

  /** Espera a tener el principio. False si el servidor no lo ha dado. */
  fun tenerListo(c: Contenido.Trozos): Boolean =
    try { trozo(c, 0).get(60, TimeUnit.SECONDS) != null } catch (e: java.util.concurrent.TimeoutException) { false }

  private fun trozos(c: Contenido.Trozos, rango: String?, soloCabeceras: Boolean, o: OutputStream) {
    val conTamano = c.hueco > 0
    if (!conTamano && rango != null && !rango.trim().startsWith("bytes=0-")) return responder(o, "416 Range Not Satisfiable")
    val r = if (!conTamano) 0L..Long.MAX_VALUE - 1 else if (rango == null) 0L until c.bytes else leerRango(rango, c.bytes)
      ?: return responder(o, "416 Range Not Satisfiable", "Content-Range: bytes */${c.bytes}")
    val cabeceras = arrayOf("Content-Type: ${c.tipo}", "transferMode.dlna.org: Streaming") +
      (if (conTamano) arrayOf("Accept-Ranges: bytes", "Content-Length: ${r.last - r.first + 1}", "contentFeatures.dlna.org: ${Didl.CON_TAMANO}")
      else arrayOf("Accept-Ranges: none", "contentFeatures.dlna.org: ${Didl.CONVERTIDO}")) +
      (if (conTamano && rango != null) arrayOf("Content-Range: bytes ${r.first}-${r.last}/${c.bytes}") else emptyArray())
    val estado = if (conTamano && rango != null) "206 Partial Content" else "200 OK"
    if (soloCabeceras) return responder(o, estado, *cabeceras)
    var i = if (conTamano) (r.first / c.hueco).toInt() else 0
    var salta = if (conTamano) (r.first % c.hueco).toInt() else 0
    var faltan = r.last - r.first + 1
    var dados = 0L
    val desde = System.currentTimeMillis()
    try {
      while (i < c.rutas.size && faltan > 0) {
        val crudo = trozo(c, i).get()
        // Si al servidor no le sale, que no se quede el fallo guardado.
        if (crudo == null) c.bajando.remove(i)
        if (crudo == null || actual !== c) { if (dados == 0L) responder(o, "503 Service Unavailable"); return }
        // Uno por delante: mientras el aparato recibe un trozo, ya se está pidiendo el siguiente.
        if (i + 1 < c.rutas.size) trozo(c, i + 1)
        val datos = if (conTamano) rellenar(crudo, c.hueco) else crudo
        if (conTamano && crudo.size > c.hueco) Registro.w("dlna", "el trozo $i no cabe: ${crudo.size} de ${c.hueco}")
        if (dados == 0L) responder(o, estado, *cabeceras)
        val n = minOf((datos.size - salta).toLong(), faltan).toInt()
        o.write(datos, salta, n)
        dados += n
        faltan -= n
        salta = 0
        i++
      }
      o.flush()
    } catch (e: IOException) {
      if (actual === c) Registro.i("dlna", "el aparato cuelga con ${dados / 1024} KB entregados en ${System.currentTimeMillis() - desde} ms")
    }
  }

  private fun bajar(c: Contenido.Trozos, i: Int): ByteArray? {
    repeat(4) { intento ->
      if (actual !== c) return null
      try {
        pedir(c.rutas[i]).use { r ->
          if (r.isSuccessful) return r.body!!.bytes()
          fallo = mensajeDe(r)
          Registro.w("dlna", "trozo $i: ${r.code} $fallo")
        }
      } catch (e: IOException) {
        fallo = "Se ha perdido la conexión con el servidor"
        Registro.w("dlna", "trozo $i: ${e.javaClass.simpleName}")
      }
      Thread.sleep(700L * (intento + 1))
    }
    return null
  }

  private fun mensajeDe(r: Response): String {
    if (r.isSuccessful) return "El servidor no puede mandar este fichero tal cual"
    val t = try { r.body?.string().orEmpty().take(2_000) } catch (e: IOException) { "" }
    return Regex("\"error\"\\s*:\\s*\"([^\"]+)\"").find(t)?.groupValues?.get(1) ?: "El servidor ha contestado ${r.code}"
  }
}
