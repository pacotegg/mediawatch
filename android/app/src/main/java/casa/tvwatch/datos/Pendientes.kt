package casa.tvwatch.datos

import kotlinx.serialization.Serializable

/** De dónde salió un fichero descargado: sin esto, sin conexión no se sabía qué título era. */
@Serializable
data class OrigenDescarga(val fileId: Int, val itemId: Int, val perfil: String, val codec: String)

/** Algo visto sin conexión que hay que contarle al servidor cuando se pueda, y lo que venga después. */
@Serializable
data class VistoSinConexion(
  val fichero: String,
  val posicion: Double,
  val duracion: Double,
  val acabado: Boolean,
  /** La copia del episodio siguiente ya pedida al servidor. Pedirla otra vez pondría a preparar otra. */
  val copiaPedida: Int? = null,
  val contado: Boolean = false,
  /** De quién es: en el mismo móvil puede entrar otra persona antes de que haya red. */
  val perfilUsuario: String = "",
)

/** Lo visto aquí solo manda si va por delante de lo que el servidor ya sabe: entre medias se ha podido ver en la tele. */
fun hayQueContarlo(enElServidor: Progreso?, v: VistoSinConexion): Boolean = when {
  enElServidor?.watched == 1 -> false
  v.acabado -> true
  v.posicion < 30 -> false
  else -> v.posicion > (enElServidor?.position ?: 0.0)
}

/** El episodio que va detrás de este fichero; nulo si es una película, un especial o el último. */
fun siguienteDe(f: Ficha, fileId: Int): Episodio? {
  val orden = f.episodes.sortedWith(compareBy({ it.season }, { it.episode }))
  val i = orden.indexOfFirst { it.ficheroId == fileId }
  if (i < 0 || orden[i].season == 0) return null
  return orden.drop(i + 1).firstOrNull { it.ficheroId != null }
}

/**
 * La portada guardada con lo que ha cambiado hoy. Al abrir se enseña la guardada en el acto; si al llegar la nueva se
 * cambiase entera, el destacado y las filas al azar saltarían delante de quien está mirando. Eso entra en la siguiente apertura.
 */
fun mezclarPortada(guardada: Portada, nueva: Portada): Portada {
  val antes = guardada.rows.associateBy { it.key }
  return Portada(
    hero = guardada.hero.ifEmpty { nueva.hero },
    rows = nueva.rows.map { if (it.key.startsWith("lib-")) antes[it.key] ?: it else it },
  )
}
