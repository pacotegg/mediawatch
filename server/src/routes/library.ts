import { config, DATA_DIR } from '../config.ts';
import { avanzar } from '../media/historial.ts';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { mkdir, stat as statAsync, unlink, writeFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { ficheroDelBuzon } from '../media/buzon.ts';
import { descargar, formatoDeImagen, imagenesDeSaga, urlDeArteValida } from '../scanner/tmdb.ts';
import { descargarTema, rutaTema, tieneTema } from '../scanner/themes.ts';
import { tieneFuncionLicencia } from '../media/licencia.ts';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { db, normalize } from '../db.ts';
import { existe, thumbnail } from '../media/images.ts';
import { hermanaDeArte } from '../media/arte-hermana.ts';
import { clearDialogue, dialogueStats, ftsQuery, indexarEnSegundoPlano, searchDialogue } from '../scanner/dialogue.ts';
import { detallePersona } from '../scanner/people.ts';
import { currentUser, deFuera, requireUser, sesionDe } from './auth.ts';
import { itemPermitido } from './play.ts';
import { marcarActividad } from '../media/ocupado.ts';
import { loteOmdb, pararOmdb, rellenarConOmdb } from '../media/omdb.ts';
import { letrasDe } from '../media/letras.ts';
import { versionBiblioteca } from '../media/version-biblioteca.ts';
import { obtenerResenas } from '../media/reviews.ts';
import { paginaTrailer, trailerDe } from '../media/trailers.ts';
import { toString as qrComoSvg } from 'qrcode';
import { parsearRango } from '../media/rango.ts';
import { etiquetasTecnicas } from '../media/etiquetas.ts';
import { aspectoDe, huellaDe, marcaDe, sinMargen, versionClara } from '../media/logos-estudio.ts';
import { notificarProgresoAPlex } from '../media/plex.ts';

const MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

// `stat` asincrono: el original esta en E: (disco duro), y un `statSync` alli
// llega a 14 ms con el hilo parado. Una rejilla de carátulas son cientos.
async function sendImage(reply: FastifyReply, path: string) {
  let stat;
  try {
    stat = await statAsync(path);
  } catch {
    // Ruta anterior a la conversión a WebP (o al revés): se sirve la hermana si existe.
    const hermana = await hermanaDeArte(path);
    if (!hermana) return reply.code(404).send({ error: 'Imagen no disponible' });
    path = hermana;
    try {
      stat = await statAsync(path);
    } catch {
      return reply.code(404).send({ error: 'Imagen no disponible' });
    }
  }
  return reply
    .header('Content-Type', MIME[extname(path).toLowerCase()] ?? 'image/jpeg')
    .header('Content-Length', stat.size)
    .header('Cache-Control', 'public, max-age=2592000')
    .header('ETag', `"${stat.mtimeMs}-${stat.size}"`)
    .send(createReadStream(path));
}

async function serveArt(reply: FastifyReply, source: string | null, width: number | undefined, formato: 'webp' | 'jpg' = 'webp') {
  if (!source) return reply.code(404).send({ error: 'Sin imagen' });
  if (!width) return sendImage(reply, source);
  try {
    return sendImage(reply, await thumbnail(source, Math.min(Math.round(width), 1920), formato));
  } catch {
    return sendImage(reply, source);
  }
}

/*
 * «Alfabético, pero en orden de estreno»: las películas de una misma colección van juntas, en el sitio alfabético de la
 * PRIMERA de la saga y por año dentro de ella (Alien, Aliens, Alien³, Resurrección, Covenant, Romulus; antes: Alien, Covenant,
 * Resurrección, Romulus, Aliens, Alien³). El abecedario cuenta cada saga bajo la letra de su primera película, no de la suya
 * («El imperio contraataca» cuelga de la S de Star Wars). Lo que no tiene colección se ordena por su propio título.
 */
export const TITULO_SAGA = `COALESCE(
  (SELECT COALESCE(p.sort_title, p.title) FROM items_biblioteca p
    WHERE i.kind = 'movie' AND p.kind = 'movie' AND p.collection = NULLIF(i.collection, '')
    ORDER BY COALESCE(p.year, 9999), p.id LIMIT 1),
  COALESCE(i.sort_title, i.title))`;
const ORDEN_TITULO = `clave_orden(${TITULO_SAGA}) COLLATE NOCASE`;
const DENTRO_DE_SAGA = 'COALESCE(i.year, 9999) ASC, clave_orden(COALESCE(i.sort_title, i.title)) COLLATE NOCASE ASC';

/*
 * La duración de una PELÍCULA sale del fichero que se va a ver: la de la ficha puede ser de otra edición (el Señor de los
 * Anillos extendido dura 263 min y la ficha dice 202) o estar mal (El Conjuro: 223 min en la ficha, 112 el fichero; medido el
 * 26/10/2026). Sin fichero medido se queda la de la ficha; las series siguen con la suya (la de un episodio).
 */
const RUNTIME_SQL = `CASE WHEN i.kind = 'movie' THEN COALESCE(
  (SELECT CAST(ROUND(MAX(f.duration) / 60.0) AS INTEGER) FROM media_files f WHERE f.item_id = i.id AND f.duration > 0), NULLIF(i.runtime, 0), i.runtime)
  ELSE i.runtime END`;

const SORTS: Record<string, string> = {
  title: `${ORDEN_TITULO} ASC, ${DENTRO_DE_SAGA}`,
  title_desc: `${ORDEN_TITULO} DESC, ${DENTRO_DE_SAGA}`,
  added: 'i.added_at DESC',
  added_asc: 'i.added_at ASC',
  added_desc: 'i.added_at DESC',
  year: 'i.year DESC, i.title ASC',
  year_asc: 'i.year ASC, i.title ASC',
  year_desc: 'i.year DESC, i.title ASC',
  rating: 'i.rating DESC NULLS LAST',
  rating_asc: 'i.rating ASC NULLS LAST',
  rating_desc: 'i.rating DESC NULLS LAST',
  runtime: `${RUNTIME_SQL} DESC NULLS LAST`,
  runtime_asc: `${RUNTIME_SQL} ASC NULLS LAST`,
  runtime_desc: `${RUNTIME_SQL} DESC NULLS LAST`,
  size: '(SELECT MAX(f.size) FROM media_files f WHERE f.item_id = i.id OR f.episode_id IN (SELECT e.id FROM episodes e WHERE e.show_id = i.id)) DESC NULLS LAST',
  size_asc: '(SELECT MAX(f.size) FROM media_files f WHERE f.item_id = i.id OR f.episode_id IN (SELECT e.id FROM episodes e WHERE e.show_id = i.id)) ASC NULLS LAST',
  random: 'RANDOM()',
};

const ITEM_FIELDS = `
  i.id, i.kind, i.title, i.year, i.rating, ${RUNTIME_SQL} AS runtime, i.mpaa, i.tagline,
  i.poster IS NOT NULL AS has_poster, i.fanart IS NOT NULL AS has_fanart,
  i.clearlogo IS NOT NULL AS has_logo, i.landscape IS NOT NULL AS has_landscape,
  i.arte_actualizado, i.library_id, l.name AS library_name`;

function detectarEdicion(folder: string | null, filename: string | null, width: number | null, height: number | null): string {
  const texto = `${folder ?? ''} ${filename ?? ''}`.toLowerCase();
  if (texto.includes('fan edit') || texto.includes('fan-edit')) return 'Fan Edit';
  if (texto.includes('extended') || texto.includes('extendida')) return 'Versión Extendida';
  if (texto.includes('director')) return "Director's Cut";
  if (texto.includes('theatrical') || texto.includes('cine')) return 'Versión Cine';
  if (texto.includes('unrated') || texto.includes('uncut')) return 'Sin Censura';
  if (texto.includes('imax')) return 'Versión IMAX';
  if (texto.includes('remaster')) return 'Remasterizada';
  if (texto.includes('final cut')) return 'Final Cut';
  if (texto.includes('ultimate')) return 'Ultimate Edition';
  if (texto.includes('special edition') || texto.includes('edicion especial')) return 'Edición Especial';
  const h = height || 0;
  const w = width || 0;
  if (h >= 1400 || w >= 3000) return 'Versión 4K';
  if (h >= 900 || w >= 1800) return 'Versión 1080p';
  if (h >= 650 || w >= 1200) return 'Versión 720p';
  return 'Versión Original';
}

function withProgress(rows: any[], userId: number | null) {
  if (!userId || rows.length === 0) return rows;
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');
  const prog = db
    .prepare(`SELECT item_id, MAX(updated_at) AS updated_at, position, duration, watched
              FROM progress WHERE user_id = ? AND item_id IN (${placeholders}) GROUP BY item_id`)
    .all(userId, ...ids) as any[];
  const map = new Map(prog.map((p) => [p.item_id, p]));
  return rows.map((r) => {
    const p = map.get(r.id);
    return p ? { ...r, position: p.position, progressDuration: p.duration, watched: p.watched } : r;
  });
}

/**
 * Filtro que se aplica a TODA consulta de titulos para clientes, sobre la tabla con alias `alias` (por defecto `i`):
 *  - SIEMPRE excluye lo de las carpetas de ENTRADA del scraper (no son biblioteca: solo las ve el scraper);
 *  - y, para un perfil infantil, el control parental.
 */
export function clausulaRating(user: any, alias = 'i'): { sql: string; params: string[] } {
  const fuera = `${alias}.library_id NOT IN (SELECT id FROM libraries WHERE entrada = 1)`;
  const ratings = user?.kid_ratings;
  if (!Array.isArray(ratings) || ratings.length === 0) return { sql: fuera, params: [] };
  const placeholders = ratings.map(() => '?').join(',');
  return { sql: `${fuera} AND rating_categoria(${alias}.mpaa, ${alias}.library_id) IN (${placeholders})`, params: ratings };
}

function nextEpisode(showId: number, userId: number | null) {
  if (userId) {
    const inProgress = db
      .prepare(`SELECT e.id, e.season, e.episode, e.title, p.position, p.duration
                FROM progress p JOIN episodes e ON e.id = p.episode_id
                WHERE p.user_id = ? AND p.item_id = ? AND p.watched = 0 AND p.position > 30
                ORDER BY p.updated_at DESC LIMIT 1`)
      .get(userId, showId) as any;
    if (inProgress) return inProgress;

    const lastWatched = db
      .prepare(`SELECT e.season, e.episode FROM progress p JOIN episodes e ON e.id = p.episode_id
                WHERE p.user_id = ? AND p.item_id = ? AND p.watched = 1
                ORDER BY e.season DESC, e.episode DESC LIMIT 1`)
      .get(userId, showId) as { season: number; episode: number } | undefined;
    if (lastWatched) {
      const next = db
        .prepare(`SELECT id, season, episode, title FROM episodes
                  WHERE show_id = ? AND (season > ? OR (season = ? AND episode > ?))
                  ORDER BY season, episode LIMIT 1`)
        .get(showId, lastWatched.season, lastWatched.season, lastWatched.episode) as any;
      if (next) return next;
    }
  }
  return db.prepare('SELECT id, season, episode, title FROM episodes WHERE show_id = ? ORDER BY season, episode LIMIT 1').get(showId);
}

export default async function libraryRoutes(app: FastifyInstance) {
  app.get('/api/libraries', async () => {
    return db
      .prepare(`SELECT l.id, l.name, l.kind, COUNT(i.id) AS count
                FROM libraries l LEFT JOIN items_biblioteca i ON i.library_id = l.id
                WHERE l.entrada = 0
                GROUP BY l.id ORDER BY l.id`)
      .all();
  });

  app.get('/api/genres', async (req) => {
    const { library } = req.query as { library?: string };
    return db
      .prepare(`SELECT g.id, g.name, COUNT(*) AS count
                FROM item_genres ig JOIN genres g ON g.id = ig.genre_id JOIN items_biblioteca i ON i.id = ig.item_id
                WHERE (? IS NULL OR i.library_id = ?)
                GROUP BY g.id HAVING count > 2 ORDER BY count DESC`)
      .all(library ?? null, library ?? null);
  });

  app.get('/api/studios', async (req) => {
    const { library } = req.query as { library?: string };
    const libId = library ? Number(library) : null;
    const rows = db
      .prepare(`SELECT studio FROM items_biblioteca WHERE studio IS NOT NULL AND studio != '' ${libId ? 'AND library_id = ?' : ''}`)
      .all(...(libId ? [libId] : [])) as { studio: string }[];
    const counts: Record<string, number> = {};
    for (const r of rows) {
      const parts = r.studio.split(/[,/]/).map((s) => s.trim()).filter((s) => s.length > 1);
      for (const p of parts) counts[p] = (counts[p] || 0) + 1;
    }
    return Object.entries(counts)
      .filter(([_, c]) => c >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 50)
      .map(([name, count]) => ({ name, count }));
  });

  app.get('/api/actors', async (req) => {
    const { library } = req.query as { library?: string };
    const libId = library ? Number(library) : null;
    return db
      .prepare(`SELECT p.id, p.name, p.thumb, COUNT(*) AS count
                FROM item_people ip JOIN people p ON p.id = ip.person_id JOIN items_biblioteca i ON i.id = ip.item_id
                WHERE (? IS NULL OR i.library_id = ?)
                GROUP BY p.id HAVING count >= 2 ORDER BY count DESC, p.name ASC LIMIT 50`)
      .all(libId, libId);
  });

  /*
   * El WHERE de la rejilla, compartido con el abecedario: si no son exactamente los mismos títulos, cada letra salta a un
   * sitio equivocado (en Películas el abecedario contaba 1.390 y la lista servía 1.388, por los duplicados; con un perfil
   * infantil, muchos más). Medido el 26/10/2026.
   */
  function filtroDeItems(q: Record<string, string | undefined>, user: ReturnType<typeof currentUser>) {
    const where: string[] = [];
    const params: any[] = [];
    if (q.library) { where.push('i.library_id = ?'); params.push(Number(q.library)); }
    if (q.kind) { where.push('i.kind = ?'); params.push(q.kind); }
    if (q.genre) { where.push('EXISTS (SELECT 1 FROM item_genres ig JOIN genres g ON g.id = ig.genre_id WHERE ig.item_id = i.id AND g.name = ?)'); params.push(q.genre); }
    if (q.year) { where.push('i.year = ?'); params.push(Number(q.year)); }
    if (q.studio) { where.push('i.studio LIKE ?'); params.push(`%${q.studio}%`); }
    if (q.person) { where.push('EXISTS (SELECT 1 FROM item_people ip WHERE ip.item_id = i.id AND ip.person_id = ?)'); params.push(Number(q.person)); }
    /*
     * Sin `runtime` en la ficha (los 106 monólogos, 23 series) se usa lo que dura el fichero; en una serie, la media de sus
     * episodios. Y la calidad se mira también en los episodios: su `media_files.item_id` es NULL y el filtro de calidad
     * daba 0 títulos en todas las bibliotecas de series (medido el 26/10/2026).
     */
    const duracion = `COALESCE(NULLIF(${RUNTIME_SQL}, 0), (SELECT AVG(mf.duration) FROM media_files mf WHERE mf.item_id = i.id) / 60.0,
      (SELECT AVG(mf.duration) FROM episodes e JOIN media_files mf ON mf.episode_id = e.id WHERE e.show_id = i.id) / 60.0)`;
    if (q.runtime === 'short') where.push(`${duracion} > 0 AND ${duracion} < 90`);
    else if (q.runtime === 'medium') where.push(`${duracion} >= 90 AND ${duracion} <= 120`);
    else if (q.runtime === 'long') where.push(`${duracion} > 120`);
    const calidad: Record<string, string> = {
      '4k': '(mf.width >= 3500 OR mf.height >= 1600)',
      '1080p': '((mf.width >= 1900 AND mf.width < 3500) OR (mf.height >= 800 AND mf.height < 1600))',
      '720p': '((mf.width >= 1200 AND mf.width < 1900) OR (mf.height >= 700 AND mf.height < 800))',
      sd: '(mf.width < 1200 AND mf.height < 700)',
    };
    const conCalidad = q.quality ? calidad[q.quality] : undefined;
    if (conCalidad) {
      where.push(`(EXISTS (SELECT 1 FROM media_files mf WHERE mf.item_id = i.id AND ${conCalidad})
        OR EXISTS (SELECT 1 FROM episodes e JOIN media_files mf ON mf.episode_id = e.id WHERE e.show_id = i.id AND ${conCalidad}))`);
    }
    // Mismo motivo que en `/api/search`: la columna está sin tildes, el texto
    // que llega no tiene por qué estarlo.
    if (q.q) { where.push('(i.search_title LIKE ? OR i.original_title LIKE ?)'); params.push(`%${normalize(q.q)}%`, `%${q.q}%`); }
    if (q.decade === '<1970' || q.decade === 'clasicos') {
      where.push('i.year > 0 AND i.year < 1970');
    } else if (q.decade) {
      const d = Number(q.decade);
      if (Number.isFinite(d)) { where.push('i.year BETWEEN ? AND ?'); params.push(d, d + 9); }
    }
    // Solo lo que este perfil no ha terminado: el filtro que más se echa de
    // menos en una biblioteca de mil y pico títulos.
    // Una serie sigue «sin ver» mientras le quede algún episodio: antes bastaba uno visto para quitarla.
    if (q.unwatched === '1' && user) {
      where.push(`NOT EXISTS (SELECT 1 FROM progress p WHERE p.user_id = ? AND p.item_id = i.id AND p.episode_id IS NULL AND p.watched = 1)
        AND (i.kind != 'show' OR EXISTS (SELECT 1 FROM episodes e WHERE e.show_id = i.id
          AND NOT EXISTS (SELECT 1 FROM progress p WHERE p.user_id = ? AND p.episode_id = e.id AND p.watched = 1)))`);
      params.push(user.id, user.id);
    }
    const cr = clausulaRating(user);
    if (cr.sql) {
      where.push(cr.sql);
      params.push(...cr.params);
    }
    where.push(`(i.kind != 'movie' OR NOT EXISTS (
      SELECT 1 FROM items_biblioteca i2 WHERE i2.kind = 'movie' AND i2.tmdb_id IS NOT NULL AND i2.tmdb_id = i.tmdb_id AND i2.id < i.id
    ))`);
    return { clause: `WHERE ${where.join(' AND ')}`, params };
  }

  app.get('/api/items', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const user = currentUser(req);
    // Un valor que no es número (`limit=abc`) daba NaN y la consulta fallaba con un 500.
    const limit = Math.min(Math.max(Math.trunc(Number(q.limit ?? 60)) || 60, 1), 500);
    const offset = Math.max(Math.trunc(Number(q.offset ?? 0)) || 0, 0);
    let order = SORTS[q.sort ?? 'title'] ?? SORTS.title;
    // «Aleatorio» por páginas: con RANDOM() cada página barajaba de nuevo y al bajar se repetían o faltaban títulos.
    // Con semilla, la misma mezcla en todas las páginas de esa pantalla. Es un entero validado, no texto del cliente.
    const semilla = Math.trunc(Number(q.seed));
    if (q.sort === 'random' && Number.isFinite(semilla) && semilla > 0) order = `(i.id * 1103515245 + ${semilla % 2147483647}) % 2147483647`;
    const { clause, params } = filtroDeItems(q, user);

    const rows = db
      .prepare(`SELECT ${ITEM_FIELDS} FROM items_biblioteca i JOIN libraries l ON l.id = i.library_id ${clause}
                ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM items_biblioteca i ${clause}`).get(...params) as { n: number }).n;
    return { total, items: withProgress(rows, user?.id ?? null) };
  });

  /*
   * Donde empieza cada letra en la lista ordenada por titulo, para el abecedario
   * de la tele. Se calcula sobre los mismos titulos y en el mismo orden que sirve
   * `/api/items?sort=title`; ver media/letras.ts para lo que pasa con los que
   * empiezan por algo que no es A-Z.
   */
  app.get('/api/items/letras', async (req) => {
    const user = requireUser(req);
    const q = req.query as Record<string, string | undefined>;
    if (!Number(q.library)) return { total: 0, letras: [] };
    const { clause, params } = filtroDeItems(q, user);
    const filas = db
      .prepare(`SELECT ${TITULO_SAGA} AS k FROM items_biblioteca i ${clause} ORDER BY ${SORTS.title}`)
      .all(...params) as { k: string }[];
    return { total: filas.length, letras: letrasDe(filas.map((f) => f.k)) };
  });

  app.get('/api/items/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const user = currentUser(req);
    // Lo de las carpetas de ENTRADA del scraper no se sirve a ningun cliente; solo la pestaña Datos del Scraper lo pide expresamente (`?entrada=1`) y solo con un administrador.
    const admin = Boolean(user?.is_admin) && (req.query as { entrada?: string }).entrada === '1';
    const cr = admin ? { sql: '', params: [] as string[] } : clausulaRating(user);
    const crClause = cr.sql ? `AND ${cr.sql}` : '';
    const item = db
      .prepare(`SELECT i.*, l.name AS library_name, l.kind AS library_kind,
                  i.poster IS NOT NULL AS has_poster, i.fanart IS NOT NULL AS has_fanart,
                  i.clearlogo IS NOT NULL AS has_logo, i.landscape IS NOT NULL AS has_landscape,
                  i.discart IS NOT NULL AS has_discart,
                  (SELECT COUNT(*) FROM extras WHERE item_id = i.id) AS extras_count
                FROM ${admin ? 'items' : 'items_biblioteca'} i JOIN libraries l ON l.id = i.library_id WHERE i.id = ? ${crClause}`)
      .get(id, ...cr.params) as any;
    if (!item) return reply.code(404).send({ error: 'No encontrado' });
    if (item.kind === 'movie') {
      const fichero = db.prepare('SELECT MAX(duration) AS d FROM media_files WHERE item_id = ? AND duration > 0').get(id) as { d: number | null };
      if (fichero?.d) item.runtime = Math.round(fichero.d / 60);
    }

    const autorizaTemas = tieneFuncionLicencia('themes');
    item.has_theme = autorizaTemas && tieneTema(id, item.folder as string | undefined) ? 1 : 0;
    if (autorizaTemas && !item.has_theme && (item.tvdb_id || item.tmdb_id)) {
      void descargarTema(id, item.tvdb_id, item.tmdb_id, item.kind, item.folder as string | undefined).catch(() => {});
    }

    for (const k of ['poster', 'fanart', 'clearlogo', 'landscape', 'discart', 'folder', 'search_title']) delete item[k];

    // Sin esto la ficha no sabe si el título ya está en favoritos, así que el
    // botón no puede ni marcarse ni servir para quitarlo.
    item.favorite = user
      ? ((db.prepare('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ? AND item_id = ?').get(user.id, id) as any).n > 0 ? 1 : 0)
      : 0;
    item.watchlist = user
      ? ((db.prepare('SELECT COUNT(*) AS n FROM watchlist WHERE user_id = ? AND item_id = ?').get(user.id, id) as any).n > 0 ? 1 : 0)
      : 0;

    /*
     * Las valoraciones, cada una con su escala y en un orden fijo: primero las
     * que el usuario mira (IMDb, Rotten Tomatoes, TheMovieDb) y despues el
     * resto. Los nombres de los `.nfo` son de Kodi —`tomatometerallcritics`— y
     * se traducen aqui, no en el cliente, para que la tele y la web digan lo
     * mismo.
     */
    const NOMBRES: Record<string, { etiqueta: string; orden: number }> = {
      imdb: { etiqueta: 'IMDb', orden: 1 },
      tomatometerallcritics: { etiqueta: 'Rotten Tomatoes', orden: 2 },
      tomatometeravgcritics: { etiqueta: 'RT nota media', orden: 5 },
      themoviedb: { etiqueta: 'TMDb', orden: 3 },
      tmdb: { etiqueta: 'TMDb', orden: 3 },
      tvdb: { etiqueta: 'TVDB', orden: 3 },
      thetvdb: { etiqueta: 'TVDB', orden: 3 },
      metacritic: { etiqueta: 'Metacritic', orden: 4 },
      trakt: { etiqueta: 'Trakt', orden: 6 },
    };
    /*
     * Lo que se ensena: IMDb, Rotten Tomatoes y TheMovieDb en peliculas; en
     * series, TVDB en lugar de TheMovieDb — pero TVDB solo aparece en 1 de los
     * 101 `tvshow.nfo` de la biblioteca, asi que si no esta se cae a TheMovieDb
     * antes que dejar el hueco vacio. Metacritic y la nota media de la critica
     * se siguen guardando, simplemente no compiten por el sitio.
     */
    const PARA_PELICULAS = ['imdb', 'tomatometerallcritics', 'themoviedb', 'tmdb'];
    const PARA_SERIES = ['imdb', 'tomatometerallcritics', 'tvdb', 'thetvdb', 'themoviedb', 'tmdb'];
    const visibles = item.kind === 'show' ? PARA_SERIES : PARA_PELICULAS;

    const todas = db
      .prepare('SELECT fuente, valor, maximo, votos FROM item_ratings WHERE item_id = ?')
      .all(id) as { fuente: string; valor: number; maximo: number; votos: number }[];
    const hayTvdb = todas.some((r) => r.fuente === 'tvdb' || r.fuente === 'thetvdb');

    item.ratings = todas
      .filter((r) => NOMBRES[r.fuente] && visibles.indexOf(r.fuente) >= 0)
      .filter((r) => !(item.kind === 'show' && hayTvdb && (r.fuente === 'themoviedb' || r.fuente === 'tmdb')))
      .map((r) => ({
        fuente: r.fuente,
        etiqueta: NOMBRES[r.fuente].etiqueta,
        valor: r.valor,
        maximo: r.maximo,
        votos: r.votos,
        orden: NOMBRES[r.fuente].orden,
      }))
      .sort((a, b) => a.orden - b.orden);

    const genres = db.prepare('SELECT g.name FROM item_genres ig JOIN genres g ON g.id = ig.genre_id WHERE ig.item_id = ? ORDER BY g.name').all(id) as { name: string }[];
    const cast = db
      .prepare(`SELECT p.id, p.name, ip.character, ip.role, (p.thumb IS NOT NULL OR pd.profile IS NOT NULL) AS has_thumb
                FROM item_people ip JOIN people p ON p.id = ip.person_id LEFT JOIN people_details pd ON pd.person_id = p.id
                WHERE ip.item_id = ? ORDER BY ip.role = 'director' DESC, ip.role = 'actor' DESC, ip.ord IS NULL, ip.ord LIMIT 50`)
      .all(id) as any[];

    const files = db
      .prepare(`SELECT f.id, f.path, f.size, f.container, f.duration, f.video_codec, f.width, f.height, f.hdr, f.episode_id
                FROM media_files f WHERE f.item_id = ? OR f.episode_id IN (SELECT id FROM episodes WHERE show_id = ?)`)
      .all(id, id) as any[];

    const trackRows = files.length
      ? (db
          .prepare(`SELECT file_id, codec, language, channels FROM audio_tracks WHERE file_id IN (${files.map(() => '?').join(',')})`)
          .all(...files.map((f) => f.id)) as any[])
      : [];
    const subRows = files.length
      ? (db
          .prepare(`SELECT file_id, language, forced, external IS NOT NULL AS is_external FROM sub_tracks WHERE file_id IN (${files.map(() => '?').join(',')})`)
          .all(...files.map((f) => f.id)) as any[])
      : [];

    for (const f of files) {
      f.audio = trackRows.filter((t) => t.file_id === f.id);
      f.subtitles = subRows.filter((s) => s.file_id === f.id);
      f.name = f.path.split(/[\\/]/).pop();
      delete f.path;
    }

    const progress = user
      ? db.prepare('SELECT episode_id, position, duration, watched, audio_track, subtitle_track FROM progress WHERE user_id = ? AND item_id = ?').all(user.id, id)
      : [];

    if (item.kind === 'show') {
      const episodes = db
        .prepare(`SELECT e.id, e.season, e.episode, e.title, e.plot, e.aired, e.runtime, e.rating,
                    e.thumb IS NOT NULL AS has_thumb, f.id AS file_id, f.duration, f.height, f.video_codec
                  FROM episodes e LEFT JOIN media_files f ON f.episode_id = e.id
                  WHERE e.show_id = ? ORDER BY e.season, e.episode`)
        .all(id);
      return { ...item, genres: genres.map((g) => g.name), cast, files, tags: etiquetasTecnicas(files), episodes, progress, nextUp: nextEpisode(id, user?.id ?? null) };
    }

    let versions: any[] = [];
    if (item.kind === 'movie') {
      const siblingItems = item.tmdb_id
        ? (db.prepare("SELECT id, folder, title FROM items_biblioteca WHERE kind = 'movie' AND tmdb_id = ?").all(item.tmdb_id) as any[])
        : [{ id: item.id, folder: '', title: item.title }];
      const siblingIds = siblingItems.map((s) => s.id);
      const sibPlaceholders = siblingIds.map(() => '?').join(',');
      const siblingFiles = db
        .prepare(`SELECT f.id, f.item_id, f.path, f.size, f.container, f.duration, f.video_codec, f.width, f.height, f.hdr, i.folder
                  FROM media_files f JOIN items_biblioteca i ON i.id = f.item_id
                  WHERE f.item_id IN (${sibPlaceholders})`)
        .all(...siblingIds) as any[];

      const sibTrackRows = siblingFiles.length
        ? (db.prepare(`SELECT file_id, codec, language, channels FROM audio_tracks WHERE file_id IN (${siblingFiles.map(() => '?').join(',')})`)
            .all(...siblingFiles.map((f) => f.id)) as any[])
        : [];
      const sibSubRows = siblingFiles.length
        ? (db.prepare(`SELECT file_id, language, forced, external IS NOT NULL AS is_external FROM sub_tracks WHERE file_id IN (${siblingFiles.map(() => '?').join(',')})`)
            .all(...siblingFiles.map((f) => f.id)) as any[])
        : [];

      versions = siblingFiles.map((f) => {
        const fname = f.path.split(/[\\/]/).pop();
        const resLabel = (f.height ?? 0) >= 1400 || (f.width ?? 0) >= 3000 ? '4K' : (f.height ?? 0) >= 900 ? '1080p' : (f.height ?? 0) >= 650 ? '720p' : 'SD';
        return {
          itemId: f.item_id,
          fileId: f.id,
          name: detectarEdicion(f.folder, fname, f.width, f.height),
          label: `${resLabel}${f.hdr ? ` ${f.hdr}` : ''}`,
          width: f.width,
          height: f.height,
          hdr: f.hdr,
          video_codec: f.video_codec,
          duration: f.duration,
          size: f.size,
          audio: sibTrackRows.filter((t) => t.file_id === f.id),
          subtitles: sibSubRows.filter((s) => s.file_id === f.id),
          isCurrent: f.item_id === item.id,
        };
      }).sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
    }

    return {
      ...item,
      genres: genres.map((g) => g.name),
      cast,
      files,
      tags: etiquetasTecnicas(files),
      versions,
      progress,
      // La saga y los parecidos, con el control parental: sin él, abrir una película apta enseñaba a un perfil
      // infantil los títulos para adultos de su misma saga o género.
      collectionItems: item.collection
        ? withProgress(
            db
              .prepare(`SELECT ${ITEM_FIELDS} FROM items_biblioteca i JOIN libraries l ON l.id = i.library_id
                        WHERE i.collection = ? ${crClause}
                        ORDER BY COALESCE(i.premiered, printf('%04d-06-30', i.year)), i.title`)
              .all(item.collection, ...cr.params),
            user?.id ?? null,
          )
        : [],
      // Relacionadas por genero: cuantos mas generos comparta, mas arriba; a
      // igualdad, la mejor valorada. Un solo genero en comun dice poco («Drama»
      // lo comparte media biblioteca), asi que se ordena por cuantos.
      similar: db
        .prepare(`SELECT ${ITEM_FIELDS}, COUNT(*) AS en_comun
                    FROM items_biblioteca i JOIN libraries l ON l.id = i.library_id
                    JOIN item_genres a ON a.item_id = i.id
                    JOIN item_genres b ON b.genre_id = a.genre_id AND b.item_id = ?
                   WHERE i.id != ? AND i.kind = (SELECT kind FROM items_biblioteca WHERE id = ?) ${crClause}
                   GROUP BY i.id
                   ORDER BY en_comun DESC, i.rating DESC NULLS LAST LIMIT 20`)
        .all(id, id, id, ...cr.params),
    };
  });

  /*
   * «¿Ha cambiado la biblioteca desde que cargué?», en treinta bytes.
   *
   * Los clientes guardan la portada en memoria para que ir y volver sea instantáneo y el destacado no salte de
   * película; el precio era que lo recién añadido no se veía hasta cerrar la aplicación. Con esto preguntan al volver
   * al primer plano y solo tiran lo guardado si el sello no es el suyo. Ver `media/version-biblioteca.ts`.
   */
  app.get('/api/library/version', async (req) => {
    requireUser(req);
    return { version: versionBiblioteca() };
  });

  app.get('/api/home', async (req) => {
    const user = currentUser(req);
    const cr = clausulaRating(user);
    const crAnd = cr.sql ? `AND ${cr.sql}` : '';
    const rows: { key: string; title: string; kind: string; items: any[] }[] = [];

    if (user) {
      const continueItems = db
        /*
         * Una fila por título, la más reciente. Sin el `GROUP BY` una serie con
         * tres episodios a medias aparecía tres veces seguidas, con la misma
         * carátula. SQLite garantiza que junto a un `MAX()` las demás columnas
         * salen de esa misma fila, así que la posición que se muestra es la del
         * último episodio que se estaba viendo.
         */
        .prepare(`SELECT ${ITEM_FIELDS}, p.position, p.duration AS progressDuration, p.episode_id,
                         MAX(p.updated_at) AS updated_at
                  FROM progress p JOIN items_biblioteca i ON i.id = p.item_id JOIN libraries l ON l.id = i.library_id
                  WHERE p.user_id = ? AND p.watched = 0 AND p.position > 60
                    AND (p.duration IS NULL OR p.position < p.duration * 0.95)
                    ${crAnd}
                  GROUP BY i.id
                  ORDER BY updated_at DESC LIMIT 20`)
        .all(user.id, ...cr.params) as any[];
      if (continueItems.length) rows.push({ key: 'continue', title: 'Continuar viendo', kind: 'progress', items: continueItems });
    }

    /*
     * Estrenos primero, y lo que acaba de entrar al servidor después. Son dos
     * cosas distintas y se mezclaban en una sola fila: «Vaiana» se estrenó el
     * 8 de julio y entró aquí el 14 de septiembre, y una peli de los ochenta
     * bajada anoche encabezaba «Añadido recientemente» como si fuera novedad.
     *
     * `premiered` es fiable para esto: lo trae tinyMediaManager en ISO y lo
     * tienen 1.725 de las 1.742 películas (99%), así que ordenar por él no
     * deja fuera casi nada. Solo películas —el estreno de una serie es el de
     * su primer capítulo, de hace veinte años en muchas— y nunca fechas por
     * venir, que las hay en las fichas y encabezarían la fila sin poder verse.
     */
    const noDupMovie = `AND (i.kind != 'movie' OR NOT EXISTS (SELECT 1 FROM items_biblioteca i2 WHERE i2.kind = 'movie' AND i2.tmdb_id IS NOT NULL AND i2.tmdb_id = i.tmdb_id AND i2.id < i.id))`;

    const estrenos = db
      .prepare(`SELECT ${ITEM_FIELDS} FROM items_biblioteca i JOIN libraries l ON l.id = i.library_id
                WHERE i.kind = 'movie' AND i.premiered IS NOT NULL AND i.premiered != ''
                  AND i.premiered <= date('now') ${crAnd} ${noDupMovie}
                ORDER BY i.premiered DESC LIMIT 24`)
      .all(...cr.params);
    if (estrenos.length) {
      rows.push({ key: 'estrenos', title: 'Estrenadas recientemente', kind: 'poster', items: withProgress(estrenos, user?.id ?? null) });
    }

    const recent = db
      .prepare(`SELECT ${ITEM_FIELDS} FROM items_biblioteca i JOIN libraries l ON l.id = i.library_id
                WHERE i.added_at IS NOT NULL AND l.name <> 'Monólogos' ${crAnd} ${noDupMovie} ORDER BY i.added_at DESC LIMIT 24`)
      .all(...cr.params);
    rows.push({ key: 'recent', title: 'Añadido recientemente', kind: 'poster', items: withProgress(recent, user?.id ?? null) });

    for (const lib of db.prepare('SELECT id, name, kind FROM libraries ORDER BY id').all() as any[]) {
      const items = db
        .prepare(`SELECT ${ITEM_FIELDS} FROM items_biblioteca i JOIN libraries l ON l.id = i.library_id
                  WHERE i.library_id = ? ${crAnd} ${noDupMovie} ORDER BY RANDOM() LIMIT 20`)
        .all(lib.id, ...cr.params);
      if (items.length) rows.push({ key: `lib-${lib.id}`, title: lib.name, kind: 'poster', items: withProgress(items, user?.id ?? null) });
    }

    const hero = db
      .prepare(`SELECT ${ITEM_FIELDS}, i.plot FROM items_biblioteca i JOIN libraries l ON l.id = i.library_id
                WHERE i.fanart IS NOT NULL AND i.clearlogo IS NOT NULL AND i.rating >= 7.4
                  AND (i.tmdb_id IS NOT NULL OR i.trailer IS NOT NULL) ${crAnd}
                ORDER BY RANDOM() LIMIT 6`)
      .all(...cr.params);

    return { hero, rows };
  });

  app.get('/api/collections', async (req) => {
    const user = currentUser(req);
    const cr = clausulaRating(user);
    const crAnd = cr.sql ? `AND ${cr.sql}` : '';
    const rows = db
      .prepare(`SELECT i.collection AS name, COUNT(*) AS count, MIN(i.year) AS first_year, MAX(i.year) AS last_year,
                  COALESCE((SELECT ca.item_id FROM coleccion_arte ca JOIN items_biblioteca x ON x.id = ca.item_id
                              WHERE ca.coleccion = i.collection AND x.collection = i.collection AND x.poster IS NOT NULL),
                           (SELECT id FROM items_biblioteca WHERE collection = i.collection AND poster IS NOT NULL ORDER BY year LIMIT 1)) AS poster_id,
                  COALESCE((SELECT ca.item_id FROM coleccion_arte ca JOIN items_biblioteca x ON x.id = ca.item_id
                              WHERE ca.coleccion = i.collection AND x.collection = i.collection AND x.fanart IS NOT NULL),
                           (SELECT id FROM items_biblioteca WHERE collection = i.collection AND fanart IS NOT NULL ORDER BY rating DESC LIMIT 1)) AS fanart_id,
                  EXISTS(SELECT 1 FROM coleccion_imagen ci WHERE ci.coleccion = i.collection AND ci.ruta != '') AS imagen_propia,
                  EXISTS(SELECT 1 FROM coleccion_imagen ci WHERE ci.coleccion = i.collection AND ci.fondo IS NOT NULL AND ci.fondo != '') AS fondo_propio,
                  (SELECT ci.actualizado FROM coleccion_imagen ci WHERE ci.coleccion = i.collection) AS arte_actualizado
                FROM items_biblioteca i
                WHERE i.collection IS NOT NULL AND i.collection != '' ${crAnd}
                GROUP BY i.collection HAVING count > 1
                ORDER BY count DESC, name`)
      .all(...cr.params) as any[];

    if (user) {
      const watched = db
        .prepare(`SELECT i.collection AS name, COUNT(*) AS seen
                  FROM progress p JOIN items_biblioteca i ON i.id = p.item_id
                  WHERE p.user_id = ? AND p.watched = 1 AND i.collection IS NOT NULL ${crAnd}
                  GROUP BY i.collection`)
        .all(user.id, ...cr.params) as { name: string; seen: number }[];
      const map = new Map(watched.map((w) => [w.name, w.seen]));
      for (const row of rows) row.seen = map.get(row.name) ?? 0;
    }
    return rows;
  });

  app.get('/api/collections/:name', async (req, reply) => {
    const name = (req.params as { name: string }).name; // Fastify ya la decodifica: una segunda vez rompía «100%».
    const user = currentUser(req);
    const cr = clausulaRating(user);
    const crAnd = cr.sql ? `AND ${cr.sql}` : '';
    const items = db
      .prepare(`SELECT ${ITEM_FIELDS} FROM items_biblioteca i JOIN libraries l ON l.id = i.library_id
                WHERE i.collection = ? ${crAnd}
                ORDER BY COALESCE(i.premiered, printf('%04d-06-30', i.year)), i.title`)
      .all(name, ...cr.params);
    if (items.length === 0) return reply.code(404).send({ error: 'Saga no encontrada' });
    const elegida = db.prepare('SELECT item_id FROM coleccion_arte WHERE coleccion = ?').get(name) as
      | { item_id: number }
      | undefined;
    const propia = db.prepare('SELECT ruta, fondo, actualizado FROM coleccion_imagen WHERE coleccion = ?').get(name) as
      | { ruta: string | null; fondo: string | null; actualizado: string | null }
      | undefined;
    const posterId = elegida?.item_id ?? (items.find((x: any) => x.poster)?.id ?? items[0]?.id ?? null);
    const fanartId = elegida?.item_id ?? (items.find((x: any) => x.fanart)?.id ?? items[0]?.id ?? null);
    return {
      name,
      items: withProgress(items, user?.id ?? null),
      arteItemId: elegida?.item_id ?? null,
      arteImagen: Boolean(propia?.ruta),
      arteFondo: Boolean(propia?.fondo),
      actualizado: propia?.actualizado ?? null,
      poster_id: posterId,
      fanart_id: fanartId,
    };
  });

  /** La imagen propia (carátula) de la saga, si la hay. */
  app.get('/api/collections/:name/imagen', async (req, reply) => {
    const name = (req.params as { name: string }).name; // Fastify ya la decodifica: una segunda vez rompía «100%».
    const { w } = req.query as { w?: string };
    const fila = db.prepare('SELECT ruta FROM coleccion_imagen WHERE coleccion = ?').get(name) as
      | { ruta: string }
      | undefined;
    return serveArt(reply, fila?.ruta ?? null, w ? Number(w) : undefined);
  });

  /** El fondo propio (fanart) de la saga, si lo hay. */
  app.get('/api/collections/:name/fondo', async (req, reply) => {
    const name = (req.params as { name: string }).name; // Fastify ya la decodifica: una segunda vez rompía «100%».
    const { w } = req.query as { w?: string };
    const fila = db.prepare('SELECT fondo FROM coleccion_imagen WHERE coleccion = ?').get(name) as
      | { fondo: string | null }
      | undefined;
    return serveArt(reply, fila?.fondo ?? null, w ? Number(w) : undefined);
  });

  /** Imágenes oficiales (posters y backdrops) de TMDb para esta colección. */
  app.get('/api/collections/:name/imagenes', async (req) => {
    requireUser(req);
    const name = (req.params as { name: string }).name; // Fastify ya la decodifica: una segunda vez rompía «100%».
    const { q } = req.query as { q?: string };
    return await imagenesDeSaga(q ? q.trim() : name);
  });

  app.post('/api/collections/:name/arte', async (req, reply) => {
    const name = (req.params as { name: string }).name; // Fastify ya la decodifica: una segunda vez rompía «100%».
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede cambiarla' });
    const { itemId, buzon, url, papel = 'poster' } = req.body as {
      itemId?: number | null;
      buzon?: string;
      url?: string;
      papel?: 'poster' | 'fanart';
    };
    // `papel` entra en el nombre del fichero (`${papel}.jpg`): sin validar, `../..` sacaba la escritura de su carpeta.
    if (papel !== 'poster' && papel !== 'fanart') return reply.code(400).send({ error: 'El papel tiene que ser poster o fanart' });

    const dir = join(DATA_DIR, 'artwork', 'sagas', createHash('sha1').update(name).digest('hex').slice(0, 12));
    mkdirSync(dir, { recursive: true });

    const guardarImagen = (destino: string) => {
      if (papel === 'fanart') {
        db.prepare(`INSERT INTO coleccion_imagen (coleccion, ruta, fondo, actualizado) VALUES (?, '', ?, ?)
                    ON CONFLICT(coleccion) DO UPDATE SET fondo = excluded.fondo, actualizado = excluded.actualizado`)
          .run(name, destino, new Date().toISOString());
      } else {
        db.prepare(`INSERT INTO coleccion_imagen (coleccion, ruta, fondo, actualizado) VALUES (?, ?, NULL, ?)
                    ON CONFLICT(coleccion) DO UPDATE SET ruta = excluded.ruta, actualizado = excluded.actualizado`)
          .run(name, destino, new Date().toISOString());
      }
    };

    if (url) {
      if (!urlDeArteValida(url)) return reply.code(400).send({ error: 'Esa dirección no es una imagen de TMDb ni de fanart.tv' });
      let destino: string;
      try {
        destino = await descargar(url, join(dir, `${papel}.jpg`));
      } catch (err) {
        return reply.code(502).send({ error: (err as Error).message });
      }
      guardarImagen(destino);
      return { name, ok: true, papel };
    }

    if (buzon) {
      let datos: Buffer;
      try {
        datos = readFileSync(ficheroDelBuzon(buzon));
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
      const ext = formatoDeImagen(datos);
      if (!ext) return reply.code(400).send({ error: 'Eso no es una imagen JPEG, PNG ni WebP' });
      const destino = join(dir, `${papel}.${ext}`);
      writeFileSync(destino, datos);
      guardarImagen(destino);
      return { name, ok: true, papel };
    }

    if (itemId === null || itemId === undefined) {
      if (papel === 'fanart') {
        db.prepare('UPDATE coleccion_imagen SET fondo = NULL, actualizado = ? WHERE coleccion = ?').run(new Date().toISOString(), name);
      } else {
        db.prepare("UPDATE coleccion_imagen SET ruta = '', actualizado = ? WHERE coleccion = ?").run(new Date().toISOString(), name);
        db.prepare('DELETE FROM coleccion_arte WHERE coleccion = ?').run(name);
      }
      return { name, arteItemId: null, arteImagen: false };
    }

    const item = db.prepare('SELECT id, poster, fanart FROM items_biblioteca WHERE id = ? AND collection = ?').get(itemId, name) as
      | { id: number; poster: string | null; fanart: string | null }
      | undefined;
    if (!item) return reply.code(400).send({ error: 'Esa película no está en la saga' });
    if (papel === 'fanart') {
      if (!item.fanart) return reply.code(400).send({ error: 'Esa película no tiene fondo' });
      guardarImagen(item.fanart);
    } else {
      if (!item.poster) return reply.code(400).send({ error: 'Esa película no tiene carátula' });
      guardarImagen(item.poster);
      db.prepare(`INSERT INTO coleccion_arte (coleccion, item_id, actualizado) VALUES (?, ?, ?)
                  ON CONFLICT(coleccion) DO UPDATE SET item_id = excluded.item_id,
                    actualizado = excluded.actualizado`)
        .run(name, itemId, new Date().toISOString());
    }
    return { name, ok: true, papel };
  });

  app.post('/api/collections/:name/arte/subir', { bodyLimit: 20 * 1024 * 1024 }, async (req, reply) => {
    const name = (req.params as { name: string }).name; // Fastify ya la decodifica: una segunda vez rompía «100%».
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador' });
    const { papel = 'poster' } = req.query as { papel?: 'poster' | 'fanart' };
    if (papel !== 'poster' && papel !== 'fanart') return reply.code(400).send({ error: 'El papel tiene que ser poster o fanart' });
    const datos = req.body as Buffer | undefined;
    if (!Buffer.isBuffer(datos) || datos.length === 0) {
      return reply.code(400).send({ error: 'No llegó ninguna imagen' });
    }
    const ext = formatoDeImagen(datos);
    if (!ext) return reply.code(400).send({ error: 'Eso no es una imagen JPEG, PNG ni WebP' });
    const dir = join(DATA_DIR, 'artwork', 'sagas', createHash('sha1').update(name).digest('hex').slice(0, 12));
    mkdirSync(dir, { recursive: true });
    const destino = join(dir, `${papel}.${ext}`);
    writeFileSync(destino, datos);

    if (papel === 'fanart') {
      db.prepare(`INSERT INTO coleccion_imagen (coleccion, ruta, fondo, actualizado) VALUES (?, '', ?, ?)
                  ON CONFLICT(coleccion) DO UPDATE SET fondo = excluded.fondo, actualizado = excluded.actualizado`)
        .run(name, destino, new Date().toISOString());
    } else {
      db.prepare(`INSERT INTO coleccion_imagen (coleccion, ruta, fondo, actualizado) VALUES (?, ?, NULL, ?)
                  ON CONFLICT(coleccion) DO UPDATE SET ruta = excluded.ruta, actualizado = excluded.actualizado`)
        .run(name, destino, new Date().toISOString());
    }
    return { name, ok: true, papel };
  });

  /*
   * Buscar sin que las tildes estorben.
   *
   * `search_title` se guarda ya sin tildes y en minúsculas —para eso existe la
   * columna— pero lo que escribía el usuario iba tal cual, así que escribir el
   * título BIEN no encontraba nada: «Cómo entrenar» daba 0 resultados y «COMO
   * ENTRENAR» daba 4. Con el teclado de la tele no se notaba, porque no tiene
   * tildes; desde el móvil, que las pone solo, fallaba siempre.
   *
   * `normalize` es exactamente la misma función con la que el escáner escribió
   * la columna, así que los dos lados hablan el mismo idioma. Para el título
   * original y para los nombres, que se guardan tal cual, se busca por las dos
   * formas: la escrita y la limpia.
   */
  app.get('/api/search', async (req) => {
    const { q } = req.query as { q?: string };
    if (!q || q.trim().length < 2) return { items: [], people: [] };
    const limpio = normalize(q);
    if (!limpio) return { items: [], people: [] };
    const user = currentUser(req);
    const cr = clausulaRating(user);
    const crAnd = cr.sql ? `AND ${cr.sql}` : '';
    const palabras = limpio.split(/\s+/).filter(Boolean);
    const term = `%${limpio}%`;
    const crudo = `%${q.toLowerCase().trim()}%`;

    const tokenClauses = palabras.map(() =>
      `(i.search_title LIKE ? OR LOWER(COALESCE(i.original_title, '')) LIKE ? OR LOWER(COALESCE(i.collection, '')) LIKE ?)`
    );
    const tokenParams: string[] = [];
    for (const p of palabras) {
      const tp = `%${p}%`;
      tokenParams.push(tp, tp, tp);
    }

    let items = db
      .prepare(`SELECT ${ITEM_FIELDS} FROM items_biblioteca i JOIN libraries l ON l.id = i.library_id
                WHERE (${tokenClauses.join(' AND ')}) ${crAnd}
                ORDER BY (i.search_title LIKE ?) DESC, (i.search_title LIKE ?) DESC, i.rating DESC NULLS LAST LIMIT 40`)
      .all(...tokenParams, ...cr.params, `${limpio}%`, term) as any[];

    // Si no hay coincidencias exactas por tokens y hay al menos 3 letras, tolerancia a erratas (fuzzy)
    if (items.length === 0 && limpio.length >= 3) {
      const crItemAnd = cr.sql ? `WHERE ${cr.sql}` : '';
      const todos = db.prepare(`SELECT ${ITEM_FIELDS}, i.search_title, i.original_title, i.collection FROM items_biblioteca i JOIN libraries l ON l.id = i.library_id ${crItemAnd}`).all(...cr.params) as any[];
      const lev = (a: string, b: string): number => {
        if (a === b) return 0;
        if (!a.length) return b.length;
        if (!b.length) return a.length;
        const d: number[][] = [];
        for (let i = 0; i <= b.length; i++) d[i] = [i];
        for (let j = 0; j <= a.length; j++) d[0][j] = j;
        for (let i = 1; i <= b.length; i++) {
          for (let j = 1; j <= a.length; j++) {
            d[i][j] = b.charAt(i - 1) === a.charAt(j - 1)
              ? d[i - 1][j - 1]
              : Math.min(d[i - 1][j - 1] + 1, d[i][j - 1] + 1, d[i - 1][j] + 1);
          }
        }
        return d[b.length][a.length];
      };

      items = todos.filter((it) => {
        const textoBuscar = `${it.search_title || ''} ${it.original_title ? normalize(it.original_title) : ''} ${it.collection ? normalize(it.collection) : ''}`;
        const palabrasTitulo = textoBuscar.split(/\s+/).filter(Boolean);
        return palabras.every((pq) => {
          if (textoBuscar.includes(pq)) return true;
          const maxDist = pq.length >= 6 ? 2 : 1;
          return palabrasTitulo.some((pt: string) => {
            if (pq.length >= 3 && pt.startsWith(pq)) return true;
            if (Math.abs(pt.length - pq.length) > maxDist) return false;
            return lev(pq, pt) <= maxDist;
          });
        });
      }).sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 40);
    }

    const people = db
      .prepare(`SELECT p.id, p.name, p.thumb IS NOT NULL AS has_thumb, COUNT(ip.item_id) AS count
                FROM people p JOIN item_people ip ON ip.person_id = p.id JOIN items_biblioteca ib ON ib.id = ip.item_id
                WHERE p.search_name LIKE ? OR LOWER(p.name) LIKE ? GROUP BY p.id ORDER BY count DESC LIMIT 12`)
      .all(term, crudo);
    return { items, people };
  });

  app.get('/api/search/dialogue', async (req, reply) => {
    if (!tieneFuncionLicencia('dialogue_search')) {
      return reply.code(403).send({
        error: 'La búsqueda por diálogo requiere la licencia Coleccionista Pro',
        pro_feature: 'dialogue_search',
        hits: [],
        stats: dialogueStats(),
      });
    }
    const { q } = req.query as { q?: string };
    const expression = ftsQuery(q ?? '');
    if (!expression) return { hits: [], stats: dialogueStats() };
    try {
      // Un perfil infantil solo encuentra frases de lo que puede ver (antes salían títulos para adultos).
      return { hits: searchDialogue(expression, 40, clausulaRating(currentUser(req), 't')), stats: dialogueStats() };
    } catch (err) {
      return { hits: [], error: (err as Error).message, stats: dialogueStats() };
    }
  });

  app.get('/api/dialogue/status', async (req) => {
    const { language } = req.query as { language?: string };
    return dialogueStats(language || 'spa');
  });

  app.post('/api/dialogue/index', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede indexar' });
    const { language, reset } = req.body as { language?: string; reset?: boolean };
    if (dialogueStats().indexado.enCurso) return reply.code(409).send({ error: 'Ya hay un indexado en marcha' });
    if (reset) clearDialogue();
    // Sin esperar: contesta ya y el trabajo sigue en el servidor aunque se
    // cierre la pestaña. El progreso se lee en /api/dialogue/status.
    void indexarEnSegundoPlano(language ?? 'spa').catch((err) => console.error('Indexado de diálogos fallido:', err));
    return { started: true };
  });

  app.get('/api/people/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const person = db.prepare('SELECT id, name, thumb IS NOT NULL AS has_thumb FROM people WHERE id = ?').get(id);
    if (!person) return reply.code(404).send({ error: 'No encontrado' });
    // Alguien que solo sale en titulos de una carpeta de entrada del scraper no existe para los clientes.
    const enBiblioteca = db.prepare('SELECT 1 FROM item_people ip JOIN items_biblioteca i ON i.id = ip.item_id WHERE ip.person_id = ? LIMIT 1').get(id);
    const enEntrada = db.prepare('SELECT 1 FROM item_people ip JOIN items i ON i.id = ip.item_id JOIN libraries l ON l.id = i.library_id WHERE ip.person_id = ? AND l.entrada = 1 LIMIT 1').get(id);
    if (!enBiblioteca && enEntrada) return reply.code(404).send({ error: 'No encontrado' });

    // Se pide a TMDb la primera vez y queda guardada; si falla, la ficha sigue
    // mostrándose con lo que hay en local.
    // Un perfil infantil no ve la filmografía que no puede ver (antes salían títulos y carátulas para adultos).
    const crPersona = clausulaRating(currentUser(req));
    let detalle = null;
    try {
      detalle = await detallePersona(id);
    } catch {
      detalle = null;
    }
    const rawCredits = db
      .prepare(`SELECT ${ITEM_FIELDS}, ip.character, ip.role FROM item_people ip
                JOIN items_biblioteca i ON i.id = ip.item_id JOIN libraries l ON l.id = i.library_id
                WHERE ip.person_id = ? ${crPersona.sql ? `AND ${crPersona.sql}` : ''} ORDER BY i.year DESC`)
      .all(id, ...crPersona.params) as Array<{ id: number; [key: string]: any }>;
    const seen = new Set<number>();
    const credits = rawCredits.filter((c) => {
      if (seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    });
    return { ...person, detalle, credits };
  });

  for (const [route, column] of [['poster', 'poster'], ['fanart', 'fanart'], ['logo', 'clearlogo'], ['landscape', 'landscape'], ['discart', 'discart']] as const) {
    app.get(`/api/items/:id/${route}`, async (req, reply) => {
      const id = Number((req.params as { id: string }).id);
      const width = (req.query as { w?: string }).w ? Number((req.query as { w: string }).w) : undefined;
      // Un perfil infantil no recibe las imágenes de un título que no puede ver, aunque sepa su número.
      if (!itemPermitido(id, currentUser(req))) return reply.code(404).send({ error: 'Sin imagen' });
      // Lo de una carpeta de ENTRADA del scraper solo lo ve el administrador (el Asistente y la Biblioteca del Scraper lo pintan); para el resto no existe.
      const tabla = currentUser(req)?.is_admin ? 'items' : 'items_biblioteca';
      const row = db.prepare(`SELECT ${column} AS src FROM ${tabla} WHERE id = ?`).get(id) as { src: string | null } | undefined;
      // `formato=jpg`: las filas del menú de la tele (Smart Hub Preview) no aceptan WebP.
      const formato = (req.query as { formato?: string }).formato === 'jpg' ? 'jpg' : 'webp';
      return serveArt(reply, row?.src ?? null, width, formato);
    });
  }

  app.get('/api/episodes/:id/thumb', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const width = (req.query as { w?: string }).w ? Number((req.query as { w: string }).w) : undefined;
    const row = db.prepare('SELECT thumb AS src, show_id FROM episodes WHERE id = ?').get(id) as { src: string | null; show_id: number } | undefined;
    if (row && !itemPermitido(row.show_id, currentUser(req))) return reply.code(404).send({ error: 'Sin imagen' });
    return serveArt(reply, row?.src ?? null, width);
  });

  app.get('/api/people/:id/thumb', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const width = Number((req.query as { w?: string }).w ?? 160);
    // Sin `existsSync` en lo que se pide por decenas (caras, logos): con C: saturado cada uno paraba el servidor entero (2,7 s el 23/12/2026).
    const localWebp = join(DATA_DIR, 'artwork', 'personas', `${id}.webp`);
    if (await existe(localWebp)) return serveArt(reply, localWebp, width);
    const localArt = join(DATA_DIR, 'artwork', 'personas', `${id}.jpg`);
    if (await existe(localArt)) return serveArt(reply, localArt, width);
    const row = db.prepare('SELECT p.thumb, pd.profile FROM people p LEFT JOIN people_details pd ON pd.person_id = p.id WHERE p.id = ?').get(id) as { thumb: string | null; profile: string | null } | undefined;
    if (row?.profile && row.profile.startsWith('http')) {
      try {
        await mkdir(join(DATA_DIR, 'artwork', 'personas'), { recursive: true });
        const dest = await descargar(row.profile, localArt);
        return serveArt(reply, dest, width);
      } catch {
        return reply.redirect(row.profile);
      }
    }
    return serveArt(reply, row?.thumb ?? null, width);
  });

  const STUDIO_ALIASES: Record<string, string[]> = {
    warner: ['warner', 'wb'],
    universal: ['universal'],
    paramount: ['paramount'],
    fox: ['fox', 'century fox', 'twentieth century', 'searchlight'],
    columbia: ['columbia', 'sony pictures'],
    tristar: ['tristar', 'tri-star'],
    disney: ['disney', 'walt disney'],
    marvel: ['marvel'],
    pixar: ['pixar'],
    dreamworks: ['dreamworks'],
    // Sin 'united artists': mandaba el león de MGM a las de 007 («EON Productions, United Artists»), y UA tiene su logo.
    mgm: ['mgm', 'metro-goldwyn'],
    lionsgate: ['lionsgate', 'summit'],
    lucasfilm: ['lucasfilm'],
    hbo: ['hbo'],
    netflix: ['netflix'],
    newline: ['new line', 'newline'],
    miramax: ['miramax'],
    touchstone: ['touchstone'],
    studiocanal: ['studiocanal', 'studio canal'],
    canalplus: ['canal+'],
    a24: ['a24'],
    orion: ['orion'],
    focus: ['focus features'],
    blumhouse: ['blumhouse'],
    bbc: ['bbc'],
    eon: ['eon productions'],
    carolco: ['carolco'],
    illumination: ['illumination'],
    nickelodeon: ['nickelodeon'],
    movistar: ['movistar'],
  };

  /*
   * Estudio a estudio, en el orden guardado (el primero es el principal): primero su logo propio, luego un alias, luego
   * TMDb. Antes los alias se miraban sobre la cadena entera y ganaban a todo: en «EON Productions, United Artists» salía
   * el león de MGM, y en «Pixar, Walt Disney Pictures», Disney.
   */
  const partesDeEstudio = (nombre: string) => nombre.split(/[,/]/).map((p) => p.trim()).filter(Boolean);

  async function resolverLogoEstudio(nombreEstudio: string): Promise<string | null> {
    for (const parte of partesDeEstudio(nombreEstudio)) {
      const ruta = await logoDeUnEstudio(parte);
      if (ruta) return ruta;
    }
    return null;
  }

  /** Todos los logos distintos de los estudios de un título, en su orden. */
  async function logosDeEstudios(nombreEstudio: string): Promise<{ nombre: string; ruta: string }[]> {
    const vistos = new Set<string>();
    const res: { nombre: string; ruta: string }[] = [];
    for (const parte of partesDeEstudio(nombreEstudio)) {
      const ruta = await logoDeUnEstudio(parte);
      if (!ruta) continue;
      const huella = huellaDe(ruta);
      const marca = marcaDe(parte);
      if (vistos.has(huella) || (marca && vistos.has('marca:' + marca))) continue;
      vistos.add(huella);
      if (marca) vistos.add('marca:' + marca);
      res.push({ nombre: parte, ruta });
    }
    return res;
  }

  async function logoDeUnEstudio(parte: string): Promise<string | null> {
    const dir = join(DATA_DIR, 'artwork', 'studios');
    const existente = async (slug: string) => {
      for (const ext of ['webp', 'png']) {
        const f = join(dir, `${slug}.${ext}`);
        if (await existe(f)) return f;
      }
      return null;
    };
    {
      const slug = parte.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      if (!slug) return null;
      const propio = await existente(slug);
      if (propio) return propio;

      const lower = parte.toLowerCase();
      for (const [alias, patrones] of Object.entries(STUDIO_ALIASES)) {
        if (patrones.some((p) => lower.includes(p))) {
          const f = await existente(alias);
          if (f) return f;
        }
      }

      const webp = join(dir, `${slug}.webp`);
      const missing = join(dir, `${slug}.missing`);
      if (await existe(missing)) return null;
      await mkdir(dir, { recursive: true });

      const apiKey = config.tmdbApiKey;
      if (apiKey) {
        try {
          const r = await fetch(
            `https://api.themoviedb.org/3/search/company?query=${encodeURIComponent(parte)}&api_key=${apiKey}`,
            { signal: AbortSignal.timeout(4000) },
          );
          if (r.ok) {
            const data = (await r.json()) as { results?: Array<{ logo_path?: string | null }> };
            const logoPath = data.results?.find((x) => x.logo_path)?.logo_path;
            if (logoPath) {
              const destPng = join(dir, `${slug}.png`);
              await descargar(`https://image.tmdb.org/t/p/w500${logoPath}`, destPng);
              try {
                const { spawn } = await import('node:child_process');
                await new Promise((res) => {
                  const p = spawn(config.ffmpeg, ['-y', '-v', 'error', '-i', destPng, '-c:v', 'libwebp', '-lossless', '1', webp], {
                    stdio: ['ignore', 'ignore', 'ignore'],
                    timeout: 6000,
                  });
                  p.on('close', async (c) => {
                    if (c === 0 && await existe(webp)) await unlink(destPng).catch(() => {});
                    res(true);
                  });
                  p.on('error', () => res(false));
                });
                if (await existe(webp)) return webp;
              } catch {}
              return destPng;
            }
          }
        } catch {}
      }
      await writeFile(missing, '').catch(() => {});
    }

    return null;
  }

  app.get('/api/items/:id/studio-logo', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const width = (req.query as { w?: string }).w ? Number((req.query as { w: string }).w) : undefined;
    if (!itemPermitido(id, currentUser(req))) return reply.code(404).send({ error: 'Sin imagen' });
    const row = db.prepare('SELECT studio FROM items_biblioteca WHERE id = ?').get(id) as { studio: string | null } | undefined;
    if (!row?.studio) return reply.code(404).send({ error: 'Sin estudio' });
    const logo = await resolverLogoEstudio(row.studio);
    if (!logo) return reply.code(404).send({ error: 'Sin logo para este estudio' });
    // `claro=1` (app Android desde la 3.73): como en /api/studios/:nombre/logo.
    const limpio = await sinMargen(logo);
    return serveArt(reply, (req.query as { claro?: string }).claro === '1' ? await versionClara(limpio) : limpio, width);
  });

  /** Los estudios del título que tienen logo, sin repetir logo, en su orden: la tele los pone uno debajo de otro. */
  app.get('/api/items/:id/studio-logos', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    if (!itemPermitido(id, currentUser(req))) return reply.code(404).send({ error: 'No encontrado' });
    const row = db.prepare('SELECT studio FROM items_biblioteca WHERE id = ?').get(id) as { studio: string | null } | undefined;
    if (!row?.studio) return { estudios: [] };
    const ls = await logosDeEstudios(row.studio);
    // `estudios` lo usan la tele y la web; `logos` (con la proporción de cada uno) lo usa Android.
    return { estudios: ls.map((l) => l.nombre), logos: await Promise.all(ls.map(async (l) => ({ nombre: l.nombre, aspecto: await aspectoDe(await sinMargen(l.ruta)) }))) };
  });

  // `claro=1`: la versión que se lee sobre fondo oscuro (ver media/logos-estudio.ts).
  app.get('/api/studios/:nombre/logo', async (req, reply) => {
    const nombre = (req.params as { nombre: string }).nombre;
    const q = req.query as { w?: string; claro?: string };
    const width = q.w ? Number(q.w) : undefined;
    const logo = await resolverLogoEstudio(nombre);
    if (!logo) return reply.code(404).send({ error: 'Sin logo para este estudio' });
    const limpio = await sinMargen(logo);
    return serveArt(reply, q.claro === '1' ? await versionClara(limpio) : limpio, width);
  });

  /*
   * Guardar progreso a mano en vez de con `ON CONFLICT`: la clave primaria
   * incluye `episode_id`, que en las películas es NULL, y SQLite no considera
   * iguales dos NULL, así que el upsert insertaba una fila nueva cada vez. El
   * operador `IS` sí compara NULL con NULL, y con eso el UPDATE encuentra la
   * fila que toca tanto en películas como en episodios.
   */
  const guardarProgreso = (
    userId: number,
    itemId: number,
    episodeId: number | null,
    position: number,
    duration: number | null,
    watched: number,
    audioTrack?: string | null,
    subtitleTrack?: string | null,
  ) => {
    const ahora = new Date().toISOString();
    const cambio = db
      .prepare(`UPDATE progress SET position = ?, duration = COALESCE(?, duration), watched = ?, updated_at = ?,
                 audio_track = COALESCE(?, audio_track), subtitle_track = COALESCE(?, subtitle_track)
                 WHERE user_id = ? AND item_id = ? AND episode_id IS ?`)
      .run(position, duration, watched, ahora, audioTrack ?? null, subtitleTrack ?? null, userId, itemId, episodeId);

    if (cambio.changes === 0) {
      db.prepare(`INSERT INTO progress (user_id, item_id, episode_id, position, duration, watched, updated_at, audio_track, subtitle_track)
                  VALUES (?,?,?,?,?,?,?,?,?)`)
        .run(userId, itemId, episodeId, position, duration, watched, ahora, audioTrack ?? null, subtitleTrack ?? null);
    }
  };

  app.get('/api/omdb/estado', async (req) => {
    requireUser(req);
    return { lote: loteOmdb, configurada: Boolean(config.omdbApiKey) };
  });

  app.post('/api/omdb/rellenar', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede pedirlas' });
    const { todos } = (req.body ?? {}) as { todos?: boolean };
    try {
      return { started: true, total: rellenarConOmdb(Boolean(todos)) };
    } catch (err) {
      return reply.code(409).send({ error: (err as Error).message });
    }
  });

  app.post('/api/omdb/parar', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede pararla' });
    return { parando: pararOmdb() };
  });

  app.post('/api/progress', async (req, reply) => {
    const user = requireUser(req);
    const { itemId, episodeId, position, duration, watched, audio, subtitle, cuando } = (req.body ?? {}) as {
      /** Momento (ms) en que se vio sin conexión, cuando el aviso llega más tarde. */
      cuando?: number;
      itemId: number; episodeId?: number | null; position: number; duration?: number; watched?: boolean;
      audio?: number | string | null; subtitle?: string | null;
    };
    // Sin validar, un cuerpo vacío o un título que no existe daban un 500 sin explicación.
    if (!Number.isInteger(itemId) || typeof position !== 'number' || !Number.isFinite(position) || position < 0) {
      return reply.code(400).send({ error: 'Falta el título o la posición, o no son números válidos' });
    }
    if (episodeId != null && !Number.isInteger(episodeId)) return reply.code(400).send({ error: 'Episodio no válido' });
    if (!db.prepare('SELECT 1 FROM items_biblioteca WHERE id = ?').get(itemId)) return reply.code(400).send({ error: 'Ese título no existe' });
    /*
     * Solo cuenta como «alguien viendo algo» lo que avanza. Una sesión en pausa sigue mandando este informe cada 15 s con la
     * misma posición, y refrescar la señal con él daba «viendo» para siempre: una película en pausa 4 horas bloqueó el arte de
     * los monólogos, la recodificación y la espera de un reinicio (19-20/10/2026). Cuenta: el primer informe, terminar y
     * cualquier avance de un segundo o más.
     */
    const anterior = db.prepare('SELECT position, watched, updated_at FROM progress WHERE user_id = ? AND item_id = ? AND episode_id IS ?')
      .get(user.id, itemId, episodeId ?? null) as { position: number; watched: number; updated_at: string | null } | undefined;
    // Lo visto en el avión no puede pisar lo que se siguió viendo después en la tele.
    const atrasado = typeof cuando === 'number' && Number.isFinite(cuando);
    if (atrasado && anterior?.updated_at && Date.parse(anterior.updated_at) > cuando) return { ok: true, omitido: true };
    if (atrasado) { /* no es alguien viendo algo ahora */ } else if (!anterior || watched || Math.abs(position - anterior.position) >= 1) marcarActividad();
    // Un retroceso grande de golpe (de más de 10 min) deja constancia: así se ve cuándo una película vuelve al principio sola.
    if (anterior && position < anterior.position - 600) {
      console.log(`[progreso] retroceso de ${Math.round(anterior.position)} s a ${Math.round(position)} s · título ${itemId}${episodeId ? ' ep ' + episodeId : ''} · sesion ${sesionDe(req)}`);
    }
    /*
     * Un cero no es una duración, es que el cliente no la sabía. Como el
     * guardado hace `COALESCE(?, duration)` y COALESCE solo esquiva NULL, un
     * cero se habría escrito encima de la duración buena: el mismo fallo que
     * dejó 107 ficheros sin duración tras un reescaneo.
     */
    const duracion = duration && duration > 0 ? duration : null;
    let esVisto: number;
    if (watched !== undefined) {
      esVisto = watched ? 1 : 0;
    } else {
      let enCreditos = false;
      if (episodeId) {
        enCreditos = Boolean(db.prepare("SELECT 1 FROM skip_ranges WHERE episode_id = ? AND kind = 'credits' AND ? >= (start_s - 5)").get(episodeId, position));
      } else {
        const filaCreditos = db.prepare('SELECT rangos FROM pelicula_creditos WHERE item_id = ?').get(itemId) as { rangos: string } | undefined;
        if (filaCreditos?.rangos) {
          try {
            const rangos = JSON.parse(filaCreditos.rangos) as { start_s: number; end_s: number }[];
            enCreditos = rangos.some((r) => position >= (r.start_s - 5));
          } catch {
            enCreditos = false;
          }
        }
      }
      const supera90 = Boolean(duracion && position > duracion * 0.90);
      if (enCreditos || supera90) {
        esVisto = 1;
      } else {
        /*
         * Volver a ver algo ya visto: pasados 60 s queda «en curso» y sale en «Seguir viendo». Antes se quedaba «vista»
         * en cada aviso y no salía nunca (Cars, 31/10/2026). Abrirla un momento (60 s o menos) no le quita el «vista».
         */
        esVisto = anterior?.watched === 1 && position <= 60 ? 1 : 0;
      }
    }
    // A Plex: «vista» solo al pasar a vista (antes, un scrobble por aviso: 254 en una hora); si ya lo estaba, nada.
    const avisoPlex = esVisto === 1 ? (anterior?.watched === 1 ? null : 'vista') : 'posicion';
    guardarProgreso(
      user.id,
      itemId,
      episodeId ?? null,
      position,
      duracion,
      esVisto,
      audio !== undefined ? (audio !== null ? String(audio) : null) : undefined,
      subtitle !== undefined ? (subtitle !== null ? String(subtitle) : 'off') : undefined,
    );
    if (!atrasado) avanzar({ userId: user.id, itemId, episodeId: episodeId ?? null, position, duracion: duration ?? null, vista: Boolean(esVisto), sesion: sesionDe(req) });
    if (user.id === 1 && avisoPlex) {
      queueMicrotask(() => {
        const filaRuta = (episodeId
          ? db.prepare('SELECT path FROM media_files WHERE episode_id = ?').get(episodeId)
          : db.prepare('SELECT path FROM media_files WHERE item_id = ? AND episode_id IS NULL').get(itemId)) as { path: string } | undefined;
        if (filaRuta?.path) notificarProgresoAPlex(filaRuta.path, position, avisoPlex === 'vista');
      });
    }
    return { ok: true };
  });

  app.post('/api/items/:id/watched', async (req, reply) => {
    const user = requireUser(req);
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id) || !db.prepare('SELECT 1 FROM items_biblioteca WHERE id = ?').get(id)) return reply.code(404).send({ error: 'Título no encontrado' });
    const { watched, episodeId } = (req.body ?? {}) as { watched: boolean; episodeId?: number | null };
    if (episodeId != null && !Number.isInteger(episodeId)) return reply.code(400).send({ error: 'Episodio no válido' });
    guardarProgreso(user.id, id, episodeId ?? null, 0, null, watched ? 1 : 0);
    if (user.id === 1) {
      queueMicrotask(() => {
        const filaRuta = (episodeId
          ? db.prepare('SELECT path FROM media_files WHERE episode_id = ?').get(episodeId)
          : db.prepare('SELECT path FROM media_files WHERE item_id = ? AND episode_id IS NULL').get(id)) as { path: string } | undefined;
        if (filaRuta?.path) notificarProgresoAPlex(filaRuta.path, 0, Boolean(watched));
      });
    }
    return { ok: true };
  });

  /** Lo que se estaba viendo dentro de una biblioteca: solo peliculas en Peliculas, solo series en Series. */
  app.get('/api/libraries/:id/continuar', async (req) => {
    const user = requireUser(req);
    const libraryId = Number((req.params as { id: string }).id);
    return db
      .prepare(`SELECT ${ITEM_FIELDS}, p.position, p.duration AS progressDuration, p.episode_id, MAX(p.updated_at) AS updated_at
                  FROM progress p JOIN items_biblioteca i ON i.id = p.item_id JOIN libraries l ON l.id = i.library_id
                 WHERE p.user_id = ? AND i.library_id = ? AND p.watched = 0 AND p.position > 60
                   AND (p.duration IS NULL OR p.position < p.duration * 0.95)
                 GROUP BY i.id ORDER BY updated_at DESC LIMIT 30`)
      .all(user.id, libraryId);
  });

  /*
   * Borrar un titulo con su carpeta entera. Es lo unico destructivo de la API,
   * asi que lleva tres cerrojos: solo administradores, la carpeta tiene que
   * estar dentro de una biblioteca configurada (nunca se borra fuera), y el
   * cliente tiene que mandar el nombre exacto del titulo como confirmacion.
   * Aqui ya se han perdido peliculas borrando a ojo: por eso tanto cerrojo.
   */
  app.delete('/api/items/:id', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede borrar' });
    /*
     * Borrar es lo único de aquí que no se deshace: se lleva la carpeta entera
     * de la biblioteca. Cambiar el PIN y emparejar ya estaban cerrados desde
     * internet; esto no, y era lo más destructivo que quedaba abierto. Una
     * sesión de admin olvidada en un móvil no debería poder vaciar `E:` desde
     * fuera de casa.
     */
    if (deFuera(req)) return reply.code(403).send({ error: 'Borrar se hace desde la red de casa' });
    const id = Number((req.params as { id: string }).id);
    const { confirmar } = (req.body ?? {}) as { confirmar?: string };

    const item = db.prepare('SELECT id, title, folder, kind FROM items_biblioteca WHERE id = ?').get(id) as
      | { id: number; title: string; folder: string; kind: string }
      | undefined;
    if (!item) return reply.code(404).send({ error: 'No encontrado' });
    if (confirmar !== item.title) return reply.code(400).send({ error: 'La confirmacion no coincide con el titulo' });

    const carpeta = resolve(item.folder);
    const dentro = config.libraries.some((l) => {
      const raiz = resolve(l.path);
      return carpeta.toLowerCase().startsWith(raiz.toLowerCase() + sep) && carpeta.length > raiz.length + 1;
    });
    if (!dentro) return reply.code(400).send({ error: 'La carpeta no esta dentro de ninguna biblioteca; no se toca' });

    /*
     * Cuarto cerrojo: si en esa carpeta hay ficheros o carpetas de OTRO título, no se borra. Borrar uno se lleva
     * la carpeta entera, y con carpetas anidadas o compartidas se llevaría también lo ajeno. Hoy no hay ninguna
     * en la biblioteca (comprobado el 15/10 con los 1.949 títulos), pero un escaneo futuro puede crearlas.
     */
    const dentroDe = (ruta: string) => {
      const r = resolve(ruta).toLowerCase();
      return r === carpeta.toLowerCase() || r.startsWith(carpeta.toLowerCase() + sep);
    };
    const ajenos =
      (db.prepare('SELECT folder AS ruta FROM items_biblioteca WHERE id != ?').all(id) as { ruta: string }[]).filter((o) => dentroDe(o.ruta)).length +
      (db.prepare(`SELECT f.path AS ruta FROM media_files f LEFT JOIN episodes e ON e.id = f.episode_id
                    WHERE COALESCE(f.item_id, e.show_id) != ?`).all(id) as { ruta: string }[]).filter((o) => dentroDe(o.ruta)).length;
    if (ajenos > 0) {
      return reply.code(409).send({ error: `En esa carpeta hay ${ajenos} cosa(s) de otro título; no se borra para no llevárselas. Sepáralas antes.` });
    }

    const ficheros = (db.prepare(`SELECT COUNT(*) AS n FROM media_files f
                                    LEFT JOIN episodes e ON e.id = f.episode_id
                                   WHERE f.item_id = ? OR e.show_id = ?`).get(id, id) as { n: number }).n;
    try {
      if (existsSync(carpeta)) rmSync(carpeta, { recursive: true, force: true });
    } catch (err) {
      return reply.code(500).send({ error: `No se pudo borrar la carpeta: ${(err as Error).message}` });
    }
    // Las tablas dependientes (ficheros, episodios, progreso, favoritos) caen en cascada.
    db.prepare('DELETE FROM items WHERE id = ?').run(id);
    console.log(`[borrado] ${user.name} borro «${item.title}» (${item.kind}): ${carpeta}, ${ficheros} ficheros`);
    return { borrado: true, titulo: item.title, carpeta, ficheros };
  });

  app.get('/api/favorites', async (req) => {
    const user = requireUser(req);
    // Con control parental: lo que ya estuviera en favoritos antes de restringir el perfil no se enseña.
    const cr = clausulaRating(user);
    return db
      .prepare(`SELECT ${ITEM_FIELDS} FROM favorites fv JOIN items_biblioteca i ON i.id = fv.item_id
                JOIN libraries l ON l.id = i.library_id WHERE fv.user_id = ? ${cr.sql ? `AND ${cr.sql}` : ''} ORDER BY fv.added_at DESC`)
      .all(user.id, ...cr.params);
  });

  app.post('/api/items/:id/favorite', async (req, reply) => {
    const user = requireUser(req);
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id) || !db.prepare('SELECT 1 FROM items_biblioteca WHERE id = ?').get(id)) return reply.code(404).send({ error: 'Título no encontrado' });
    const { favorite } = (req.body ?? {}) as { favorite: boolean };
    if (favorite) {
      db.prepare('INSERT OR IGNORE INTO favorites (user_id, item_id, added_at) VALUES (?,?,?)').run(user.id, id, new Date().toISOString());
    } else {
      db.prepare('DELETE FROM favorites WHERE user_id = ? AND item_id = ?').run(user.id, id);
    }
    return { ok: true };
  });

  app.get('/api/watchlist', async (req) => {
    const user = requireUser(req);
    const cr = clausulaRating(user);
    return db
      .prepare(`SELECT ${ITEM_FIELDS} FROM watchlist wl JOIN items_biblioteca i ON i.id = wl.item_id
                JOIN libraries l ON l.id = i.library_id WHERE wl.user_id = ? ${cr.sql ? `AND ${cr.sql}` : ''} ORDER BY wl.added_at DESC`)
      .all(user.id, ...cr.params);
  });

  app.post('/api/items/:id/watchlist', async (req, reply) => {
    const user = requireUser(req);
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id) || !db.prepare('SELECT 1 FROM items_biblioteca WHERE id = ?').get(id)) return reply.code(404).send({ error: 'Título no encontrado' });
    const { watchlist } = (req.body ?? {}) as { watchlist?: boolean };
    const activar = watchlist !== false;
    if (activar) {
      db.prepare('INSERT OR IGNORE INTO watchlist (user_id, item_id, added_at) VALUES (?,?,?)').run(user.id, id, new Date().toISOString());
    } else {
      db.prepare('DELETE FROM watchlist WHERE user_id = ? AND item_id = ?').run(user.id, id);
    }
    return { ok: true, watchlist: activar };
  });

  app.put('/api/watchlist/:id', async (req, reply) => {
    const user = requireUser(req);
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id) || !db.prepare('SELECT 1 FROM items_biblioteca WHERE id = ?').get(id)) return reply.code(404).send({ error: 'Título no encontrado' });
    const { watchlist } = (req.body ?? {}) as { watchlist?: boolean };
    const activar = watchlist !== false;
    if (activar) {
      db.prepare('INSERT OR IGNORE INTO watchlist (user_id, item_id, added_at) VALUES (?,?,?)').run(user.id, id, new Date().toISOString());
    } else {
      db.prepare('DELETE FROM watchlist WHERE user_id = ? AND item_id = ?').run(user.id, id);
    }
    return { ok: true, watchlist: activar };
  });

  app.get('/api/items/:id/reviews', async (req) => {
    const id = Number((req.params as { id: string }).id);
    if (!itemPermitido(id, currentUser(req))) return { items: [] };
    const items = await obtenerResenas(id);
    return { items };
  });

  /** El tráiler (id de YouTube) de una película o serie; `?temporada=N` para el de esa temporada. */
  app.get('/api/items/:id/trailer', async (req) => {
    const id = Number((req.params as { id: string }).id);
    const { temporada } = req.query as { temporada?: string };
    if (!itemPermitido(id, currentUser(req))) return { trailer: null };
    return { trailer: await trailerDe(id, temporada !== undefined && temporada !== '' ? Number(temporada) : undefined) };
  });

  /** Música de cabecera (theme.mp3) del ítem o serie; responde 404 si no existe. */
  app.get('/api/items/:id/theme', async (req, reply) => {
    if (!tieneFuncionLicencia('themes')) {
      return reply.code(403).send({
        error: 'La música de cabecera requiere la licencia Coleccionista Pro',
        pro_feature: 'themes',
      });
    }
    const id = Number((req.params as { id: string }).id);
    const row = db.prepare('SELECT folder, kind, tvdb_id, tmdb_id FROM items_biblioteca WHERE id = ?').get(id) as
      | { folder: string; kind: string; tvdb_id: number | null; tmdb_id: number | null }
      | undefined;
    if (!itemPermitido(id, currentUser(req))) return reply.code(404).send({ error: 'Sin tema' });
    const themePath = rutaTema(id, row?.folder);
    // Sin tema: se intenta bajar en segundo plano (la ficha ya lo hace al abrirse) y se contesta 404 enseguida;
    // antes la petición esperaba la descarga entera, de hasta varios minutos con yt-dlp.
    if (!themePath && row && (row.tvdb_id || row.tmdb_id)) {
      void descargarTema(id, row.tvdb_id, row.tmdb_id, row.kind, row.folder).catch(() => {});
    }
    if (!themePath) return reply.code(404).send({ error: 'Sin tema' });
    let stat;
    try {
      stat = await statAsync(themePath);
    } catch {
      return reply.code(404).send({ error: 'No se pudo leer' });
    }
    const ext = extname(themePath).toLowerCase();
    const mimeAudio = ext === '.m4a' || ext === '.mp4' ? 'audio/mp4' : ext === '.aac' ? 'audio/aac' : 'audio/mpeg';
    reply
      .header('Content-Type', mimeAudio)
      .header('Accept-Ranges', 'bytes')
      .header('Cache-Control', 'public, max-age=86400');
    const rango = parsearRango(req.headers.range, stat.size);
    if (rango === null) return reply.code(416).header('Content-Range', `bytes */${stat.size}`).send();
    if (rango) {
      const { desde, hasta } = rango;
      return reply
        .code(206)
        .header('Content-Range', `bytes ${desde}-${hasta}/${stat.size}`)
        .header('Content-Length', hasta - desde + 1)
        .send(createReadStream(themePath, { start: desde, end: hasta }));
    }
    return reply.header('Content-Length', stat.size).send(createReadStream(themePath));
  });

  /*
   * El QR de instalar.html: lleva a la web para abrirla en Safari del iPhone.
   * La página pedía un /qr.svg que nunca existió. Se genera aquí con la
   * dirección pública de data/config.json para no meter el dominio en el repo
   * (es público); sin ella, la dirección por la que se ha llegado.
   */
  app.get('/qr-instalar.svg', async (req, reply) => {
    const base = (config.publicUrl || `http://${req.headers.host ?? 'localhost'}`).replace(/\/+$/, '');
    const svg = await qrComoSvg(base + '/', { type: 'svg', margin: 1 });
    return reply.header('Content-Type', 'image/svg+xml').header('Cache-Control', 'no-store').send(svg);
  });

  /*
   * La página del reproductor para la tele. Fuera de /api/ a propósito: no
   * lleva sesión ni la necesita (solo incrusta YouTube con un id que se valida).
   */
  app.get('/trailer', async (req, reply) => {
    const { v } = req.query as { v?: string };
    if (!v || !/^[\w-]{11}$/.test(v)) return reply.code(400).send('Vídeo no válido');
    return reply.header('Content-Type', 'text/html; charset=utf-8').header('Cache-Control', 'no-store').send(paginaTrailer(v));
  });
}
