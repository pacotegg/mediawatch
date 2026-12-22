/** Qué trozo de una biblioteca se pide al volver a ella. Aparte y sin DOM para poder probarlo. */

export type Sitio = { indice: number; base: number; columnas: number };

/**
 * El trozo va ALREDEDOR de la tarjeta en la que se estaba, no desde el principio. Antes se pedían los 480 primeros como
 * mucho y, si se había bajado más, la tarjeta no estaba entre ellos: se volvía a la primera (22/12/2026, Películas).
 * El principio se mueve de fila en fila entera, para que cada tarjeta siga en su columna.
 */
export function trozoAlVolver(s: Sitio | null, pagina: number): { base: number; cuantos: number } {
  if (!s) return { base: 0, cuantos: pagina };
  const columnas = Math.max(1, s.columnas);
  const sobran = Math.max(0, s.indice - s.base - pagina);
  const base = s.base + Math.floor(sobran / columnas) * columnas;
  return { base, cuantos: Math.max(pagina, s.indice - base + pagina) };
}

/** Cuántos títulos se añaden por encima: una página en filas enteras, y nunca más de los que hay. */
export function trozoDeArriba(base: number, columnas: number, pagina: number): number {
  const entero = pagina - (pagina % Math.max(1, columnas));
  return Math.min(base, entero);
}
