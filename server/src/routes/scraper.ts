import type { FastifyInstance } from 'fastify';
import { config, saveConfig } from '../config.ts';
import { db, normalize } from '../db.ts';
import { requireUser } from './auth.ts';
import { detallesDe, search, tmdbGet, TmdbError, type Proposal } from '../scanner/tmdb.ts';
import { esNumeroPelado, interpretarBusqueda, ordenarNumeroPelado } from '../scanner/buscar-id.ts';
import { aplicarArteCarpeta, ArteCarpetaError, planArteCarpeta } from '../scanner/arte-carpeta.ts';
import { basename, dirname, relative } from 'node:path';
import { aplicacion, aplicarDatos, buscarNuevos, busqueda, depurarBusqueda, ejecutarLote, fuentesConPendientes, ignorarItem, limpiarLote, listarCandidatos, marcarEntradas, planesDeLoteMedidos, renombrado, SIN_IGNORADAS, sinRegistrar, totalPendientes, validarFuentes } from '../scanner/lote.ts';
import { aplicarOrganizar, asegurarMedidos, OrganizarError, planOrganizar } from '../scanner/organizar.ts';
import { aplicarNfo, NfoError, planNfo } from '../scanner/nfo-escribir.ts';
import { envio, enviarLote, EnvioError, planEnvio } from '../scanner/enviar.ts';
import { carpetaDePelicula, carpetaDeSerie } from '../scanner/nombres-tmm.ts';
import { rescanItem } from '../scanner/scan.ts';
import { deshacerUltima, HistorialError, ultimaInstantanea } from '../scanner/historial.ts';
import { editarMetadatos, MetadatosError, validarCambios } from '../scanner/metadatos.ts';
import { aplicarOmdb, buscarOmdb, detallesOmdb, OmdbError } from '../scanner/omdb-ficha.ts';
import { buscarTvdb } from '../scanner/tvdb.ts';
import { enlazarConTmdb } from '../scanner/enlazar-tmdb.ts';
import { aplicarMezcla, CAMPOS_MEZCLA, consultarFuentes, FuentesError } from '../scanner/fuentes-datos.ts';

/*
 * Pantalla «Scraper» (solo administrador): lista de titulos con lo que les falta y emparejado por
 * texto, id de TMDb, id de IMDb o direccion pegada. Aqui solo se LEE la biblioteca; aplicar una
 * propuesta sigue pasando por /api/enrich/apply, que escribe en data/, nunca en la biblioteca.
 */
const FILTROS: Record<string, string> = {
  todos: '1',
  huecos: '(i.poster IS NULL OR i.fanart IS NULL OR i.clearlogo IS NULL OR i.plot IS NULL OR i.plot = \'\' OR i.rating IS NULL)',
  sinid: "(i.tmdb_id IS NULL OR i.tmdb_id = '')",
  sinsinopsis: "(i.plot IS NULL OR i.plot = '')",
  sinedad: "(i.mpaa IS NULL OR i.mpaa = '')",
  sinlogo: 'i.clearlogo IS NULL',
  sinorganizar: '1', // se resuelve aparte: depende del nombre de la carpeta, no de una columna
};

const PAGINA = 60;

/** ¿La carpeta del titulo ya se llama como la dejaria tMM? Solo con datos de la base: no toca el disco. */
function carpetaOrganizada(f: { kind: string; title: string; year: number | null; folder: string }): boolean {
  if (/\.(mkv|mp4|avi|m4v|mov|wmv|mpg|mpeg|ts|webm)$/i.test(f.folder)) return false; // video suelto en la raiz
  const real = basename(f.folder);
  if (f.kind === 'show') return real === carpetaDeSerie(f.title, f.year);
  if (real === carpetaDePelicula({ titulo: f.title, anio: f.year })) return true;
  // Con edicion: «Titulo (1986) {edition-Extended Edition}» (el nombre antiguo «Titulo - Extended Edition (1986)» cuenta como sin organizar)
  const m = real.match(/\(\d{4}\) \{edition-(.+?)\}$/i);
  return Boolean(m && real === carpetaDePelicula({ titulo: f.title, anio: f.year, edicion: m[1] }));
}

/** Los contadores de las pastillas no dependen del filtro elegido, solo de la busqueda y el tipo. */
function contadores(base: string[], params: (string | number)[]): Record<string, number> {
  const cuenta: Record<string, number> = {};
  for (const [nombre, sql] of Object.entries(FILTROS)) {
    cuenta[nombre] = (db.prepare(`SELECT COUNT(*) AS n FROM items i WHERE ${[sql, ...base].join(' AND ')}`).get(...params) as { n: number }).n;
  }
  cuenta.sinorganizar = (db.prepare(`SELECT i.kind, i.title, i.year, i.folder FROM items i WHERE ${['1', ...base].join(' AND ')}`).all(...params) as { kind: string; title: string; year: number | null; folder: string }[]).filter((f) => !carpetaOrganizada(f)).length;
  return cuenta;
}

export default async function scraperRoutes(app: FastifyInstance) {
  // Al arrancar, la base queda como dice la configuracion: lo que es una fuente del scraper es de ENTRADA (los clientes no lo ven).
  try { marcarEntradas(); } catch (e) { console.error('[scraper] no se pudieron marcar las entradas:', (e as Error).message); }

  /*
   * Editar a mano los datos de un título: `{ title, sort_title, original_title, year, tagline, plot, studio, mpaa, collection, genres }`
   * (los que vengan; `null` o '' quita el dato). Solo administrador. Solo la base de datos: se deshace desde el historial del scraper
   * y el escáner respeta lo editado (`campos_fijados`).
   */
  const editarDatos = async (req: any, reply: any, cuerpo: unknown) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id)) return reply.code(400).send({ error: 'Título no válido' });
    try {
      return { ok: true, ...editarMetadatos(id, cuerpo) };
    } catch (e) {
      if (e instanceof MetadatosError) return reply.code(e.codigo).send({ error: e.message });
      throw e;
    }
  };
  app.post('/api/items/:id/metadatos', async (req, reply) => editarDatos(req, reply, req.body));
  // La tele y la web ya usan este para la saga (`{ coleccion: 'nombre' | null }`): se mantiene como atajo del anterior.
  app.post('/api/items/:id/coleccion', async (req, reply) => {
    const cuerpo = (req.body ?? {}) as { coleccion?: unknown };
    if (!('coleccion' in cuerpo)) return reply.code(400).send({ error: 'Falta la saga (o null para quitarla)' });
    // Para quitar la saga se manda `null`: un nombre en blanco aquí es un descuido, no «quitar».
    if (typeof cuerpo.coleccion === 'string' && !cuerpo.coleccion.trim()) return reply.code(400).send({ error: 'Falta el nombre de la saga' });
    const r = await editarDatos(req, reply, { collection: cuerpo.coleccion });
    return r && typeof r === 'object' && 'campos' in r ? { ok: true, coleccion: cuerpo.coleccion ?? null } : r;
  });

  /*
   * Lo mismo que editar a mano, pero sobre varios títulos: `{ ids: number[], cambios: { studio?, mpaa?, collection? } }`.
   * Solo esos tres campos (título, sinopsis y géneros no tienen sentido iguales para todos). Se valida TODO antes de tocar nada; cada
   * título deja su propia instantánea, así que se deshace uno a uno desde su ficha. Se cede el hilo entre títulos.
   */
  app.post('/api/scraper/lote-datos', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const { ids, cambios } = (req.body ?? {}) as { ids?: unknown; cambios?: unknown };
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 300 || !ids.every((n) => Number.isInteger(n))) return reply.code(400).send({ error: 'Elige entre 1 y 300 títulos' });
    const claves = cambios && typeof cambios === 'object' && !Array.isArray(cambios) ? Object.keys(cambios) : [];
    if (claves.length === 0 || claves.some((k) => !['studio', 'mpaa', 'collection'].includes(k))) return reply.code(400).send({ error: 'Solo se pueden cambiar a la vez el estudio, la edad y la saga' });
    try { validarCambios(cambios); } catch (e) {
      if (e instanceof MetadatosError) return reply.code(400).send({ error: e.message });
      throw e;
    }
    let hechos = 0;
    const fallos: { id: number; error: string }[] = [];
    for (const id of new Set(ids as number[])) {
      try { editarMetadatos(id, cambios); hechos++; } catch (e) {
        if (!(e instanceof MetadatosError)) throw e;
        fallos.push({ id, error: e.message });
      }
      await new Promise((r) => setImmediate(r));
    }
    return { ok: true, hechos, fallos };
  });

  app.get('/api/scraper/titulos', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const q = req.query as { filtro?: string; q?: string; kind?: string; offset?: string };
    const filtro = FILTROS[q.filtro ?? 'todos'] ?? FILTROS.todos;
    const donde = [filtro, SIN_IGNORADAS];
    const params: (string | number)[] = [];
    if (q.kind === 'movie' || q.kind === 'show') { donde.push('i.kind = ?'); params.push(q.kind); }
    const texto = normalize(q.q ?? '');
    if (texto) { donde.push('i.search_title LIKE ?'); params.push(`%${texto}%`); }
    const offset = Math.max(0, Math.trunc(Number(q.offset)) || 0);

    const base = donde.slice(1);
    if (q.filtro === 'sinorganizar') {
      const todas = db.prepare(`SELECT i.id, i.title, i.year, i.kind, i.folder, l.name AS biblioteca, i.tmdb_id, i.imdb_id, i.meta_origen AS origen, i.arte_actualizado,
                       i.poster IS NOT NULL AS poster, i.fanart IS NOT NULL AS fanart, i.clearlogo IS NOT NULL AS logo,
                       (i.plot IS NOT NULL AND i.plot <> '') AS sinopsis, (i.mpaa IS NOT NULL AND i.mpaa <> '') AS edad
                FROM items i JOIN libraries l ON l.id = i.library_id WHERE ${donde.slice(1).concat('1').join(' AND ')}
                ORDER BY COALESCE(i.sort_title, i.title) COLLATE NOCASE`).all(...params) as (Record<string, unknown> & { kind: string; title: string; year: number | null; folder: string })[];
      const sin = todas.filter((f) => !carpetaOrganizada(f));
      return { total: sin.length, offset, pagina: PAGINA, items: sin.slice(offset, offset + PAGINA).map(({ folder: _f, ...resto }) => resto), cuenta: contadores(base, params) };
    }
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM items i WHERE ${donde.join(' AND ')}`).get(...params) as { n: number }).n;
    const items = db
      .prepare(`SELECT i.id, i.title, i.year, i.kind, l.name AS biblioteca, i.tmdb_id, i.imdb_id, i.meta_origen AS origen, i.arte_actualizado,
                       i.poster IS NOT NULL AS poster, i.fanart IS NOT NULL AS fanart, i.clearlogo IS NOT NULL AS logo,
                       (i.plot IS NOT NULL AND i.plot <> '') AS sinopsis, (i.mpaa IS NOT NULL AND i.mpaa <> '') AS edad
                FROM items i JOIN libraries l ON l.id = i.library_id
                WHERE ${donde.join(' AND ')}
                ORDER BY COALESCE(i.sort_title, i.title) COLLATE NOCASE LIMIT ? OFFSET ?`)
      .all(...params, PAGINA, offset);

    const cuenta = contadores(base, params);
    return { total, offset, pagina: PAGINA, items, cuenta };
  });

  app.get('/api/scraper/titulo/:id', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const fila = db
      .prepare(`SELECT i.id, i.title, i.original_title, i.year, i.kind, l.name AS biblioteca, i.tmdb_id, i.imdb_id, i.plot, i.tagline,
                       i.rating, i.mpaa, i.runtime, i.collection, i.studio, i.country, i.premiered, i.meta_origen AS origen,
                       i.arte_fijado, i.arte_actualizado,
                       i.poster IS NOT NULL AS poster, i.fanart IS NOT NULL AS fanart, i.clearlogo IS NOT NULL AS logo
                FROM items i JOIN libraries l ON l.id = i.library_id WHERE i.id = ?`)
      .get(Number((req.params as { id: string }).id));
    if (!fila) return reply.code(404).send({ error: 'Título no encontrado' });
    const id = (fila as { id: number }).id;
    const reparto = (db.prepare('SELECT COUNT(*) AS n FROM item_people WHERE item_id = ?').get(id) as { n: number }).n;
    return { ...fila, reparto };
  });

  /*
   * Copiar el arte elegido a la carpeta del titulo (Plex con activos locales, Jellyfin, Kodi). GET = plan, sin tocar nada;
   * POST = aplicar ese plan. Es la UNICA ruta de esta pantalla que escribe en la biblioteca, y pide confirmacion expresa.
   */
  app.get('/api/scraper/arte-carpeta/:id', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    try {
      const plan = planArteCarpeta(Number((req.params as { id: string }).id));
      return { carpeta: plan[0] ? dirname(plan[0].hacia) : null, pasos: plan.map((p) => ({ papel: p.papel, hacia: basename(p.hacia), retira: p.retira ? basename(p.retira) : null })) };
    } catch (err) {
      return reply.code(err instanceof ArteCarpetaError ? 400 : 500).send({ error: (err as Error).message });
    }
  });

  app.post('/api/scraper/arte-carpeta/:id', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    if ((req.body as { confirmar?: boolean } | null)?.confirmar !== true) return reply.code(400).send({ error: 'Falta la confirmación expresa' });
    try {
      const r = aplicarArteCarpeta(Number((req.params as { id: string }).id));
      return { escritos: r.escritos.map((f) => basename(f)), retirados: r.retirados.length };
    } catch (err) {
      return reply.code(err instanceof ArteCarpetaError ? 400 : 500).send({ error: (err as Error).message });
    }
  });

  /*
   * Organizar: dejar carpeta y ficheros con los nombres de tMM. GET = plan, sin tocar nada; POST = aplicar ese plan (confirmacion expresa).
   * Es escritura en la biblioteca: renombra, no borra.
   */
  const ver = (id: number, ruta: string) => {
    const raiz = (db.prepare('SELECT l.path FROM items i JOIN libraries l ON l.id = i.library_id WHERE i.id = ?').get(id) as { path: string } | undefined)?.path ?? '';
    return relative(raiz, ruta);
  };
  app.get('/api/scraper/organizar/:id', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const id = Number((req.params as { id: string }).id);
    const edicion = (req.query as { edicion?: string }).edicion?.trim() || null;
    try {
      await asegurarMedidos(id);
      const plan = planOrganizar(id, edicion ? { edicion } : {});
      return { pasos: plan.pasos.map((p) => ({ tipo: p.tipo, desde: ver(id, p.desde), final: ver(id, p.final) })) };
    } catch (err) {
      return reply.code(err instanceof OrganizarError ? 400 : 500).send({ error: (err as Error).message });
    }
  });

  app.post('/api/scraper/organizar/:id', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const body = (req.body ?? {}) as { confirmar?: boolean; edicion?: string };
    if (body.confirmar !== true) return reply.code(400).send({ error: 'Falta la confirmación expresa' });
    try {
      await asegurarMedidos(Number((req.params as { id: string }).id));
      return aplicarOrganizar(Number((req.params as { id: string }).id), body.edicion?.trim() ? { edicion: body.edicion.trim() } : {});
    } catch (err) {
      return reply.code(err instanceof OrganizarError ? 400 : 500).send({ error: (err as Error).message });
    }
  });

  /*
   * Asistente de titulos nuevos (el flujo de tMM): buscar coincidencias -> aplicar datos -> renombrar. Cada fase es un trabajo en segundo
   * plano con progreso. Solo la ultima (renombrar) escribe en la biblioteca, y solo con la lista confirmada.
   */
  const admin = (req: Parameters<typeof requireUser>[0], reply: { code: (n: number) => { send: (b: unknown) => unknown } }) =>
    requireUser(req).is_admin ? true : (reply.code(403).send({ error: 'No autorizado' }), false);

  app.get('/api/scraper/nuevos', async (req, reply) => {
    if (!admin(req, reply)) return;
    depurarBusqueda();
    return { pendientes: totalPendientes(), busqueda, aplicacion, renombrado };
  });

  app.post('/api/scraper/nuevos/limpiar', async (req, reply) => {
    if (!admin(req, reply)) return;
    limpiarLote();
    return { ok: true };
  });

  app.post('/api/scraper/ignorar', async (req, reply) => {
    if (!admin(req, reply)) return;
    const body = (req.body ?? {}) as { itemId?: number; ids?: number[] };
    const ids = Array.isArray(body.ids) ? body.ids : body.itemId ? [body.itemId] : [];
    if (!ids.length) return reply.code(400).send({ error: 'Falta itemId o ids' });
    for (const id of ids) {
      if (Number.isInteger(id)) ignorarItem(id);
    }
    return { ok: true, ignorados: ids.length };
  });

  app.post('/api/scraper/cambiar-tipo', async (req, reply) => {
    if (!admin(req, reply)) return;
    const body = (req.body ?? {}) as { itemId?: number; kind?: string };
    const id = Number(body.itemId);
    const nuevoTipo = body.kind === 'show' ? 'show' : 'movie';
    if (!id) return reply.code(400).send({ error: 'Falta itemId' });

    const it = db.prepare('SELECT id, folder, kind FROM items WHERE id = ?').get(id) as { id: number; folder: string; kind: string } | undefined;
    if (!it) return reply.code(404).send({ error: 'Título no encontrado' });

    if (it.kind !== nuevoTipo) {
      db.exec('BEGIN');
      try {
        if (nuevoTipo === 'show') {
          db.prepare('DELETE FROM media_files WHERE item_id = ? AND episode_id IS NULL').run(id);
        } else {
          db.prepare('DELETE FROM episodes WHERE show_id = ?').run(id);
        }
        db.prepare("UPDATE items SET kind = ?, tmdb_id = NULL, meta_origen = NULL WHERE id = ?").run(nuevoTipo, id);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      rescanItem(id);
      busqueda.resultados = busqueda.resultados.filter((r) => r.itemId !== id);
    }
    return { ok: true, itemId: id, kind: nuevoTipo };
  });

  /*
   * Las fuentes del scraper (carpetas de entrada): separadas de las bibliotecas. Se gestionan aqui, no en Ajustes → Biblioteca.
   * Quitar una fuente solo olvida su indice en la base (lo escrapeado y aun no enviado); los ficheros del disco no se tocan.
   */
  /** A donde se puede ENVIAR un titulo: solo las bibliotecas de verdad (nunca una carpeta de entrada). */
  app.get('/api/scraper/destinos', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    return config.libraries.map((l) => ({ name: l.name, path: l.path, kind: l.kind }));
  });

  app.get('/api/scraper/fuentes', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const cuenta = db.prepare('SELECT l.path, COUNT(i.id) AS n FROM libraries l LEFT JOIN items i ON i.library_id = l.id WHERE l.entrada = 1 GROUP BY l.id').all() as { path: string; n: number }[];
    return config.fuentesScraper.map((f) => ({ name: f.name, path: f.path, kind: f.kind, titulos: cuenta.find((c) => c.path.toLowerCase() === f.path.toLowerCase())?.n ?? 0 }));
  });

  app.put('/api/scraper/fuentes', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const lista = (req.body as { fuentes?: { name?: unknown; path?: unknown; kind?: unknown }[] } | null)?.fuentes;
    if (!Array.isArray(lista)) return reply.code(400).send({ error: 'Falta la lista de fuentes' });
    let nuevas;
    try { nuevas = validarFuentes(lista); } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
    const quitadas = config.fuentesScraper.filter((f) => !nuevas.some((n) => n.path.toLowerCase() === f.path.toLowerCase()));
    saveConfig({ ...config, fuentesScraper: nuevas });
    // Lo que se quita deja de existir para el scraper: se olvida su indice (cascada a sus titulos); el disco no se toca.
    for (const q of quitadas) db.prepare('DELETE FROM libraries WHERE LOWER(path) = LOWER(?) AND entrada = 1').run(q.path);
    marcarEntradas();
    return { ok: true, fuentes: config.fuentesScraper };
  });

  /** La lista de ficheros de las fuentes (como tMM): el usuario marca los que quiere escrapear. */
  app.get('/api/scraper/nuevos/lista', async (req, reply) => {
    if (!admin(req, reply)) return;
    const q = req.query as { biblioteca?: string; q?: string; todos?: string };
    const texto = (q.q ?? '').trim().toLowerCase();
    // Lo que hay en el disco de la fuente (o de todas) y el servidor aun no ha analizado: videos sueltos y carpetas con video, para marcarlos.
    const rutas = q.biblioteca ? [q.biblioteca] : [...config.libraries, ...config.fuentesScraper].map((l) => l.path);
    const nuevos = rutas.flatMap((r) => sinRegistrar(r)).filter((n) => !texto || n.carpeta.toLowerCase().includes(texto));
    return { items: listarCandidatos({ biblioteca: q.biblioteca || undefined, q: q.q, todos: q.todos === '1' }), sinRegistrar: nuevos, fuentes: fuentesConPendientes() };
  });

  app.post('/api/scraper/nuevos/buscar', async (req, reply) => {
    if (!admin(req, reply)) return;
    if (busqueda.corriendo) return reply.code(409).send({ error: 'Ya hay una búsqueda en curso' });
    const cuerpo = (req.body ?? {}) as { ids?: number[]; rutas?: string[] };
    const ids = (cuerpo.ids ?? []).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
    const rutas = (cuerpo.rutas ?? []).filter((r) => typeof r === 'string' && r.length > 0).slice(0, 200);
    if (ids.length + rutas.length === 0) return reply.code(400).send({ error: 'Marca primero los ficheros que quieres escrapear' });
    void buscarNuevos(ids, rutas, undefined, true);
    return { started: true, total: ids.length + rutas.length };
  });

  app.post('/api/scraper/nuevos/aplicar', async (req, reply) => {
    if (!admin(req, reply)) return;
    if (aplicacion.corriendo) return reply.code(409).send({ error: 'Ya se están aplicando datos' });
    const items = ((req.body as { items?: { itemId: number; tmdbId: number }[] } | null)?.items ?? []).filter((i) => Number.isInteger(i?.itemId) && Number.isInteger(i?.tmdbId));
    if (items.length === 0) return reply.code(400).send({ error: 'No hay títulos que aplicar' });
    void aplicarDatos(items);
    return { started: true, total: items.length };
  });

  /** Plan de renombrado de TODA la seleccion (no toca nada). */
  app.get('/api/scraper/lote/plan', async (req, reply) => {
    if (!admin(req, reply)) return;
    const ids = String((req.query as { ids?: string }).ids ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
    return {
      planes: (await planesDeLoteMedidos(ids)).map((p) => ({ itemId: p.itemId, titulo: p.titulo, error: p.error ?? null, pasos: p.pasos.map((s) => ({ tipo: s.tipo, desde: ver(p.itemId, s.desde), final: ver(p.itemId, s.final) })) })),
    };
  });

  app.post('/api/scraper/lote/aplicar', async (req, reply) => {
    if (!admin(req, reply)) return;
    const body = (req.body ?? {}) as { ids?: number[]; copiarArte?: boolean; escribirNfo?: boolean; confirmar?: boolean };
    if (body.confirmar !== true) return reply.code(400).send({ error: 'Falta la confirmación expresa' });
    if (renombrado.corriendo) return reply.code(409).send({ error: 'Ya se está renombrando' });
    const ids = (body.ids ?? []).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
    if (ids.length === 0) return reply.code(400).send({ error: 'No hay títulos que renombrar' });
    void ejecutarLote(ids, { copiarArte: body.copiarArte === true, escribirNfo: body.escribirNfo === true }).catch((e) => console.error('[lote]', (e as Error).message));
    return { started: true, total: ids.length };
  });

  /*
   * NFO junto al video (para que los datos viajen con la carpeta). GET = plan, sin tocar nada; POST = aplicar ese plan, con confirmacion.
   */
  app.get('/api/scraper/nfo/:id', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const id = Number((req.params as { id: string }).id);
    try {
      return { pasos: planNfo(id).map((p) => ({ tipo: p.tipo, hacia: basename(p.hacia), retira: p.retira ? basename(p.retira) : null })) };
    } catch (err) {
      return reply.code(err instanceof NfoError ? 400 : 500).send({ error: (err as Error).message });
    }
  });

  app.post('/api/scraper/nfo/:id', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    if ((req.body as { confirmar?: boolean } | null)?.confirmar !== true) return reply.code(400).send({ error: 'Falta la confirmación expresa' });
    try {
      const r = aplicarNfo(Number((req.params as { id: string }).id));
      return { escritos: r.escritos.map((f) => basename(f)), retirados: r.retirados.length };
    } catch (err) {
      return reply.code(err instanceof NfoError ? 400 : 500).send({ error: (err as Error).message });
    }
  });

  /*
   * Enviar a la biblioteca: llevar titulos preparados en una carpeta de entrada a la biblioteca elegida. Entre discos es copia con
   * comprobacion SHA-256; el original se aparta a _enviados (o se quita si se pide). GET = plan de cada titulo, sin tocar nada;
   * POST = hacerlo (trabajo en segundo plano con progreso), con confirmacion expresa.
   */
  app.get('/api/scraper/enviar/plan', async (req, reply) => {
    if (!admin(req, reply)) return;
    const q = req.query as { ids?: string; destino?: string };
    const ids = String(q.ids ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
    const planes = ids.map((id) => {
      const titulo = (db.prepare('SELECT title FROM items WHERE id = ?').get(id) as { title: string } | undefined)?.title ?? String(id);
      try {
        const p = planEnvio(id, q.destino ? String(q.destino) : undefined);
        return { itemId: id, titulo, error: null, destino: p.destino, bytes: p.bytes, libre: p.libre, mismoDisco: p.mismoDisco };
      } catch (e) {
        return { itemId: id, titulo, error: (e as Error).message, destino: null, bytes: 0, libre: null, mismoDisco: false };
      }
    });
    return { planes };
  });

  app.post('/api/scraper/enviar', async (req, reply) => {
    if (!admin(req, reply)) return;
    const body = (req.body ?? {}) as { ids?: number[]; destino?: string; quitarOriginal?: boolean; verificacion?: string; confirmar?: boolean };
    if (body.confirmar !== true) return reply.code(400).send({ error: 'Falta la confirmación expresa' });
    if (envio.corriendo) return reply.code(409).send({ error: 'Ya se está enviando algo' });
    const ids = (body.ids ?? []).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
    if (ids.length === 0) return reply.code(400).send({ error: 'Faltan los títulos' });
    void enviarLote(ids, body.destino || undefined, { quitarOriginal: body.quitarOriginal !== false, verificacion: body.verificacion === 'completa' ? 'completa' : 'rapida' }).catch((e) => console.error('[enviar]', (e as Error).message));
    return { started: true, total: ids.length };
  });

  app.get('/api/scraper/envio', async (req, reply) => {
    if (!admin(req, reply)) return;
    return envio;
  });

  /** Lo ultimo que se puede deshacer en un titulo (si hay algo) y el boton que lo deshace. */
  app.get('/api/scraper/historial/:id', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    return { ultima: ultimaInstantanea(Number((req.params as { id: string }).id)) };
  });

  app.post('/api/scraper/deshacer/:id', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    try {
      return deshacerUltima(Number((req.params as { id: string }).id));
    } catch (err) {
      return reply.code(err instanceof HistorialError ? 400 : 500).send({ error: (err as Error).message });
    }
  });

  /** Titulo, id de TMDb, id de IMDb o direccion pegada -> propuestas de TMDb. */
  app.post('/api/scraper/resolver', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    if (!config.tmdbApiKey) return reply.code(400).send({ error: 'Falta la clave de API de TMDb (Ajustes → Metadatos)' });
    const { entrada, kind, year } = (req.body ?? {}) as { entrada?: string; kind?: 'movie' | 'show'; year?: number | null };
    if (!entrada?.trim() || (kind !== 'movie' && kind !== 'show')) return reply.code(400).send({ error: 'Escribe un título, un id o una dirección' });
    const b = interpretarBusqueda(entrada);
    try {
      let propuestas: Proposal[];
      if (b.tipo === 'texto') {
        propuestas = await search(b.texto, kind, year);
      } else if (b.tipo === 'tmdb') {
        if (esNumeroPelado(entrada)) {
          // «1408» es un titulo y tambien el id 1408 de TMDb: se ofrecen los dos.
          const porId = await detallesDe(b.id, b.kind ?? kind).then((p) => [p], () => [] as Proposal[]);
          propuestas = ordenarNumeroPelado(entrada, await search(entrada.trim(), kind, year), porId);
        } else {
          propuestas = [await detallesDe(b.id, b.kind ?? kind)];
        }
      } else {
        const r = await tmdbGet<{ movie_results?: { id: number }[]; tv_results?: { id: number }[] }>(`/find/${b.id}`, { external_source: 'imdb_id' });
        const hit = (kind === 'movie' ? r.movie_results : r.tv_results)?.[0];
        if (!hit) return { propuestas: [], aviso: `TMDb no conoce ${b.id} como ${kind === 'movie' ? 'película' : 'serie'}` };
        propuestas = [await detallesDe(hit.id, kind)];
      }
      return { propuestas };
    } catch (err) {
      if (err instanceof TmdbError && /No encontrado/.test(err.message)) return { propuestas: [], aviso: 'TMDb no tiene ese id' };
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  /** Para el Asistente: lo hallado en otra fuente, cruzado con TMDb (que es con lo que se aplica). */
  async function soloConTmdb(halladas: Proposal[], kind: 'movie' | 'show', fuente: string) {
    if (!config.tmdbApiKey) return { propuestas: [], aviso: 'Falta la clave de API de TMDb: el Asistente aplica con TMDb' };
    const { propuestas, sinEnlace } = await enlazarConTmdb(halladas, kind);
    const aviso = !halladas.length ? `${fuente} no encuentra nada con eso`
      : !propuestas.length ? `${fuente} lo encuentra, pero TMDb no lo conoce, así que aquí no se puede aplicar`
      : sinEnlace ? `${sinEnlace} resultado(s) de ${fuente} no están en TMDb y no se ofrecen` : undefined;
    return { propuestas, aviso };
  }

  /*
   * OMDb como segunda fuente, equivalente a TMDb en el emparejado: mismas propuestas (con `fuente: 'omdb'`) y su propio aplicar.
   * Acepta un titulo o un id de IMDb; un id de TMDb no le sirve.
   */
  app.post('/api/scraper/resolver-omdb', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const { entrada, kind, year, enlazarTmdb } = (req.body ?? {}) as { entrada?: string; kind?: string; year?: number | null; enlazarTmdb?: boolean };
    if (!entrada?.trim() || (kind !== 'movie' && kind !== 'show')) return reply.code(400).send({ error: 'Escribe un título o un id de IMDb' });
    const b = interpretarBusqueda(entrada);
    // Un numero pelado («1408») es un titulo para OMDb, que no conoce ids de TMDb.
    if (b.tipo === 'tmdb' && !esNumeroPelado(entrada)) return { propuestas: [], aviso: 'OMDb no entiende ids de TMDb: escribe el título o el id de IMDb (tt…)' };
    try {
      const halladas = b.tipo === 'imdb' ? [await detallesOmdb(b.id, kind)] : await buscarOmdb(b.tipo === 'texto' ? b.texto : entrada.trim(), kind, year);
      if (enlazarTmdb === true) return await soloConTmdb(halladas, kind, 'OMDb');
      return { propuestas: halladas, aviso: halladas.length ? undefined : 'OMDb no encuentra nada con eso' };
    } catch (err) {
      if (err instanceof OmdbError && /not found|incorrect imdb/i.test(err.message)) return { propuestas: [], aviso: 'OMDb no encuentra nada con eso' };
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.post('/api/scraper/resolver-tvdb', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const { entrada, kind, year, enlazarTmdb } = (req.body ?? {}) as { entrada?: string; kind?: 'movie' | 'show'; year?: number | null; enlazarTmdb?: boolean };
    if (!entrada?.trim() || (kind !== 'movie' && kind !== 'show')) return reply.code(400).send({ error: 'Escribe un título' });
    try {
      const propuestas = await buscarTvdb(entrada.trim(), kind, year);
      if (enlazarTmdb === true) return await soloConTmdb(propuestas, kind, 'TheTVDB');
      return { propuestas, aviso: propuestas.length ? undefined : 'TheTVDB no encuentra nada con ese título' };
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.post('/api/scraper/aplicar-omdb', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const b = (req.body ?? {}) as { itemId?: number; imdbId?: string; kind?: string; fields?: unknown; overwrite?: boolean; identidad?: boolean };
    const validos = ['poster', 'plot', 'rating', 'genres'];
    if (!Number.isInteger(b.itemId) || !/^tt\d{6,10}$/.test(b.imdbId ?? '') || (b.kind !== 'movie' && b.kind !== 'show')) return reply.code(400).send({ error: 'Faltan datos de la propuesta' });
    if (!Array.isArray(b.fields) || b.fields.length === 0 || b.fields.some((c) => !validos.includes(String(c)))) return reply.code(400).send({ error: 'Solo se pueden aplicar póster, sinopsis, valoración y géneros' });
    try {
      return await aplicarOmdb({ itemId: b.itemId!, imdbId: b.imdbId!, kind: b.kind, fields: b.fields as never, overwrite: b.overwrite === true, identidad: b.identidad === true });
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  /*
   * Todas las fuentes de un titulo a la vez (TMDb, TVDB, OMDb y, en series, TVmaze), cada dato con su procedencia, y aplicar eligiendo
   * de cual toma cada uno. Se parte de un id de TMDb o de IMDb y las demas se enlazan por ellos, sin adivinar por el nombre.
   */
  const ids = (b: { tmdbId?: unknown; imdbId?: unknown }) => ({
    tmdbId: Number.isInteger(b.tmdbId) && (b.tmdbId as number) > 0 ? (b.tmdbId as number) : null,
    imdbId: typeof b.imdbId === 'string' && /^tt\d{6,10}$/.test(b.imdbId) ? b.imdbId : null,
  });
  app.post('/api/scraper/fuentes-ficha', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const b = (req.body ?? {}) as { kind?: string; tmdbId?: unknown; imdbId?: unknown };
    const conocidos = ids(b);
    if ((b.kind !== 'movie' && b.kind !== 'show') || (!conocidos.tmdbId && !conocidos.imdbId)) return reply.code(400).send({ error: 'Falta el id de TMDb o de IMDb' });
    try {
      return await consultarFuentes(b.kind, conocidos);
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.post('/api/scraper/aplicar-mezcla', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const b = (req.body ?? {}) as { itemId?: unknown; kind?: string; tmdbId?: unknown; imdbId?: unknown; elecciones?: Record<string, unknown> };
    const conocidos = ids(b);
    const el = b.elecciones && typeof b.elecciones === 'object' && !Array.isArray(b.elecciones) ? b.elecciones : null;
    const fuentes = ['tmdb', 'tvdb', 'omdb', 'tvmaze'];
    if (!Number.isInteger(b.itemId) || (b.kind !== 'movie' && b.kind !== 'show') || (!conocidos.tmdbId && !conocidos.imdbId)) return reply.code(400).send({ error: 'Faltan datos de la propuesta' });
    if (!el || Object.keys(el).length === 0 || Object.entries(el).some(([k, v]) => !(CAMPOS_MEZCLA as readonly string[]).includes(k) || !fuentes.includes(String(v)))) return reply.code(400).send({ error: 'Elección no válida' });
    try {
      return { ok: true, ...(await aplicarMezcla(b.itemId as number, b.kind, conocidos, el as never)) };
    } catch (err) {
      if (err instanceof FuentesError) return reply.code(err.codigo).send({ error: err.message });
      return reply.code(502).send({ error: (err as Error).message });
    }
  });
}
