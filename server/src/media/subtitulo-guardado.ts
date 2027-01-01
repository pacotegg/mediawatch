/*
 * Los subtítulos sacados de un vídeo se guardan en `data/subtitles`. Si después se sustituye el vídeo por otra versión, no valen:
 * el 01/01/2027 había 60 de 1.117 más viejos que su vídeo y se servían los de la versión anterior.
 */
import { statSync } from 'node:fs';
import { stat } from 'node:fs/promises';

/** Desde cuándo está este vídeo en el disco. La de creación cuenta: un fichero movido desde otro disco conserva su fecha de siempre. */
export async function videoDesde(ruta: string): Promise<number> {
  const s = await stat(ruta).catch(() => null);
  if (!s) return 0;
  const t = Math.max(s.mtimeMs, s.birthtimeMs);
  // Una fecha futura (reloj mal puesto) los daría por viejos siempre, y se leería la película entera cada vez.
  return t > Date.now() ? 0 : t;
}

/** Si lo guardado existe y es de este vídeo, no de uno anterior. */
export function guardadoVale(cache: string, desde: number): boolean {
  const s = statSync(cache, { throwIfNoEntry: false });
  return s !== undefined && s.mtimeMs >= desde;
}
