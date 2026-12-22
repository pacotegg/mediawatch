/*
 * El gestor de la biblioteca: lo que hacia tinyMediaManager con su propia base de datos.
 *
 *   `revisar`      compara cada titulo con lo que hay en el disco: nombre (resolucion, audio, edicion, titulo) y .nfo. Solo lee la biblioteca.
 *   `planDe`       que se haria exactamente con un titulo, sin tocar nada.
 *   `ponerAlDia`   lo hace: renombra y escribe el .nfo. Lo unico de aqui que escribe en la biblioteca, y solo sobre lo que una persona marco.
 *   `adoptar`      MediaWatch pasa a ser el dueno de los .nfo: manda la base. No toca el disco.
 *
 * El resultado de la revision se guarda en `gestor_estado`: la pantalla lo lee al instante. Se repite sola despues de cada escaneo, que es cuando
 * un fichero sustituido ya esta medido. Los trabajos ceden el hilo: `node:sqlite` y las lecturas de aqui son sincronas.
 */
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { basename, extname, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';
import { config, DATA_DIR } from '../config.ts';
import { db } from '../db.ts';
import { sugerirEdicion, type Sugerencia } from './ediciones.ts';
import { carpetaDePelicula, carpetaDeSerie } from './nombres-tmm.ts';
import { aplicarNfo, planNfo } from './nfo-escribir.ts';
import { aplicarOrganizar, asegurarMedidos, edicionDe, mismoNombre, planOrganizar, type Item } from './organizar.ts';
import { escaneoEnCurso } from './scan.ts';
import { tmdbGet } from './tmdb.ts';

const ejecutar = promisify(execFile);
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
const VIDEO = /\.(mkv|mp4|avi|m4v|mov|wmv|mpg|mpeg|ts|webm)$/i;

/** resolucion, audio, edicion, nombre: del nombre. nfo: el .nfo dice otra cosa. sinnfo: no tiene. sugerencia: puede faltarle o sobrarle la edicion. */
export type Motivo = 'resolucion' | 'audio' | 'edicion' | 'nombre' | 'nfo' | 'sinnfo' | 'sugerencia';
export type Estado = { motivos: Motivo[]; actual: string | null; nuevo: string | null; nfo: string[]; sugerencia: Sugerencia | null; error: string | null };
type Progreso = { corriendo: boolean; hechos: number; total: number; actual: string; terminado: string | null; error: string | null };
const parado = (): Progreso => ({ corriendo: false, hechos: 0, total: 0, actual: '', terminado: null, error: null });

type Fila = Item & { tmdb_id: string | null; entrada: number; duracion_oficial: number | null; duracion_oficial_de: string | null };
const filaDe = (id: number) => db.prepare(`SELECT i.id, i.kind, i.title, i.year, i.folder, i.edicion, i.tmdb_id, i.duracion_oficial, i.duracion_oficial_de, l.entrada
  FROM items i JOIN libraries l ON l.id = i.library_id WHERE i.id = ?`).get(id) as Fila | undefined;

/* ---------------------------------------------------------------- duracion oficial y titulo interno */

async function duracionOficial(it: Fila): Promise<number | null> {
  if (!it.tmdb_id || !/^\d+$/.test(it.tmdb_id)) return null;
  if (it.duracion_oficial_de === it.tmdb_id) return it.duracion_oficial || null;
  if (!config.tmdbApiKey) return null;
  try {
    const r = await tmdbGet<{ runtime?: number | null }>(`/movie/${it.tmdb_id}`);
    db.prepare('UPDATE items SET duracion_oficial = ?, duracion_oficial_de = ? WHERE id = ?').run(r.runtime ?? 0, it.tmdb_id, it.id);
    return r.runtime || null;
  } catch {
    return null; // sin red o sin ficha: se volvera a pedir en la proxima revision
  }
}

type Video = { id: number; path: string; size: number | null; duration: number | null; probed: number; titulo_interno: string | null };
const videoDe = (id: number) => db.prepare('SELECT id, path, size, duration, probed, titulo_interno FROM media_files WHERE item_id = ? ORDER BY size DESC LIMIT 1').get(id) as Video | undefined;

async function tituloInterno(f: Video): Promise<string> {
  const marca = `${f.size ?? 0}|`;
  if (f.titulo_interno?.startsWith(marca)) return f.titulo_interno.slice(marca.length);
  try {
    const { stdout } = await ejecutar(config.ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'format_tags=title:stream_tags=title', '-of', 'json', f.path], { timeout: 20_000, windowsHide: true });
    const j = JSON.parse(stdout) as { format?: { tags?: { title?: string } }; streams?: { tags?: { title?: string } }[] };
    const titulo = [j.format?.tags?.title, j.streams?.[0]?.tags?.title].filter(Boolean).join(' · ');
    db.prepare('UPDATE media_files SET titulo_interno = ? WHERE id = ?').run(marca + titulo, f.id);
    return titulo;
  } catch {
    return '';
  }
}

/* ---------------------------------------------------------------- revisar */

/** En que se distinguen dos nombres de pelicula: la cola tras «(1986)» lleva la resolucion y el audio. */
function diferencias(viejo: string, nuevo: string): Motivo[] {
  if (mismoNombre(viejo, nuevo)) return [];
  const partir = (n: string) => { const m = n.match(/^(.*\(\d{4}\)(?: \{edition-[^}]*\})?)\s*(\S*)\s*(.*)$/); return m ? { base: m[1], formato: m[2], audio: m[3] } : null; };
  const v = partir(viejo);
  const n = partir(nuevo);
  if (!v || !n || !v.formato) return ['nombre'];
  const r: Motivo[] = [];
  if (!mismoNombre(v.base, n.base)) r.push('nombre');
  if (v.formato !== n.formato) r.push('resolucion');
  if (v.audio !== n.audio) r.push('audio');
  return r;
}

export async function estadoDe(itemId: number): Promise<Estado | null> {
  let it = filaDe(itemId);
  if (!it) return null;
  const e: Estado = { motivos: [], actual: null, nuevo: null, nfo: [], sugerencia: null, error: null };
  const errores: string[] = [];
  const suelto = VIDEO.test(it.folder);

  if (it.kind === 'movie') {
    const f = videoDe(itemId);
    if (!f) return null;
    if (it.edicion === null) {
      db.prepare('UPDATE items SET edicion = ? WHERE id = ?').run(edicionDe(it, f.path) ?? '', itemId);
      it = filaDe(itemId)!;
    }
    await asegurarMedidos(itemId);
    const medido = videoDe(itemId)!;
    const oficial = await duracionOficial(it);
    if (oficial && medido.probed && medido.duration) {
      const larga = !it.edicion && medido.duration / 60 - oficial >= 2;
      e.sugerencia = sugerirEdicion({ segundos: medido.duration, oficial, edicion: it.edicion || null, tituloInterno: larga ? await tituloInterno(medido) : null });
      if (e.sugerencia && db.prepare('SELECT 1 FROM gestor_descartes WHERE item_id = ? AND tamano = ?').get(itemId, medido.size ?? 0)) e.sugerencia = null;
      if (e.sugerencia) e.motivos.push('sugerencia');
    }
  }
  // Los videos sueltos en la raiz (monologos) no tienen carpeta ni formato en el nombre a proposito: solo se les lleva el .nfo.
  if (!suelto) {
    try {
      const { pasos } = planOrganizar(itemId);
      if (it.kind === 'movie') {
        const f = videoDe(itemId)!;
        const paso = pasos.find((p) => p.desde === f.path);
        if (paso) {
          e.actual = basename(f.path, extname(f.path));
          e.nuevo = basename(paso.final, extname(paso.final));
          e.motivos.push(...diferencias(e.actual, e.nuevo));
        } else if (pasos.length) {
          e.actual = basename(it.folder);
          e.nuevo = carpetaDePelicula({ titulo: it.title, anio: it.year, edicion: edicionDe(it, f.path) });
          e.motivos.push('nombre');
        }
      } else if (pasos.length) {
        const carpeta = basename(it.folder);
        const nueva = carpetaDeSerie(it.title, it.year);
        const videos = pasos.filter((p) => p.tipo === 'fichero' && VIDEO.test(p.desde));
        e.actual = videos.length ? `${videos.length} ${videos.length === 1 ? 'episodio' : 'episodios'}: ${basename(videos[0].desde)}` : carpeta;
        e.nuevo = videos.length ? basename(videos[0].final) : nueva;
        e.motivos.push('nombre');
      }
    } catch (err) {
      errores.push((err as Error).message);
    }
  }
  try {
    const pasos = planNfo(itemId);
    if (pasos.some((p) => p.cambios[0] === 'nuevo' && !p.retira)) e.motivos.push('sinnfo');
    if (pasos.some((p) => p.cambios[0] !== 'nuevo' || p.retira)) e.motivos.push('nfo');
    e.nfo = [...new Set(pasos.flatMap((p) => p.cambios))];
  } catch (err) {
    errores.push((err as Error).message);
  }
  e.error = errores.length ? [...new Set(errores)].join(' · ') : null;
  return e;
}

db.exec(`CREATE TABLE IF NOT EXISTS gestor_descartes (
  item_id INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  tamano  INTEGER NOT NULL
)`);

export async function revisarTitulo(itemId: number): Promise<Estado | null> {
  const e = await estadoDe(itemId);
  if (!e || (e.motivos.length === 0 && !e.error)) {
    db.prepare('DELETE FROM gestor_estado WHERE item_id = ?').run(itemId);
    return e;
  }
  db.prepare(`INSERT INTO gestor_estado (item_id, motivos, actual, nuevo, nfo, sugerencia, error, revisado) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(item_id) DO UPDATE SET motivos = excluded.motivos, actual = excluded.actual, nuevo = excluded.nuevo, nfo = excluded.nfo,
      sugerencia = excluded.sugerencia, error = excluded.error, revisado = excluded.revisado`)
    .run(itemId, `,${e.motivos.join(',')},`, e.actual, e.nuevo, JSON.stringify(e.nfo), e.sugerencia ? JSON.stringify(e.sugerencia) : null, e.error, new Date().toISOString());
  return e;
}

export const revision: Progreso & { ultima: string | null } = { ...parado(), ultima: null };

/**
 * Repasa la biblioteca entera (nunca las carpetas de entrada: esas tienen su asistente), o solo los titulos de `carpetas`, por ruta completa.
 * Es sincrono a ratos largos: desde el servidor se llama a `revisarEnWorker`.
 */
export async function revisar(carpetas?: string[], alAvanzar?: () => void): Promise<void> {
  if (revision.corriendo || puesta.corriendo) return;
  Object.assign(revision, parado(), { corriendo: true });
  try {
    if (config.gestionarNfo) adoptar();
    const solo = carpetas && new Set(carpetas.map((c) => resolve(c).toLowerCase()));
    const ids = (db.prepare('SELECT i.id, i.title, i.folder FROM items i JOIN libraries l ON l.id = i.library_id WHERE l.entrada = 0 ORDER BY i.id').all() as { id: number; title: string; folder: string }[])
      .filter((x) => !solo || solo.has(resolve(x.folder).toLowerCase()));
    revision.total = ids.length;
    for (const { id, title } of ids) {
      revision.actual = title;
      try { await revisarTitulo(id); } catch (e) { console.error(`[gestor] ${title}:`, (e as Error).message); }
      revision.hechos++;
      alAvanzar?.();
      await pausa(2);
    }
    revision.ultima = new Date().toISOString();
  } catch (e) {
    revision.error = (e as Error).message;
  } finally {
    Object.assign(revision, { corriendo: false, actual: '', terminado: new Date().toISOString() });
  }
}

/** `revisar` en su propio hilo (gestor-worker.ts): `revision` se va poniendo al dia con lo que cuenta. No falla nunca: el motivo queda en `revision.error`. */
export function revisarEnWorker(carpetas?: string[]): Promise<void> {
  if (revision.corriendo || puesta.corriendo) return Promise.resolve();
  Object.assign(revision, parado(), { corriendo: true });
  return new Promise((hecho) => {
    const cerrar = (error: string | null) => {
      if (revision.corriendo) Object.assign(revision, { corriendo: false, actual: '', terminado: new Date().toISOString(), error });
      hecho();
    };
    const worker = new Worker(new URL('./gestor-worker.ts', import.meta.url), { workerData: { carpetas } });
    worker.on('message', (estado: typeof revision) => Object.assign(revision, estado, { ultima: estado.ultima ?? revision.ultima }));
    worker.on('error', (e) => { console.error('[gestor]', (e as Error).message); cerrar((e as Error).message); });
    worker.on('exit', (codigo) => cerrar(`La revisión terminó sin avisar (código ${codigo})`));
  });
}

/* ---------------------------------------------------------------- MediaWatch, dueno de los .nfo */

const SIN_DUENO = `library_id IN (SELECT id FROM libraries WHERE entrada = 0) AND COALESCE(meta_origen, '') <> 'servidor'
  AND NOT (COALESCE(tmdb_id, '') = '' AND poster IS NULL AND meta_origen IS NULL)`; // lo que aun no se ha identificado sigue pendiente de escrapear

export function cuentaGestion(): { gestionados: number; total: number; sinIdentificar: number } {
  const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const total = n('SELECT COUNT(*) n FROM items i JOIN libraries l ON l.id = i.library_id WHERE l.entrada = 0');
  const gestionados = n("SELECT COUNT(*) n FROM items i JOIN libraries l ON l.id = i.library_id WHERE l.entrada = 0 AND i.meta_origen = 'servidor'");
  return { gestionados, total, sinIdentificar: total - gestionados - n(`SELECT COUNT(*) n FROM items WHERE ${SIN_DUENO}`) };
}

/** Manda la base en todos los titulos de la biblioteca. Deja en data/ la lista de como estaba cada uno, para poder volver. */
export function adoptar(): number {
  const filas = db.prepare(`SELECT id, folder, meta_origen FROM items WHERE ${SIN_DUENO}`).all() as { id: number; folder: string; meta_origen: string | null }[];
  if (filas.length) {
    writeFileSync(join(DATA_DIR, `gestor-adoptados-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify(filas));
  }
  db.exec('BEGIN');
  try {
    db.prepare(`UPDATE items SET meta_origen = 'servidor' WHERE ${SIN_DUENO}`).run();
    // Sin esto el siguiente escaneo pondria a los episodios el titulo del nombre del fichero y sin sinopsis.
    db.prepare(`UPDATE episodes SET meta_origen = 'servidor' WHERE meta_origen IS NULL
      AND show_id IN (SELECT i.id FROM items i JOIN libraries l ON l.id = i.library_id WHERE l.entrada = 0 AND i.meta_origen = 'servidor')`).run();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return filas.length;
}

/* ---------------------------------------------------------------- plan y ejecucion */

/** `edicion`: sin decirla se conserva; una cadena la pone; '' la quita. */
export type Encargo = { id: number; edicion?: string };

export async function planDe({ id, edicion }: Encargo) {
  const it = filaDe(id);
  if (!it) throw new Error('El título ya no existe');
  await asegurarMedidos(id);
  const raiz = (db.prepare('SELECT l.path FROM items i JOIN libraries l ON l.id = i.library_id WHERE i.id = ?').get(id) as { path: string }).path;
  const avisos: string[] = [];
  let pasos: { tipo: string; desde: string; final: string }[] = [];
  let nfo: { fichero: string; cambios: string[] }[] = [];
  if (!VIDEO.test(it.folder)) {
    try { pasos = planOrganizar(id, edicion === undefined ? {} : { edicion }).pasos.map((p) => ({ tipo: p.tipo, desde: relative(raiz, p.desde), final: relative(raiz, p.final) })); } catch (e) { avisos.push((e as Error).message); }
  }
  try { nfo = planNfo(id).map((p) => ({ fichero: basename(p.hacia), cambios: p.cambios })); } catch (e) { avisos.push((e as Error).message); }
  return { id, titulo: it.title, pasos, nfo, avisos: [...new Set(avisos)] };
}

async function esperarEscaneo(): Promise<void> {
  for (let i = 0; i < 600 && escaneoEnCurso(); i++) await pausa(1000);
}

export type Resultado = { id: number; titulo: string; ok: boolean; movidos: number; nfo: number; error: string | null };

export async function ponerAlDiaUno({ id, edicion }: Encargo): Promise<Resultado> {
  const it = filaDe(id);
  if (!it) return { id, titulo: String(id), ok: false, movidos: 0, nfo: 0, error: 'El título ya no existe' };
  const r: Resultado = { id, titulo: it.title, ok: true, movidos: 0, nfo: 0, error: null };
  const previa = it.edicion ?? null;
  const limpia = edicion?.trim();
  try {
    if (it.entrada) throw new Error('Está en una carpeta de entrada: usa el asistente');
    await asegurarMedidos(id);
    await esperarEscaneo(); // el vigilante escanea al ver los renombrados del titulo anterior
    if (limpia !== undefined && it.kind === 'movie') db.prepare('UPDATE items SET edicion = ? WHERE id = ?').run(limpia, id);
    try {
      if (!VIDEO.test(it.folder)) r.movidos = aplicarOrganizar(id).movidos;
    } catch (e) {
      // Si el nombre no se pudo cambiar, la edicion guardada tampoco cambia: la base y el disco dicen lo mismo.
      if (limpia !== undefined) db.prepare('UPDATE items SET edicion = ? WHERE id = ?').run(previa, id);
      throw e;
    }
    r.nfo = aplicarNfo(id).escritos.length;
  } catch (e) {
    r.ok = false;
    r.error = (e as Error).message;
  }
  await revisarTitulo(id).catch(() => null);
  return r;
}

export const puesta: Progreso & { resultados: Resultado[] } = { ...parado(), resultados: [] };

export async function ponerAlDia(encargos: Encargo[]): Promise<void> {
  if (puesta.corriendo) return;
  Object.assign(puesta, parado(), { corriendo: true, total: encargos.length, resultados: [] });
  try {
    for (const e of encargos) {
      puesta.actual = filaDe(e.id)?.title ?? '';
      puesta.resultados.push(await ponerAlDiaUno(e));
      puesta.hechos++;
      await pausa(0);
    }
  } finally {
    Object.assign(puesta, { corriendo: false, actual: '', terminado: new Date().toISOString() });
  }
}

/** «No es otra edición»: no se vuelve a sugerir mientras el fichero sea el mismo. */
export async function descartarSugerencia(itemId: number): Promise<void> {
  const f = videoDe(itemId);
  if (!f) return;
  db.prepare('INSERT INTO gestor_descartes (item_id, tamano) VALUES (?, ?) ON CONFLICT(item_id) DO UPDATE SET tamano = excluded.tamano').run(itemId, f.size ?? 0);
  await revisarTitulo(itemId);
}

export function listar(o: { motivo?: string; q?: string; offset?: number; limite?: number }) {
  const n = (x: string) => (db.prepare(`SELECT COUNT(*) n FROM gestor_estado WHERE motivos LIKE ?`).get(`%,${x},%`) as { n: number }).n;
  const donde = ['1'];
  const params: (string | number)[] = [];
  if (o.motivo === 'error') donde.push('g.error IS NOT NULL');
  else if (o.motivo) { donde.push('g.motivos LIKE ?'); params.push(`%,${o.motivo},%`); }
  if (o.q) { donde.push('i.search_title LIKE ?'); params.push(`%${o.q}%`); }
  const base = `FROM gestor_estado g JOIN items i ON i.id = g.item_id JOIN libraries l ON l.id = i.library_id WHERE ${donde.join(' AND ')}`;
  const filas = db.prepare(`SELECT i.id, i.title AS titulo, i.year AS anio, i.kind, i.edicion, i.arte_actualizado, l.name AS biblioteca, g.motivos, g.actual, g.nuevo, g.nfo, g.sugerencia, g.error
    ${base} ORDER BY COALESCE(i.sort_title, i.title) COLLATE NOCASE, i.id LIMIT ? OFFSET ?`).all(...params, o.limite ?? 100, o.offset ?? 0) as Record<string, any>[];
  return {
    total: (db.prepare(`SELECT COUNT(*) n ${base}`).get(...params) as { n: number }).n,
    ids: (db.prepare(`SELECT i.id ${base} AND g.motivos <> ',sugerencia,' AND g.motivos <> ',,' `).all(...params) as { id: number }[]).map((x) => x.id),
    cuenta: {
      todos: (db.prepare('SELECT COUNT(*) n FROM gestor_estado').get() as { n: number }).n,
      ...Object.fromEntries(['resolucion', 'audio', 'nombre', 'sugerencia', 'nfo', 'sinnfo'].map((m) => [m, n(m)])),
      error: (db.prepare('SELECT COUNT(*) n FROM gestor_estado WHERE error IS NOT NULL').get() as { n: number }).n,
    } as Record<string, number>,
    items: filas.map((f) => ({ ...f, motivos: String(f.motivos).split(',').filter(Boolean), nfo: JSON.parse(f.nfo ?? '[]'), sugerencia: f.sugerencia ? JSON.parse(f.sugerencia) : null })),
  };
}
