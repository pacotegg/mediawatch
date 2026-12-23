package casa.tvwatch.datos

/**
 * El episodio que toca: el que está a medias; si no, el siguiente al último visto; si no, el primero.
 *
 * Los especiales (temporada 0) no cuentan salvo que la serie no tenga otra cosa: por orden van los primeros y saldrían siempre.
 */
fun proximoEpisodio(f: Ficha): Episodio? {
  val todos = f.episodes.filter { it.ficheroId != null }.sortedWith(compareBy({ it.season }, { it.episode }))
  val lista = todos.filter { it.season > 0 }.ifEmpty { todos }
  val avance = f.progress.associateBy { it.episodioId }
  lista.lastOrNull { e -> avance[e.id]?.let { it.watched != 1 && it.position > 30 } == true }?.let { return it }
  val ultimo = lista.indexOfLast { avance[it.id]?.watched == 1 }
  return lista.getOrNull(ultimo + 1) ?: lista.firstOrNull { avance[it.id]?.watched != 1 } ?: lista.firstOrNull()
}
