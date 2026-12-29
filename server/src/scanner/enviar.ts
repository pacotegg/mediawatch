/*
 * «Enviar a la biblioteca»: llevar un titulo preparado en una carpeta de entrada (C:\Videos) a la biblioteca que se elija (E:\Peliculas).
 *
 * Entre discos no hay `rename`: es COPIA, y se comprueba antes de dar nada por hecho:
 *   1. se copia a `_enviando-<carpeta>` al lado de la biblioteca (E:\), no dentro: Plex vigila E:\Peliculas, abria el video a medias para analizarlo
 *      y Windows no dejaba darle su nombre (30/12/2026: Fatherland). Si al lado no se puede (otro disco, sin permiso), dentro;
 *   2. comprobacion. Por defecto RAPIDA: cada fichero copiado pesa exactamente lo mismo que el original (lo que hace Windows al mover; un error de
 *      escritura lo da el propio sistema). Con `verificacion: 'completa'` ademas se calcula el SHA-256 del origen mientras se lee y se vuelve a leer
 *      TODA la copia para compararlo (lenta: un video grande tarda minutos);
 *   3. solo si todo coincide, la carpeta temporal pasa a su nombre definitivo y la base de datos se actualiza (el titulo conserva su id, sus
 *      miniaturas y su progreso, y pasa a la otra biblioteca);
 *   4. el original se QUITA de la entrada (es un traslado: si se envia es porque no se quiere alli); con `quitarOriginal: false` se aparta a
 *      `<entrada>/_enviados/<fecha>/` como copia de seguridad. Nunca se quita sin haber comprobado la copia.
 * Si algo falla antes del paso 3 se limpia la copia parcial (es nuestra) y el original queda donde estaba. En el mismo disco basta con renombrar.
 * Solo se envia a una de las bibliotecas configuradas y del mismo tipo; nunca pisa una carpeta que ya exista.
 */
import { createHash, type Hash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, statfsSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { basename, dirname, join, parse, relative, resolve, sep } from 'node:path';
import { config } from '../config.ts';
import { db } from '../db.ts';
import { hayAlguienViendo } from '../media/ocupado.ts';
import { marcarCambioBiblioteca } from '../media/version-biblioteca.ts';
import { escaneoEnCurso } from './scan.ts';
import { actualizarBase } from './organizar.ts';

export type FaseEnvio = 'preparando' | 'copiando' | 'verificando' | 'actualizando' | 'terminando';
export type ProgresoEnvio = { fase: FaseEnvio; bytesHechos: number; bytesTotal: number; archivo: string; despacio?: boolean };
export type PlanEnvio = { itemId: number; origen: string; destino: string; bytes: number; libre: number | null; mismoDisco: boolean };
export class EnvioError extends Error {}

const VIDEO = /\.(mkv|mp4|avi|m4v|mov|wmv|mpg|mpeg|ts|webm)$/i;
const MARGEN_LIBRE = 1024 ** 3; // se deja 1 GB libre en el destino
/** Bytes por segundo mientras alguien ve algo: el disco de la biblioteca es mecánico y una película 4K necesita como mucho unos 15 MB/s. */
const RITMO_VIENDO = 60 * 1024 * 1024;
const mismoSitio = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase();

type ItemEnvio = { id: number; kind: 'movie' | 'show'; folder: string; library_id: number; raiz: string };

function itemDe(itemId: number): ItemEnvio {
  const it = db.prepare('SELECT i.id, i.kind, i.folder, i.library_id, l.path AS raiz FROM items i JOIN libraries l ON l.id = i.library_id WHERE i.id = ?').get(itemId) as ItemEnvio | undefined;
  if (!it) throw new EnvioError('El título ya no existe');
  return it;
}

function ficheros(dir: string, rel = ''): { rel: string; size: number }[] {
  const out: { rel: string; size: number }[] = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const r = join(rel, e.name);
    if (e.isDirectory()) out.push(...ficheros(dir, r));
    else if (e.isFile()) out.push({ rel: r, size: statSync(join(dir, r)).size });
  }
  return out;
}

export function resolverDestino(it: ItemEnvio, destinoSugerido?: string): string {
  if (destinoSugerido) {
    const bib = config.libraries.find((l) => mismoSitio(l.path, destinoSugerido));
    if (bib && bib.kind === it.kind) return bib.path;
  }
  const bibTipo = config.libraries.find((l) => l.kind === it.kind && !['Monólogos'].includes(l.name))
    ?? config.libraries.find((l) => l.kind === it.kind);
  if (!bibTipo) throw new EnvioError(`No hay ninguna biblioteca configurada para tipo ${it.kind === 'movie' ? 'películas' : 'series'}`);
  return bibTipo.path;
}

export function planEnvio(itemId: number, destinoRaiz?: string): PlanEnvio {
  const it = itemDe(itemId);
  if (VIDEO.test(it.folder) || !existsSync(it.folder) || !statSync(it.folder).isDirectory()) {
    throw new EnvioError('Este título no tiene carpeta propia (es un vídeo suelto): organízalo primero');
  }
  const target = destinoRaiz ? destinoRaiz : resolverDestino(it);
  const biblioteca = config.libraries.find((l) => mismoSitio(l.path, target));
  if (!biblioteca) throw new EnvioError('Ese destino no es una de las bibliotecas configuradas (Ajustes → Biblioteca → Añadir carpeta)');
  if (biblioteca.kind !== it.kind) throw new EnvioError(`La biblioteca «${biblioteca.name}» es de otro tipo (${biblioteca.kind === 'movie' ? 'películas' : 'series'})`);
  if (mismoSitio(biblioteca.path, it.raiz)) throw new EnvioError('El título ya está en esa biblioteca');
  if (!existsSync(biblioteca.path)) throw new EnvioError('La carpeta de destino no existe (¿el disco está desconectado?)');
  const destino = join(biblioteca.path, basename(it.folder));
  const enBd = db.prepare('SELECT id, title FROM items WHERE folder = ? AND id != ?').get(destino, itemId) as { id: number; title: string } | undefined;
  if (enBd) throw new EnvioError(`Ya existe en la biblioteca de destino: «${enBd.title}»`);
  if (existsSync(destino)) throw new EnvioError(`Ya existe ${destino}: no se mezcla ni se pisa nada`);
  const bytes = ficheros(it.folder).reduce((s, f) => s + f.size, 0);
  const mismoDisco = parse(resolve(it.folder)).root.toLowerCase() === parse(resolve(destino)).root.toLowerCase();
  let libre: number | null = null;
  try { const s = statfsSync(biblioteca.path); libre = Number(s.bavail) * Number(s.bsize); } catch { /* sin dato: se intenta igualmente */ }
  if (!mismoDisco && libre != null && libre < bytes + MARGEN_LIBRE) throw new EnvioError(`No hay espacio en el destino: hacen falta ${(bytes / 1e9).toFixed(1)} GB y hay ${(libre / 1e9).toFixed(1)} GB libres`);
  return { itemId, origen: it.folder, destino, bytes, libre, mismoDisco };
}

/**
 * Renombra reintentando unos segundos ante «fichero en uso». En Windows renombrar una CARPETA falla con EPERM/EBUSY/EACCES mientras algo
 * tenga abierto un fichero de dentro: el antivirus justo despues de escribir un MKV grande, Plex, o un handle nuestro recien cerrado. Es
 * pasajero (11/12/2026: Dune, copia verificada y EPERM al darle su nombre; la limpieza se llevo la copia). Cualquier otro error se lanza ya.
 */
export async function renombrarConReintentos(
  desde: string, hasta: string,
  { renombrar = renameSync, intentos = 20, esperaMs = 1500 }: { renombrar?: (a: string, b: string) => void; intentos?: number; esperaMs?: number } = {},
): Promise<void> {
  for (let i = 1; ; i++) {
    try { renombrar(desde, hasta); return; } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? '';
      if (i >= intentos || !['EPERM', 'EBUSY', 'EACCES'].includes(code)) throw e;
      await new Promise((r) => setTimeout(r, esperaMs));
    }
  }
}

type AlBytes = (n: number, despacio: boolean) => void;

/** Lee un fichero a trozos: a toda velocidad, o frenando a `ritmo` bytes/s mientras alguien está viendo algo (se mira cada segundo). */
async function* leer(ruta: string, ritmo: number, alBytes: AlBytes): AsyncGenerator<Buffer> {
  let despacio = hayAlguienViendo();
  let mirado = Date.now();
  let antes = Date.now();
  for await (const c of createReadStream(ruta, { highWaterMark: 1024 * 1024 }) as AsyncIterable<Buffer>) {
    yield c;
    if (Date.now() - mirado > 1000) { despacio = hayAlguienViendo(); mirado = Date.now(); }
    alBytes(c.length, despacio);
    const sobra = despacio ? (c.length / ritmo) * 1000 - (Date.now() - antes) : 0;
    if (sobra > 0) await new Promise((r) => setTimeout(r, sobra));
    antes = Date.now();
  }
}

async function copiar(origen: string, destino: string, ritmo: number, alBytes: AlBytes, h?: Hash): Promise<void> {
  await pipeline(async function* () {
    for await (const c of leer(origen, ritmo, alBytes)) { h?.update(c); yield c; }
  }, createWriteStream(destino));
}

async function hashDe(ruta: string, ritmo: number, alBytes: AlBytes): Promise<string> {
  const h = createHash('sha256');
  for await (const c of leer(ruta, ritmo, alBytes)) h.update(c);
  return h.digest('hex');
}

/** Carpeta de la copia temporal: al lado de la biblioteca si es el mismo disco y se puede escribir; si no, dentro. */
function crearTemporal(destino: string): string {
  const biblioteca = dirname(destino);
  const nombre = `_enviando-${basename(destino)}`;
  const candidatas = [biblioteca];
  try { if (statSync(dirname(biblioteca)).dev === statSync(biblioteca).dev) candidatas.unshift(dirname(biblioteca)); } catch { /* sin acceso: dentro */ }
  for (const c of candidatas) if (existsSync(join(c, nombre))) throw new EnvioError(`Quedó una copia a medias en ${join(c, nombre)}: revísala antes de reintentar`);
  for (const c of candidatas) {
    try { mkdirSync(join(c, nombre)); return join(c, nombre); } catch (e) { if (c === biblioteca) throw e; }
  }
  throw new EnvioError('No se puede escribir en la biblioteca');
}

/** Quita la copia parcial (es nuestra). Si algo la tiene abierta no tapa el error de verdad: añade dónde se ha quedado. */
function limpiar(temporal: string, e: unknown): Error {
  const err = e as NodeJS.ErrnoException;
  let texto = ['EPERM', 'EBUSY', 'EACCES'].includes(err.code ?? '') ? 'Otro programa (Plex, el antivirus…) tiene abierto el vídeo y no deja colocarlo' : err.message;
  try { rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { texto += `. Ha quedado una copia a medias en ${temporal}`; }
  return new EnvioError(texto);
}

/** Moverlo dejaría a quien lo está viendo sin el fichero. */
function seEstaViendo(itemId: number): boolean {
  const hace5 = new Date(Date.now() - 5 * 60_000).toISOString();
  return db.prepare('SELECT 1 FROM playbacks WHERE item_id = ? AND updated_at > ? LIMIT 1').get(itemId, hace5) !== undefined;
}

function idBiblioteca(destinoRaiz: string): number {
  const b = config.libraries.find((l) => mismoSitio(l.path, destinoRaiz))!;
  return (db.prepare('INSERT INTO libraries (name, path, kind) VALUES (?,?,?) ON CONFLICT(path) DO UPDATE SET name = excluded.name, kind = excluded.kind RETURNING id').get(b.name, b.path, b.kind) as { id: number }).id;
}

export async function enviarTitulo(
  itemId: number, destinoRaiz: string, opciones: { quitarOriginal: boolean; forzarCopia?: boolean; verificacion?: 'rapida' | 'completa'; ritmo?: number },
  alProgresar: (p: ProgresoEnvio) => void = () => {},
): Promise<{ copiado: boolean; destino: string }> {
  if (seEstaViendo(itemId)) throw new EnvioError('Alguien está viendo este título: espera a que termine para moverlo');
  if (escaneoEnCurso()) throw new EnvioError('Hay un escaneo de la biblioteca en curso: espera a que termine');
  const it = itemDe(itemId);
  const plan = planEnvio(itemId, destinoRaiz);
  const libId = idBiblioteca(destinoRaiz);
  const remap = (r: string | null) => (r != null && (r === it.folder || r.startsWith(it.folder + sep)) ? plan.destino + r.slice(it.folder.length) : r);
  const origenes = ficheros(it.folder).map((f) => join(it.folder, f.rel));
  const progreso = { fase: 'preparando' as FaseEnvio, bytesHechos: 0, bytesTotal: plan.bytes, archivo: '', despacio: false };
  const ritmo = opciones.ritmo ?? RITMO_VIENDO;
  const avisar = (fase: FaseEnvio, archivo = '') => { progreso.fase = fase; progreso.archivo = archivo; alProgresar({ ...progreso }); };

  if (plan.mismoDisco && !opciones.forzarCopia) {
    avisar('actualizando');
    await renombrarConReintentos(it.folder, plan.destino);
    try { actualizarBase({ id: it.id, kind: it.kind, title: '', year: null, folder: it.folder }, remap, plan.destino, origenes, libId); }
    catch (e) { renameSync(plan.destino, it.folder); throw e; }
    marcarCambioBiblioteca();
    return { copiado: false, destino: plan.destino };
  }

  const temporal = crearTemporal(plan.destino);
  const lista = ficheros(it.folder);
  const completa = opciones.verificacion === 'completa';
  const hashes = new Map<string, string>();
  const contar = (fase: FaseEnvio, archivo: string): AlBytes => (n, despacio) => { progreso.bytesHechos += n; progreso.despacio = despacio; avisar(fase, archivo); };
  try {
    avisar('copiando');
    for (const f of lista) {
      mkdirSync(dirname(join(temporal, f.rel)), { recursive: true });
      const h = completa ? createHash('sha256') : undefined;
      await copiar(join(it.folder, f.rel), join(temporal, f.rel), ritmo, contar('copiando', f.rel), h);
      if (h) hashes.set(f.rel, h.digest('hex'));
      avisar('copiando', f.rel);
    }
    progreso.bytesHechos = 0;
    avisar('verificando');
    for (const f of lista) {
      const copia = join(temporal, f.rel);
      if (statSync(copia).size !== f.size) throw new EnvioError(`La copia de ${f.rel} no tiene el mismo tamaño que el original`);
      if (completa && (await hashDe(copia, ritmo, contar('verificando', f.rel))) !== hashes.get(f.rel)) throw new EnvioError(`La copia de ${f.rel} no coincide con el original (SHA-256)`);
      avisar('verificando', f.rel);
    }
    avisar('actualizando');
    await renombrarConReintentos(temporal, plan.destino);
  } catch (e) {
    throw limpiar(temporal, e);
  }

  try {
    actualizarBase({ id: it.id, kind: it.kind, title: '', year: null, folder: it.folder }, remap, plan.destino, origenes, libId);
  } catch (e) {
    renameSync(plan.destino, temporal);
    throw limpiar(temporal, e);
  }
  marcarCambioBiblioteca(); // los clientes tiran la portada guardada y lo recien llegado sale sin esperar

  avisar('terminando');
  if (opciones.quitarOriginal) {
    rmSync(it.folder, { recursive: true });
  } else {
    const apartado = join(it.raiz, '_enviados', new Date().toISOString().slice(0, 10), relative(it.raiz, it.folder));
    mkdirSync(dirname(apartado), { recursive: true });
    renameSync(it.folder, existsSync(apartado) ? `${apartado}.${Date.now()}` : apartado);
  }
  return { copiado: true, destino: plan.destino };
}

/* ------------------------------------------------------------------ trabajo en segundo plano (varios titulos) */

export type ResultadoEnvio = { itemId: number; titulo: string; ok: boolean; error?: string; destino?: string; copiado?: boolean };
export const envio = {
  corriendo: false, hechos: 0, total: 0, actual: '', fase: 'preparando' as FaseEnvio, bytesHechos: 0, bytesTotal: 0, archivo: '', despacio: false,
  resultados: [] as ResultadoEnvio[], terminado: null as string | null,
};

export async function enviarLote(ids: number[], destinoRaiz?: string, opciones: { quitarOriginal: boolean; verificacion?: 'rapida' | 'completa' } = { quitarOriginal: true }): Promise<void> {
  if (envio.corriendo) return;
  Object.assign(envio, { corriendo: true, hechos: 0, total: ids.length, actual: '', resultados: [] as ResultadoEnvio[], terminado: null });
  try {
    for (const id of ids) {
      const titulo = (db.prepare('SELECT title FROM items WHERE id = ?').get(id) as { title: string } | undefined)?.title ?? String(id);
      envio.actual = titulo;
      try {
        // Al llegar cada título a la biblioteca, el vigilante la escanea: el siguiente espera a que acabe en vez de fallar.
        for (let i = 0; i < 180 && escaneoEnCurso(); i++) await new Promise((r) => setTimeout(r, 1000));
        const destinoItem = resolverDestino(itemDe(id), destinoRaiz);
        const r = await enviarTitulo(id, destinoItem, opciones, (p) => Object.assign(envio, { fase: p.fase, bytesHechos: p.bytesHechos, bytesTotal: p.bytesTotal, archivo: p.archivo, despacio: p.despacio === true }));
        console.log(`${new Date().toISOString()} [enviar] «${titulo}» → ${r.destino}`);
        envio.resultados.push({ itemId: id, titulo, ok: true, destino: r.destino, copiado: r.copiado });
      } catch (e) {
        console.log(`${new Date().toISOString()} [enviar] «${titulo}» NO se ha enviado: ${(e as Error).message}`);
        envio.resultados.push({ itemId: id, titulo, ok: false, error: (e as Error).message });
      }
      envio.hechos++;
    }
  } finally {
    envio.corriendo = false;
    envio.terminado = new Date().toISOString();
  }
}
