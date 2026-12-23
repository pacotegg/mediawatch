import { existsSync } from 'node:fs';
import { readdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { db, normalize } from '../db.ts';
import { config, DATA_DIR, type LibraryConfig } from '../config.ts';
import { parseNfo, type NfoData } from './nfo.ts';
import { indexarExtras } from '../media/extras.ts';
import { refrescarSello } from '../media/images.ts';
import { descargarTema } from './themes.ts';
import { limpiarNombre, esNombreGenerico, tituloDespuesDeNumeracion } from './nombres.ts';

// Los ids del .nfo llegan como texto; descargarTema los espera como numero.
function idNumerico(id?: string): number | null {
  const n = Number(id);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const VIDEO_EXT = new Set(['.mkv', '.mp4', '.avi', '.m4v', '.mov', '.wmv', '.mpg', '.mpeg', '.ts', '.webm']);
const SUB_EXT = new Set(['.srt', '.ass', '.ssa', '.vtt', '.sub']);
export const SKIP_DIRS = new Set(['.actors', 'extrathumbs', 'extras', 'extra', 'featurettes', 'behind the scenes', 'trailers', '.trickplay']);
export const JUNK = /\b(trailer|sample|muestra|teaser)\b/i;
/*
 * Suelo para no tragarse basura. Estaba en 20 MB y se estaba comiendo contenido
 * de verdad: los 4 «Specials» cortos de Hotel Fawlty (10-17 MB) y dos monologos.
 * Medido el 29/09/2026 sobre las 9 bibliotecas: por debajo de 20 MB hay 211
 * videos, pero 205 estan en carpetas de extras -y esos entran por su propia via,
 * que no mira el tamano-. En carpetas de CONTENIDO solo caian esos 6, ninguno
 * basura. Con 5 MB entran los seis y no aparece nada mas.
 */
export const MIN_VIDEO_BYTES = 5 * 1024 * 1024;

const LANG_MAP: Record<string, string> = {
  es: 'spa', esp: 'spa', spanish: 'spa', castellano: 'spa', español: 'spa', spa: 'spa',
  en: 'eng', eng: 'eng', english: 'eng', ingles: 'eng',
  ca: 'cat', cat: 'cat', catalan: 'cat',
  gl: 'glg', glg: 'glg', eu: 'eus', eus: 'eus', baq: 'eus',
  fr: 'fre', fre: 'fre', fra: 'fre', french: 'fre',
  de: 'ger', ger: 'ger', deu: 'ger', german: 'ger',
  it: 'ita', ita: 'ita', italian: 'ita',
  pt: 'por', por: 'por', ja: 'jpn', jpn: 'jpn', japanese: 'jpn',
  ko: 'kor', kor: 'kor', zh: 'chi', chi: 'chi', ru: 'rus', rus: 'rus',
};

const lang = (raw?: string): string | undefined => {
  if (!raw) return undefined;
  const key = raw.toLowerCase().trim();
  return LANG_MAP[key] ?? (key.length <= 3 ? key : undefined);
};

type Entry = { name: string; isDir: boolean; path: string };

function listDir(dir: string): Entry[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).map((d) => ({
      name: d.name,
      isDir: d.isDirectory(),
      path: join(dir, d.name),
    }));
  } catch {
    return [];
  }
}

/*
 * Papeles que sabe tener una imagen en una carpeta al estilo Kodi. Se usan para
 * dos cosas: reconocer la que toca, y —sobre todo— para NO coger una de otro
 * papel cuando falta la buena.
 */
const PAPELES = /-(poster|banner|clearart|clearlogo|logo|discart|keyart|landscape|thumb|fanart\d*|characterart|spine|backdrop\d*)\.(jpg|jpeg|png|webp)$/i;

const ES_IMAGEN = /\.(jpg|jpeg|png|webp)$/i;

/**
 * La imagen que hace de `papel` en esta carpeta.
 *
 * Suena a tontería y no lo es. El fichero de vídeo puede llamarse «Magnolia
 * (1999).mkv» mientras las imágenes se llaman «Magnolia (1999) 1080p
 * AC3-poster.jpg», porque se descargaron cuando el fichero tenía el nombre
 * largo. Buscando solo por el nombre del vídeo no se encuentra ninguna.
 *
 * El fallo que esto arregla: había un comodín `.jpg` cuyo sufijo, al quitarle
 * la extensión, quedaba en **cadena vacía**, así que cualquier `.jpg` que
 * empezara por el nombre de la película valía como carátula. En «Magnolia» la
 * primera por orden alfabético era el *banner* —una tira ancha— y eso es lo que
 * salía como cartel, sin forma de cambiarlo. Su `-poster.jpg` de verdad estaba
 * ahí al lado.
 *
 * Ahora: primero el nombre exacto, luego los nombres desnudos de siempre
 * (`poster.jpg`, `folder.jpg`), y si no, **cualquier imagen de ese papel** en la
 * carpeta, prefiriendo la que más se parezca al nombre del vídeo. El comodín
 * final solo vale para la carátula y nunca coge una imagen de otro papel.
 */
function findArt(
  files: Entry[],
  base: string,
  suffixes: string[],
  bare: string[],
  /*
   * Como se llama este papel de verdad, con sus variantes. Hace falta porque
   * las hay numeradas: nueve peliculas de la biblioteca traen `-fanart1.jpg` y
   * `-fanart2.jpg` pero ningun `-fanart.jpg` a secas, y con una lista de
   * sufijos fijos se quedaban sin fondo.
   */
  papel?: RegExp,
  comodinJpg = false,
): string | undefined {
  const lower = files.map((f) => ({ f, l: f.name.toLowerCase() }));
  const baseLower = base.toLowerCase();

  for (const s of suffixes) {
    const hit = lower.find(({ l }) => l === `${baseLower}${s}`);
    if (hit) return hit.f.path;
  }
  for (const b of bare) {
    const hit = lower.find(({ l }) => l === b);
    if (hit) return hit.f.path;
  }

  // Cualquier fichero de este papel, venga con el nombre que venga. Si hay
  // varios, gana el que comparta más principio con el nombre del vídeo: en una
  // carpeta con dos versiones de la misma película, cada una se queda la suya.
  const delPapel = lower.filter(({ l }) => (papel ? papel.test(l) : suffixes.some((s) => l.endsWith(s))));
  if (delPapel.length) {
    delPapel.sort((a, b) => prefijoComun(b.l, baseLower) - prefijoComun(a.l, baseLower));
    return delPapel[0].f.path;
  }

  /*
   * Último recurso, y solo para la carátula: una imagen suelta que empiece por
   * el nombre y que no sea de ningún otro papel. Sin esa segunda condición es
   * como se colaba el banner.
   */
  if (comodinJpg) {
    const hit = lower.find(({ l }) => l.startsWith(baseLower) && ES_IMAGEN.test(l) && !PAPELES.test(l));
    if (hit) return hit.f.path;
  }
  return undefined;
}

/** Cuántos caracteres comparten desde el principio. */
function prefijoComun(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/*
 * `\d*` en el fanart y en el fondo: las carpetas suelen traer varios y no
 * siempre hay uno sin numero. Se coge el que mas se parezca al nombre del
 * video, que con `-fanart1`, `-fanart2`... acaba siendo el primero.
 */
const COMO_SE_LLAMA = {
  poster: /-poster\.(jpg|jpeg|png|webp)$/i,
  fanart: /-(fanart|backdrop)\d*\.(jpg|jpeg|png|webp)$/i,
  clearlogo: /-(clearlogo|logo)\.(png|webp)$/i,
  landscape: /-(landscape|thumb)\.(jpg|jpeg|png|webp)$/i,
};

function artworkFor(files: Entry[], base: string) {
  return {
    // Los .webp sin prefijo (`poster.webp`...) los dejo la migracion de la cache a WebP: sin ellos, 20/10/2026, 5 fichas sin
    // cartel, 90 sin fondo, 77 sin logo y 38 sin horizontal teniendo el fichero en su carpeta.
    poster: findArt(files, base, ['-poster.jpg', '-poster.png', '-poster.webp'], ['poster.jpg', 'folder.jpg', 'cover.jpg', 'poster.png', 'poster.webp', 'folder.webp', 'cover.webp'], COMO_SE_LLAMA.poster, true),
    fanart: findArt(files, base, ['-fanart.jpg', '-fanart.png', '-fanart.webp', '-backdrop.jpg', '-backdrop.webp'], ['fanart.jpg', 'backdrop.jpg', 'backdrop1.jpg', 'fanart1.jpg', 'fanart.webp', 'backdrop.webp', 'fanart1.webp'], COMO_SE_LLAMA.fanart),
    clearlogo: findArt(files, base, ['-clearlogo.png', '-logo.png', '-clearlogo.webp', '-logo.webp'], ['clearlogo.png', 'logo.png', 'clearlogo.webp', 'logo.webp'], COMO_SE_LLAMA.clearlogo),
    landscape: findArt(files, base, ['-landscape.jpg', '-thumb.jpg', '-landscape.webp', '-thumb.webp'], ['landscape.jpg', 'thumb.jpg', 'landscape.webp', 'thumb.webp'], COMO_SE_LLAMA.landscape),
  };
}

/**
 * La miniatura de UN episodio: solo la que se llama exactamente como el. Con `findArt` valia cualquier `-thumb` de la
 * carpeta y, como los nombres de una temporada casi coinciden, el episodio 1 se quedaba con la del 3.
 */
function miniaturaDeEpisodio(files: Entry[], base: string): string | undefined {
  const b = base.toLowerCase();
  for (const ext of ['webp', 'jpg', 'png']) {
    const hit = files.find((f) => f.name.toLowerCase() === `${b}-thumb.${ext}`);
    if (hit) return hit.path;
  }
  return undefined;
}

function externalSubs(files: Entry[], base: string) {
  const baseLower = base.toLowerCase();
  const out: { language?: string; forced: boolean; path: string; codec: string }[] = [];
  for (const f of files) {
    const ext = extname(f.name).toLowerCase();
    if (!SUB_EXT.has(ext)) continue;
    const l = f.name.toLowerCase();
    if (!l.startsWith(baseLower)) continue;
    const middle = l.slice(baseLower.length, l.length - ext.length).replace(/^\./, '');
    const parts = middle.split('.').filter(Boolean);
    const forced = parts.some((p) => p === 'forced' || p === 'forzado');
    const code = parts.find((p) => p !== 'forced' && p !== 'forzado' && p !== 'sdh' && p !== 'default');
    out.push({ language: lang(code), forced, path: f.path, codec: ext.slice(1) });
  }
  return out;
}

function actorThumbs(dir: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const f of listDir(join(dir, '.actors'))) {
    if (f.isDir) continue;
    const k = normalize(basename(f.name, extname(f.name)).replace(/_/g, ' '));
    if (k) map.set(k, f.path);
  }
  return map;
}

function videoFiles(files: Entry[]): Entry[] {
  return files
    .filter((f) => !f.isDir && VIDEO_EXT.has(extname(f.name).toLowerCase()) && !JUNK.test(f.name))
    .filter((f) => {
      try {
        return statSync(f.path).size >= MIN_VIDEO_BYTES;
      } catch {
        return false;
      }
    });
}

function parseTitleYear(folderName: string): { title: string; year?: number } {
  return limpiarNombre(folderName);
}

/** `campos_fijados` es una lista «,plot,genres,»: lo que una persona editó a mano; el escáner no lo pisa desde el .nfo. */
const fijado = (campo: string) => `instr(',' || COALESCE(items.campos_fijados, '') || ',', ',${campo},') > 0`;

const stmt = {
  upsertItem: db.prepare(`
    INSERT INTO items (library_id, kind, folder, title, search_title, sort_title, original_title, year, plot,
      tagline, runtime, rating, votes, mpaa, premiered, studio, country, collection, trailer, imdb_id, tmdb_id,
      poster, fanart, clearlogo, landscape, added_at, scanned_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(folder) DO UPDATE SET
      library_id=excluded.library_id, kind=excluded.kind,
      -- Con meta_origen = 'tmdb' el titulo, el ano y todo lo que puso TMDb se quedan:
      -- sin .nfo el escaneo traia NULL en todos y lo borraba cada 24 h. Los items
      -- con .nfo no tienen meta_origen, y para ellos nada cambia.
      title=CASE WHEN ${fijado('title')} THEN items.title WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN items.title ELSE excluded.title END,
      search_title=CASE WHEN ${fijado('title')} THEN items.search_title WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN items.search_title ELSE excluded.search_title END,
      year=CASE WHEN ${fijado('year')} THEN items.year WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN items.year ELSE excluded.year END,
      sort_title=CASE WHEN ${fijado('sort_title')} THEN items.sort_title WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.sort_title, items.sort_title) ELSE excluded.sort_title END,
      original_title=CASE WHEN ${fijado('original_title')} THEN items.original_title WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.original_title, items.original_title) ELSE excluded.original_title END,
      plot=CASE WHEN ${fijado('plot')} THEN items.plot WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.plot, items.plot) ELSE excluded.plot END,
      tagline=CASE WHEN ${fijado('tagline')} THEN items.tagline WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.tagline, items.tagline) ELSE excluded.tagline END,
      runtime=CASE WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.runtime, items.runtime) ELSE excluded.runtime END,
      rating=CASE WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.rating, items.rating) ELSE excluded.rating END,
      votes=CASE WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.votes, items.votes) ELSE excluded.votes END,
      mpaa=CASE WHEN ${fijado('mpaa')} THEN items.mpaa WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.mpaa, items.mpaa) ELSE COALESCE(excluded.mpaa, items.mpaa) END,
      premiered=CASE WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.premiered, items.premiered) ELSE excluded.premiered END,
      studio=CASE WHEN ${fijado('studio')} THEN items.studio WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.studio, items.studio) ELSE excluded.studio END,
      country=CASE WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.country, items.country) ELSE excluded.country END,
      collection=CASE WHEN ${fijado('collection')} THEN items.collection WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.collection, items.collection) ELSE excluded.collection END,
      trailer=CASE WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.trailer, items.trailer) ELSE excluded.trailer END,
      imdb_id=CASE WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.imdb_id, items.imdb_id) ELSE excluded.imdb_id END,
      tmdb_id=CASE WHEN items.meta_origen IN ('tmdb', 'servidor', 'omdb') THEN COALESCE(excluded.tmdb_id, items.tmdb_id) ELSE excluded.tmdb_id END,
      -- Las imagenes elegidas a mano no se tocan; el resto se actualiza con lo
      -- que haya ahora en la carpeta. Sin esto, cambiar una caratula desde la
      -- ficha duraba hasta el siguiente escaneo.
      poster=CASE WHEN instr(COALESCE(items.arte_fijado,''), 'poster') > 0 THEN items.poster ELSE excluded.poster END,
      fanart=CASE WHEN instr(COALESCE(items.arte_fijado,''), 'fanart') > 0 THEN items.fanart ELSE excluded.fanart END,
      clearlogo=CASE WHEN instr(COALESCE(items.arte_fijado,''), 'clearlogo') > 0 THEN items.clearlogo ELSE excluded.clearlogo END,
      landscape=CASE WHEN instr(COALESCE(items.arte_fijado,''), 'landscape') > 0 THEN items.landscape ELSE excluded.landscape END,
      added_at=excluded.added_at, scanned_at=excluded.scanned_at
    RETURNING id`),
  upsertEpisode: db.prepare(`
    INSERT INTO episodes (show_id, season, episode, title, plot, aired, runtime, rating, thumb)
    VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(show_id, season, episode) DO UPDATE SET
      title=excluded.title, plot=excluded.plot, aired=excluded.aired,
      runtime=excluded.runtime, rating=excluded.rating, thumb=excluded.thumb
    RETURNING id`),
  upsertFile: db.prepare(`
    INSERT INTO media_files (item_id, episode_id, path, size, container, duration, video_codec, width, height, hdr)
    VALUES (?,?,?,?,?,?,?,?,?,?)
    -- COALESCE y no asignacion directa: estos valores vienen del .nfo, que
    -- muchas veces no trae duracion ni resolucion. Asignando a pelo, cada
    -- reescaneo borraba lo que ffprobe habia medido y lo dejaba a NULL; asi es
    -- como 166 ficheros acabaron sin resolucion y otros con duracion cero.
    -- NULLIF ademas del COALESCE: hay .nfo que no traen el hueco vacio sino un
    -- cero escrito, y un cero pasa el COALESCE tan campante. Es el motivo de
    -- que 107 ficheros perdieran la duracion medida en cada escaneo.
    -- El tamano y el contenedor si se pisan: esos salen del disco, no del .nfo.
    ON CONFLICT(path) DO UPDATE SET
      item_id=excluded.item_id, episode_id=excluded.episode_id, size=excluded.size, container=excluded.container,
      -- Una duracion YA MEDIDA por ffprobe no la pisa la del .nfo. El .nfo es de
      -- cuando tinyMediaManager scrapeo el titulo, y queda obsoleto si el fichero
      -- se recodifica o se cambia: «D'Artacan y los Tres Mosqueperros» tenia 2.798 s
      -- en la BD y son 1.452, porque cada escaneo reescribia la del .nfo encima de
      -- la medida y probed seguia a 1, asi que nadie volvia a medirla. Medidos el
      -- 30/09/2026: 134 ficheros con la duracion distinta de la real, 9 de ellos
      -- muy por encima (uno, «El nombre de la rosa», 4.294.967 s = 2^32/1000).
      -- Si el tamano cambia es otro fichero: entonces si se toma la del .nfo hasta
      -- que se vuelva a medir.
      duration=CASE
        WHEN media_files.probed = 1 AND COALESCE(media_files.duration, 0) > 0 AND excluded.size = media_files.size
          THEN media_files.duration
        ELSE COALESCE(NULLIF(excluded.duration, 0), media_files.duration)
      END,
      -- Lo mismo con el video: el .nfo sigue diciendo h264 despues de recodificar a HEVC y cada escaneo devolvia el codec
      -- viejo (25 ficheros el 26/10/2026: las estadisticas y el lote de recodificar los contaban como H.264).
      video_codec=CASE WHEN media_files.probed = 1 AND excluded.size = media_files.size AND media_files.video_codec IS NOT NULL
        THEN media_files.video_codec ELSE COALESCE(excluded.video_codec, media_files.video_codec) END,
      width=CASE WHEN media_files.probed = 1 AND excluded.size = media_files.size AND media_files.width > 0
        THEN media_files.width ELSE COALESCE(NULLIF(excluded.width, 0), media_files.width) END,
      height=CASE WHEN media_files.probed = 1 AND excluded.size = media_files.size AND media_files.height > 0
        THEN media_files.height ELSE COALESCE(NULLIF(excluded.height, 0), media_files.height) END,
      hdr=CASE WHEN media_files.probed = 1 AND excluded.size = media_files.size
        THEN media_files.hdr ELSE COALESCE(excluded.hdr, media_files.hdr) END,
      -- Si el fichero ha cambiado de tamano es otro fichero: probed=0 obliga a medirlo
    -- de nuevo (la columna es NOT NULL; con NULL el escaneo entero se deshacia).
      probed=CASE WHEN excluded.size <> media_files.size THEN 0 ELSE media_files.probed END
    RETURNING id`),
  clearTracks: db.prepare('DELETE FROM audio_tracks WHERE file_id = ?'),
  fileMedido: db.prepare('SELECT 1 AS si FROM media_files WHERE id = ? AND probed = 1'),
  clearSubsIncrustados: db.prepare('DELETE FROM sub_tracks WHERE file_id = ? AND external IS NULL'),
  subsExternos: db.prepare('SELECT id, external FROM sub_tracks WHERE file_id = ? AND external IS NOT NULL ORDER BY id'),
  updateSubExterno: db.prepare('UPDATE sub_tracks SET codec = ?, language = ?, forced = ? WHERE id = ?'),
  deleteSub: db.prepare('DELETE FROM sub_tracks WHERE id = ?'),
  audioMedido: db.prepare('SELECT 1 AS si FROM media_files WHERE id = ? AND probed = 1 AND EXISTS (SELECT 1 FROM audio_tracks WHERE file_id = ?)'),
  clearSubs: db.prepare('DELETE FROM sub_tracks WHERE file_id = ?'),
  addAudio: db.prepare('INSERT INTO audio_tracks (file_id, idx, codec, language, channels) VALUES (?,?,?,?,?)'),
  addSub: db.prepare('INSERT INTO sub_tracks (file_id, idx, codec, language, forced, external) VALUES (?,?,?,?,?,?)'),
  genre: db.prepare('INSERT INTO genres (name) VALUES (?) ON CONFLICT(name) DO UPDATE SET name=excluded.name RETURNING id'),
  linkGenre: db.prepare('INSERT OR IGNORE INTO item_genres (item_id, genre_id) VALUES (?,?)'),
  clearGenres: db.prepare('DELETE FROM item_genres WHERE item_id = ?'),
  camposFijados: db.prepare('SELECT campos_fijados FROM items WHERE id = ?'),
  episodioTmdb: db.prepare("SELECT id FROM episodes WHERE show_id = ? AND season = ? AND episode = ? AND meta_origen IN ('tmdb', 'servidor')"),
  metaOrigen: db.prepare('SELECT meta_origen FROM items WHERE id = ?'),
  imdbGeneros: db.prepare('SELECT generos FROM imdb_generos WHERE imdb_id = ?'),
  clearRatings: db.prepare("DELETE FROM item_ratings WHERE item_id = ? AND origen = 'nfo'"),
  addRating: db.prepare("INSERT OR REPLACE INTO item_ratings (item_id, fuente, valor, maximo, votos, origen) VALUES (?,?,?,?,?,'nfo')"),
  // `search_name` es el nombre sin tildes: es lo que permite encontrar a
  // «Adrián Colón» escribiendo «adrian colon», que es como se escribe cuando
  // se busca con prisa. Lo mismo que `search_title` hace con las películas.
  person: db.prepare(`INSERT INTO people (name, search_name, thumb) VALUES (?,?,?)
                      ON CONFLICT(name) DO UPDATE SET
                        search_name=excluded.search_name,
                        thumb=COALESCE(people.thumb, excluded.thumb) RETURNING id`),
  linkPerson: db.prepare('INSERT OR REPLACE INTO item_people (item_id, person_id, role, character, ord) VALUES (?,?,?,?,?)'),
  clearPeople: db.prepare('DELETE FROM item_people WHERE item_id = ?'),
  library: db.prepare('INSERT INTO libraries (name, path, kind, entrada) VALUES (?,?,?,?) ON CONFLICT(path) DO UPDATE SET name=excluded.name, kind=excluded.kind, entrada=excluded.entrada RETURNING id'),
  staleItems: db.prepare('SELECT id FROM items WHERE library_id = ? AND scanned_at < ?'),
  deleteItem: db.prepare('DELETE FROM items WHERE id = ?'),
};

function subtitulosDescargados(fileId: number) {
  const dir = join(DATA_DIR, 'subtitles', String(fileId));
  if (!existsSync(dir)) return [];
  const out: { language?: string; forced: boolean; path: string; codec: string }[] = [];
  try {
    for (const name of readdirSync(dir)) {
      const ext = extname(name).toLowerCase();
      if (!SUB_EXT.has(ext)) continue;
      const lower = name.toLowerCase();
      const parts = lower.slice(0, lower.length - ext.length).split('.').filter(Boolean);
      const forced = parts.some((p) => p === 'forced' || p === 'forzado');
      const code = parts.find((p) => p !== 'forced' && p !== 'forzado' && p !== 'sdh' && p !== 'default');
      out.push({ language: lang(code), forced, path: join(dir, name), codec: ext.slice(1) });
    }
  } catch {}
  return out;
}

function saveTracks(fileId: number, nfo: NfoData | null, subs: ReturnType<typeof externalSubs>) {
  // Medido por ffprobe: las pistas incrustadas ya son las del contenedor; solo se refrescan las de fuera (.srt).
  const medido = Boolean(stmt.fileMedido.get(fileId));
  if (!medido) stmt.clearSubsIncrustados.run(fileId);
  // El audio que ya midio ffprobe (indice de flujo real, Atmos, titulos) manda sobre el del .nfo: antes cada escaneo lo
  // borraba y, si el .nfo no traia audio, el fichero quedaba medido y mudo (254 de 5.671 el 20/10/2026).
  // Si el tamano cambia el upsert pone probed = 0 y vuelve a mandar el .nfo hasta que se mida de nuevo.
  if (!stmt.audioMedido.get(fileId, fileId)) {
    stmt.clearTracks.run(fileId);
    nfo?.audio.forEach((a, i) => stmt.addAudio.run(fileId, i, a.codec ?? null, lang(a.language) ?? null, a.channels ?? null));
  }

  /*
   * Los `<subtitle>` del `<streamdetails>` de tinyMediaManager **no son solo
   * las pistas del contenedor**: incluyen los `.srt` que hay al lado del
   * vídeo. Apuntarlos todos como incrustados (`external = NULL`) creaba una
   * pista fantasma por cada subtítulo externo.
   *
   * Comprobado el 25/09 contra la biblioteca real: «Doc of the Dead» tenía
   * dos filas de incrustadas en la base y `ffprobe` decía que el fichero no
   * tiene ninguna — eran sus dos `.srt`. Los datos de vídeo, audio y duración
   * del NFO sí son exactos (6 de 6 en una muestra al azar); el problema era
   * solo esta lectura.
   *
   * Hacía daño de verdad en tres sitios: la lista de la biblioteca enseñaba
   * subtítulos inexistentes, las estadísticas los contaban, y sobre todo
   * `media/transcribe.ts` elige como candidatos los ficheros **sin ninguna**
   * pista — así que se saltaba justo las películas que no tienen subtítulos y
   * habría que transcribir. Además oscilaba: `mediaInfo()` corrige las filas
   * al reproducir y el siguiente escaneo las volvía a pisar.
   *
   * Si el idioma ya lo cubre un fichero de al lado (o uno descargado en data/subtitles),
   * se da por hecho que la entrada del NFO es ese mismo fichero y no una pista del
   * contenedor. Lo que quede sin `.srt` equivalente sigue apuntándose como antes, para no
   * perder la información de los miles de ficheros que aún no se han probado con `ffprobe`.
   */
  const todosSubs = [...subs, ...subtitulosDescargados(fileId)];
  const idiomasExternos = new Set(todosSubs.map((s) => s.language ?? '?'));
  if (!medido) nfo?.subtitles.forEach((s, i) => {
    if (idiomasExternos.has(lang(s.language) ?? '?')) return;
    stmt.addSub.run(fileId, i, s.codec ?? 'embedded', lang(s.language) ?? null, 0, null);
  });
  // Los externos conservan su fila mientras el fichero siga ahí: el desfase guardado y la elección del perfil van por
  // `external-<id>`, y borrar y volver a crear en cada escaneo los dejaba apuntando a nada (23/12/2026).
  const deAntes = new Map<string, number>();
  for (const s of stmt.subsExternos.all(fileId) as { id: number; external: string }[]) {
    if (deAntes.has(s.external)) stmt.deleteSub.run(s.id);
    else deAntes.set(s.external, s.id);
  }
  for (const s of todosSubs) {
    const id = deAntes.get(s.path);
    if (id === undefined) stmt.addSub.run(fileId, null, s.codec, s.language ?? null, s.forced ? 1 : 0, s.path);
    else {
      stmt.updateSubExterno.run(s.codec, s.language ?? null, s.forced ? 1 : 0, id);
      deAntes.delete(s.path);
    }
  }
  for (const id of deAntes.values()) stmt.deleteSub.run(id);
}

/** Se reescriben enteras en cada escaneo: mandan los ficheros del disco. */
function saveRatings(itemId: number, nfo: { ratings?: { fuente: string; valor: number; maximo: number; votos: number }[] } | null) {
  if (!nfo || !nfo.ratings || !nfo.ratings.length) return;
  stmt.clearRatings.run(itemId);
  for (const r of nfo.ratings) stmt.addRating.run(itemId, r.fuente, r.valor, r.maximo, r.votos);
}

function saveGenresAndPeople(itemId: number, nfo: NfoData | null, thumbs: Map<string, string>) {
  // Identificado desde TMDb y sin .nfo: generos y reparto vienen de TMDb, no se borran.
  const origen = (stmt.metaOrigen.get(itemId) as { meta_origen: string | null } | undefined)?.meta_origen;
  if (!nfo && (origen === 'tmdb' || origen === 'servidor')) return;
  // Los géneros editados a mano (`campos_fijados` con «genres») no se reescriben desde el .nfo.
  const generosFijados = String((stmt.camposFijados.get(itemId) as { campos_fijados: string | null } | undefined)?.campos_fijados ?? '').includes(',genres,');
  if (!generosFijados) stmt.clearGenres.run(itemId);
  stmt.clearPeople.run(itemId);
  if (!nfo) return;
  /*
   * Generos de IMDb si los hay; si no, los del .nfo (que son de TMDb). Decision
   * del usuario el 26/09/2026: TMDb reparte generos de mas -Carrie o Arrastrame
   * al infierno salian tambien en Thriller- e IMDb da solo los que definen la
   * pelicula. Se buscan por el id de IMDb del .nfo, que no cambia, y NUNCA
   * dejan una pelicula sin generos: si IMDb solo trae generos sin equivalente
   * aqui (Biography, Sport...), la fila no existe o viene vacia y mandan los del
   * .nfo. Tabla imdb_generos en db.ts; la rellena
   * server/scripts/cargar_generos_imdb.py.
   */
  const deImdb = nfo.imdbId
    ? ((stmt.imdbGeneros.get(nfo.imdbId) as { generos: string } | undefined)?.generos ?? '')
        .split('|').filter(Boolean)
    : [];
  if (!generosFijados) {
    for (const g of deImdb.length > 0 ? deImdb : nfo.genres) {
      const row = stmt.genre.get(g) as { id: number };
      stmt.linkGenre.run(itemId, row.id);
    }
  }
  const seen = new Set<string>();
  for (const p of nfo.people) {
    const key = `${p.name}|${p.role}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const k = normalize(p.name);
    const localThumb = k ? thumbs.get(k) : null;
    const row = stmt.person.get(p.name, k || null, localThumb ?? null) as { id: number };
    stmt.linkPerson.run(itemId, row.id, p.role, p.character ?? null, p.order ?? null);
  }
}

/**
 * «servidor»: el administrador aplico la ficha de TMDb (reparto, estudios...) y el .nfo de ese titulo ya no manda para
 * los metadatos. El .nfo sigue sirviendo para los datos tecnicos del fichero hasta que ffprobe los mida.
 */
const gestionadoPorServidor = db.prepare("SELECT 1 AS si FROM items WHERE folder = ? AND meta_origen = 'servidor'");

function fileMeta(path: string, nfo: NfoData | null) {
  let size = 0;
  let added: string | undefined;
  try {
    const st = statSync(path);
    size = st.size;
    added = st.mtime.toISOString();
  } catch {}
  return {
    size,
    added: nfo?.addedAt ? nfo.addedAt.replace(' ', 'T') : added,
    container: extname(path).slice(1).toLowerCase(),
  };
}

/**
 * Quita la coletilla tecnica de los descargados de YouTube, que si no acaba de
 * titulo: «Dani Rovira; Los ninos (356p_25fps_H264-128kbit_AAC)».
 */
const sinColetillaTecnica = (s: string) =>
  s.replace(/\s*\((?=[^)]*(?:fps|kbit|H26[45]|AAC|x264|x265))[^)]*\)\s*$/i, '').trim();

const capitalizar = (p: string) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
/** ¿Palabra de tres letras o mas y sin una sola minuscula? Esta gritando. */
const esGrito = (p: string) => /^\p{Lu}{3,}$/u.test(p.replace(/[^\p{L}]/gu, '')) && /^[^\p{Ll}]*$/u.test(p);
const sinMinusculas = (p: string) => /^[^\p{Ll}]*$/u.test(p) && /\p{L}/u.test(p);

/**
 * «DANI ROVIRA» -> «Dani Rovira», pero «5 DIFERENCIAS DE PROGRAMAS ESPANOLES Y
 * AMERICANOS» -> «5 Diferencias de programas espanoles y americanos».
 *
 * La diferencia la marca cuantas palabras seguidas vienen en mayusculas: hasta
 * tres es un nombre propio y lleva todas con inicial; mas es una frase a gritos
 * y solo la primera. Las palabras de una o dos letras (JJ, WC, el «I» que
 * algunos usan de separador) no cuentan como grito, pero si continuan una racha
 * que ya venia, para que un «DE» no la parta en dos.
 */
function sinGritos(titulo: string): string {
  const palabras = titulo.split(' ');
  const salida = palabras.slice();
  let i = 0;
  while (i < palabras.length) {
    if (!esGrito(palabras[i])) { i++; continue; }
    let j = i;
    while (j + 1 < palabras.length && sinMinusculas(palabras[j + 1])) j++;
    const cuantas = j - i + 1;
    for (let k = i; k <= j; k++) {
      salida[k] = cuantas <= 3 || k === i ? capitalizar(palabras[k]) : palabras[k].toLowerCase();
    }
    i = j + 1;
  }
  return salida.join(' ');
}

/**
 * El nombre de un fichero suelto, presentable.
 *
 * Windows no deja poner `? / | : " * < >` en un nombre, y quien guardo estos
 * los cambio por caracteres parecidos: se deshace el cambio. El caso que mas se
 * nota es la `?` final, que aparece como `¿` -«¿Deporte¿»-.
 */
function tituloDeSuelto(base: string): string {
  let n = sinColetillaTecnica(base);
  n = n.replace(/⁄/g, '/').replace(/¦/g, '|').replace(/∶/g, ':');
  n = n.replace(/([^\s¿])¿(?=\s|$)/g, '$1?');
  // Parentesis de cierre huerfano de haber quitado la coletilla tecnica.
  if (!n.includes('(') && n.includes(')')) n = n.replace(/\s*\)/g, '');
  return sinGritos(n).replace(/\s{2,}/g, ' ').trim();
}

/**
 * `suelto` es un video que vive directamente en la raiz de la biblioteca, sin
 * carpeta propia: asi estan los 105 monologos de `E:\Monologos`, que se
 * perdian enteros porque `scanLibrary` solo miraba directorios.
 */
function scanMovieFolder(libId: number, dir: string, files: Entry[], now: string, suelto?: Entry) {
  const videos = suelto ? [suelto] : videoFiles(files);
  if (videos.length === 0) return 0;
  const main = suelto ?? videos.sort((a, b) => statSync(b.path).size - statSync(a.path).size)[0];
  const base = basename(main.name, extname(main.name));
  const nfoPath =
    files.find((f) => f.name.toLowerCase() === `${base.toLowerCase()}.nfo`)?.path ??
    (suelto ? undefined : files.find((f) => f.name.toLowerCase() === 'movie.nfo')?.path) ??
    (suelto ? undefined : files.find((f) => f.name.toLowerCase().endsWith('.nfo'))?.path);
  const nfoFichero = nfoPath ? parseNfo(nfoPath) : null;
  const clave = suelto ? suelto.path : dir;
  const nfo = gestionadoPorServidor.get(clave) ? null : nfoFichero;
  // Una carpeta que no dice nada (CD1, Movies...) no sirve de titulo: vale el nombre del fichero.
  const fromFolder = suelto || esNombreGenerico(basename(dir)) ? parseTitleYear(tituloDeSuelto(base)) : parseTitleYear(basename(dir));
  const title = nfo?.title ?? fromFolder.title;
  // `items.folder` es UNIQUE: 105 sueltos comparten carpeta, asi que la clave
  // de un suelto es su propia ruta, o se machacarian unos a otros.
  const art = artworkFor(files, base);
  const meta = fileMeta(main.path, nfoFichero);
  for (const ruta of Object.values(art)) refrescarSello(ruta);

  const item = stmt.upsertItem.get(
    libId, 'movie', clave, title, normalize(title), nfo?.sortTitle ?? null, nfo?.originalTitle ?? null,
    nfo?.year ?? fromFolder.year ?? null, nfo?.plot ?? null, nfo?.tagline ?? null, nfo?.runtime ?? null,
    nfo?.rating ?? null, nfo?.votes ?? null, nfo?.mpaa ?? null, nfo?.premiered ?? null, nfo?.studio ?? null,
    nfo?.country ?? null, nfo?.collection ?? null, nfo?.trailer ?? null, nfo?.imdbId ?? null, nfo?.tmdbId ?? null,
    art.poster ?? null, art.fanart ?? null, art.clearlogo ?? null, art.landscape ?? null, meta.added ?? null, now,
  ) as { id: number };

  if (!suelto) {
    db.prepare('DELETE FROM episodes WHERE show_id = ?').run(item.id);
  }

  const file = stmt.upsertFile.get(
    item.id, null, main.path, meta.size, meta.container, nfoFichero?.video?.duration ?? null,
    nfoFichero?.video?.codec ?? null, nfoFichero?.video?.width ?? null, nfoFichero?.video?.height ?? null, nfoFichero?.video?.hdr ?? null,
  ) as { id: number };

  saveTracks(file.id, nfoFichero, externalSubs(files, base));
  saveRatings(item.id, nfo);
  saveGenresAndPeople(item.id, nfo, actorThumbs(dir));
  // Un suelto no tiene carpeta propia: sus vecinos de la raiz no son sus extras.
  if (!suelto) indexarExtras(item.id, dir, title, now);
  void descargarTema(item.id, null, idNumerico(nfo?.tmdbId), 'movie', clave).catch(() => {});
  return 1;
}

function seasonNumber(name: string): number | null {
  const lower = name.toLowerCase();
  if (/^(specials?|especiales?)$/.test(lower)) return 0;
  const m = lower.match(/(?:season|temporada|s)\s*(\d+)/);
  return m ? Number(m[1]) : null;
}

function episodeNumbers(name: string): { season: number; episode: number } | null {
  const m = name.match(/s(\d{1,3})[\s._-]*e(\d{1,3})/i) ?? name.match(/(\d{1,2})x(\d{1,3})/i);
  return m ? { season: Number(m[1]), episode: Number(m[2]) } : null;
}

/**
 * «02 - Heroes de la Ciencia Ficcion» -> episodio 2. Numeracion de los
 * episodios que solo traen el numero delante, sin SxxExx. Se exige el guion
 * para no confundir un ano al principio del nombre con un numero de episodio.
 */
function numeroDelantero(base: string): number | null {
  const m = base.match(/^(\d{1,2})\s*[-.]\s*\S/);
  return m ? Number(m[1]) : null;
}

/**
 * Detecta si una carpeta corresponde a una serie en vez de una película:
 * 1. Tiene `tvshow.nfo`
 * 2. Tiene subcarpetas de temporada (`Season 1`, `Temporada 1`, etc.)
 * 3. Tiene vídeos con numeración de episodio (`S01E01`, `1x01`)
 * 4. Tiene 2 o más vídeos con numeración delantera (`01 - ...`, `02 - ...`)
 */
export function esCarpetaDeSerie(files: Entry[]): boolean {
  if (files.some((f) => !f.isDir && f.name.toLowerCase() === 'tvshow.nfo')) return true;
  if (files.some((f) => f.isDir && seasonNumber(f.name) !== null)) return true;
  const vids = files.filter((f) => !f.isDir && VIDEO_EXT.has(extname(f.name).toLowerCase()) && !JUNK.test(f.name));
  if (vids.some((v) => episodeNumbers(v.name) !== null)) return true;
  const conNum = vids.filter((v) => numeroDelantero(basename(v.name, extname(v.name))) !== null);
  if (conNum.length >= 2) return true;
  return false;
}

/**
 * El nombre sin la numeracion de delante, que no es parte del titulo: cae tanto
 * el «02 - » como el «s01e01 » de «s01e01 Queens of Sci-Fi».
 */
const tituloEpisodio = (base: string) =>
  base.replace(/^s\d{1,3}[\s._-]*e\d{1,3}[\s._-]*/i, '').replace(/^\d{1,2}\s*[-.]\s*/, '').trim() || base;

/** El titulo de un .nfo solo lleva numeracion si va separada («02 - Heroes»): «7-37» y «88-76» son titulos de verdad. */
const tituloDeNfo = (titulo: string) => (/^\d{1,2}[-.]\S/.test(titulo) ? titulo : tituloEpisodio(titulo));

/**
 * Sin .nfo: si el nombre trae SxxExx (o 1x05) se usa lo que va despues, o
 * «Episodio N» si no queda nada; si no trae numeracion, como hasta ahora.
 */
function tituloDeEpisodioSinNfo(base: string, episodio: number): string {
  if (episodeNumbers(base)) return tituloDespuesDeNumeracion(base) ?? `Episodio ${episodio}`;
  return tituloEpisodio(base);
}

function scanShowFolder(libId: number, dir: string, files: Entry[], now: string) {
  const nfoPath = files.find((f) => f.name.toLowerCase() === 'tvshow.nfo')?.path;
  const nfoFichero = nfoPath ? parseNfo(nfoPath) : null;
  // Serie adoptada por el servidor: ni ella ni sus episodios se reescriben desde los .nfo (los datos tecnicos si, hasta medirlos).
  const servidor = Boolean(gestionadoPorServidor.get(dir));
  const nfo = servidor ? null : nfoFichero;
  const fromFolder = parseTitleYear(basename(dir));
  const title = nfo?.title ?? fromFolder.title;
  const art = artworkFor(files, basename(dir));
  for (const ruta of Object.values(art)) refrescarSello(ruta);

  const item = stmt.upsertItem.get(
    libId, 'show', dir, title, normalize(title), nfo?.sortTitle ?? null, nfo?.originalTitle ?? null,
    nfo?.year ?? fromFolder.year ?? null, nfo?.plot ?? null, nfo?.tagline ?? null, nfo?.runtime ?? null,
    nfo?.rating ?? null, nfo?.votes ?? null, nfo?.mpaa ?? null, nfo?.premiered ?? null, nfo?.studio ?? null,
    nfo?.country ?? null, nfo?.collection ?? null, nfo?.trailer ?? null, nfo?.imdbId ?? null, nfo?.tmdbId ?? null,
    art.poster ?? null, art.fanart ?? null, art.clearlogo ?? null, art.landscape ?? null, now, now,
  ) as { id: number };

  db.prepare('DELETE FROM media_files WHERE item_id = ? AND episode_id IS NULL').run(item.id);

  saveRatings(item.id, nfo);
  saveGenresAndPeople(item.id, nfo, actorThumbs(dir));
  indexarExtras(item.id, dir, title, now);
  void descargarTema(item.id, idNumerico(nfo?.tvdbId), idNumerico(nfo?.tmdbId), 'show', dir).catch(() => {});

  const seasonDirs = files.filter((f) => f.isDir && seasonNumber(f.name) !== null);
  let episodes = 0;
  let latestAdded: string | undefined;

  /*
   * Hay series con los episodios sueltos en su propia carpeta, sin «Season N»:
   * asi esta «Un siglo de Ciencia Ficcion», 26 episodios que se perdian
   * ENTEROS -sin `seasonDirs`, `episodes` quedaba a 0 y el item se borraba, asi
   * que la serie no existia en TvWatch-. Cuando no hay ninguna carpeta de
   * temporada, la de la serie hace de temporada 1.
   *
   * Solo cuando NO hay ninguna: si una serie tiene «Season N» y ademas algun
   * video suelto, se deja como estaba, para no arriesgar episodios duplicados.
   */
  const grupos = seasonDirs.length > 0
    ? seasonDirs.map((sd) => ({ nombre: sd.name, files: listDir(sd.path) }))
    : [{ nombre: '', files }];

  for (const grupo of grupos) {
    const seasonFiles = grupo.files;
    // Numeración de reserva cuando el nombre no trae SxxExx: por temporada, no
    // por serie entera, o la temporada 2 seguía contando donde dejó la 1.
    let episodeEnEstaTemporada = 0;
    for (const video of videoFiles(seasonFiles)) {
      const base = basename(video.name, extname(video.name));
      const suelto = numeroDelantero(base);
      const nums = episodeNumbers(video.name)
        ?? (suelto !== null ? { season: seasonNumber(grupo.nombre) ?? 1, episode: suelto } : null)
        ?? { season: seasonNumber(grupo.nombre) ?? 1, episode: episodeEnEstaTemporada + 1 };
      const epNfoPath = seasonFiles.find((f) => f.name.toLowerCase() === `${base.toLowerCase()}.nfo`)?.path;
      const epNfoFichero = epNfoPath ? parseNfo(epNfoPath) : null;
      // En una serie gestionada el .nfo del episodio solo se lee la primera vez (episodio nuevo); despues manda la base.
      const gestionado = servidor && Boolean(stmt.episodioTmdb.get(item.id, nums.season, nums.episode));
      const epNfo = gestionado ? null : epNfoFichero;
      const thumb = miniaturaDeEpisodio(seasonFiles, base);
      refrescarSello(thumb);
      const meta = fileMeta(video.path, epNfoFichero);
      if (meta.added && (!latestAdded || meta.added > latestAdded)) latestAdded = meta.added;

      // Episodio ya rellenado desde TMDb y sin .nfo: titulo, sinopsis y miniatura se quedan.
      const yaDeTmdb = epNfo ? undefined
        : stmt.episodioTmdb.get(item.id, nums.season, nums.episode) as { id: number } | undefined;
      const ep = yaDeTmdb ?? stmt.upsertEpisode.get(
        item.id, epNfo?.season ?? nums.season, epNfo?.episode ?? nums.episode,
        // Tambien al titulo del .nfo: los de «Un siglo de Ciencia Ficcion» los
        // genero tinyMediaManager desde el nombre del fichero, asi que traen
        // dentro el mismo «02 - » que se queria quitar.
        epNfo?.title ? tituloDeNfo(epNfo.title) : tituloDeEpisodioSinNfo(base, epNfo?.episode ?? nums.episode), epNfo?.plot ?? null, epNfo?.premiered ?? null,
        epNfo?.runtime ?? null, epNfo?.rating ?? null, thumb ?? null,
      ) as { id: number };

      const file = stmt.upsertFile.get(
        null, ep.id, video.path, meta.size, meta.container, epNfoFichero?.video?.duration ?? null,
        epNfoFichero?.video?.codec ?? null, epNfoFichero?.video?.width ?? null, epNfoFichero?.video?.height ?? null, epNfoFichero?.video?.hdr ?? null,
      ) as { id: number };

      saveTracks(file.id, epNfoFichero, externalSubs(seasonFiles, base));
      episodes++;
      episodeEnEstaTemporada++;
    }
  }

  if (episodes === 0) {
    // No se borra aquí: una carpeta que no se pudo leer (disco que se desconecta) se vería igual que una serie vacía.
    // Se deja como vieja y la limpieza del final de `scanLibrary` decide, con su guarda de borrados masivos.
    db.prepare("UPDATE items SET scanned_at = '' WHERE id = ?").run(item.id);
    return 0;
  }
  if (latestAdded) db.prepare('UPDATE items SET added_at = ? WHERE id = ?').run(latestAdded, item.id);
  return 1;
}

export type ScanProgress = { library: string; done: number; total: number; current: string };

/** Deja que el resto del servidor respire: una petición ya en curso puede seguir. */
function cederElHilo(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/*
 * Trocear en lotes, cada uno en su propia transaccion, y ceder el hilo entre
 * lotes.
 *
 * Antes era una unica transaccion para la biblioteca entera: 1.834 titulos y
 * 5.566 ficheros procesados en un solo tiron sincrono. Medido con el latido
 * del bucle de eventos: 235 segundos seguidos sin que el servidor contestara
 * a nadie, ni a la raiz. `node:sqlite` es sincrono de verdad, asi que la unica
 * forma de que otra peticion se cuele es que no haya ninguna transaccion
 * abierta en el momento de ceder — de ahi que el `await` vaya siempre
 * *despues* del `COMMIT`, nunca en mitad de una transaccion.
 *
 * El tamano del lote (25) es el mismo con el que ya se avisaba del progreso:
 * no es un numero nuevo, es reusar el que ya se habia medido como razonable.
 */
const LOTE = 25;

/*
 * Una carpeta es una transaccion que lee antes de escribir. Si otro hilo escribe entre medias, SQLite contesta «database is locked» al momento, sin
 * respetar `busy_timeout` (la foto de la base ya es vieja), y eso tiraba el escaneo entero (22/12/2026, 02:12). Se repite esa carpeta y ya esta.
 * No es BEGIN IMMEDIATE a proposito: tendria la base cogida mientras se lee el disco, y el servidor solo espera 3 s para escribir.
 */
export function enTransaccion<T>(hacer: () => T): T {
  for (let intento = 1; ; intento++) {
    db.exec('BEGIN');
    try {
      const r = hacer();
      db.exec('COMMIT');
      return r;
    } catch (err) {
      db.exec('ROLLBACK');
      if (intento >= 4 || !/database is locked/i.test((err as Error).message)) throw err;
    }
  }
}

async function escanearCarpetas(
  lib: LibraryConfig,
  row: { id: number },
  entries: Entry[],
  now: string,
  onProgress?: (p: ScanProgress) => void,
): Promise<number> {
  let count = 0;
  for (let inicio = 0; inicio < entries.length; inicio += LOTE) {
    const lote = entries.slice(inicio, inicio + LOTE);
    for (let j = 0; j < lote.length; j++) {
      const entry = lote[j];
      const files = listDir(entry.path);
      const esShow = lib.kind === 'show' || (esFuenteDelScraper(lib) && esCarpetaDeSerie(files));
      count += enTransaccion(() => (esShow
        ? scanShowFolder(row.id, entry.path, files, now)
        : scanMovieFolder(row.id, entry.path, files, now)));
      if ((inicio + j) % 25 === 0) {
        onProgress?.({ library: lib.name, done: inicio + j + 1, total: entries.length, current: entry.name });
      }
    }
    if (inicio + LOTE < entries.length) await cederElHilo();
  }
  return count;
}

/*
 * Ficheros que ya no estan, en carpetas que siguen. El pipeline recodifica
 * en su sitio y a veces cambia el nombre: la carpeta de la pelicula queda,
 * con su logo y su fondo, pero el .mkv antiguo no. Hasta ahora esa fila se
 * quedaba para siempre y la ficha decia «No se pudieron leer las pistas».
 *
 * Tambien en lotes: una biblioteca puede tener miles de ficheros y cada uno
 * pasa por `existsSync`, que sobre `E:\` en un momento malo del disco no es
 * gratis multiplicado por miles.
 */
async function retirarFicherosAusentes(libraryId: number, forzar: boolean): Promise<number> {
  const ficheros = db
    .prepare(`SELECT f.id, f.path FROM media_files f
               LEFT JOIN items i ON i.id = f.item_id
               LEFT JOIN episodes e ON e.id = f.episode_id
               LEFT JOIN items s ON s.id = e.show_id
              WHERE COALESCE(i.library_id, s.library_id) = ?`)
    .all(libraryId) as { id: number; path: string }[];
  const ausentes: number[] = [];
  const LOTE_FICHEROS = 200;
  for (let inicio = 0; inicio < ficheros.length; inicio += LOTE_FICHEROS) {
    for (const f of ficheros.slice(inicio, inicio + LOTE_FICHEROS)) if (!existsSync(f.path)) ausentes.push(f.id);
    if (inicio + LOTE_FICHEROS < ficheros.length) await cederElHilo();
  }
  // Quitar un fichero cambia su id al volver a aparecer, y sin id las miniaturas de la barra se tiran: si de golpe
  // «faltan» muchos, lo que falla es el disco, no los ficheros.
  if (!forzar && demasiadoParaSerVerdad(ausentes.length, ficheros.length, 15)) {
    throw new Error(`Faltan ${ausentes.length} de ${ficheros.length} ficheros de la biblioteca: parece que el disco no responde. No se ha retirado ninguno (si es verdad, escanea con --forzar).`);
  }
  let retirados = 0;
  for (let inicio = 0; inicio < ausentes.length; inicio += LOTE_FICHEROS) {
    db.exec('BEGIN');
    try {
      for (const id of ausentes.slice(inicio, inicio + LOTE_FICHEROS)) {
        stmt.clearTracks.run(id);
        stmt.clearSubs.run(id);
        db.prepare('DELETE FROM media_files WHERE id = ?').run(id);
        retirados++;
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    if (inicio + LOTE_FICHEROS < ausentes.length) await cederElHilo();
  }
  return retirados;
}

/**
 * ¿Retirar tanto de golpe es creíble? Una biblioteca de verdad pierde un puñado de títulos de vez en cuando; perder
 * casi todos en una pasada es un disco que no responde. Con menos de 20 elementos no se aplica (bibliotecas nuevas).
 */
function demasiadoParaSerVerdad(quitar: number, antes: number, minimo: number): boolean {
  return antes >= 20 && quitar > Math.max(minimo, antes * 0.3);
}

export type OpcionesEscaneo = {
  /** Aplicar aunque se retire mucho de golpe: solo cuando el usuario sabe que es verdad. */
  forzar?: boolean;
  /** Solo estas bibliotecas (por ruta), activas o no. Sin esto se escanean las activas. */
  solo?: string[];
  /**
   * Escaneo PARCIAL: dentro de esas bibliotecas, solo estas carpetas (o videos sueltos de la raiz), por ruta completa. No relee el resto
   * ni retira nada: sin el recorrido completo no se sabe que falta de verdad. Es lo que necesita analizar 2 ficheros sin pagar minutos.
   */
  carpetas?: string[];
};

/** Una fuente del scraper (carpeta de entrada) frente a una biblioteca de verdad. */
export const esFuenteDelScraper = (lib: LibraryConfig) => config.fuentesScraper.some((f) => resolve(f.path).toLowerCase() === resolve(lib.path).toLowerCase());

export async function scanLibrary(lib: LibraryConfig, onProgress?: (p: ScanProgress) => void, opciones: OpcionesEscaneo = {}): Promise<number> {
  const forzar = Boolean(opciones.forzar);
  const now = new Date().toISOString();
  const row = stmt.library.get(lib.name, lib.path, lib.kind, esFuenteDelScraper(lib) ? 1 : 0) as { id: number };
  // Si la raíz no se puede leer (E: desconectado, USB reconectándose) no hay nada que escanear ni que retirar: parar.
  // `listDir` devuelve [] ante cualquier error, y una biblioteca «vacía» se llevaba por delante todos sus títulos.
  try {
    readdirSync(lib.path);
  } catch (err) {
    throw new Error(`La biblioteca «${lib.name}» (${lib.path}) no responde: ${(err as Error).message}. No se ha tocado nada.`);
  }
  const titulosAntes = (db.prepare('SELECT COUNT(*) AS n FROM items WHERE library_id = ?').get(row.id) as { n: number }).n;
  const todo = listDir(lib.path);
  const quiere = opciones.carpetas?.length ? new Set(opciones.carpetas.map((c) => resolve(c).toLowerCase())) : null;
  const pedida = (e: Entry) => !quiere || quiere.has(resolve(e.path).toLowerCase());
  const entries = todo.filter((e) => e.isDir && !SKIP_DIRS.has(e.name.toLowerCase()) && !e.name.startsWith('_') && pedida(e));

  let count = await escanearCarpetas(lib, row, entries, now, onProgress);

  /*
   * Videos sueltos en la raiz, cada uno una pelicula. Solo en bibliotecas de
   * peliculas: en una de series un video en la raiz no dice de que serie es.
   * Medido el 29/09/2026: de 106 ficheros de `E:\Monologos` solo entraba 1, el
   * unico con carpeta propia.
   */
  if (lib.kind === 'movie') {
    const sueltos = videoFiles(todo).filter(pedida);
    for (let inicio = 0; inicio < sueltos.length; inicio += LOTE) {
      const lote = sueltos.slice(inicio, inicio + LOTE);
      for (const video of lote) {
        count += enTransaccion(() => scanMovieFolder(row.id, lib.path, todo, now, video));
      }
      if (inicio + LOTE < sueltos.length) await cederElHilo();
    }
    if (sueltos.length > 0) console.log(`[escaneo] ${lib.name}: ${sueltos.length} videos sueltos en la raiz`);
  }

  // Un escaneo parcial no ha visto toda la biblioteca: lo que no tocó no esta «ausente», solo no se miro.
  if (quiere) {
    onProgress?.({ library: lib.name, done: entries.length, total: entries.length, current: '' });
    return count;
  }

  const viejos = stmt.staleItems.all(row.id, now) as { id: number }[];
  // Borrar un título se lleva por cascada el progreso, los favoritos y el historial de todos los perfiles.
  if (!forzar && demasiadoParaSerVerdad(viejos.length, titulosAntes, 10)) {
    throw new Error(`Se iban a quitar ${viejos.length} de ${titulosAntes} títulos de «${lib.name}»: parece que el disco no responde. No se ha borrado nada (si es verdad, escanea con --forzar).`);
  }
  db.exec('BEGIN');
  try {
    for (const stale of viejos) stmt.deleteItem.run(stale.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const retirados = await retirarFicherosAusentes(row.id, forzar);

  onProgress?.({ library: lib.name, done: entries.length, total: entries.length, current: '' });
  if (retirados > 0) console.log(`[escaneo] ${lib.name}: ${retirados} ficheros ya no estan en disco, retirados`);
  return count;
}

/** Re-reads a single title's folder, so a subtitle or artwork drop shows up
 *  without paying for a full library pass. */
export function rescanItem(itemId: number): boolean {
  const row = db
    .prepare('SELECT i.folder, i.library_id, i.kind AS item_kind, l.kind AS lib_kind, l.entrada FROM items i JOIN libraries l ON l.id = i.library_id WHERE i.id = ?')
    .get(itemId) as { folder: string; library_id: number; item_kind: LibraryConfig['kind']; lib_kind: LibraryConfig['kind']; entrada: number } | undefined;
  if (!row) return false;

  const now = new Date().toISOString();
  /*
   * En un video suelto de la raiz, `folder` es la ruta del PROPIO FICHERO, no
   * una carpeta (ver `scanMovieFolder`): hay que leer la carpeta que lo
   * contiene y volver a pasarlo como suelto, o `listDir` no devuelve nada y el
   * reescaneo borraria el item.
   */
  const esFichero = existsSync(row.folder) && !statSync(row.folder).isDirectory();
  const dir = esFichero ? dirname(row.folder) : row.folder;
  const files = listDir(dir);
  const suelto = esFichero ? files.find((f) => f.path === row.folder) : undefined;
  if (esFichero && !suelto) return false;
  db.exec('BEGIN');
  try {
    const esShow = row.item_kind === 'show' || row.lib_kind === 'show' || (row.entrada === 1 && !esFichero && esCarpetaDeSerie(files));
    const count = !esShow
      ? scanMovieFolder(row.library_id, dir, files, now, suelto)
      : scanShowFolder(row.library_id, dir, files, now);
    db.exec('COMMIT');
    return count > 0;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export async function scanAll(onProgress?: (p: ScanProgress) => void, opciones: OpcionesEscaneo = {}) {
  const results: { name: string; count: number }[] = [];
  const fallos: string[] = [];
  // Una biblioteca que no responde no impide escanear las demás; el fallo se avisa al final.
  // El escaneo general solo toca las bibliotecas; las fuentes del scraper solo se escanean cuando se piden por su ruta.
  const fuentes = opciones.solo ? [...config.libraries, ...config.fuentesScraper].filter((l) => opciones.solo!.includes(l.path)) : config.libraries.filter((l) => l.activa !== false);
  for (const lib of fuentes) {
    try {
      results.push({ name: lib.name, count: await scanLibrary(lib, onProgress, opciones) });
    } catch (err) {
      fallos.push((err as Error).message);
    }
  }

  /*
   * Plegar el WAL al acabar. SQLite no encoge nunca el `-wal` por su cuenta:
   * el autocheckpoint lo reutiliza desde el principio, pero el fichero se
   * queda del tamaño de la mayor ráfaga de escrituras que haya visto. Medido
   * el 26/09/2026 tras la tanda de subtítulos: `tvwatch.db` 167,3 MB y
   * `tvwatch.db-wal` 166,6 MB, casi el doble de disco para la misma base.
   *
   * Esto NO es `optimizarBaseDeDatos()`: no hay `VACUUM` ni `ANALYZE`, que sí
   * bloquean y por eso siguen siendo cosa de Ajustes, a mano. Un checkpoint
   * TRUNCATE solo vuelca las páginas pendientes y corta el fichero. Si hay
   * alguien leyendo, devuelve ocupado y no pasa nada: se plegará al siguiente
   * escaneo. Por eso no se comprueba el resultado ni se aborta el escaneo
   * -que ya ha terminado bien- si esto no puede hacerse.
   */
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch (err) {
    console.error('[escaneo] no se pudo plegar el WAL:', (err as Error).message);
  }

  if (fallos.length > 0) throw new Error(fallos.join(' | '));
  return results;
}

/*
 * `scanAll()` en su propio hilo (scan-worker.ts), para que un escaneo largo
 * no dependa de ceder el hilo bien en cada rincón del código: pase lo que
 * pase ahí dentro, el servidor HTTP no se entera. Ver el comentario de
 * scan-worker.ts para el porqué completo.
 */
let escaneosEnCurso = 0;
/** ¿Hay un escaneo corriendo en su hilo? Lo mira `organizar`, que no debe mover ficheros mientras se escanea. */
export const escaneoEnCurso = () => escaneosEnCurso > 0;

export function scanAllEnWorker(onProgress?: (p: ScanProgress) => void, solo?: string[], carpetas?: string[]): Promise<{ name: string; count: number }[]> {
  escaneosEnCurso++;
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./scan-worker.ts', import.meta.url), { workerData: { solo, carpetas } });
    let asentado = false;
    worker.on('message', (msg: { type: string; progress?: ScanProgress; results?: { name: string; count: number }[]; message?: string }) => {
      if (msg.type === 'progress' && msg.progress) {
        onProgress?.(msg.progress);
      } else if (msg.type === 'done') {
        asentado = true;
        escaneosEnCurso--;
        resolve(msg.results ?? []);
      } else if (msg.type === 'error') {
        asentado = true;
        escaneosEnCurso--;
        reject(new Error(msg.message));
      }
    });
    worker.on('error', (err) => {
      if (!asentado) { asentado = true; escaneosEnCurso--; reject(err); }
    });
    worker.on('exit', (code) => {
      if (!asentado) { asentado = true; escaneosEnCurso--; reject(new Error(`El worker de escaneo terminó sin avisar (código ${code})`)); }
    });
  });
}
