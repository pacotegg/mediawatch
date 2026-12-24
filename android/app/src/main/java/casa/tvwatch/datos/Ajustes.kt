package casa.tvwatch.datos

import android.content.Context
import android.content.SharedPreferences
import kotlinx.serialization.encodeToString

/**
 * Lo poco que la aplicación guarda en el teléfono: dónde está el servidor y la
 * sesión. Todo lo demás —qué se ha visto, por dónde va cada película, las
 * preferencias— vive en el servidor, que es lo que hace que empieces una
 * película en la tele y la sigas en el sofá con el móvil.
 *
 * **Se lee de memoria, no del disco.** Parece un detalle y no lo es: la
 * dirección y el token se consultan al construir la URL de cada carátula, o sea
 * varias veces por tarjeta y en cada recomposición de la rejilla. Yendo a
 * `SharedPreferences` cada vez, eso son cientos de llamadas al sistema en el
 * hilo que dibuja. Se cargan una vez al arrancar y se escriben a los dos sitios.
 */
object Ajustes {

  private lateinit var prefs: SharedPreferences

  private var enMemoriaServidor = ""
  private var enMemoriaFuera = ""
  private var enMemoriaToken: String? = null
  private var enMemoriaPerfil = ""

  fun iniciar(c: Context) {
    prefs = c.getSharedPreferences("tvwatch", Context.MODE_PRIVATE)
    enMemoriaServidor = prefs.getString("servidor", "") ?: ""
    enMemoriaFuera = prefs.getString("servidorFuera", "") ?: ""
    enMemoriaToken = prefs.getString("token", null)
    enMemoriaPerfil = prefs.getString("perfil", "") ?: ""
    modoAudioVivo = modoAudio
  }

  var servidor: String
    get() = enMemoriaServidor
    set(v) {
      enMemoriaServidor = v
      prefs.edit().putString("servidor", v).apply()
    }

  /**
   * La dirección de fuera de casa, si el servidor tiene una.
   *
   * No se escribe a mano: la manda el propio servidor en `/api/servidor` cuando
   * se conecta uno desde casa, y se guarda. Así no hay que teclearla en cada
   * aparato ni volver a hacerlo el día que cambie el dominio.
   */
  var servidorFuera: String
    get() = enMemoriaFuera
    set(v) {
      enMemoriaFuera = v
      prefs.edit().putString("servidorFuera", v).apply()
    }

  var token: String?
    get() = enMemoriaToken
    set(v) {
      enMemoriaToken = v
      prefs.edit().putString("token", v).apply()
    }

  var perfil: String
    get() = enMemoriaPerfil
    set(v) {
      enMemoriaPerfil = v
      prefs.edit().putString("perfil", v).apply()
    }

  /** Si el perfil es administrador: cambiar imágenes es cosa suya, no de un invitado. */
  var esAdmin: Boolean
    get() = prefs.getBoolean("esAdmin", false)
    set(v) = prefs.edit().putBoolean("esAdmin", v).apply()

  /* La calidad elegida a mano, una para cada sitio. Se leen poco: no hace
     falta tenerlas en memoria. */
  var calidadCasa: Calidad
    get() = Calidad.deNombre(prefs.getString("calidadCasa", null)) ?: Calidad.ORIGINAL
    set(v) = prefs.edit().putString("calidadCasa", v.name).apply()

  var calidadFuera: Calidad
    get() = Calidad.deNombre(prefs.getString("calidadFuera", null)) ?: Calidad.ALTA
    set(v) = prefs.edit().putString("calidadFuera", v.name).apply()

  /*
   * Cómo encaja el vídeo en la pantalla. Se guarda porque es una preferencia
   * de la persona y del aparato, no de la película: quien no soporta las
   * bandas negras de un 1.85:1 en un móvil alargado no las soporta tampoco en
   * la siguiente, y tener que elegirlo en cada título sería un incordio.
   * Se guarda el nombre y no el número de Media3: si algún día cambian sus
   * constantes, aquí no se hereda un valor que signifique otra cosa.
   */
  var encajeVideo: String
    get() = prefs.getString("encajeVideo", null) ?: "AJUSTAR"
    set(v) = prefs.edit().putString("encajeVideo", v).apply()

  /** Sonido 5.1 (AC3/DD+) al Chromecast. Apagado: en un aparato sin Dolby es silencio. */
  var castCincoUno: Boolean
    get() = prefs.getBoolean("castCincoUno", false)
    set(v) = prefs.edit().putBoolean("castCincoUno", v).apply()

  /** Descargar únicamente cuando el dispositivo esté conectado a una red Wi-Fi. */
  var descargasSoloWifi: Boolean
    get() = prefs.getBoolean("descargasSoloWifi", true)
    set(v) = prefs.edit().putBoolean("descargasSoloWifi", v).apply()

  /**
   * Mandar al servidor el registro técnico de esta app (errores, tiempos de
   * conexión y fallos). Sin tokens ni contraseñas, y sin lo que se ve. Encendido
   * por defecto: es lo que permite saber por qué una instalación no conecta.
   */
  var informesTecnicos: Boolean
    get() = prefs.getBoolean("informesTecnicos", true)
    set(v) = prefs.edit().putBoolean("informesTecnicos", v).apply()

  /** Identifica esta instalación en los registros. No es el token ni dice quién es la persona. */
  val aparatoId: String
    get() {
      prefs.getString("aparatoId", null)?.let { return it }
      val nuevo = java.util.UUID.randomUUID().toString().replace("-", "").take(12)
      prefs.edit().putString("aparatoId", nuevo).apply()
      return nuevo
    }

  /** Perfil de descarga preferido ("preguntar", "original", "fhd", "tablet", "movil", "baja"). */
  var calidadDescargaDefecto: String
    get() = prefs.getString("calidadDescargaDefecto", "preguntar") ?: "preguntar"
    set(v) = prefs.edit().putString("calidadDescargaDefecto", v).apply()

  /** Idioma de audio preferido ("spa" = Español, "orig" = Versión original, "cualquiera"). */
  /** Orden del menú (claves de `SECCIONES_FIJAS` y `lib-<id>`) y lo que se escondió. Como en la app de la tele. */
  /** Cuenta los cambios del menú: al leerlo desde Compose, el menú se repinta solo al reordenar. */
  private val cambiosMenu = androidx.compose.runtime.mutableIntStateOf(0)

  var ordenMenu: List<String>
    get() = cambiosMenu.intValue.let { (prefs.getString("ordenMenu", "") ?: "").split(',').filter { s -> s.isNotEmpty() } }
    set(v) {
      prefs.edit().putString("ordenMenu", v.joinToString(",")).apply()
      cambiosMenu.intValue++
    }

  var menuOcultos: List<String>
    get() = cambiosMenu.intValue.let { (prefs.getString("menuOcultos", "") ?: "").split(',').filter { s -> s.isNotEmpty() } }
    set(v) {
      prefs.edit().putString("menuOcultos", v.joinToString(",")).apply()
      cambiosMenu.intValue++
    }

  /** Las claves en el orden elegido; las que no aparecen en él, al final y en su orden. */
  fun ordenar(claves: List<String>): List<String> {
    val o = ordenMenu
    return claves.sortedBy { o.indexOf(it).let { i -> if (i < 0) Int.MAX_VALUE else i } }
  }

  var idiomaAudioPreferido: String
    get() = prefs.getString("idiomaAudioPreferido", "spa") ?: "spa"
    set(v) = prefs.edit().putString("idiomaAudioPreferido", v).apply()

  /**
   * El Dolby y el DTS, con el decodificador del aparato cuando lo tiene (y con él, Atmos o la salida directa a la barra de
   * sonido). Apagado, siempre el propio de la app, que saca PCM: es lo que se hacía hasta la 4.7 y la salida si algo no suena.
   */
  var dolbyDelAparato: Boolean
    get() = prefs.getBoolean("dolbyDelAparato", true)
    set(v) = prefs.edit().putBoolean("dolbyDelAparato", v).apply()

  /** Por dónde se quedó un vídeo descargado, por nombre de fichero. 0 borra la marca. */
  fun posicionDescarga(fichero: String): Double = prefs.getFloat("pos:$fichero", 0f).toDouble()

  fun guardarPosicionDescarga(fichero: String, segundos: Double) {
    val e = prefs.edit()
    if (segundos < 5) e.remove("pos:$fichero") else e.putFloat("pos:$fichero", segundos.toFloat())
    e.apply()
  }

  /** Al acabar un episodio descargado, bajar el siguiente y quitar el visto. Apagado mientras nadie lo pida: borra cosas. */
  var descargaSiguiente: Boolean
    get() = prefs.getBoolean("descargaSiguiente", false)
    set(v) = prefs.edit().putBoolean("descargaSiguiente", v).apply()

  /** Avisar cuando llega un episodio de una serie que se está viendo. */
  var avisarEpisodios: Boolean
    get() = prefs.getBoolean("avisarEpisodios", true)
    set(v) = prefs.edit().putBoolean("avisarEpisodios", v).apply()

  var episodiosAvisados: Set<String>
    get() = prefs.getStringSet("episodiosAvisados", null) ?: emptySet()
    set(v) = prefs.edit().putStringSet("episodiosAvisados", v).apply()

  /** De qué título es un fichero pedido para descargar: la copia tarda en prepararse y se baja después, desde otra pantalla. */
  fun tituloDeFichero(fileId: Int): Int? = prefs.getInt("item:$fileId", -1).takeIf { it >= 0 }

  fun recordarTituloDeFichero(fileId: Int, itemId: Int) = prefs.edit().putInt("item:$fileId", itemId).apply()

  fun origenDescarga(fichero: String): OrigenDescarga? =
    // Android le añade «-1» si ya había un fichero con ese nombre.
    (prefs.getString("de:$fichero", null) ?: prefs.getString("de:" + fichero.replace(Regex("-\\d+(?=\\.\\w+$)"), ""), null))?.let { runCatching { Api.json.decodeFromString<OrigenDescarga>(it) }.getOrNull() }

  fun guardarOrigenDescarga(fichero: String, o: OrigenDescarga?) =
    prefs.edit().apply { if (o == null) remove("de:$fichero") else putString("de:$fichero", Api.json.encodeToString(o)) }.apply()

  /** Lo que este perfil ha visto sin conexión y el servidor aún no sabe. */
  val vistosSinConexion: List<VistoSinConexion>
    get() = prefs.all.filterKeys { it.startsWith("visto:") }.values
      .mapNotNull { runCatching { Api.json.decodeFromString<VistoSinConexion>(it as String) }.getOrNull() }
      .filter { it.perfilUsuario == perfil }

  fun guardarVisto(v: VistoSinConexion) =
    prefs.edit().putString("visto:" + v.fichero, Api.json.encodeToString(v.copy(perfilUsuario = perfil))).apply()

  fun olvidarVisto(fichero: String) = prefs.edit().remove("visto:$fichero").apply()

  /** El PIN cifrado por `Huella`; sin la huella no se puede leer. */
  fun pinCifrado(perfil: Int): String? = prefs.getString("huella:$perfil", null)

  fun guardarPinCifrado(perfil: Int, v: String?) =
    prefs.edit().apply { if (v == null) remove("huella:$perfil") else putString("huella:$perfil", v) }.apply()

  /** Modo de audio ("normal", "dialogue", "night"). */
  var modoAudio: String
    get() = prefs.getString("modoAudio", "normal") ?: "normal"
    set(v) { modoAudioVivo = v; prefs.edit().putString("modoAudio", v).apply() }

  /** El mismo, a mano para la salida de sonido, que lo mira cientos de veces por segundo. */
  @Volatile var modoAudioVivo: String = "normal"
    private set

  /** Música de cabecera en la ficha del título. */
  var musicaCabecera: Boolean
    get() = prefs.getBoolean("sintoniaFicha", false)
    set(v) = prefs.edit().putBoolean("sintoniaFicha", v).apply()

  /**
   * Modo maratón: en un episodio que llega ENCADENADO del anterior, salta solo la cabecera y el resumen. Antes los saltaba
   * siempre (también al abrir un episodio a mano o al reanudar), y por eso se llegó a quitar en la 3.68.
   */
  var modoMaraton: Boolean
    get() = prefs.getBoolean("modoMaraton", true)
    set(v) = prefs.edit().putBoolean("modoMaraton", v).apply()

  /** Si la conexión no da para la calidad elegida: "avisar", "bajar" o "nada". De fábrica no se baja nada sin pedirlo. */
  var lineaJusta: String
    get() = prefs.getString("lineaJusta", "avisar") ?: "avisar"
    set(v) = prefs.edit().putString("lineaJusta", v).apply()

  /** Estuche 3D interactivo con discart extraíble. */
  var estuche3D: Boolean
    get() = prefs.getBoolean("estuche3D", true)
    set(v) = prefs.edit().putBoolean("estuche3D", v).apply()

  /*
   * Subtítulos: sin ajuste por defecto, a propósito. Se eligen en la ficha o durante
   * la reproducción (el usuario lo pidió así el 09/10/2026); empiezan apagados.
   */

  val configurado: Boolean get() = servidor.isNotEmpty() && !token.isNullOrEmpty()

  fun olvidarSesion() {
    // Antes de borrarlo: que el servidor también la dé por cerrada.
    Api.cerrarSesionEnServidor(token)
    enMemoriaToken = null
    enMemoriaPerfil = ""
    prefs.edit().remove("token").remove("perfil").remove("esAdmin").apply()
  }

  /**
   * Deja la dirección en forma de URL.
   *
   * Se escribe con el teclado del móvil y con prisa, así que llega de todas las
   * maneras: «192.168.31.16», con http:// o sin él, con barra al final. Si no
   * lleva puerto se pone el de TvWatch, que es el que va a ser casi siempre.
   */
  fun normalizar(escrito: String): String {
    var t = escrito.trim()
    if (t.isEmpty()) return ""
    /*
     * Una IP es la red de casa: http y el puerto del servidor. Un nombre de
     * dominio («<dominio-de-fuera>») es la dirección de fuera, que va por
     * https y sin puerto, porque delante hay un proxy con certificado. Así
     * quien se conecta desde fuera solo escribe el dominio, sin más.
     */
    val sinEsquemaInicial = t.substringAfter("://", t)
    val hostInicial = sinEsquemaInicial.substringBefore('/').substringBefore(':')
    val esDominio = hostInicial.any { it.isLetter() } && hostInicial != "localhost"
    if (!t.startsWith("http://") && !t.startsWith("https://")) t = (if (esDominio) "https://" else "http://") + t
    t = t.trimEnd('/')
    val sinEsquema = t.substringAfter("://")
    if (!esDominio && !sinEsquema.contains(':') && !sinEsquema.contains('/')) t = "$t:8730"
    return t
  }
}
