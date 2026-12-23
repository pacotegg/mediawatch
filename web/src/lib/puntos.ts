/** Por dónde va una copia guardada en el aparato. `enviado`: el servidor ya lo sabe. */
export type Punto = { itemId: number | null; episodeId: number | null; position: number; duration: number; watched?: boolean; cuando: number; enviado: boolean;
  /** Pista de sonido (su orden en la copia) y subtítulo elegidos aquí. */
  audio?: number | null; subtitulo?: string | null };

/** Lo que falta por mandar al servidor, en el orden en que se vio. */
export function pendientes(p: Record<string, Punto>): [string, Punto][] {
  return Object.entries(p).filter(([, x]) => !x.enviado && x.itemId != null).sort((a, b) => a[1].cuando - b[1].cuando);
}

/** Dónde empezar: desde el principio si estaba acabada o apenas empezada. */
export function dondeSeguir(p: Punto | null): number {
  if (!p || p.watched || p.position < 10 || (p.duration > 0 && p.position > p.duration * 0.95)) return 0;
  return p.position;
}
