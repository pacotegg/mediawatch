/*
 * Poner al dia un .nfo que ya existe sin perder lo que MediaWatch no gestiona.
 *
 * Los .nfo de tinyMediaManager traen mas cosas de las que guarda la base (etiquetas, enlaces a las imagenes, ids de TVDB y Trakt, fotos del
 * reparto...). Escribir uno nuevo desde cero las borraria. Aqui se parte el fichero en sus elementos de primer nivel y, por GRUPOS, se compara lo
 * que dice con lo que dice la base: si coincide se deja tal cual, letra por letra; si no, se cambia solo ese grupo. Un .nfo al dia sale identico.
 *
 * Si el .nfo es de OTRO titulo (id de TMDb distinto) o no se puede leer, no hay nada que conservar: se usa el nuevo entero.
 * Puro: texto entra, texto sale.
 */
import { parseNfoTexto, type NfoData } from './nfo.ts';

type Trozo = { tag: string | null; texto: string };
type Partido = { antes: string; trozos: Trozo[]; despues: string };

/** Los hijos directos de la raiz, con su texto exacto. `null` si el XML no cuadra. */
export function partirNfo(xml: string): Partido | null {
  const raiz = xml.match(/<(movie|tvshow|episodedetails)(\s[^>]*)?>/);
  if (!raiz || raiz.index === undefined) return null;
  let i = raiz.index + raiz[0].length;
  const antes = xml.slice(0, i);
  const trozos: Trozo[] = [];
  while (i < xml.length) {
    if (xml[i] !== '<') {
      const fin = xml.indexOf('<', i);
      if (fin < 0) return null;
      trozos.push({ tag: null, texto: xml.slice(i, fin) });
      i = fin;
      continue;
    }
    if (xml.startsWith(`</${raiz[1]}`, i)) return { antes, trozos, despues: xml.slice(i) };
    const fin = finDeElemento(xml, i);
    if (!fin) return null;
    trozos.push({ tag: fin.tag, texto: xml.slice(i, fin.hasta) });
    i = fin.hasta;
  }
  return null;
}

function finDeElemento(xml: string, desde: number): { tag: string | null; hasta: number } | null {
  let nivel = 0;
  let tag: string | null = null;
  let i = desde;
  while (i < xml.length) {
    const a = xml.indexOf('<', i);
    if (a < 0) return null;
    const especial = xml.startsWith('<!--', a) ? '-->' : xml.startsWith('<![CDATA[', a) ? ']]>' : null;
    if (especial) {
      const f = xml.indexOf(especial, a);
      if (f < 0) return null;
      i = f + especial.length;
      if (nivel === 0) return { tag: null, hasta: i };
      continue;
    }
    const m = /^<(\/?)([\w:.-]+)(?:"[^"]*"|'[^']*'|[^>"'])*?(\/?)>/.exec(xml.slice(a, a + 4000));
    if (!m) return null;
    i = a + m[0].length;
    if (nivel === 0) tag = m[2];
    if (m[1]) nivel--;
    else if (!m[3]) nivel++;
    if (nivel === 0) return { tag, hasta: i };
    if (nivel < 0) return null;
  }
  return null;
}

const t = (s?: string | null) => (s ?? '').trim();
const codec = (c?: string | null) => {
  const x = t(c).toLowerCase().replace(/[^a-z0-9]/g, '').replace('ddp', '');
  if (/^(hevc|h265|x265)/.test(x)) return 'hevc';
  if (/^(avc|h264|x264)/.test(x)) return 'h264';
  if (x === 'dca' || x.startsWith('dts')) return 'dts';
  if (x.startsWith('pcm')) return 'pcm';
  if (x.startsWith('aac')) return 'aac';
  return x;
};
const IDIOMA: Record<string, string> = { es: 'spa', esp: 'spa', en: 'eng', fr: 'fre', fra: 'fre', de: 'ger', deu: 'ger', it: 'ita', pt: 'por', ja: 'jpn', ko: 'kor', zh: 'chi', zho: 'chi', ru: 'rus', ca: 'cat', und: '' };
const idioma = (l?: string | null) => { const x = t(l).toLowerCase(); return IDIOMA[x] ?? x; };
const hdr = (h?: string | null) => t(h).toLowerCase().replace(/[^a-z0-9+]/g, '').replace('hdr10plus', 'hdr10+').replace(/^(dv|dovi)$/, 'dolbyvision');
const letras = (s?: string | null) => t(s).toLowerCase().replace(/[ˈ'’\s_-]/g, '');
const conjunto = (xs: string[]) => [...new Set(xs)].sort().join('|');

/** Los datos tecnicos (lo que se queda viejo al cambiar el fichero), comparables entre si. */
export const huellaTecnica = (n: NfoData) => [
  codec(n.video?.codec), n.video?.width ?? 0, n.video?.height ?? 0, hdr(n.video?.hdr),
  n.audio.map((a) => `${codec(a.codec)}:${idioma(a.language)}:${a.channels ?? 0}`).join(','),
].join(';');

type Grupo = { nombre: string; tags: string[]; igual: (viejo: NfoData, nuevo: NfoData) => boolean; vacio?: (nuevo: NfoData) => boolean };
const texto = (nombre: string, tags: string[], campo: (n: NfoData) => unknown): Grupo => ({
  nombre, tags, igual: (v, n) => t(String(campo(v) ?? '')) === t(String(campo(n) ?? '')), vacio: (n) => t(String(campo(n) ?? '')) === '',
});
const GRUPOS: Grupo[] = [
  texto('título', ['title'], (n) => n.title),
  texto('título original', ['originaltitle'], (n) => n.originalTitle),
  texto('título de orden', ['sorttitle'], (n) => n.sortTitle),
  // tMM la escribe como `DIRECTORS_CUT`: la misma edicion escrita de otra forma no es un cambio.
  { nombre: 'edición', tags: ['edition'], vacio: (n) => !n.edition, igual: (v, n) => letras(v.edition) === letras(n.edition) },
  texto('serie', ['showtitle'], (n) => n.showTitle),
  texto('temporada', ['season'], (n) => n.season),
  texto('episodio', ['episode'], (n) => n.episode),
  texto('año', ['year'], (n) => n.year),
  { nombre: 'notas', tags: ['ratings', 'rating', 'votes'], vacio: (n) => n.ratings.length === 0,
    // De un episodio la base solo guarda la nota principal: si es la misma, las de cada sitio se quedan en el fichero.
    igual: (v, n) => (n.ratings.length === 1 && n.ratings[0].fuente === 'default' && v.rating === n.rating)
      || conjunto(v.ratings.map((r) => `${r.fuente}:${r.valor}:${r.maximo}`)) === conjunto(n.ratings.map((r) => `${r.fuente}:${r.valor}:${r.maximo}`)) },
  texto('sinopsis', ['plot', 'outline'], (n) => n.plot),
  texto('lema', ['tagline'], (n) => n.tagline),
  // tMM redondeaba hacia abajo y aqui al minuto mas cercano: un minuto de diferencia no es un dato viejo.
  { nombre: 'duración', tags: ['runtime'], vacio: (n) => !n.runtime, igual: (v, n) => Math.abs((v.runtime ?? 0) - (n.runtime ?? 0)) <= 1 },
  texto('edad', ['mpaa', 'certification'], (n) => n.mpaa),
  { nombre: 'ids', tags: ['id', 'tmdbid', 'uniqueid'], vacio: (n) => !n.tmdbId && !n.imdbId,
    igual: (v, n) => (!n.tmdbId || v.tmdbId === n.tmdbId) && (!n.imdbId || v.imdbId === n.imdbId) },
  { nombre: 'país', tags: ['country'], vacio: (n) => !n.country, igual: (v, n) => t(v.country) === t(n.country) },
  texto('estreno', ['premiered', 'aired'], (n) => n.premiered),
  { nombre: 'géneros', tags: ['genre'], vacio: (n) => n.genres.length === 0, igual: (v, n) => conjunto(v.genres) === conjunto(n.genres) },
  { nombre: 'estudio', tags: ['studio'], vacio: (n) => !n.studio, igual: (v, n) => t(v.studio) === t(n.studio) },
  texto('saga', ['set'], (n) => n.collection),
  texto('tráiler', ['trailer'], (n) => n.trailer),
  { nombre: 'reparto', tags: ['director', 'credits', 'writer', 'actor'], vacio: (n) => n.people.length === 0,
    igual: (v, n) => conjunto(v.people.map((p) => `${p.role}:${p.name.toLowerCase()}`)) === conjunto(n.people.map((p) => `${p.role}:${p.name.toLowerCase()}`)) },
  { nombre: 'fecha de alta', tags: ['dateadded'], vacio: () => true, igual: (v) => Boolean(v.addedAt) },
  { nombre: 'datos técnicos', tags: ['fileinfo'], vacio: (n) => !n.video, igual: (v, n) => huellaTecnica(v) === huellaTecnica(n) },
];

export type Fusion = { xml: string; cambios: string[] };

/** `quitar`: grupos que una persona vacio a proposito (si no, un dato que la base no tiene nunca borra el del fichero). */
export function fusionarNfo(viejo: string, nuevo: string, quitar: string[] = []): Fusion {
  const entero = { xml: nuevo, cambios: ['todo'] };
  // Un fichero con varios episodios lleva varias fichas seguidas: la base solo conoce una, asi que no se toca.
  if ((viejo.match(/<(movie|tvshow|episodedetails)[\s>]/g) ?? []).length > 1) return { xml: viejo, cambios: [] };
  const a = partirNfo(viejo);
  const b = partirNfo(nuevo);
  const dv = parseNfoTexto(viejo);
  const dn = parseNfoTexto(nuevo);
  if (!a || !b || !dv || !dn) return entero;
  // El .nfo dice ser otro episodio: no se sabe cual de los dos tiene razon.
  if (dv.season != null && dv.episode != null && (dv.season !== dn.season || dv.episode !== dn.episode)) return { xml: viejo, cambios: [] };
  if (dv.tmdbId && dn.tmdbId && dv.tmdbId !== dn.tmdbId) return entero;

  const cambios: string[] = [];
  let trozos = a.trozos;
  for (const g of GRUPOS) {
    if (g.igual(dv, dn)) continue;
    const borrar = g.vacio?.(dn) ?? false;
    if (borrar && !quitar.includes(g.nombre)) continue;
    let nuevos = b.trozos.filter((x) => x.tag && g.tags.includes(x.tag));
    // Los ids de otras webs (TVDB, Trakt, Wikidata) que ya traia el fichero se conservan.
    if (g.nombre === 'ids') nuevos = nuevos.concat(trozos.filter((x) => x.tag === 'uniqueid' && !/type="(tmdb|imdb)"/.test(x.texto)));
    const esDelGrupo = (x: Trozo) => x.tag !== null && g.tags.includes(x.tag);
    const primero = trozos.findIndex(esDelGrupo);
    const bloque: Trozo[] = nuevos.flatMap((x, i) => (i === 0 ? [x] : [{ tag: null, texto: '\n  ' }, x]));
    if (primero >= 0) {
      const resto: Trozo[] = [];
      trozos.forEach((x, i) => {
        if (i === primero) resto.push(...bloque);
        else if (esDelGrupo(x)) { if (resto.length && resto[resto.length - 1].tag === null && !resto[resto.length - 1].texto.trim()) resto.pop(); }
        else resto.push(x);
      });
      trozos = resto;
    } else if (bloque.length) {
      const cola = trozos.length && trozos[trozos.length - 1].tag === null && !trozos[trozos.length - 1].texto.trim() ? trozos.length - 1 : trozos.length;
      trozos = [...trozos.slice(0, cola), { tag: null, texto: '\n  ' }, ...bloque, ...trozos.slice(cola)];
    }
    cambios.push(g.nombre);
  }
  if (cambios.length === 0) return { xml: viejo, cambios };
  return { xml: a.antes + trozos.map((x) => x.texto).join('') + a.despues, cambios };
}
