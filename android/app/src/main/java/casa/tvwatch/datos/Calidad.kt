package casa.tvwatch.datos

/**
 * Calidad elegida a mano, como el «Original / 8 Mb/s / 4 Mb/s» de Plex.
 *
 * En casa da igual: la red local lo aguanta todo y se ve el fichero tal cual.
 * Fuera, con datos del móvil, es lo que decide si se ve o se pasa el rato
 * cargando. Por eso se recuerda **una para casa y otra para fuera**, y la que
 * se aplica depende de por dónde se haya entrado.
 *
 * El servidor recibe un tope de altura y otro de tasa; si el fichero está por
 * debajo de los dos, lo manda tal cual aunque se haya pedido «720p»: no tiene
 * sentido recodificar para empeorar.
 */
enum class Calidad(val etiqueta: String, val altura: Int, val kbps: Int) {
  ORIGINAL("Original", 0, 0),
  K4_ALTA("4K · 20 Mb/s", 2160, 20000),
  K4_BAJA("4K · 12 Mb/s", 2160, 12000),
  HD_ALTA("1080p · 12 Mb/s", 1080, 12000),
  ALTA("1080p · 8 Mb/s", 1080, 8000),
  HD_BAJA("1080p · 5 Mb/s", 1080, 5000),
  MEDIA("720p · 4 Mb/s", 720, 4000),
  MEDIA_BAJA("720p · 2,5 Mb/s", 720, 2500),
  BAJA("480p · 1,5 Mb/s", 480, 1500),
  MINIMA("360p · 1 Mb/s", 360, 1000);

  companion object {
    fun deNombre(n: String?): Calidad? = entries.firstOrNull { it.name == n }

    /** La que toca ahora, según se esté dentro o fuera de casa. */
    fun actual(): Calidad = if (Servidor.enCasa()) Ajustes.calidadCasa else Ajustes.calidadFuera

    /**
     * La elegida en la ficha para un título, que manda sobre la de casa o la de fuera mientras la app siga abierta. Va por
     * título y no por fichero: en una serie vale para todos los episodios.
     */
    @Volatile private var deTitulo: Pair<Int, Calidad>? = null
    fun elegirPara(itemId: Int, c: Calidad?) { deTitulo = c?.let { itemId to it } }
    fun elegidaPara(itemId: Int): Calidad? = deTitulo?.takeIf { it.first == itemId }?.second
    fun para(itemId: Int): Calidad = elegidaPara(itemId) ?: actual()

    /** Las que cambian algo en este vídeo: ni más resolución ni más peso de los que tiene. Una panorámica de 1920x800 es un 1080p. */
    fun utiles(alto: Int, ancho: Int, bitrate: Long): List<Calidad> {
      val comoDe = maxOf(alto, ancho * 9 / 16)
      return entries.filter { it == ORIGINAL || ((comoDe <= 0 || it.altura <= comoDe * 1.08) && (bitrate <= 0 || it.kbps * 1000L < bitrate * 0.87)) }
    }

    /** Guardarla para el sitio en el que se está. */
    fun recordar(c: Calidad) {
      if (Servidor.enCasa()) Ajustes.calidadCasa = c else Ajustes.calidadFuera = c
    }
  }
}
