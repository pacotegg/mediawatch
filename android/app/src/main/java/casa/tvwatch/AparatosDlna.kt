package casa.tvwatch

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import casa.tvwatch.datos.Registro
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.SocketTimeoutException
import java.net.URL

/*
 * Lo justo de UPnP para manejar un reproductor DLNA: buscarlo en la red y mandarle órdenes. A mano y no con una biblioteca:
 * son cinco órdenes, y las que hay (Cling, jUPnP) están abandonadas o pesan más que todo el resto del envío.
 */

/** Un reproductor de la red: `avt` lo maneja, `volumen` (si está) le cambia el sonido y `formatos` dice qué lee. */
data class AparatoDlna(val nombre: String, val modelo: String, val avt: String, val volumen: String?, val conexiones: String?)

/** La red de casa por la que se llega al aparato, y la dirección del móvil en ella. */
class RedLocal(val red: Network, val ip: Inet4Address)

class FalloDlna(val codigo: Int, mensaje: String) : IOException(mensaje)

internal fun escaparXml(t: String) = t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;").replace("'", "&apos;")

internal fun leerXml(t: String) =
  t.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&#39;", "'").replace("&amp;", "&")

internal fun etiqueta(xml: String, nombre: String): String? =
  Regex("<(?:\\w+:)?$nombre(?:\\s[^>]*)?>(.*?)</(?:\\w+:)?$nombre>", RegexOption.DOT_MATCHES_ALL).find(xml)?.groupValues?.get(1)?.trim()?.let(::leerXml)

/** «1:02:03.5» en segundos; null si el aparato no lo sabe («NOT_IMPLEMENTED»). */
internal fun segundosDe(t: String?): Double? {
  val p = t?.trim()?.split(":") ?: return null
  if (p.size != 3) return null
  return (p[0].toIntOrNull() ?: return null) * 3600.0 + (p[1].toIntOrNull() ?: return null) * 60 + (p[2].toDoubleOrNull() ?: return null)
}

internal fun horaDe(s: Double): String {
  val t = s.toLong().coerceAtLeast(0)
  return "%d:%02d:%02d".format(java.util.Locale.ROOT, t / 3600, t % 3600 / 60, t % 60)
}

/** La ficha del aparato. Null si no es un reproductor. */
internal fun leerAparato(xml: String, direccion: String): AparatoDlna? {
  val base = URL(etiqueta(xml, "URLBase")?.takeIf { it.isNotBlank() } ?: direccion)
  val servicios = Regex("<service>(.*?)</service>", RegexOption.DOT_MATCHES_ALL).findAll(xml).map { it.groupValues[1] }.toList()
  fun control(tipo: String) = servicios.firstOrNull { etiqueta(it, "serviceType")?.contains(":$tipo:") == true }
    ?.let { etiqueta(it, "controlURL") }?.takeIf { it.isNotBlank() }?.let { URL(base, it).toString() }
  val avt = control("AVTransport") ?: return null
  return AparatoDlna(etiqueta(xml, "friendlyName") ?: "Aparato DLNA", etiqueta(xml, "modelName").orEmpty(), avt, control("RenderingControl"), control("ConnectionManager"))
}

/** La descripción que acompaña al vídeo. Muchos aparatos rechazan un envío sin ella. */
object Didl {
  private const val MARCAS = "DLNA.ORG_FLAGS=01700000000000000000000000000000"
  const val ORIGINAL = "DLNA.ORG_OP=01;DLNA.ORG_CI=0;$MARCAS"
  const val CON_TAMANO = "DLNA.ORG_OP=01;DLNA.ORG_CI=1;$MARCAS"
  const val CONVERTIDO = "DLNA.ORG_OP=00;DLNA.ORG_CI=1;$MARCAS"

  fun de(titulo: String, url: String, tipo: String, extra: String, bytes: Long?, duracion: Double): String =
    "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\">" +
      "<item id=\"1\" parentID=\"0\" restricted=\"1\"><dc:title>${escaparXml(titulo)}</dc:title><upnp:class>object.item.videoItem.movie</upnp:class>" +
      "<res protocolInfo=\"http-get:*:$tipo:$extra\"" + (if (bytes != null) " size=\"$bytes\"" else "") +
      (if (duracion > 0) " duration=\"${horaDe(duracion)}.000\"" else "") + ">${escaparXml(url)}</res></item></DIDL-Lite>"
}

object AparatosDlna {

  /** La wifi (o el cable), aunque los datos móviles o una VPN sean la salida por defecto. */
  @Suppress("DEPRECATION")
  fun redLocal(c: Context): RedLocal? {
    val cm = c.getSystemService(ConnectivityManager::class.java) ?: return null
    for (n in cm.allNetworks) {
      val cap = cm.getNetworkCapabilities(n) ?: continue
      if (cap.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue
      if (!cap.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && !cap.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) continue
      val ip = cm.getLinkProperties(n)?.linkAddresses?.map { it.address }?.filterIsInstance<Inet4Address>()?.firstOrNull() ?: continue
      return RedLocal(n, ip)
    }
    return null
  }

  /** Pregunta a la red y espera las respuestas. Bloquea unos 4 segundos: nunca desde el hilo principal. */
  fun buscar(red: RedLocal): List<AparatoDlna> {
    val fichas = LinkedHashSet<String>()
    DatagramSocket(null).use { s ->
      try { red.red.bindSocket(s) } catch (e: IOException) { /* con una VPN no siempre deja; la dirección de abajo basta */ }
      s.bind(InetSocketAddress(red.ip, 0))
      val grupo = InetAddress.getByName("239.255.255.250")
      fun preguntar() {
        for (que in listOf("urn:schemas-upnp-org:device:MediaRenderer:1", "urn:schemas-upnp-org:service:AVTransport:1")) {
          val m = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: $que\r\n\r\n".toByteArray()
          s.send(DatagramPacket(m, m.size, grupo, 1900))
        }
      }
      val fin = System.currentTimeMillis() + 4_000
      var repeticiones = 0
      val b = ByteArray(4096)
      while (System.currentTimeMillis() < fin) {
        // Tres veces: por wifi estos avisos se pierden con facilidad.
        if (repeticiones < 3 && System.currentTimeMillis() >= fin - 4_000 + repeticiones * 800L) { preguntar(); repeticiones++ }
        s.soTimeout = 300
        try {
          val p = DatagramPacket(b, b.size)
          s.receive(p)
          Regex("(?im)^location:\\s*(http://\\S+)").find(String(p.data, 0, p.length))?.let { fichas.add(it.groupValues[1]) }
        } catch (e: SocketTimeoutException) { }
      }
    }
    return fichas.mapNotNull { dir ->
      try {
        // Solo direcciones de la propia red: cualquiera puede contestar a la pregunta.
        val quien = InetAddress.getByName(URL(dir).host)
        if (!quien.isSiteLocalAddress && !quien.isLinkLocalAddress) return@mapNotNull null
        leerAparato(pedir(red, dir, null, null), dir)
      } catch (e: Exception) {
        Registro.w("dlna", "no se pudo leer la ficha de un aparato: ${e.javaClass.simpleName}: ${e.message} · por la wifi=${dejaPorLaWifi(red)}")
        null
      }
    }.distinctBy { it.avt }
  }

  /** Con una VPN encendida, Android no deja a las demás apps elegir la wifi (EPERM): entonces se va por donde vaya el móvil. */
  private fun dejaPorLaWifi(red: RedLocal): Boolean =
    try { java.net.Socket().use { red.red.bindSocket(it) }; true } catch (e: IOException) { false }

  private fun pedir(red: RedLocal, direccion: String, accion: String?, cuerpo: String?): String {
    val c = (if (dejaPorLaWifi(red)) red.red.openConnection(URL(direccion)) else URL(direccion).openConnection(java.net.Proxy.NO_PROXY)) as HttpURLConnection
    try {
      c.connectTimeout = 4_000
      c.readTimeout = 10_000
      c.setRequestProperty("Connection", "close")
      if (cuerpo != null) {
        c.requestMethod = "POST"
        c.doOutput = true
        c.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"")
        c.setRequestProperty("SOAPACTION", "\"$accion\"")
        c.outputStream.use { it.write(cuerpo.toByteArray()) }
      }
      val bien = c.responseCode in 200..299
      val texto = (if (bien) c.inputStream else c.errorStream)?.use { e ->
        val b = java.io.ByteArrayOutputStream()
        val t = ByteArray(8192)
        while (b.size() < 512 * 1024) { val n = e.read(t); if (n < 0) break; b.write(t, 0, n) }
        b.toString("UTF-8")
      }.orEmpty()
      if (!bien) throw FalloDlna(etiqueta(texto, "errorCode")?.toIntOrNull() ?: c.responseCode, etiqueta(texto, "errorDescription") ?: "error ${c.responseCode}")
      return texto
    } finally { c.disconnect() }
  }

  /** Una orden al aparato. Devuelve la respuesta en XML, o `FalloDlna` con el código que dé. */
  fun orden(red: RedLocal, direccion: String, servicio: String, accion: String, vararg datos: Pair<String, String>): String {
    val tipo = "urn:schemas-upnp-org:service:$servicio:1"
    val cuerpo = "<?xml version=\"1.0\" encoding=\"utf-8\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" " +
      "s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body><u:$accion xmlns:u=\"$tipo\">" +
      datos.joinToString("") { (k, v) -> "<$k>${escaparXml(v)}</$k>" } + "</u:$accion></s:Body></s:Envelope>"
    return pedir(red, direccion, "$tipo#$accion", cuerpo)
  }

  /** Los tipos de vídeo que el aparato dice leer. Vacío si no lo dice. */
  fun formatos(red: RedLocal, a: AparatoDlna): Set<String> = try {
    a.conexiones?.let { orden(red, it, "ConnectionManager", "GetProtocolInfo") }?.let { etiqueta(it, "Sink") }.orEmpty()
      .split(",").mapNotNull { it.split(":").getOrNull(2)?.trim()?.lowercase() }.filter { it.startsWith("video/") || it == "*" }.toSortedSet()
  } catch (e: IOException) { emptySet() }
}
