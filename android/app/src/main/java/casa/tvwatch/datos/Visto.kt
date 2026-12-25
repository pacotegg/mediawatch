package casa.tvwatch.datos

/**
 * La ficha como queda al marcar o quitar «visto» (la película con `null`, o un episodio). En los dos casos el servidor pone la
 * posición a cero: si aquí se dejaba el progreso que trajo la ficha, al quitar «vista» volvía a ofrecer «Reanudar».
 */
fun Ficha.conVisto(episodioId: Int?, visto: Boolean): Ficha =
  copy(progress = progress.filter { it.episodioId != episodioId } + if (visto) listOf(Progreso(episodioId = episodioId, watched = 1)) else emptyList())
