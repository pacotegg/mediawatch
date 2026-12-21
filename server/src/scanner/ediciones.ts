/*
 * Ediciones de una pelicula («Extended Edition», «Director's Cut», «IMAX»...): de donde salen y cuando la duracion las delata.
 *
 * Medido el 17/12/2026 sobre 1.784 peliculas con la duracion oficial de TMDb: 1.439 de las que no llevan edicion en el nombre duran lo mismo (±1 min)
 * y 55 duran un 4 % menos porque son copias PAL (25 fps), no versiones recortadas. Las que duran 4 minutos o mas de la cuenta son casi siempre un
 * montaje mas largo sin etiquetar (Terminator 2 +19, Gladiator +16, Abyss +31). La duracion dice QUE hay otro montaje, no CUAL: el nombre solo se
 * da por bueno si lo dice el titulo interno del fichero («Alien Resurrection Special Edition»); si no, es una propuesta que confirma una persona.
 *
 * La duracion de referencia es la de TMDb, nunca `items.runtime`: ese lo escribia tMM midiendo el propio fichero y siempre coincide.
 * Puro: sin base de datos ni disco.
 */
import { limpiarParaDisco } from './nombres-tmm.ts';

const CONOCIDAS: [RegExp, string][] = [
  [/fan[\s._-]?edit/i, 'Fan Edit'],
  [/director.?s?[\s._-]+(cut|edition)|montaje del director|versi[oó]n del director/i, "Director's Cut"],
  [/final[\s._-]+cut/i, 'Final Cut'],
  [/ultimate[\s._-]+(edition|cut)/i, 'Ultimate Edition'],
  [/extended|extendida|\bv\.?\s?ext\b|versi[oó]n larga/i, 'Extended Edition'],
  [/special[\s._-]+edition|edici[oó]n especial/i, 'Special Edition'],
  [/unrated/i, 'Unrated'],
  [/uncut|sin censura/i, 'Uncut'],
  [/\bimax\b/i, 'IMAX'],
  [/remaster/i, 'Remastered'],
];
const PARECE_EDICION = /edition|edici[oó]n|\bcut\b|uncut|unrated|imax|remaster|extended|extendida|fan[\s-]?edit|versi[oó]n|montaje/i;
/** Ediciones que se distinguen por durar mas que la de cine (IMAX o Remastered no tienen por que). */
const ALARGA = /extended|extendida|director|ultimate|special|unrated|uncut/i;

const plano = (s: string) => s.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

/** El nombre de edicion que se reconoce en un texto libre (titulo interno del MKV, nombre de descarga). */
export function edicionEnTexto(texto: string | null | undefined): string | null {
  if (!texto) return null;
  return CONOCIDAS.find(([re]) => re.test(texto))?.[1] ?? null;
}

/**
 * La edicion que lleva un nombre «Titulo - Edicion (1986) 2160p EAC3», TAL CUAL esta escrita (tMM escribio `Directorˈs Cut` con un apostrofo raro:
 * cambiarlo renombraria carpetas para nada). Un guion del propio titulo no es una edicion («John Williams - The Berlin Concert»).
 */
export function edicionDeNombre(nombre: string, titulo: string): string | null {
  const plex = nombre.match(/\(\d{4}\) \{edition-(.+?)\}/i); // formato de Plex, el vigente desde el 18/12/2026
  if (plex) return plex[1].trim();
  const m = nombre.match(/^(.+) - (.+?) \(\d{4}\)/);
  if (!m) return null;
  const edicion = m[2].trim();
  if (plano(titulo).includes(plano(edicion))) return null;
  return plano(m[1]) === plano(limpiarParaDisco(titulo)) || PARECE_EDICION.test(edicion) ? edicion : null;
}

export type Sugerencia = { edicion: string | null; confianza: 'alta' | 'probable' | 'dudosa'; diferencia: number; oficial: number; motivo: string };

export function sugerirEdicion(d: { segundos: number | null; oficial: number | null; edicion: string | null; tituloInterno?: string | null }): Sugerencia | null {
  if (!d.segundos || !d.oficial || d.oficial < 45) return null;
  const real = d.segundos / 60;
  const dif = Math.round((real - d.oficial) * 10) / 10;
  if (d.edicion) {
    // Dura lo que la de cine pese a llevar una edicion larga: puede sobrar la etiqueta, o que TMDb ya de la duracion larga. No se afirma.
    if (ALARGA.test(d.edicion) && Math.abs(dif) <= 1.5) {
      return { edicion: null, confianza: 'dudosa', diferencia: dif, oficial: d.oficial, motivo: `Lleva «${d.edicion}» pero dura lo mismo que la oficial de TMDb` };
    }
    return null;
  }
  if (dif < 0) return null; // mas corta: copia PAL acelerada o recortada; no hay edicion que poner
  const interna = edicionEnTexto(d.tituloInterno);
  if (interna && (dif >= 2 || !ALARGA.test(interna))) {
    return { edicion: interna, confianza: 'alta', diferencia: dif, oficial: d.oficial, motivo: 'Lo dice el título interno del fichero' };
  }
  if (dif < 4) return null;
  if (dif > d.oficial * 0.4) return { edicion: null, confianza: 'dudosa', diferencia: dif, oficial: d.oficial, motivo: 'Dura muchísimo más que la oficial: comprueba que sea este título' };
  return { edicion: 'Extended Edition', confianza: 'probable', diferencia: dif, oficial: d.oficial, motivo: 'Dura más que la versión de cine' };
}
