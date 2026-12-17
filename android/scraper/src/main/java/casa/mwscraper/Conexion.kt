package casa.mwscraper

import android.content.Context
import android.webkit.CookieManager
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Por dónde se llega al servidor: la dirección de casa (http) o la de fuera (https, por el proxy).
 *
 * Solo hay que escribir la de casa: la de fuera la dice el servidor cuando se le pregunta desde dentro. La sesión es una sola; las dos direcciones
 * son sitios distintos para el WebView, así que su galleta se pone en la que se vaya a usar.
 */
object Conexion {
  private const val GALLETA = "cineteca_session"
  private val hilos by lazy { Executors.newCachedThreadPool { r -> Thread(r).apply { isDaemon = true } } }

  /** La que está en uso; vacía hasta que se elige. */
  @Volatile var base = ""

  private fun prefs(c: Context) = c.getSharedPreferences("mwscraper", Context.MODE_PRIVATE)
  fun casa(c: Context) = prefs(c).getString("casa", "") ?: ""
  fun fuera(c: Context) = prefs(c).getString("fuera", "") ?: ""
  fun guardar(c: Context, casa: String, fuera: String) = prefs(c).edit().putString("casa", casa).putString("fuera", fuera).apply()

  /** «192.168.1.10» → http y puerto del servidor; «tv.ejemplo.org» → https sin puerto. Vacío si no se entiende. */
  fun normalizar(texto: String): String {
    val t = texto.trim().trimEnd('/')
    if (t.isEmpty()) return ""
    val sitio = t.substringAfter("://").substringBefore('/')
    if (!Regex("""[A-Za-z0-9.-]+(:\d{1,5})?""").matches(sitio)) return ""
    val nombre = sitio.substringBefore(':')
    val dominio = nombre.contains('.') && nombre.any { it.isLetter() } && !nombre.endsWith(".local")
    val esquema = when {
      t.startsWith("http://") -> "http://"
      t.startsWith("https://") || dominio -> "https://"
      else -> "http://"
    }
    return esquema + sitio + if (dominio || sitio.contains(':')) "" else ":8730"
  }

  /** ¿Contesta ahí un Media Watch? De paso aprende la dirección de fuera. No manda la sesión: aún no se sabe quién hay. */
  fun probar(c: Context, direccion: String, espera: Int = 2500): Boolean {
    if (direccion.isEmpty()) return false
    return try {
      val j = JSONObject(leer(abrir("$direccion/api/servidor", espera)))
      if (j.optString("nombre") != "Media Watch") return false
      val publica = normalizar(j.optString("publica"))
      if (publica.isNotEmpty() && fuera(c).isEmpty()) guardar(c, casa(c), publica)
      true
    } catch (_: Exception) {
      false
    }
  }

  /** La que se va a usar desde ahora, o null si no se llega por ninguna. */
  fun elegir(c: Context): String? = mejor(c)?.also { base = it }

  /** Las dos a la vez; la de casa gana si contesta pronto. */
  fun mejor(c: Context): String? {
    val casa = casa(c)
    val fuera = fuera(c)
    val porCasa = hilos.submit(Callable { probar(c, casa) })
    val porFuera = hilos.submit(Callable { fuera != casa && probar(c, fuera, 8000) })
    return when {
      runCatching { porCasa.get(4, TimeUnit.SECONDS) }.getOrDefault(false) -> casa
      runCatching { porFuera.get(10, TimeUnit.SECONDS) }.getOrDefault(false) -> fuera
      else -> null
    }
  }

  /** Apunta la sesión que tenga ahora el WebView (o que ya no la hay: se ha cerrado). */
  fun recordarSesion(c: Context) {
    if (base.isEmpty()) return
    val galletas = CookieManager.getInstance()
    val valor = galletas.getCookie(base)?.split(';')?.map { it.trim() }?.firstOrNull { it.startsWith("$GALLETA=") }?.substringAfter('=') ?: ""
    if (valor != sesion(c)) prefs(c).edit().putString("sesion", valor).apply()
    galletas.flush()
  }

  fun ponerSesion(c: Context) {
    val s = sesion(c)
    if (s.isEmpty()) return
    val segura = if (base.startsWith("https://")) "; Secure" else ""
    CookieManager.getInstance().setCookie(base, "$GALLETA=$s; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax$segura")
  }

  private fun sesion(c: Context) = prefs(c).getString("sesion", "") ?: ""
  fun haySesion(c: Context) = sesion(c).isNotEmpty()

  class SinPermiso : IOException("La sesión ya no vale")

  /** GET con la sesión. Si la dirección en uso no responde (se ha salido de casa a medio trabajo), prueba la otra. */
  fun pedir(c: Context, ruta: String): String {
    val sitios = listOf(base, casa(c), fuera(c)).filter { it.isNotEmpty() }.distinct()
    var ultimo: IOException = IOException("Sin dirección del servidor")
    for ((i, sitio) in sitios.withIndex()) {
      try {
        // La sesión solo se manda a quien se acaba de identificar como el servidor.
        if (i > 0 && !probar(c, sitio)) continue
        return leer(abrir(sitio + ruta, 8000).apply { setRequestProperty("Cookie", "$GALLETA=${sesion(c)}") })
      } catch (e: SinPermiso) {
        throw e
      } catch (e: IOException) {
        ultimo = e
      }
    }
    throw ultimo
  }

  /** Lo mismo sin la app abierta: se busca por dónde se llega ahora, sin cambiar la dirección que esté usando la pantalla. */
  fun pedirDeFondo(c: Context, ruta: String): String {
    val sitio = mejor(c) ?: throw IOException("No se llega al servidor")
    return leer(abrir(sitio + ruta, 8000).apply { setRequestProperty("Cookie", "$GALLETA=${sesion(c)}") })
  }

  fun abrir(url: String, espera: Int) = (URL(url).openConnection() as HttpURLConnection).apply {
    connectTimeout = espera
    readTimeout = maxOf(espera, 5000)
    instanceFollowRedirects = false
    setRequestProperty("User-Agent", "MWScraper/${BuildConfig.VERSION_NAME} Android")
  }

  private fun leer(con: HttpURLConnection): String = try {
    when (val codigo = con.responseCode) {
      200 -> con.inputStream.bufferedReader().use { it.readText() }
      401, 403 -> throw SinPermiso()
      else -> throw IOException("El servidor respondió $codigo")
    }
  } finally {
    con.disconnect()
  }
}
