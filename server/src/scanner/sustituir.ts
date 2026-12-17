/*
 * Sustituir la version que hay en la biblioteca por la que se ha preparado en una carpeta de entrada (la misma pelicula, con mejor video o audio).
 *
 * El titulo de la biblioteca CONSERVA su ficha, su arte, el progreso, los favoritos y el historial: solo cambia el video. Nada se borra:
 *   1. se comparan las dos versiones pista por pista (`planSustitucion`) y se avisa de lo que se perderia;
 *   2. el video nuevo se copia a la carpeta de la pelicula con nombre temporal y se comprueba (tamano, y SHA-256 si se pide);
 *   3. solo entonces el video viejo, con sus subtitulos y una copia de su .nfo, se aparta a `<biblioteca>/_sustituidos/<fecha>/<carpeta>/`;
 *   4. el nuevo ocupa su sitio, la base pasa a apuntarlo y el original se quita de la entrada.
 * Si algo falla antes de terminar el paso 4, lo movido vuelve y la copia parcial (nuestra) se limpia.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { basename, dirname, extname, join } from 'node:path';
import { db } from '../db.ts';
import { hayAlguienViendo } from '../media/ocupado.ts';
import { asegurarMedidos } from './organizar.ts';
import { renombrarConReintentos, type ProgresoEnvio } from './enviar.ts';
import { escaneoEnCurso } from './scan.ts';
import { ponerAlDiaUno } from './gestor.ts';

export class SustituirError extends Error {}

type Pista = { codec: string | null; idioma: string | null; canales?: number | null };
export type Version = { id: number; titulo: string; ruta: string; bytes: number; ancho: number | null; alto: number | null; codec: string | null; hdr: string | null; minutos: number | null; audios: Pista[]; subs: Pista[] };
export type PlanSustitucion = { vieja: Version; nueva: Version; avisos: string[]; apartado: string; libre: number | null };

const VIDEO = /\.(mkv|mp4|avi|m4v|mov|wmv|mpg|mpeg|ts|webm)$/i;

/** El mismo titulo en una biblioteca de verdad: por id de TMDb (el suyo o el elegido en el Asistente, que aun no se ha guardado), nunca por el nombre. */
export function versionEnBiblioteca(itemId: number, tmdb: string | null = null): { id: number; title: string } | null {
  return (db.prepare(`SELECT b.id, b.title FROM items n JOIN items b ON b.tmdb_id = COALESCE(?, n.tmdb_id) AND b.kind = n.kind AND b.id <> n.id
    JOIN libraries ln ON ln.id = n.library_id JOIN libraries lb ON lb.id = b.library_id
    WHERE n.id = ? AND n.kind = 'movie' AND COALESCE(b.tmdb_id, '') <> '' AND ln.entrada = 1 AND lb.entrada = 0 ORDER BY b.id LIMIT 1`).get(tmdb, itemId) as { id: number; title: string } | undefined) ?? null;
}

function versionDe(itemId: number): Version & { fileId: number; folder: string; raiz: string } {
  const f = db.prepare(`SELECT i.id, i.title AS titulo, i.folder, l.path AS raiz, f.id AS fileId, f.path AS ruta, f.width AS ancho, f.height AS alto, f.video_codec AS codec, f.hdr, f.duration
    FROM items i JOIN libraries l ON l.id = i.library_id JOIN media_files f ON f.item_id = i.id WHERE i.id = ?`).all(itemId) as any[];
  if (f.length === 0) throw new SustituirError('El título no tiene vídeo registrado');
  if (f.length > 1) throw new SustituirError(`«${f[0].titulo}» tiene varios vídeos: se sustituye a mano`);
  const v = f[0];
  if (!existsSync(v.ruta)) throw new SustituirError(`No se encuentra ${v.ruta}`);
  return {
    id: v.id, titulo: v.titulo, ruta: v.ruta, folder: v.folder, raiz: v.raiz, fileId: v.fileId, bytes: statSync(v.ruta).size,
    ancho: v.ancho, alto: v.alto, codec: v.codec, hdr: v.hdr, minutos: v.duration ? Math.round(v.duration / 60) : null,
    audios: db.prepare('SELECT codec, language AS idioma, channels AS canales FROM audio_tracks WHERE file_id = ? ORDER BY idx').all(v.fileId) as Pista[],
    subs: db.prepare('SELECT codec, language AS idioma FROM sub_tracks WHERE file_id = ? ORDER BY idx').all(v.fileId) as Pista[],
  };
}

const NOMBRES: Record<string, string> = { spa: 'castellano', eng: 'inglés', cat: 'catalán', fre: 'francés', ger: 'alemán', ita: 'italiano', jpn: 'japonés', por: 'portugués' };
const nombreIdioma = (l: string) => NOMBRES[l] ?? (l || 'sin idioma');

function avisosDe(vieja: Version, nueva: Version): string[] {
  const avisos: string[] = [];
  const idiomas = (ps: Pista[]) => new Set(ps.map((p) => p.idioma ?? ''));
  const faltan = (a: Pista[], b: Pista[]) => [...idiomas(a)].filter((l) => l && !idiomas(b).has(l));
  const aud = faltan(vieja.audios, nueva.audios);
  if (aud.length) avisos.push(`Pierdes el audio en ${aud.map(nombreIdioma).join(', ')}`);
  const sub = faltan(vieja.subs, nueva.subs);
  if (sub.length) avisos.push(`Pierdes los subtítulos en ${sub.map(nombreIdioma).join(', ')}`);
  for (const l of idiomas(vieja.audios)) {
    const max = (ps: Pista[]) => Math.max(0, ...ps.filter((p) => (p.idioma ?? '') === l).map((p) => p.canales ?? 0));
    if (idiomas(nueva.audios).has(l) && max(nueva.audios) < max(vieja.audios)) avisos.push(`El audio en ${nombreIdioma(l)} pasa de ${max(vieja.audios)} a ${max(nueva.audios)} canales`);
  }
  if (vieja.ancho && nueva.ancho && nueva.ancho < vieja.ancho * 0.9) avisos.push(`Baja la resolución: de ${vieja.ancho}×${vieja.alto} a ${nueva.ancho}×${nueva.alto}`);
  if (vieja.hdr && !nueva.hdr) avisos.push(`Pierdes el HDR (${vieja.hdr})`);
  if (vieja.minutos && nueva.minutos && Math.abs(vieja.minutos - nueva.minutos) >= 3) avisos.push(`No duran lo mismo: ${vieja.minutos} y ${nueva.minutos} min (puede ser otro montaje)`);
  return avisos;
}

export async function planSustitucion(itemId: number, tmdb: string | null = null): Promise<PlanSustitucion> {
  const destino = versionEnBiblioteca(itemId, tmdb);
  if (!destino) throw new SustituirError('Esta película no está en la biblioteca: envíala sin más');
  await asegurarMedidos(itemId);
  await asegurarMedidos(destino.id);
  const { folder, raiz, ...vieja } = versionDe(destino.id);
  const { folder: _f, raiz: _r, ...nueva } = versionDe(itemId);
  if (!nueva.ancho || !nueva.minutos) throw new SustituirError('El vídeo nuevo no se puede medir: comprueba que está completo');
  if (VIDEO.test(folder) || dirname(vieja.ruta) !== folder) throw new SustituirError('La película de la biblioteca no tiene su propia carpeta: organízala primero');
  let libre: number | null = null;
  try { const s = statfsSync(raiz); libre = Number(s.bavail) * Number(s.bsize); } catch { /* sin dato */ }
  if (libre !== null && libre < nueva.bytes + 1024 ** 3) throw new SustituirError(`No hay espacio en el destino: hacen falta ${(nueva.bytes / 1e9).toFixed(1)} GB y hay ${(libre / 1e9).toFixed(1)} GB libres`);
  return { vieja, nueva, avisos: avisosDe(vieja, nueva), apartado: join(raiz, '_sustituidos', new Date().toISOString().slice(0, 10), basename(folder)), libre };
}

async function copiar(origen: string, destino: string, completa: boolean, alBytes: (n: number) => void): Promise<void> {
  const h = completa ? createHash('sha256') : null;
  const rs = createReadStream(origen, { highWaterMark: 4 * 1024 * 1024 });
  rs.on('data', (c) => { h?.update(c); alBytes(c.length); });
  await pipeline(rs, createWriteStream(destino, { flags: 'wx' }));
  if (statSync(destino).size !== statSync(origen).size) throw new SustituirError(`La copia de ${basename(origen)} no tiene el mismo tamaño que el original`);
  if (!h) return;
  const g = createHash('sha256');
  for await (const c of createReadStream(destino, { highWaterMark: 4 * 1024 * 1024 })) g.update(c as Buffer);
  if (g.digest('hex') !== h.digest('hex')) throw new SustituirError(`La copia de ${basename(origen)} no coincide con el original (SHA-256)`);
}

/** Los ficheros con el nombre del video (subtitulos, .nfo, imagenes «-poster»...). */
const deAlLado = (dir: string, base: string) => readdirSync(dir).filter((n) => !VIDEO.test(n) && n.toLowerCase().startsWith(base.toLowerCase()) && /^[.-]/.test(n.slice(base.length)));
const SUBTITULO = /\.(srt|ass|ssa|sub|idx|vtt)$/i;

export async function sustituir(itemId: number, opciones: { completa?: boolean; tmdb?: string | null } = {}, alProgresar: (p: ProgresoEnvio) => void = () => {}): Promise<{ itemId: number; apartado: string; aviso: string | null }> {
  if (hayAlguienViendo()) throw new SustituirError('Alguien está viendo algo: copiar una película entera le quitaría disco. Espera a que termine');
  if (escaneoEnCurso()) throw new SustituirError('Hay un escaneo de la biblioteca en curso: espera a que termine');
  const plan = await planSustitucion(itemId, opciones.tmdb ?? null);
  const vieja = versionDe(plan.vieja.id);
  const nueva = versionDe(itemId);
  const dir = vieja.folder;
  const dirNuevo = dirname(nueva.ruta);
  const baseVieja = basename(vieja.ruta, extname(vieja.ruta));
  const baseNueva = basename(nueva.ruta, extname(nueva.ruta));
  const subs = deAlLado(dirNuevo, baseNueva).filter((n) => SUBTITULO.test(n));
  // Nombre definitivo provisional: el de la version vieja; «poner al dia» le pone luego la resolucion y el audio nuevos.
  const traer = [{ desde: nueva.ruta, hacia: join(dir, baseVieja + extname(nueva.ruta)) }, ...subs.map((n) => ({ desde: join(dirNuevo, n), hacia: join(dir, baseVieja + n.slice(baseNueva.length)) }))]
    .map((x) => ({ ...x, temporal: `${x.hacia}.sustituyendo` }));
  const progreso = { fase: 'copiando' as ProgresoEnvio['fase'], bytesHechos: 0, bytesTotal: traer.reduce((s, x) => s + statSync(x.desde).size, 0), archivo: basename(nueva.ruta) };
  const avisar = (fase: ProgresoEnvio['fase']) => { progreso.fase = fase; alProgresar({ ...progreso }); };

  let apartado = plan.apartado;
  if (existsSync(apartado)) apartado += `.${Date.now()}`;
  const deshacer: (() => void)[] = [];
  const creados: string[] = [];
  try {
    let ultimo = 0;
    for (const x of traer) {
      if (existsSync(x.temporal)) throw new SustituirError(`Quedó una copia a medias: ${x.temporal}. Revísala antes de reintentar`);
      creados.push(x.temporal);
      await copiar(x.desde, x.temporal, opciones.completa === true, (n) => {
        progreso.bytesHechos += n;
        if (Date.now() - ultimo > 500) { ultimo = Date.now(); avisar('copiando'); }
      });
    }
    if (escaneoEnCurso()) for (let i = 0; i < 600 && escaneoEnCurso(); i++) await new Promise((r) => setTimeout(r, 1000));
    avisar('actualizando');
    // Fuera lo viejo: video, subtitulos y .nfo. Las imagenes son de la pelicula, no del fichero: se quedan.
    mkdirSync(apartado, { recursive: true });
    // Que Plex, si mira la misma carpeta, no saque la version apartada como un duplicado.
    const ignorar = join(vieja.raiz, '_sustituidos', '.plexignore');
    if (!existsSync(ignorar)) writeFileSync(ignorar, '*\n');
    // Del .nfo va una copia: el de la carpeta se queda para fusionarlo, o se perderia lo que MediaWatch no gestiona (etiquetas, otros ids).
    const nfoViejo = join(dir, `${baseVieja}.nfo`);
    if (existsSync(nfoViejo)) copyFileSync(nfoViejo, join(apartado, `${baseVieja}.nfo`));
    for (const n of [basename(vieja.ruta), ...deAlLado(dir, baseVieja).filter((f) => !f.endsWith('.sustituyendo') && SUBTITULO.test(f))]) {
      const de = join(dir, n);
      const a = join(apartado, n);
      await renombrarConReintentos(de, a);
      deshacer.push(() => renameSync(a, de));
    }
    for (const x of traer) {
      await renombrarConReintentos(x.temporal, x.hacia);
      deshacer.push(() => renameSync(x.hacia, x.temporal));
    }
    db.exec('BEGIN');
    try {
      // El video nuevo lleva su propia fila (y su id): las miniaturas de la barra de la version vieja no le valen.
      db.prepare('DELETE FROM media_files WHERE id = ?').run(vieja.fileId);
      db.prepare('UPDATE media_files SET item_id = ?, path = ? WHERE id = ?').run(vieja.id, traer[0].hacia, nueva.fileId);
      for (const x of traer.slice(1)) db.prepare('UPDATE sub_tracks SET external = ? WHERE file_id = ? AND external = ?').run(x.hacia, nueva.fileId, x.desde);
      const ed = db.prepare('SELECT edicion FROM items WHERE id = ?').get(itemId) as { edicion: string | null };
      if (ed.edicion) db.prepare('UPDATE items SET edicion = ? WHERE id = ?').run(ed.edicion, vieja.id);
      if (vieja.minutos !== nueva.minutos) {
        // Los creditos y los capitulos estan en segundos del montaje viejo.
        for (const tabla of ['pelicula_creditos', 'item_chapters']) {
          if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(tabla)) db.prepare(`DELETE FROM ${tabla} WHERE item_id = ?`).run(vieja.id);
        }
      }
      db.prepare('DELETE FROM items WHERE id = ?').run(itemId);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  } catch (e) {
    for (const d of deshacer.reverse()) { try { d(); } catch (x) { console.error('[sustituir] no se pudo deshacer un paso:', (x as Error).message); } }
    for (const c of creados) rmSync(c, { force: true });
    throw e;
  }

  avisar('terminando');
  const avisos: string[] = [];
  const r = await ponerAlDiaUno({ id: vieja.id });
  if (!r.ok) avisos.push(`Sustituida, pero el nombre o el .nfo no se han puesto al día: ${r.error}`);
  // La copia esta comprobada y en su sitio: fuera el original de la entrada (solo lo que se ha llevado).
  try { for (const x of traer) rmSync(x.desde); } catch (e) { avisos.push(`El original sigue en la carpeta de entrada: ${(e as Error).message}`); }
  return { itemId: vieja.id, apartado, aviso: avisos.join(' · ') || null };
}

export const sustitucion = { corriendo: false, titulo: '', fase: '' as string, bytesHechos: 0, bytesTotal: 0, resultado: null as null | { ok: boolean; texto: string; itemId: number | null }, terminado: null as string | null };

export async function sustituirDeFondo(itemId: number, opciones: { completa?: boolean; tmdb?: string | null }): Promise<void> {
  if (sustitucion.corriendo) return;
  const titulo = (db.prepare('SELECT title FROM items WHERE id = ?').get(itemId) as { title: string } | undefined)?.title ?? '';
  Object.assign(sustitucion, { corriendo: true, titulo, fase: 'preparando', bytesHechos: 0, bytesTotal: 0, resultado: null, terminado: null });
  try {
    const r = await sustituir(itemId, opciones, (p) => Object.assign(sustitucion, { fase: p.fase, bytesHechos: p.bytesHechos, bytesTotal: p.bytesTotal }));
    sustitucion.resultado = { ok: true, itemId: r.itemId, texto: `Sustituida. La versión anterior está en ${r.apartado}${r.aviso ? `. ${r.aviso}` : ''}` };
  } catch (e) {
    sustitucion.resultado = { ok: false, itemId: null, texto: (e as Error).message };
  } finally {
    Object.assign(sustitucion, { corriendo: false, terminado: new Date().toISOString() });
  }
}
