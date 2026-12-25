package casa.tvwatch.datos

import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.MediaType.Companion.toMediaType
import java.util.concurrent.TimeUnit

/**
 * El servidor de TvWatch, visto desde el móvil.
 *
 * La API ya existía para la web y para la tele, así que aquí no se inventa
 * nada: se declaran los campos que esta aplicación usa y se ignora el resto.
 * `ignoreUnknownKeys` no es pereza — es lo que permite añadir campos en el
 * servidor sin que la aplicación instalada en el móvil deje de arrancar.
 *
 * La sesión viaja como `Authorization: Bearer`, no como cookie: la aplicación
 * corre desde su propio origen y las cookies no le sirven de nada. Las
 * carátulas van por el mismo camino, con un `OkHttpClient` compartido con Coil,
 * así que **el token no aparece nunca en una URL**.
 */
object Api {

  val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }

  /** Tiempos cortos: si el servidor no está, hay que decirlo, no esperar. */
  val http: OkHttpClient = OkHttpClient.Builder()
    .retryOnConnectionFailure(true)
    .connectTimeout(6, TimeUnit.SECONDS)
    .readTimeout(20, TimeUnit.SECONDS)
    // Con nombre: el servidor apunta desde qué aparato se entra y sin esto
    // la app salía como «Navegador» (el agente por defecto es «okhttp/4»).
    .addInterceptor { cadena ->
      cadena.proceed(cadena.request().newBuilder().header("User-Agent", "MediaWatch Android/" + android.os.Build.VERSION.RELEASE).build())
    }
    .build()

  class FalloDeRed(mensaje: String) : Exception(mensaje)
  class SinSesion : Exception("La sesión ya no vale")

  /**
   * Avisa al servidor de que esta sesión se cierra, para que el token deje de valer allí (antes solo se
   * borraba en el aparato y seguía valiendo 180 días). Segundo plano y sin esperar: si no hay red o ya no
   * valía, da igual, el aparato la olvida igualmente. El token se pasa porque quien llama lo borra enseguida.
   */
  fun cerrarSesionEnServidor(token: String?) {
    if (token.isNullOrEmpty() || Ajustes.servidor.isEmpty()) return
    val base = Servidor.baseCacheada()
    Thread {
      try {
        val r = Request.Builder().url("$base/api/auth/logout").header("Authorization", "Bearer $token")
          .post("{}".toRequestBody("application/json".toMediaType())).build()
        httpTexto.newCall(r).execute().use { }
      } catch (e: Exception) { /* sin red: el aparato la olvida igualmente */ }
    }.apply { isDaemon = true }.start()
  }

  private fun peticion(ruta: String, cuerpo: String? = null, borrar: Boolean = false): Request {
    // `Servidor.base()` decide si toca la direccion de casa o la de fuera.
    val b = Request.Builder().url(Servidor.base() + ruta)
    Ajustes.token?.let { b.header("Authorization", "Bearer $it") }
    if (borrar) b.delete()
    else if (cuerpo != null) b.post(cuerpo.toRequestBody("application/json".toMediaType()))
    return b.build()
  }

  /** Hace la petición y devuelve el cuerpo, o explica en castellano qué pasó. */
  /**
   * Para las respuestas de texto (JSON), con tope por llamada. No vale para la
   * misma instancia que las descargas y los vídeos, que tardan lo que tarden.
   */
  private val httpTexto: OkHttpClient = http.newBuilder().callTimeout(25, TimeUnit.SECONDS).build()

  /** Pasado este tiempo no se empieza otro reintento: mejor decir que falla que dejar la pantalla esperando. */
  private const val NO_REINTENTAR_DESDE_MS = 8_000L

  /**
   * `topeSegundos`: lo que se espera la respuesta entera. 25 s valen para casi todo; la búsqueda y la bajada de
   * subtítulos de internet tardan más en el servidor (su tope es de 90 s y 2 min) y a los 25 s se daban por fallidas.
   */
  fun texto(ruta: String, cuerpo: String? = null, topeSegundos: Long = 25, borrar: Boolean = false): String {
    val cliente = if (topeSegundos == 25L) httpTexto
      else http.newBuilder().callTimeout(topeSegundos, TimeUnit.SECONDS).readTimeout(topeSegundos, TimeUnit.SECONDS).build()
    // Sin servidor aún (primera apertura, pantalla de conexión): no es un fallo de red.
    if (Ajustes.servidor.isEmpty()) throw FalloDeRed("Todavía no hay servidor configurado.")
    // Una lectura se reintenta; una escritura (POST o DELETE) no.
    val maxIntentos = if (cuerpo == null && !borrar) 3 else 1
    var ultimoError: Exception? = null
    val inicio = System.nanoTime()
    fun ms() = (System.nanoTime() - inicio) / 1_000_000
    // En el registro solo la ruta: una búsqueda lleva lo que ha escrito la persona.
    val que = ruta.substringBefore('?')

    for (intento in 1..maxIntentos) {
      val r = try {
        cliente.newCall(peticion(ruta, cuerpo, borrar)).execute()
      } catch (e: Exception) {
        ultimoError = e
        if (intento < maxIntentos && ms() < NO_REINTENTAR_DESDE_MS) {
          Registro.w("api", "$que intento $intento falló (${e.javaClass.simpleName}: ${e.message}) tras ${ms()} ms; se reintenta")
          try { Thread.sleep(1000) } catch (_: InterruptedException) { }
          continue
        }
        // Se ha caído tras los reintentos: que la próxima vez se vuelva a mirar por dónde se llega.
        Servidor.olvidar()
        val donde = Servidor.baseCacheada()
        Registro.e("api", "$que sin respuesta tras $intento intento(s), ${ms()} ms: ${e.javaClass.simpleName}: ${e.message} · servidor=$donde · red=${Registro.red()}")
        throw FalloDeRed("No se llega al servidor (${donde.removePrefix("https://").removePrefix("http://")}). ¿Está encendido el ordenador?")
      }

      r.use {
        if (it.code == 401) {
          Registro.w("api", "$que -> 401: la sesión ya no vale")
          throw SinSesion()
        }
        if (it.code in 502..504 && intento < maxIntentos && ms() < NO_REINTENTAR_DESDE_MS) {
          Registro.w("api", "$que -> ${it.code} en el intento $intento; se reintenta")
          try { Thread.sleep(1000) } catch (_: InterruptedException) { }
          return@use
        }
        val s = it.body?.string() ?: ""
        if (!it.isSuccessful) {
          Registro.e("api", "$que -> ${it.code} en ${ms()} ms")
          // El motivo que da el servidor (`{"error": "..."}`) dice mucho más que el código: «Se ha acabado
          // el tiempo de hoy», «Contenido no disponible para este perfil»...
          val motivo = try {
            json.parseToJsonElement(s).jsonObject["error"]?.jsonPrimitive?.contentOrNull
          } catch (e: Exception) { null }
          throw FalloDeRed(motivo?.takeIf { m -> m.isNotBlank() } ?: "El servidor respondió ${it.code}")
        }
        if (ms() > 3_000) Registro.w("api", "$que tardó ${ms()} ms (intento $intento)")
        return s
      }
    }
    Servidor.olvidar()
    Registro.e("api", "$que sin respuesta tras $maxIntentos intentos, ${ms()} ms")
    throw FalloDeRed(ultimoError?.message ?: "No se llega al servidor.")
  }

  inline fun <reified T> pedir(ruta: String): T = json.decodeFromString(texto(ruta))

  /* ------------------------------------------------------------- llamadas */

  fun perfiles(): ListaDePerfiles = pedir("/api/users")

  /** El perfil de la sesión actual (para saber su id, de cara al historial propio). */
  fun yo(): Perfil = pedir("/api/me")

  /**
   * Quien es el servidor y cual es su direccion de fuera.
   *
   * La publica solo la entrega dentro de casa, asi que se pregunta al conectar
   * y se guarda: a partir de ahi el movil sabe volver a entrar desde la calle
   * sin que nadie le escriba nada.
   */
  fun quienEs(): QuienEs = pedir("/api/servidor")

  /**
   * Entrar y quedarse con la sesión.
   *
   * El servidor la entrega en una cookie, que es lo que le vale a la web. Aquí
   * no sirve —la aplicación corre desde su propio origen— pero el valor de esa
   * cookie **es** el token de la tabla de sesiones, el mismo que acepta la
   * cabecera `Authorization`. Así que se lee de la respuesta y se guarda. No
   * hace falta tocar el servidor ni pasar por el emparejado con código, que
   * está pensado para aparatos sin teclado.
   */
  fun entrar(userId: Int, pin: String?): Perfil {
    val cuerpo = buildString {
      append("{\"userId\":").append(userId)
      if (!pin.isNullOrBlank()) append(",\"pin\":\"").append(pin).append('"')
      append('}')
    }
    val r = try {
      http.newCall(peticion("/api/auth/login", cuerpo)).execute()
    } catch (e: Exception) {
      throw FalloDeRed("No se llega al servidor. ¿Está encendido el ordenador?")
    }
    r.use {
      val s = it.body?.string() ?: ""
      if (it.code == 401) throw FalloDeRed("PIN incorrecto")
      if (!it.isSuccessful) throw FalloDeRed("El servidor respondió ${it.code}")
      val cookie = it.headers("Set-Cookie").firstOrNull { c -> c.startsWith("cineteca_session=") }
        ?: throw FalloDeRed("El servidor no devolvió ninguna sesión")
      Ajustes.token = cookie.substringAfter('=').substringBefore(';')
      return json.decodeFromString(s)
    }
  }

  fun portada(): Portada = pedir("/api/home")
  fun bibliotecas(): List<Biblioteca> = pedir("/api/libraries")
  fun novedades(): Novedades = pedir("/api/novedades")

  /** Una imagen suelta, para lo que se pinta fuera de la app (avisos y widget). Nula si no la hay. */
  fun bitmap(id: Int, tipo: String, ancho: Int): android.graphics.Bitmap? = try {
    Servidor.base()
    val b = Request.Builder().url(imagen(id, tipo, ancho))
    Ajustes.token?.let { b.header("Authorization", "Bearer $it") }
    httpTexto.newCall(b.build()).execute().use { r ->
      if (r.isSuccessful) r.body?.byteStream()?.let { android.graphics.BitmapFactory.decodeStream(it) } else null
    }
  } catch (e: Exception) {
    null
  }
  fun favoritos(): List<Titulo> = pedir("/api/favorites")
  fun watchlist(): List<Titulo> = pedir("/api/watchlist")
  fun titulos(
    libraryId: Int,
    offset: Int,
    limite: Int,
    orden: String = "title",
    genero: String? = null,
    sinVer: Boolean = false,
    decada: String? = null,
    calidad: String? = null,
    duracion: String? = null,
    estudio: String? = null,
  ): Pagina = pedir(
    "/api/items?library=$libraryId&offset=$offset&limit=$limite&sort=$orden" +
      (if (genero != null) "&genre=" + java.net.URLEncoder.encode(genero, "UTF-8") else "") +
      (if (decada != null) "&decade=" + java.net.URLEncoder.encode(decada, "UTF-8") else "") +
      (if (calidad != null) "&quality=" + java.net.URLEncoder.encode(calidad, "UTF-8") else "") +
      (if (duracion != null) "&runtime=" + java.net.URLEncoder.encode(duracion, "UTF-8") else "") +
      (if (estudio != null) "&studio=" + java.net.URLEncoder.encode(estudio, "UTF-8") else "") +
      (if (sinVer) "&unwatched=1" else ""),
  )
  fun generos(libraryId: Int): List<Genero> = pedir("/api/genres?library=$libraryId")
  fun continuarBiblioteca(libraryId: Int): List<Titulo> = try {
    pedir("/api/libraries/$libraryId/continuar")
  } catch (_: Exception) {
    emptyList()
  }
  fun sagas(): List<Saga> = pedir("/api/collections")
  fun persona(id: Int): FichaDePersona = pedir("/api/people/$id")
  fun fotoDePersona(id: Int, ancho: Int) = "${Servidor.baseCacheada()}/api/people/$id/thumb?w=$ancho"
  fun fotoDeEpisodio(id: Int, ancho: Int) = "${Servidor.baseCacheada()}/api/episodes/$id/thumb?w=$ancho"
  fun fotoTrickplayHoja(fileId: Int, hoja: Int) = "${Servidor.baseCacheada()}/api/play/$fileId/trickplay/$hoja"
  fun trickplay(fileId: Int): TrickplayManifest? = try {
    pedir<TrickplayManifest>("/api/play/$fileId/trickplay?solo=1")
  } catch (_: Exception) {
    null
  }
  /** Editar a mano los datos de un título (solo administrador); `cambios` lleva solo lo que cambia (`null` quita el dato). */
  fun editarMetadatos(itemId: Int, cambios: kotlinx.serialization.json.JsonObject) {
    texto("/api/items/$itemId/metadatos", cambios.toString())
  }

  /** Deshace el último cambio hecho desde el editor o el scraper; devuelve de qué era. */
  fun deshacerUltimoCambio(itemId: Int): String {
    val r = texto("/api/scraper/deshacer/$itemId", "{}")
    return json.parseToJsonElement(r).jsonObject["etiqueta"]?.jsonPrimitive?.contentOrNull ?: "último cambio"
  }

  fun saga(nombre: String): ContenidoDeSaga = pedir("/api/collections/" + java.net.URLEncoder.encode(nombre, "UTF-8").replace("+", "%20"))
  fun ficha(id: Int): Ficha = pedir("/api/items/$id")
  /** La última versión publicada de la app (la del APK más alto en la web) y sus novedades. */
  fun versionApp(): VersionApp? = try {
    pedir<VersionApp>("/api/app/version")
  } catch (_: Exception) {
    null
  }

  fun trailer(itemId: Int): Trailer? = try {
    pedir<RespuestaTrailer>("/api/items/$itemId/trailer").trailer
  } catch (_: Exception) {
    null
  }

  fun resenas(itemId: Int): List<Resena> = try {
    pedir<RespuestaResenas>("/api/items/$itemId/reviews").items
  } catch (_: Exception) {
    emptyList()
  }

  /** Featurettes, «como se hizo» y demas videos que acompanyan a un titulo. */
  fun extras(itemId: Int): RespuestaExtras = pedir("/api/items/$itemId/extras")

  /*
   * Plataformas del usuario (Movistar+, Prime, Apple TV+). Aquí NO se reproduce
   * nada: van cifradas y solo las sirve su propia app. Esto dice dónde está cada
   * título y enseña su catálogo; ver es abrir la app de la plataforma.
   */
  fun plataformas(): RespuestaPlataformas = pedir("/api/plataformas")
  fun dondeVer(itemId: Int): DondeVer = pedir("/api/items/$itemId/plataformas")

  /** «Conectar» una plataforma es marcarla como propia: este perfil verá «también en…» de las que marque. */
  fun guardarMisPlataformas(claves: List<String>) {
    texto("/api/mis-plataformas", "{\"claves\":[" + claves.joinToString(",") { "\"$it\"" } + "]}")
  }
  fun catalogoPlataforma(clave: String, kind: String, orden: String, pagina: Int): CatalogoPlataforma =
    pedir("/api/plataformas/$clave/catalogo?kind=$kind&orden=$orden&pagina=$pagina")

  /** Enlace directo al título dentro de la plataforma (Watchmode); `url` nulo si no lo hay. */
  fun enlaceDeTitulo(itemId: Int, clave: String): EnlaceDirecto =
    pedir("/api/items/$itemId/plataformas/$clave/enlace")

  fun enlaceDeCatalogo(clave: String, kind: String, tmdbId: Int): EnlaceDirecto =
    pedir("/api/plataformas/$clave/enlace?kind=$kind&tmdbId=$tmdbId")

  /** Carátula de TMDb servida por el propio servidor, con el token puesto. */
  fun caratulaPlataforma(ruta: String, ancho: Int) =
    "${Servidor.baseCacheada()}/api/plataformas/caratula/w$ancho$ruta"
  fun urlDeTema(itemId: Int): String {
    val t = Ajustes.token
    val base = "${Servidor.baseCacheada()}/api/items/$itemId/theme"
    return if (!t.isNullOrEmpty()) "$base?token=" + java.net.URLEncoder.encode(t, "UTF-8") else base
  }
  fun miniaturaDeExtra(id: Int) = "${Servidor.baseCacheada()}/api/extras/$id/thumb"
  fun buscar(q: String): Resultados = pedir("/api/search?q=" + java.net.URLEncoder.encode(q, "UTF-8"))

  /**
   * Buscar por una frase de la pelicula.
   *
   * El servidor tiene 1,29 millones de frases indexadas de los subtitulos. Es
   * lo que permite encontrar algo recordando solo lo que decian, y al pulsar
   * empieza justo en ese momento.
   */
  fun buscarDialogos(q: String): ResultadosDialogo =
    pedir("/api/search/dialogue?q=" + java.net.URLEncoder.encode(q, "UTF-8"))

  /** Reinicio del servidor con aviso (solo administradores). `modo`: «ya» o «cuando-libre». */
  fun reinicioEstado(): EstadoReinicio = pedir("/api/mantenimiento/reinicio")
  fun reinicioPedir(modo: String): EstadoReinicio =
    json.decodeFromString(texto("/api/mantenimiento/reinicio", "{\"modo\":\"$modo\"}"))
  fun reinicioCancelar(): EstadoReinicio =
    json.decodeFromString(texto("/api/mantenimiento/reinicio/cancelar", "{}"))

  /**
   * Escaneo de la biblioteca (solo administradores). Sin `ruta` recorre todas; con una, solo esa carpeta
   * (el servidor ignora rutas que no sean de su configuración). La ruta se codifica con el serializador:
   * en Windows lleva barras invertidas.
   */
  fun escanear(ruta: String? = null): RespuestaEscaneo {
    val cuerpo = if (ruta == null) "{}"
      else kotlinx.serialization.json.JsonObject(mapOf("ruta" to kotlinx.serialization.json.JsonPrimitive(ruta))).toString()
    return json.decodeFromString(texto("/api/scan", cuerpo))
  }

  /** Las carpetas de biblioteca con su ruta; solo las da a un administrador. */
  fun carpetasDeBiblioteca(): List<CarpetaBiblioteca> =
    pedir<AjustesServidor>("/api/server-settings").libraries

  /** Quién está conectado y qué ve cada aparato (solo administradores). */
  fun actividad(): List<AparatoActividad> = pedir("/api/actividad")
  fun actividadMensaje(sesion: String, mensaje: String) {
    texto(
      "/api/actividad/$sesion/mensaje",
      kotlinx.serialization.json.JsonObject(mapOf("texto" to kotlinx.serialization.json.JsonPrimitive(mensaje))).toString(),
    )
  }
  fun actividadParar(sesion: String) {
    texto("/api/actividad/$sesion/parar", "{}")
  }
  /** Cierra la sesión de un aparato: tendrá que volver a entrar con el PIN. */
  fun actividadCerrar(sesion: String) {
    texto("/api/actividad/$sesion", borrar = true)
  }

  /** Historial de visionado de un perfil: el propio, o cualquiera si quien pregunta es administrador. */
  fun historial(userId: Int): HistorialRespuesta = pedir("/api/historial/$userId")

  /** Por dónde va el escaneo y cómo acabó el último (solo administradores). */
  fun escaneoEstado(): EstadoEscaneo = pedir("/api/scan/estado")

  /** Avisos del administrador para este aparato: un mensaje, o «para». */
  fun avisos(): Avisos = pedir("/api/mando")

  /** Manda el texto a la television, que lo recoge en su pantalla de buscar. */
  fun enviarALaTele(texto: String) {
    // Con JsonObject, como el resto: armándolo a mano, una `\` o un salto de línea en el texto rompía el JSON (400).
    texto("/api/mando/buscar", kotlinx.serialization.json.JsonObject(mapOf("texto" to kotlinx.serialization.json.JsonPrimitive(texto))).toString())
  }

  /** Manda una pulsación del mando virtual a la televisión. */
  fun enviarTeclaALaTele(tecla: String) {
    texto("/api/mando/tecla", "{\"tecla\":\"$tecla\"}")
  }

  /** «Ver en la tele»: la aplicación de la tele lo recoge y arranca ahí. */
  fun verEnLaTele(fileId: Int, itemId: Int, episodioId: Int?, posicion: Double) {
    texto(
      "/api/mando/reproducir",
      "{\"fileId\":$fileId,\"itemId\":$itemId" +
        (if (episodioId != null) ",\"episodeId\":$episodioId" else "") +
        ",\"position\":${posicion.toInt()}}",
    )
  }

  /*
   * Las imagenes usan la direccion **ya sabida**, sin comprobar nada: esto se
   * llama desde el hilo de la interfaz por cada caratula de la rejilla, y
   * sondear ahi colgaria la pantalla.
   */
  fun imagen(id: Int, tipo: String, ancho: Int) = "${Servidor.baseCacheada()}/api/items/$id/$tipo?w=$ancho" + sello(id)

  /*
   * Sello de versión del arte (`arte_actualizado`): el servidor deja guardar las imágenes 30 días y, sin él, tras cambiar
   * el cartel desde el editor de metadatos se seguía viendo el viejo. Se recuerda por id, y solo el más reciente.
   */
  private val sellos = java.util.concurrent.ConcurrentHashMap<Int, String>()
  fun anotarSello(id: Int, v: String?) {
    if (v != null) sellos.merge(id, v) { viejo, nuevo -> if (nuevo > viejo) nuevo else viejo }
  }
  fun selloDe(id: Int): String? = sellos[id]
  private fun sello(id: Int) = sellos[id]?.let { "&v=" + java.net.URLEncoder.encode(it, "UTF-8") } ?: ""
  // claro=1: la versión que se lee sobre fondo oscuro (el servidor aclara los logos negros; uno viejo lo ignora).
  /** Los estudios de un título con logo y la proporción de cada uno (ancho / alto). */
  fun logosDeEstudios(id: Int): ListaLogos = pedir("/api/items/$id/studio-logos")
  /** El logo de un estudio por nombre, aclarado o dorado por el servidor; `v` sube con cada cambio de estilo (caché de 30 días). */
  fun logoDeEstudio(nombre: String, ancho: Int = 400) =
    "${Servidor.baseCacheada()}/api/studios/${java.net.URLEncoder.encode(nombre, "UTF-8").replace("+", "%20")}/logo?claro=1&v=10&w=$ancho"
  fun logoEstudio(id: Int, ancho: Int = 360) = "${Servidor.baseCacheada()}/api/items/$id/studio-logo?w=$ancho&claro=1"

  /* ------------------------------------------------------- reproducción */

  fun infoDeReproduccion(fileId: Int, sinHevc: Boolean = false, calidad: Calidad = Calidad.ORIGINAL): InfoReproduccion =
    pedir("/api/play/$fileId/info?" + Capacidades.consulta(sinHevc, calidad) + "&resumen=1")

  /**
   * El flujo de vídeo.
   *
   * `raw=1` y **sin `t`**: se pide el fichero entero y se busca dentro con
   * ExoPlayer, que sabe pedir rangos por HTTP. En la televisión hay que pedirle
   * al servidor la película ya cortada porque AVPlay no sabe buscar en un MKV
   * servido por HTTP; aquí sería tirar piedras al propio tejado —cada salto
   * costaría una reapertura y un arranque de ffmpeg— así que no se hace.
   *
   * La excepción es cuando el audio hay que convertirlo: entonces el flujo sale
   * de una tubería de ffmpeg, no tiene rangos, y buscar sí obliga a reabrir.
   */
  fun urlDeFlujo(
    fileId: Int,
    pistaAudio: Int?,
    desdeSegundos: Double = 0.0,
    enCrudo: Boolean = true,
    sinHevc: Boolean = false,
    calidad: Calidad = Calidad.ORIGINAL,
  ): String {
    val partes = StringBuilder("${Servidor.baseCacheada()}/api/play/$fileId/stream?")
    // Sin `raw=1` el servidor deja de servir el fichero tal cual; con `hevc=0`
    // además decide que hay que recodificar el vídeo. Hacen falta las dos.
    if (enCrudo) partes.append("raw=1&")
    partes.append(Capacidades.consulta(sinHevc, calidad))
    if (pistaAudio != null) partes.append("&audio=").append(pistaAudio)
    if (desdeSegundos > 1) partes.append("&t=").append(desdeSegundos.toInt())
    return partes.toString()
  }

  /**
   * Un subtítulo como WebVTT. `desde` resta segundos para flujos cortados;
   * `retardoMs` es el desfase que pide el usuario, con signo (positivo = más
   * tarde), que el servidor aplica al generar el VTT. Van en la URL a
   * propósito: cambiar el desfase cambia la URL, y eso es lo que obliga a
   * rehacer el `MediaItem` para que ExoPlayer vuelva a pedirlo.
   */
  fun urlDeSubtitulo(fileId: Int, trackId: String, desde: Int = 0, retardoMs: Int = 0): String {
    val partes = mutableListOf<String>()
    if (desde > 0) partes.add("desde=$desde")
    if (retardoMs != 0) partes.add("retardo=$retardoMs")
    val consulta = if (partes.isEmpty()) "" else "?" + partes.joinToString("&")
    return "${Servidor.baseCacheada()}/api/play/$fileId/subtitle/$trackId.vtt$consulta"
  }

  /** Desfases de subtítulos guardados para un fichero, por pista. */
  fun desfasesDeSubtitulos(fileId: Int): Map<String, Int> = try {
    pedir<Map<String, DesfaseGuardado>>("/api/play/$fileId/offsets").mapValues { it.value.offsetMs }
  } catch (e: Exception) {
    emptyMap()
  }

  /**
   * Guardar el desfase para que se recuerde la próxima vez. El servidor solo
   * se lo permite a un administrador —se guarda por fichero y no por perfil,
   * así que un invitado no puede tocarlo—, de modo que un 403 aquí es normal
   * y no debe romper nada: el desfase sigue aplicándose en esta reproducción.
   */
  fun guardarDesfaseSubtitulo(fileId: Int, trackId: String, offsetMs: Int): Boolean = try {
    texto("/api/play/$fileId/offsets/$trackId", "{\"offsetMs\":$offsetMs}")
    true
  } catch (e: Exception) {
    false
  }

  fun buscarSubtitulos(fileId: Int): Boolean = try {
    texto("/api/subtitles/fetch", "{\"fileId\":$fileId,\"wait\":true}", topeSegundos = 21 * 60)
    true
  } catch (e: Exception) {
    false
  }

  fun buscarCandidatosSubtitulos(fileId: Int, languages: String = "es,en"): List<CandidatoSubtitulo> = try {
    val res = json.decodeFromString<RespuestaBusquedaSubtitulos>(
      texto("/api/subtitles/search", "{\"fileId\":$fileId,\"languages\":\"$languages\"}", topeSegundos = 100)
    )
    res.candidates
  } catch (e: Exception) {
    emptyList()
  }

  fun descargarCandidatoSubtitulo(fileId: Int, c: CandidatoSubtitulo): Boolean = try {
    val cuerpo = buildString {
      append("{\"fileId\":").append(fileId)
      append(",\"provider\":\"").append(c.provider.replace("\"", "\\\"")).append('"')
      append(",\"subId\":").append(c.providerId)
      append(",\"language\":\"").append(c.language).append('"')
      append(",\"release\":\"").append(c.release.replace("\"", "\\\"")).append('"')
      if (c.forced) append(",\"forced\":true")
      append('}')
    }
    val res = json.decodeFromString<RespuestaDescargaSubtitulo>(texto("/api/subtitles/download", cuerpo, topeSegundos = 130))
    res.ok
  } catch (e: Exception) {
    false
  }

  /* --------------------------------------------------------- imagenes */

  fun buscarEnTmdb(titulo: String, kind: String, anio: Int?): ResultadosTmdb {
    val cuerpo = buildString {
      append("{\"query\":\"").append(titulo.replace("\"", "")).append("\",\"kind\":\"").append(kind).append('"')
      if (anio != null) append(",\"year\":").append(anio)
      append('}')
    }
    return json.decodeFromString(texto("/api/enrich/search", cuerpo))
  }

  fun imagenesDe(kind: String, tmdbId: Int): Map<String, List<ImagenDisponible>> =
    pedir("/api/enrich/imagenes/$kind/$tmdbId")

  /** Con `url` a null se suelta la elegida y vuelve la de la carpeta. */
  fun ponerArte(itemId: Int, papel: String, url: String?) {
    val cuerpo = buildString {
      append("{\"itemId\":").append(itemId).append(",\"papel\":\"").append(papel).append('"')
      if (url != null) append(",\"url\":\"").append(url).append('"')
      append('}')
    }
    texto("/api/enrich/arte", cuerpo)
  }

  /** Añadir o quitar de favoritos. */
  fun favorito(itemId: Int, favorito: Boolean) {
    texto("/api/items/$itemId/favorite", "{\"favorite\":$favorito}")
  }

  fun watchlist(itemId: Int, watchlist: Boolean) {
    texto("/api/items/$itemId/watchlist", "{\"watchlist\":$watchlist}")
  }

  /** Marcar como vista o como no vista, la película entera o un episodio. */
  fun marcarVista(itemId: Int, vista: Boolean, episodioId: Int? = null) {
    val cuerpo = buildString {
      append("{\"watched\":").append(vista)
      if (episodioId != null) append(",\"episodeId\":").append(episodioId)
      append('}')
    }
    texto("/api/items/$itemId/watched", cuerpo)
  }

  fun aplicarMetadatos(itemId: Int, tmdbId: Int, kind: String) {
    val cuerpo = """{"itemId":$itemId,"tmdbId":$tmdbId,"kind":"$kind","fields":["poster","fanart","logo","plot","rating","genres"],"overwrite":true}"""
    texto("/api/enrich/apply", cuerpo)
  }

  fun marcarTramo(fileId: Int, tipo: String, segundo: Double): Boolean {
    val segStr = String.format(java.util.Locale.US, "%.1f", segundo)
    val cuerpo = """{"fileId":$fileId,"tipo":"$tipo","segundo":$segStr}"""
    return runCatching { texto("/api/skip/marcar", cuerpo) != null }.getOrDefault(false)
  }

  fun guardarProgreso(
    itemId: Int,
    episodioId: Int?,
    posicion: Double,
    duracion: Double?,
    vista: Boolean = false,
    audio: String? = null,
    subtitulo: String? = null,
    /** Si lo que se ve es un extra: su punto va aparte, o movería el de la película. */
    extraId: Int? = null,
  ) {
    val cuerpo = buildString {
      append("{\"itemId\":").append(itemId)
      if (episodioId != null) append(",\"episodeId\":").append(episodioId)
      append(",\"position\":").append(posicion.toInt())
      if (duracion != null && duracion > 0) append(",\"duration\":").append(duracion.toInt())
      if (vista) append(",\"watched\":true")
      if (audio != null) append(",\"audio\":\"").append(audio.replace("\"", "\\\"")).append('"')
      if (subtitulo != null) append(",\"subtitle\":\"").append(subtitulo.replace("\"", "\\\"")).append('"')
      append('}')
    }
    texto(if (extraId != null) "/api/extras/$extraId/progress" else "/api/progress", cuerpo)
  }

  fun descargas(): List<Descarga> = pedir<RespuestaDescargas>("/api/descargas").descargas

  fun pedirDescarga(fileId: Int, perfil: String, codec: String = "h265"): Descarga {
    val cuerpo = "{\"fileId\":$fileId,\"perfil\":\"$perfil\",\"codec\":\"$codec\"}"
    return json.decodeFromString(texto("/api/descargas", cuerpo))
  }

  fun borrarDescarga(id: Int) {
    val req = okhttp3.Request.Builder()
      .url(Servidor.base() + "/api/descargas/$id")
      .delete()
      .apply { Ajustes.token?.let { header("Authorization", "Bearer $it") } }
      .build()
    http.newCall(req).execute().use { }
  }

  @kotlinx.serialization.Serializable
  data class RespuestaBorradoItem(val borrado: Boolean, val titulo: String, val carpeta: String? = null, val ficheros: Int = 0)

  fun borrarItem(id: Int, confirmar: String): RespuestaBorradoItem {
    val cuerpo = """{"confirmar":"${confirmar.replace("\\", "\\\\").replace("\"", "\\\"")}"}"""
    val req = okhttp3.Request.Builder()
      .url(Servidor.base() + "/api/items/$id")
      .delete(cuerpo.toRequestBody("application/json".toMediaType()))
      .apply { Ajustes.token?.let { header("Authorization", "Bearer $it") } }
      .build()
    val resp = http.newCall(req).execute()
    val txt = resp.body?.string() ?: ""
    if (!resp.isSuccessful) {
      val err = try {
        org.json.JSONObject(txt).optString("error", "Error del servidor (${resp.code})")
      } catch (_: Exception) {
        "Error ${resp.code}"
      }
      throw Exception(err)
    }
    return json.decodeFromString(txt)
  }

  fun urlFicheroDescarga(id: Int): String {
    return Servidor.base() + "/api/descargas/$id/fichero"
  }
}

/* ------------------------------------------------------------- los datos */

@Serializable
data class Perfil(
  val id: Int,
  val name: String,
  val color: String? = null,
  @SerialName("is_admin") val esAdmin: Int = 0,
  @SerialName("has_pin") val tienePin: Int = 0,
  /** Cifras del PIN, solo dentro de casa: con él se entra al teclear la última. */
  @SerialName("pin_len") val largoPin: Int? = null,
)

@Serializable
data class QuienEs(val nombre: String = "Media Watch", val publica: String = "")

@Serializable
data class Plataforma(val clave: String, val id: Int = 0, val nombre: String, val mia: Boolean = false)

/** Cuántos títulos de la biblioteca están en cada plataforma (según JustWatch). */
@Serializable
data class ResumenPlataforma(val clave: String, val titulos: Int = 0)

@Serializable
data class RespuestaPlataformas(
  val plataformas: List<Plataforma> = emptyList(),
  /** Si este perfil ya eligió sus plataformas alguna vez. */
  val configurado: Boolean = false,
  val porPlataforma: List<ResumenPlataforma> = emptyList(),
)

/** Dónde ver un título fuera de casa. `enlace` es la página de TMDb. */
@Serializable
data class DondeVer(
  val suscripcion: List<PlataformaTitulo> = emptyList(),
  val alquiler: List<PlataformaTitulo> = emptyList(),
  val enlace: String = "",
)

@Serializable
data class PlataformaTitulo(val clave: String, val nombre: String)

@Serializable
data class EnlaceDirecto(
  val url: String? = null,
  val tipo: String? = null,
  /** Página de disponibilidad de TMDb: plan B cuando Watchmode no tiene el título. */
  val respaldo: String = "",
)

@Serializable
data class FichaPlataforma(
  val tmdbId: Int,
  val kind: String = "movie",
  val title: String,
  val year: Int? = null,
  val poster: String? = null,
  /** Id en la biblioteca si ya se tiene: entonces se abre aquí, no en su app. */
  val enBiblioteca: Int? = null,
)

@Serializable
data class CatalogoPlataforma(
  val total: Int = 0,
  val paginas: Int = 1,
  val items: List<FichaPlataforma> = emptyList(),
)

/** Lo que guarda el servidor en `sub_offsets` para una pista de subtítulos. */
@Serializable
data class DesfaseGuardado(val offsetMs: Int = 0, val method: String = "manual")

@Serializable
data class ListaDePerfiles(val users: List<Perfil> = emptyList(), val setupNeeded: Boolean = false)

@Serializable
data class Novedades(val items: List<Novedad> = emptyList())

@Serializable
data class Novedad(val id: Int, val title: String = "", val kind: String = "", @SerialName("added_at") val anadido: String = "")

@Serializable
data class Biblioteca(val id: Int, val name: String, val kind: String, val count: Int = 0)

@Serializable
data class Genero(val id: Int, val name: String, val count: Int = 0)

@Serializable
data class Saga(
  val name: String,
  val count: Int = 0,
  @SerialName("first_year") val firstYear: Int? = null,
  @SerialName("last_year") val lastYear: Int? = null,
  @SerialName("poster_id") val posterId: Int? = null,
  @SerialName("fanart_id") val fanartId: Int? = null,
  val seen: Int = 0,
)

@Serializable
data class ContenidoDeSaga(val name: String, val items: List<Titulo> = emptyList())

@Serializable
data class Titulo(
  val id: Int,
  val kind: String = "movie",
  val title: String,
  val year: Int? = null,
  val rating: Double? = null,
  val runtime: Double? = null,
  @SerialName("has_poster") val tienePoster: Int = 0,
  @SerialName("has_fanart") val tieneFondo: Int = 0,
  @SerialName("has_logo") val tieneLogo: Int = 0,
  @SerialName("library_name") val biblioteca: String? = null,
  val position: Double? = null,
  @SerialName("progressDuration") val duracionVista: Double? = null,
  /** Solo en la ficha de una persona: a quién interpreta. */
  val character: String? = null,
  val watched: Int? = null,
  val plot: String? = null,
  @SerialName("arte_actualizado") val arteActualizado: String? = null,
) {
  init { Api.anotarSello(id, arteActualizado) }

  /** Cuánto se lleva visto, de 0 a 1. Cero si no se ha empezado. */
  val avance: Float
    get() {
      val total = duracionVista ?: (runtime?.times(60) ?: 0.0)
      val p = position ?: 0.0
      return if (total > 0 && p > 0) (p / total).coerceIn(0.0, 1.0).toFloat() else 0f
    }
}

@Serializable
data class Pagina(val total: Int, val items: List<Titulo>)

@Serializable
data class FilaPortada(val key: String, val title: String, val kind: String, val items: List<Titulo>)

@Serializable
data class Portada(val hero: List<Titulo> = emptyList(), val rows: List<FilaPortada> = emptyList())

@Serializable
data class Nota(val fuente: String, val valor: Double, val maximo: Int, val etiqueta: String)

@Serializable
data class Resena(
  val fuente: String = "tmdb",
  val autor: String,
  val contenido: String,
  val valor: Double? = null,
  val url: String? = null,
  /** Solo en las de prensa: crítico y dónde está la crítica entera. */
  val pie: String? = null,
)

@Serializable
data class VersionApp(val version: String? = null, val novedades: List<String> = emptyList())

/** El tráiler que elige el servidor (TMDb): solo el id de YouTube, nunca se descarga. */
@Serializable
data class Trailer(val youtube: String, val idioma: String = "", val calidad: Int = 0)

@Serializable
data class RespuestaTrailer(val trailer: Trailer? = null)

@Serializable
data class RespuestaResenas(val items: List<Resena> = emptyList())

@Serializable
data class AudioDeFichero(
  val codec: String? = null,
  val language: String? = null,
  val channels: Int? = null,
)

@Serializable
data class Fichero(
  val id: Int,
  @SerialName("episode_id") val episodioId: Int? = null,
  val duration: Double? = null,
  val height: Int? = null,
  val width: Int? = null,
  @SerialName("video_codec") val codec: String? = null,
  val hdr: String? = null,
  val size: Long? = null,
  /** Las pistas de audio del fichero, tal y como las apunta el servidor (sin ir a probar el fichero). */
  val audio: List<AudioDeFichero> = emptyList(),
)

@Serializable
data class Episodio(
  val id: Int,
  val season: Int,
  val episode: Int,
  val title: String? = null,
  val plot: String? = null,
  val runtime: Double? = null,
  @SerialName("has_thumb") val tieneFoto: Int = 0,
  @SerialName("file_id") val ficheroId: Int? = null,
)

@Serializable
data class Progreso(
  @SerialName("episode_id") val episodioId: Int? = null,
  val position: Double = 0.0,
  val duration: Double? = null,
  val watched: Int = 0,
)

@Serializable
data class Persona(val id: Int, val name: String, val role: String, val character: String? = null, @SerialName("has_thumb") val tieneFoto: Int = 0)

@Serializable
data class Extra(
  val id: Int,
  val titulo: String,
  val tipo: String,
  val duration: Double? = null,
  val size: Long? = null,
  /** «Temporada 3» cuando el disco los trae repartidos por temporada. */
  val grupo: String? = null,
  /** Por dónde lo dejó este perfil, y si ya lo acabó. */
  val position: Double = 0.0,
  val watched: Int = 0,
) {
  /** Para el servidor, un extra es un fichero más con su número en negativo. */
  val fileId: Int get() = -id
  /** Punto desde el que seguir; 0 si no se empezó, se acabó o apenas se vio. */
  val punto: Double get() = if (watched == 0 && position > 5) position else 0.0
}

/** El número de extra de un fichero negativo; nulo si es una película o un episodio. */
fun extraDe(fileId: Int): Int? = if (fileId < 0) -fileId else null

@Serializable
data class RespuestaExtras(val extras: List<Extra> = emptyList())

@Serializable
data class Ficha(
  val id: Int,
  val kind: String,
  val title: String,
  val year: Int? = null,
  val plot: String? = null,
  val tagline: String? = null,
  val runtime: Double? = null,
  val mpaa: String? = null,
  val rating: Double? = null,
  val genres: List<String> = emptyList(),
  /** Premios como los da OMDb (en inglés); ver [Premios.enEspanol]. */
  val premios: String? = null,
  val ratings: List<Nota> = emptyList(),
  val cast: List<Persona> = emptyList(),
  val files: List<Fichero> = emptyList(),
  val episodes: List<Episodio> = emptyList(),
  val progress: List<Progreso> = emptyList(),
  val favorite: Int = 0,
  val watchlist: Int = 0,
  @SerialName("extras_count") val extrasCount: Int = 0,
  @SerialName("has_fanart") val tieneFondo: Int = 0,
  @SerialName("has_logo") val tieneLogo: Int = 0,
  @SerialName("has_poster") val tienePoster: Int = 0,
  /** El disco redondo (carátula del Blu-ray): gira en la pausa del reproductor. */
  @SerialName("has_discart") val tieneDisco: Int = 0,
  /** Sintonía o música oficial local de cabecera. */
  @SerialName("has_theme") val tieneTema: Int = 0,
  val collection: String? = null,
  val studio: String? = null,
  @SerialName("original_title") val tituloOriginal: String? = null,
  @SerialName("sort_title") val tituloOrden: String? = null,
  @SerialName("collectionItems") val coleccionItems: List<Titulo> = emptyList(),
  @SerialName("similar") val similares: List<Titulo> = emptyList(),
  @SerialName("arte_actualizado") val arteActualizado: String? = null,
  /** 1 = la ficha enseña los episodios ya, sin pedir primero la temporada (series muy largas como Los Simpson). */
  @SerialName("sin_temporadas") val sinTemporadas: Int = 0,
) {
  init { Api.anotarSello(id, arteActualizado) }
}

@Serializable
data class PistaAudio(
  val id: Int,
  val codec: String = "",
  val language: String? = null,
  val channels: Int? = null,
  val title: String? = null,
  val atmos: Boolean = false,
  val compatible: Boolean = true,
)

@Serializable
data class PistaSubtitulo(
  val id: String,
  val language: String? = null,
  val title: String? = null,
  val forced: Boolean = false,
  val source: String = "embedded",
  val offsetMs: Int = 0,
)

@Serializable
data class CandidatoSubtitulo(
  val id: String,
  val provider: String,
  val providerId: Long,
  val language: String,
  val languageLabel: String = "",
  val release: String = "",
  val downloads: Int = 0,
  val rating: Double = 0.0,
  val forced: Boolean = false,
  val hearingImpaired: Boolean = false,
  val comment: String = "",
)

@Serializable
data class RespuestaBusquedaSubtitulos(
  val ok: Boolean = false,
  val candidates: List<CandidatoSubtitulo> = emptyList(),
)

@Serializable
data class RespuestaDescargaSubtitulo(
  val ok: Boolean = false,
  val trackId: String? = null,
  val fileName: String? = null,
  val error: String? = null,
)

@Serializable
data class Video(
  val codec: String? = null,
  val width: Int = 0,
  val height: Int = 0,
  val profile: String? = null,
  val fps: Double = 0.0,
  val hdr: String? = null,
)

@Serializable
data class Capitulo(val start: Double = 0.0, val end: Double = 0.0, val title: String = "")

@Serializable
data class TrickplayManifest(
  val fileId: Int = 0,
  val tileWidth: Int = 160,
  val tileHeight: Int = 90,
  val columns: Int = 10,
  val rows: Int = 10,
  val sheets: Int = 0,
  val times: List<Double> = emptyList(),
)

/** Cabecera o créditos detectados; `kind` es «intro» o «credits». */
@Serializable
data class RangoSalto(val kind: String, @SerialName("start_s") val desde: Double, @SerialName("end_s") val hasta: Double, val confidence: Int = 0)

@Serializable
data class Plan(
  val mode: String = "direct",
  /** «copy» o «encode»; es lo que decide si el vídeo se puede pedir en crudo. */
  val videoAction: String = "copy",
  val audioAction: String = "copy",
  val reasons: List<String> = emptyList(),
) {
  /** El vídeo vale tal cual: se puede pedir el fichero y buscar dentro. */
  val videoDirecto: Boolean get() = videoAction != "encode"
}

@Serializable
data class InfoReproduccion(
  val fileId: Int,
  val title: String = "",
  val duration: Double = 0.0,
  val container: String = "",
  val size: Long = 0,
  val bitrate: Long = 0,
  val video: Video? = null,
  val plan: Plan = Plan(),
  /** El motivo, si habría que convertir y el servidor no tiene sitio (desde la 5.6). */
  val ocupado: String? = null,
  val savedAudio: String? = null,
  val savedSubtitle: String? = null,
  val audio: List<PistaAudio> = emptyList(),
  val subtitles: List<PistaSubtitulo> = emptyList(),
  val chapters: List<Capitulo> = emptyList(),
  val skip: List<RangoSalto> = emptyList(),
)

@Serializable
data class ImagenDisponible(
  val url: String,
  val vista: String,
  val ancho: Int = 0,
  val alto: Int = 0,
  val idioma: String = "",
  val voto: Double = 0.0,
)

@Serializable
data class PropuestaTmdb(
  val tmdbId: Int,
  val title: String = "",
  val year: Int? = null,
)

@Serializable
data class ResultadosTmdb(val results: List<PropuestaTmdb> = emptyList())

@Serializable
data class Dialogo(
  val itemId: Int,
  val title: String = "",
  val year: Int? = null,
  val fileId: Int,
  val episodeId: Int? = null,
  val season: Int? = null,
  val episode: Int? = null,
  val startMs: Long = 0,
  val snippet: String = "",
)

@Serializable
data class EstadisticasDialogo(val frases: Long = 0)

@Serializable
data class LogoEstudio(val nombre: String, val aspecto: Double = 1.0)

@Serializable
data class ListaLogos(val logos: List<LogoEstudio> = emptyList())

@Serializable
data class RespuestaEscaneo(val started: Boolean = false, val reason: String? = null)

@Serializable
data class ProgresoEscaneo(val library: String = "", val done: Int = 0, val total: Int = 0, val current: String = "")

@Serializable
data class ResultadoEscaneo(val name: String = "", val count: Int = 0)

/** Lo que entró y salió en el escaneo (servidor desde el 29/10/2026; uno anterior no lo manda). */
@Serializable
data class CambiosEscaneo(
  val titulosAnadidos: Int = 0,
  val titulosRetirados: Int = 0,
  val ficherosAnadidos: Int = 0,
  val ficherosRetirados: Int = 0,
  val nuevos: List<String> = emptyList(),
  val retirados: List<String> = emptyList(),
)

@Serializable
data class UltimoEscaneo(
  val ok: Boolean = true,
  val resultados: List<ResultadoEscaneo> = emptyList(),
  val cambios: CambiosEscaneo? = null,
  val error: String? = null,
)

@Serializable
data class EstadoEscaneo(val scanning: Boolean = false, val progreso: ProgresoEscaneo? = null, val ultimo: UltimoEscaneo? = null)

@Serializable
data class CarpetaBiblioteca(val name: String, val path: String, val kind: String = "")

@Serializable
data class AjustesServidor(val libraries: List<CarpetaBiblioteca> = emptyList())

/** Lo que ve un aparato ahora mismo, según `/api/actividad`. `modo`: raw, remux, remux-audio, transcode... */
@Serializable
data class VisionadoActivo(
  val itemId: Int,
  val titulo: String = "",
  val episodio: String? = null,
  val posicion: Double = 0.0,
  val duracion: Double? = null,
  val modo: String? = null,
  val cliente: String? = null,
)

@Serializable
data class AparatoActividad(
  val sesion: String,
  val dispositivo: String? = null,
  val ultimaVez: String = "",
  val usuario: String = "",
  val color: String? = null,
  val esAdmin: Int = 0,
  /** El aparato de quien pregunta (lo marca el servidor desde la 3.84). */
  val esta: Boolean = false,
  val viendo: VisionadoActivo? = null,
)

@Serializable
data class FilaHistorial(
  val id: Int,
  val itemId: Int,
  val episodeId: Int? = null,
  val cuando: String = "",
  val terminado: Boolean = false,
  val posicion: Double = 0.0,
  val duracion: Double? = null,
  val titulo: String = "",
  val kind: String = "",
  val poster: String? = null,
  val temporada: Int? = null,
  val episodio: Int? = null,
  val tituloEpisodio: String? = null,
)

@Serializable
data class GeneroFavorito(val nombre: String, val horas: Double)

@Serializable
data class MaratonHistorial(val titulo: String, val fecha: String, val episodios: Int)

@Serializable
data class FranjaFavorita(val franja: String, val horas: Double)

@Serializable
data class CuriosidadesHistorial(
  val generoFavorito: GeneroFavorito? = null,
  val maraton: MaratonHistorial? = null,
  val franjaFavorita: FranjaFavorita? = null,
  val rachaDias: Int = 0,
)

@Serializable
data class ResumenHistorial(
  val peliculas: Int = 0,
  val series: Int = 0,
  val episodios: Int = 0,
  val horasVistas: Double = 0.0,
  val diasVistos: Double = 0.0,
  val curiosidades: CuriosidadesHistorial = CuriosidadesHistorial(),
  val masVistos: List<MasVisto> = emptyList(),
)

/** «Lo más visto» (como Tautulli): veces terminado; en series, `episodios` distintos y `veces` en total. */
@Serializable
data class MasVisto(
  val itemId: Int,
  val titulo: String,
  val kind: String = "movie",
  val veces: Int = 0,
  val episodios: Int? = null,
  val ultima: String = "",
)

@Serializable
data class HistorialRespuesta(
  val items: List<FilaHistorial> = emptyList(),
  val resumen: ResumenHistorial = ResumenHistorial(),
)

@Serializable
data class EstadoReinicio(
  val pendiente: Boolean = false,
  val modo: String? = null,
  val mensaje: String? = null,
  val desde: Long? = null,
  val salePara: Long? = null,
  val viendo: Int = 0,
)

@Serializable
data class Avisos(val mensaje: String? = null, val parar: Boolean = false)

@Serializable
data class ResultadosDialogo(
  val hits: List<Dialogo> = emptyList(),
  val stats: EstadisticasDialogo = EstadisticasDialogo(),
)

@Serializable
data class PersonaBusqueda(val id: Int, val name: String, val count: Int = 0, @SerialName("has_thumb") val tieneFoto: Int = 0)

@Serializable
data class DetalleDePersona(
  val biography: String? = null,
  val birthday: String? = null,
  val deathday: String? = null,
  val birthplace: String? = null,
)

@Serializable
data class FichaDePersona(
  val id: Int,
  val name: String,
  @SerialName("has_thumb") val tieneFoto: Int = 0,
  val detalle: DetalleDePersona? = null,
  val credits: List<Titulo> = emptyList(),
)

@Serializable
data class Resultados(val items: List<Titulo> = emptyList(), val people: List<PersonaBusqueda> = emptyList())

@Serializable
data class Descarga(
  val id: Int,
  val file_id: Int,
  val user_id: Int,
  val perfil: String,
  val codec: String = "h265",
  val estado: String,
  val bytes: Long? = null,
  val progreso: Int = 0,
  val error: String? = null,
  val titulo: String,
  val creado: String
)

@Serializable
data class RespuestaDescargas(
  val descargas: List<Descarga>
)
