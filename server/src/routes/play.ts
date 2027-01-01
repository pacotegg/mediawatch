import { createHash, randomBytes } from 'node:crypto';
import { avanzar, comenzar, nombreCliente } from '../media/historial.ts';
import { prioridadDeReproduccion } from '../media/prioridad.ts';
import { entradaQsv } from '../media/decodificador.ts';
import { anotarConversion, cabe, MENSAJE_OCUPADO, puntosDe } from '../media/cupo.ts';
import { mirarPlex } from '../media/plex.ts';
import { argsColchon, claveAnterior, COLCHON, corteLimpio, type ModoCorte } from '../media/claves.ts';
import { cabecera, cerrarApple, listaDe, maestra, peldanyos, salidaAudio, trozo, type CapsApple } from '../media/hls-apple.ts';
import { audioEnvolvente, cerrarSesiones, cerrarSesionesDe, calidadDeNombre, escalera, listaDeCalidad, listaMaestra, segmento, troceado, numeroDeSegmentos } from '../media/hls.ts';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { readFile, rename, stat as statAsync, unlink, writeFile } from 'node:fs/promises';
import { parsearRango } from '../media/rango.ts';
import { ocrSupAVtt, srtToVtt } from '../media/pgs-ocr.ts';
import { ventanaPgs } from '../media/pgs-original.ts';
import { join } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config, DATA_DIR } from '../config.ts';
import { db, parseRatingCategoria } from '../db.ts';
import { audioTardio, mediaInfo, retrasoDeAudio, type MediaInfo } from '../media/probe.ts';
import { dialogueDownmix, planPlayback, sessions, startStream, stopSession, videoArgs, type AudioMode, type ClientCaps, type PlaybackPlan } from '../media/transcode.ts';
import { clearOffset, isMeasuring, measure, offsetFor, saveOffset } from '../media/resync.ts';
import { afinarPeliculas, deshacerAfinado, jobAfinado, pararAfinado, resumenAfinado } from '../media/creditos-afinado.ts';
import { capitulosDentro, fotoCapitulo } from '../media/foto-capitulo.ts';
import { cobertura, generarLote, lote, pararLote, readManifest, hojaServible } from '../media/trickplay.ts';
import { marcarActividad } from '../media/ocupado.ts';
import { extraPorId, extrasDe, guardarProgresoExtra, miniatura, extrasTmdb, descargarExtraTmdb, actualizarTipoExtra, actualizarExtra, identificarExtrasDeItem, identificarExtrasBiblioteca } from '../media/extras.ts';
import { coberturaTramos, detectForShow, detectarTodas, job, pararDeteccion, showsWithRanges, skipRangesFor } from '../media/intros.ts';
import { creditosDeEpisodio } from '../media/creditos-episodio.ts';
import { detectarPeliculas, jobPeliculas, pararPeliculas, resumenPeliculas, skipDePelicula } from '../media/creditos-detector.ts';
import { jobIntroDB, pararIntroDB, sincronizarBibliotecaIntroDB } from '../media/sync-introdb.ts';
import { currentUser, deFuera, paseDeVideo, requireUser, sesionDe } from './auth.ts';
import { enCasa } from '../media/en-casa.ts';
import type { ServerResponse } from 'node:http';
import { estadoLimite, MENSAJE_LIMITE } from '../media/limite-diario.ts';
import { mapaSubtitulos } from '../media/mapa-subtitulos.ts';
import { guardadoVale, videoDesde } from '../media/subtitulo-guardado.ts';
import { subtituloParaQuemar, type Quemado } from '../media/subtitulo-quemado.ts';
import { autoEnriquecerPeliculaEnSegundoPlano, fusionarNombresConTiemposLocales, obtenerCapitulosBd, sonCapitulosGenericos } from '../media/chapterdb.ts';

function caps(req: FastifyRequest): ClientCaps {
  const q = req.query as Record<string, string | undefined>;
  return {
    hevc: q.hevc === '1',
    ac3: q.ac3 === '1',
    eac3: q.eac3 === '1',
    maxHeight: Number(q.maxHeight ?? 0) || 0,
    maxHeightHevc: Number(q.maxHeightHevc ?? 0) || 0,
    av1: q.av1 === '1',
    maxHeightAv1: Number(q.maxHeightAv1 ?? 0) || 0,
    maxKbps: Number(q.maxKbps ?? 0) || 0,
    hdr10: q.hdr10 === '1',
    sinHdr: q.sinHdr === '1',
    pantalla: Number(q.pantalla ?? 0) || 0,
    hevc10: q.hevc10 === '1',
  };
}

const capsDeTrozos = (req: FastifyRequest): CapsApple => ({ ...caps(req), nivel6: (req.query as { nivel6?: string }).nivel6 === '1' }) as CapsApple;

/**
 * La pista de audio que pide el cliente (`?audio=`), como entero. `undefined` si no la pide; `null` si manda algo que
 * no es un número entero: antes `Number('abc')` daba NaN y acababa en `-map 0:NaN` de ffmpeg, un proceso lanzado en vano.
 */
function pistaPedida(valor: string | undefined): number | undefined | null {
  if (valor === undefined) return undefined;
  const n = Number(valor);
  return Number.isInteger(n) && n >= 0 && n < 1000 ? n : null;
}

/** Tasa media del fichero en bits por segundo, para el tope de calidad. */
function tasaDe(bytes: number, info: MediaInfo): number {
  return info.duration > 0 ? Math.round((bytes * 8) / info.duration) : 0;
}

/**
 * Los flujos que salen tal cual (el fichero por rangos o una tubería de ffmpeg
 * que no pasa por `sessions`), por aparato: para poder cortarlos desde la
 * pestaña de actividad. Se apuntan al empezar y se olvidan al cerrarse.
 */
export const flujosCrudos = new Map<string, Set<ServerResponse>>();

function rastrear(req: FastifyRequest, reply: { raw: ServerResponse }) {
  const sesion = sesionDe(req);
  if (!sesion) return;
  const conjunto = flujosCrudos.get(sesion) ?? new Set<ServerResponse>();
  conjunto.add(reply.raw);
  flujosCrudos.set(sesion, conjunto);
  const soltar = () => {
    conjunto.delete(reply.raw);
    if (conjunto.size === 0) flujosCrudos.delete(sesion);
  };
  reply.raw.on('close', soltar);
  reply.raw.on('finish', soltar);
}

/** Cortar todo lo que un aparato tenga abierto: tuberías de ffmpeg, HLS y flujos en crudo. */
export function cortarAparato(sesion: string) {
  for (const s of sessions.values()) if (s.sesion === sesion) stopSession(s.id);
  cerrarSesionesDe(sesion);
  cerrarApple(sesion);
  for (const r of flujosCrudos.get(sesion) ?? []) r.destroy();
  flujosCrudos.delete(sesion);
}

/**
 * Un flujo en crudo (el fichero servido por rangos) que el cliente deja de
 * leer no se cierra solo — pausar en la tele no corta la conexión HTTP, solo
 * deja de pedir más rango. Medido el 24/09: una pausa de la noche anterior
 * seguía «en vuelo» más de 10 horas después (fileId 5630), justo antes de un
 * bloqueo real del bucle de eventos de 90 s. Se cierra solo tras
 * `INACTIVO_MIN` minutos sin que el flujo de lectura entregue ni un byte más
 * (el evento 'data' del ReadStream solo se dispara cuando el pipe interno
 * avanza; si el cliente no drena, deja de dispararse por el backpressure de
 * Node — sin inventar nada, comprobado).
 *
 * Probado el 24/09 en la QN93A real: con la peli en pausa 10 min seguidos,
 * AVPlay seguía drenando la conexión (sigue bufferizando en segundo plano
 * aunque esté en pausa) y el corte nunca llegó a dispararse — no se pudo
 * confirmar si reanuda bien tras un corte real. 20 min da margen de sobra a
 * cualquier pausa normal; si algún día se ve `[crudo] cerrado` en
 * `data/server.err` y algo no reanuda bien en la tele, es la primera
 * sospechosa.
 *
 * De paso, ese mismo evento 'data' es la señal honrada de «se está leyendo
 * del disco», así que también marca actividad para `ocupado.ts`. Hacía falta:
 * `marcarActividad()` solo se llamaba al abrir el flujo (una vez en toda la
 * película) y en cada `/api/progress`, que la tele deja de mandar en cuanto
 * pausa porque el reloj no avanza. A los cinco minutos de pausa el servidor
 * daba la casa por tranquila y los lotes de fondo se ponían a leer el mismo
 * plato del que la tele seguía tirando —justo el escenario que `ocupado.ts`
 * existe para evitar, y que su comentario dice que ya pasó una vez en el
 * salón—. Es un `Date.now()` en una variable, sin E/S, así que llamarlo por
 * cada trozo no cuesta nada.
 */
const INACTIVO_MIN = 20;
function cerrarSiInactivo(stream: ReturnType<typeof createReadStream>, res: ServerResponse) {
  let ultimoAvance = Date.now();
  stream.on('data', () => {
    ultimoAvance = Date.now();
    marcarActividad();
  });
  const vigia = setInterval(() => {
    if (Date.now() - ultimoAvance > INACTIVO_MIN * 60_000) {
      console.log(`[crudo] cerrado por ${INACTIVO_MIN} min sin leer`);
      stream.destroy();
      res.destroy();
    }
  }, 60_000).unref();
  res.on('close', () => clearInterval(vigia));
}

/**
 * Deja constancia de las peticiones del fichero crudo que empiezan desde el principio (sin Range o en el byte 0):
 * un reinicio de la película que la tele no pidió (23-24/11/2026) solo se puede explicar sabiendo si el reproductor
 * volvió a pedir el fichero entero. Un salto normal pide otro byte, así que no sale aquí.
 */
function anotarCrudoDesdeElPrincipio(req: FastifyRequest, reply: { raw: ServerResponse }, fileId: number, startByte: number) {
  if (startByte > 0) return;
  const t0 = Date.now();
  console.log(`[crudo] fichero ${fileId} pedido desde el principio · sesion ${sesionDe(req)} · range ${req.headers.range ?? 'ninguno'}`);
  reply.raw.on('close', () => console.log(`[crudo] fichero ${fileId} desde el principio cerrado tras ${Math.round((Date.now() - t0) / 1000)} s · ${reply.raw.writableFinished ? 'completo' : 'cortado'}`));
}

type FilaFichero = { id: number; path: string; item_id: number | null; episode_id: number | null; extra_id?: number; title: string; parent_id: number; mpaa?: string; library_id?: number };

/**
 * Un número negativo es un extra: `-7` es el extra 7. Así los extras pasan por las mismas rutas que las películas
 * (pistas, subtítulos, conversión, HLS) sin meterlos en `media_files`, donde falsearían recuentos y lotes (ver db.ts).
 */
export function fileRow(fileId: number): FilaFichero | undefined {
  if (fileId < 0) {
    return db
      .prepare(`SELECT -x.id AS id, x.path, NULL AS item_id, NULL AS episode_id, x.id AS extra_id, x.titulo AS title,
                  x.item_id AS parent_id, i.mpaa, i.library_id
                FROM extras x JOIN items i ON i.id = x.item_id WHERE x.id = ?`)
      .get(-fileId) as FilaFichero | undefined;
  }
  return db
    .prepare(`SELECT f.id, f.path, f.item_id, f.episode_id,
                COALESCE(i.title, s.title) AS title, COALESCE(f.item_id, e.show_id) AS parent_id,
                COALESCE(i.mpaa, s.mpaa) AS mpaa, COALESCE(i.library_id, s.library_id) AS library_id
              FROM media_files f
              LEFT JOIN items i ON i.id = f.item_id
              LEFT JOIN episodes e ON e.id = f.episode_id
              LEFT JOIN items s ON s.id = e.show_id
              WHERE f.id = ?`)
    .get(fileId) as FilaFichero | undefined;
}

export function permitidoParaUsuario(row: ReturnType<typeof fileRow>, user: any): boolean {
  if (!user?.kid_ratings || !Array.isArray(user.kid_ratings) || user.kid_ratings.length === 0) return true;
  if (!row) return false;
  const cat = parseRatingCategoria(row.mpaa ?? null, row.library_id ?? 0);
  return user.kid_ratings.includes(cat);
}

/**
 * Lo mismo que `permitidoParaUsuario`, pero por título: para lo que cuelga de un título y no de un fichero
 * (extras, tráiler). Sin esto un perfil infantil podía pedir los extras o las miniaturas de una película para
 * adultos por su número, aunque la interfaz no se los enseñe.
 */
export function itemPermitido(itemId: number, user: any): boolean {
  if (!user?.kid_ratings || !Array.isArray(user.kid_ratings) || user.kid_ratings.length === 0) return true;
  const it = db.prepare('SELECT mpaa, library_id FROM items WHERE id = ?').get(itemId) as { mpaa: string | null; library_id: number } | undefined;
  return Boolean(it) && user.kid_ratings.includes(parseRatingCategoria(it!.mpaa ?? null, it!.library_id ?? 0));
}

function decodeText(buf: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

/**
 * Correr todos los tiempos de un WebVTT `segundos` segundos, en cualquiera de
 * los dos sentidos. Positivo los retrasa (aparecen más tarde), negativo los
 * adelanta. Los cues que se salen por delante del cero se tiran, y el que
 * queda a caballo se recorta.
 *
 * Nació solo para restar: cuando el vídeo sale por tubería cortado en el
 * segundo `desde`, ese flujo empieza en cero para el reproductor y unos
 * subtítulos con los tiempos de la película entera irían adelantados
 * exactamente `desde`. Ahora lleva además el desfase que pide el usuario —un
 * `.srt` descargado que va corrido—, que puede ir en los dos sentidos; por eso
 * el parámetro pasó a ser con signo y los dos ajustes se suman antes de
 * llamar.
 */
export function desplazarVtt(text: string, segundos: number): string {
  if (segundos === 0) return text;
  const aSeg = (h: string, m: string, sg: string, ms: string) => Number(h) * 3600 + Number(m) * 60 + Number(sg) + Number(ms) / 1000;
  const aTexto = (t: number) => {
    // En milisegundos enteros desde el principio: redondear solo la fracción dejaba «.1000» (cuatro cifras) con
    // desfases como 0,4996, un tiempo que WebVTT no admite y que hacía desaparecer el subtítulo.
    const total = Math.max(0, Math.round(t * 1000));
    const h = Math.floor(total / 3_600_000), m = Math.floor((total % 3_600_000) / 60_000), sg = Math.floor((total % 60_000) / 1000), ms = total % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sg).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  };
  const bloques = text.replace(/\r\n/g, '\n').split(/\n{2,}/);
  const salida: string[] = [];
  for (const b of bloques) {
    const m = /(?:(\d{2}):)?(\d{2}):(\d{2})\.(\d{3})\s*-->\s*(?:(\d{2}):)?(\d{2}):(\d{2})\.(\d{3})/.exec(b);
    if (!m) { salida.push(b); continue; }
    const ini = aSeg(m[1] ?? '00', m[2], m[3], m[4]) + segundos;
    const fin = aSeg(m[5] ?? '00', m[6], m[7], m[8]) + segundos;
    if (fin <= 0) continue;
    salida.push(b.replace(m[0], `${aTexto(Math.max(0, ini))} --> ${aTexto(fin)}`));
  }
  return salida.join('\n\n');
}

/** Recoger la salida entera de un proceso como texto. */
function recoger(proc: ReturnType<typeof spawn>): Promise<string> {
  return new Promise((resolve) => {
    const trozos: Buffer[] = [];
    proc.stdout?.on('data', (d) => trozos.push(d));
    proc.on('close', () => resolve(Buffer.concat(trozos).toString('utf8')));
    proc.on('error', () => resolve(''));
  });
}

/*
 * Perfiles de dispositivo: que audio decodifica cada cliente de verdad.
 *
 * Samsung 2021 (Tizen 6.0), segun su especificacion oficial: AC3, DD+ (con
 * Atmos por JOC), AAC, HE-AAC, MP3, Opus, WMA, LPCM. Y literalmente: «The DTS
 * Audio codec is not supported on 2021 TVs». TrueHD y FLAC tampoco aparecen.
 *
 * Si el cliente pide una pista que su hardware no lee, el servidor la convierte
 * a DD+ 5.1 y copia el video tal cual: es lo unico que hace falta transcodificar,
 * y DD+ lo pasa la tele al receptor por eARC sin perder canales.
 */
const PERFILES: Record<string, { audio: Set<string> }> = {
  samsung2021: {
    audio: new Set(['aac', 'ac3', 'eac3', 'eac3_ddp_atmos', 'eac3/atmos', 'mp3', 'opus', 'wmav2', 'wmapro', 'pcm_s16le', 'pcm_s24le', 'ac4']),
  },
  lgwebos: {
    audio: new Set(['aac', 'ac3', 'eac3', 'eac3_ddp_atmos', 'eac3/atmos', 'mp3', 'opus', 'pcm_s16le', 'pcm_s24le']),
  },
};

/**
 * Qué audio lee el cliente que pregunta.
 *
 * Hay dos formas de decirlo. Un nombre de perfil —`samsung2021`, `lgwebos`— vale cuando el
 * aparato es siempre el mismo y su ficha técnica está publicada. Un móvil no:
 * dos Android de la misma marca traen decodificadores distintos según el chip,
 * así que la aplicación mira su propio `MediaCodecList` y manda la lista real,
 * `lista:aac,mp3,opus,flac`. Adivinarlo desde aquí sería inventárselo.
 */
export function audioDelCliente(perfil: string | undefined): Set<string> | null {
  if (!perfil) return null;
  if (perfil.startsWith('lista:')) {
    const codecs = perfil.slice(6).split(',').map((c) => c.trim().toLowerCase()).filter(Boolean);
    return codecs.length ? new Set(codecs) : null;
  }
  return PERFILES[perfil]?.audio ?? null;
}

export function audioCompatible(perfil: string | undefined, codec: string | undefined): boolean {
  const p = audioDelCliente(perfil);
  if (!p) return true; // sin perfil no se sabe: no se estorba
  return p.has(String(codec ?? '').toLowerCase());
}

/**
 * A qué convertir una pista que el cliente no sabe leer.
 *
 * No hay una respuesta única y por eso esto existe. A la tele se le manda DD+,
 * que pasa por eARC a la barra con sus 5.1 intactos. A un móvil, DD+ no le sirve
 * de nada —no lo decodifica y encima va a unos auriculares— así que AAC en
 * estéreo, que lo lee cualquier cosa y ocupa la tercera parte.
 *
 * Antes esto estaba fijo en DD+ porque el único cliente era la tele; con el
 * móvil delante, convertir a un códec que tampoco entiende sería cambiar un
 * silencio por otro.
 */
function salidaDeAudio(perfil: string | undefined): { codec: string; maxCanales: number; bitrate: string } {
  const p = audioDelCliente(perfil);
  if (p && !p.has('eac3') && !p.has('ac3')) {
    return { codec: 'aac', maxCanales: 2, bitrate: '192k' };
  }
  return { codec: 'eac3', maxCanales: 6, bitrate: '640k' };
}

const SUBS_CACHE = join(DATA_DIR, 'subtitles');
mkdirSync(SUBS_CACHE, { recursive: true });

const ocrEnProgreso = new Map<string, Promise<string | null>>();

async function extraerYOcrPgs(
  videoPath: string,
  streamIndex: number,
  lang: string | undefined,
  cachePath: string,
): Promise<string | null> {
  const clave = `${videoPath}:${streamIndex}`;
  if (ocrEnProgreso.has(clave)) {
    return ocrEnProgreso.get(clave)!;
  }
  const tarea = (async () => {
    const tmpSup = join(SUBS_CACHE, `tmp_${Date.now()}_${streamIndex}.sup`);
    const tmpSrt = join(SUBS_CACHE, `tmp_${Date.now()}_${streamIndex}.srt`);
    try {
      await new Promise<void>((resolve, reject) => {
        const proc = spawn(
          config.ffmpeg,
          ['-y', '-hide_banner', '-loglevel', 'error', '-i', videoPath, '-map', `0:${streamIndex}`, '-c:s', 'copy', tmpSup],
          // Topes muy por encima de lo medido (extraer + OCR ~10 s): si se cuelga, sin esto el subtítulo quedaba
          // «en curso» para siempre y no volvía a cargar hasta reiniciar el servidor.
          { windowsHide: true, timeout: 5 * 60_000 },
        );
        proc.on('error', reject);
        proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exit ${code}`))));
      });

      if (!existsSync(tmpSup) || statSync(tmpSup).size < 64) {
        const vacio = 'WEBVTT\n\n';
        await writeFile(cachePath, vacio, 'utf8').catch(() => {});
        return vacio;
      }

      const vtt = await ocrSupAVtt(tmpSup, tmpSrt, lang);
      if (vtt) await writeFile(cachePath, vtt, 'utf8').catch(() => {});
      return vtt;
    } catch (err) {
      console.error('[subtitulos-pgs] fallo en OCR:', (err as Error).message);
      return null;
    } finally {
      try { if (existsSync(tmpSup)) unlinkSync(tmpSup); } catch {}
      try { if (existsSync(tmpSrt)) unlinkSync(tmpSrt); } catch {}
      ocrEnProgreso.delete(clave);
    }
  })();

  ocrEnProgreso.set(clave, tarea);
  return tarea;
}

/*
 * Extraer un subtítulo incrustado hace que ffmpeg lea la película ENTERA de E: (no se puede saltar al final de un MKV
 * para sacar una pista): decenas de GB en un 4K. Antes cada petición lanzaba el suyo y lo mataba si el cliente cerraba,
 * así que cambiar de subtítulo un par de veces repetía lecturas enteras sin llegar a guardar nunca el resultado. Ahora
 * una sola extracción por pista, compartida por quien la pida, que sigue aunque el cliente se vaya (así la próxima vez
 * sale de la caché) y con un tope de tiempo por si ffmpeg se cuelga.
 */
const extracciones = new Map<string, Promise<void>>();
let lecturas = 0;
/** Cuantas veces se ha leido un fichero entero para sacar subtitulos (para las pruebas). */
export const lecturasDeSubtitulos = () => lecturas;
/**
 * Y en esa lectura se sacan TODAS las pistas de texto (22/12/2026): la web pide de golpe las del fichero y eran cuatro lecturas enteras a la vez del
 * mismo disco. `cacheDe` dice donde se guarda cada pista. Cada una va a un temporal y se renombra al final: a medias no cuenta.
 */
export async function extraerSubtituloIncrustado(ruta: string, streamIndex: number, textuales: number[], cacheDe: (indice: number) => string, desde = 0): Promise<string> {
  const deOtro = extracciones.get(ruta);
  if (deOtro) {
    await deOtro;
    // Si a la suya le fallo esta pista, se intenta aqui; lo normal es que ya este guardada.
    if (!guardadoVale(cacheDe(streamIndex), desde)) return extraerSubtituloIncrustado(ruta, streamIndex, [], cacheDe, desde);
  } else {
    const pistas = [...new Set([streamIndex, ...textuales])].filter((i) => i === streamIndex || !guardadoVale(cacheDe(i), desde));
    const tarea = (async () => {
      const parte = (i: number) => `${cacheDe(i)}.parte`;
      const correr = (cuales: number[]) => new Promise<boolean>((hecho) => {
        lecturas++;
        const proc = spawn(
          config.ffmpeg,
          ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', ruta, ...cuales.flatMap((i) => ['-map', `0:${i}`, '-f', 'webvtt', parte(i)])],
          { windowsHide: true, timeout: 15 * 60_000, stdio: 'ignore' },
        );
        proc.on('error', (e) => { console.error('[subtitulos] no arrancó ffmpeg:', e.message); hecho(false); });
        proc.on('close', (codigo) => hecho(codigo === 0));
      });
      // Una pista rara no puede dejar sin subtítulos a la que se ha pedido: si juntas fallan, va ella sola.
      let sacadas = (await correr(pistas)) ? pistas : [];
      if (!sacadas.length && pistas.length > 1 && (await correr([streamIndex]))) sacadas = [streamIndex];
      for (const i of sacadas) await rename(parte(i), cacheDe(i)).catch(() => {});
      for (const i of pistas) await unlink(parte(i)).catch(() => {});
    })().finally(() => extracciones.delete(ruta));
    extracciones.set(ruta, tarea);
    await tarea;
  }
  // Si no ha salido, mejor nada que los de la versión anterior.
  if (!guardadoVale(cacheDe(streamIndex), desde)) return '';
  return readFile(cacheDe(streamIndex), 'utf8').catch(() => '');
}

export default async function playRoutes(app: FastifyInstance) {
  app.get('/api/play/:fileId/info', async (req, reply) => {
    const fileId = Number((req.params as { fileId: string }).fileId);
    const row = fileRow(fileId);
    if (!row) return reply.code(404).send({ error: 'Fichero no encontrado' });
    const user = currentUser(req);
    if (!permitidoParaUsuario(row, user)) {
      return reply.code(403).send({ error: 'Contenido no disponible para este perfil' });
    }
    if (user && estadoLimite(user.id)?.agotado) return reply.code(403).send({ error: MENSAJE_LIMITE, limite: true });
    // Asincrono: E: es un disco USB que se duerme y el primer acceso tarda ~7 s;
    // con existsSync/statSync esa espera congelaba el servidor para todos.
    const statFichero = await statAsync(row.path).catch(() => null);
    if (!statFichero) return reply.code(410).send({ error: 'El fichero ya no está en disco; se retirará en el próximo escaneo' });

    const info = await mediaInfo(fileId);
    const audioIndex = info.audio[0]?.streamIndex ?? 0;
    const plan = planPlayback(info, caps(req), audioIndex, tasaDe(statFichero.size, info));
    if (plan.videoAction === 'encode') await mirarPlex();

    const external = db
      .prepare('SELECT id, language, forced, external FROM sub_tracks WHERE file_id = ? AND external IS NOT NULL ORDER BY language')
      .all(fileId) as any[];

    // Pistas guardadas para este usuario y fichero (o serie)
    const guardado = user && row.extra_id
      ? (db.prepare('SELECT audio_track, subtitle_track FROM extras_progreso WHERE user_id = ? AND extra_id = ?')
          .get(user.id, row.extra_id) as { audio_track: string | null; subtitle_track: string | null } | undefined)
      : user && row
      ? (db.prepare('SELECT audio_track, subtitle_track FROM progress WHERE user_id = ? AND item_id = ? AND episode_id IS ?')
          .get(user.id, row.parent_id, row.episode_id) as { audio_track: string | null; subtitle_track: string | null } | undefined)
      : null;
    const deLaSerie = user && row && row.episode_id && (!guardado || !guardado.audio_track)
      ? (db.prepare('SELECT audio_track, subtitle_track FROM progress WHERE user_id = ? AND item_id = ? AND audio_track IS NOT NULL ORDER BY updated_at DESC LIMIT 1')
          .get(user.id, row.parent_id) as { audio_track: string | null; subtitle_track: string | null } | undefined)
      : null;

    const capitulosBd = row?.item_id ? obtenerCapitulosBd(row.item_id) : [];
    const capitulosFinales = capitulosDentro(capitulosBd.length > 0 && (info.chapters.length === 0 || sonCapitulosGenericos(info.chapters))
      ? (info.chapters.length > 0 ? fusionarNombresConTiemposLocales(info.chapters, capitulosBd) : capitulosBd)
      : info.chapters, info.duration);

    if (!row.episode_id && row?.item_id && capitulosBd.length === 0 && (info.chapters.length === 0 || sonCapitulosGenericos(info.chapters))) {
      void autoEnriquecerPeliculaEnSegundoPlano(row.item_id, row.title, info.duration, info.chapters);
    }

    return {
      fileId,
      savedAudio: guardado?.audio_track ?? deLaSerie?.audio_track ?? null,
      savedSubtitle: guardado?.subtitle_track ?? deLaSerie?.subtitle_track ?? null,
      title: row.title,
      duration: info.duration,
      container: info.container,
      chapters: capitulosFinales,
      // Cabecera y creditos del episodio, si se han detectado. Van aqui para que
      // el cliente no tenga que hacer una segunda peticion al empezar a ver.
      // Si el episodio no tiene creditos en la base de datos, se prueban los capitulos del contenedor.
      // En una pelicula no hay huellas que comparar: los creditos salen de los
      // capitulos del propio fichero o del detector del texto que sube.
      // Un extra no tiene nada que saltar.
      skip: row.extra_id ? [] : row.episode_id
        ? (() => {
            const rangos = skipRangesFor(row.episode_id, (req.query as { resumen?: string }).resumen === '1');
            if (!rangos.some((r) => r.kind === 'credits')) {
              const porCapitulos = creditosDeEpisodio(capitulosFinales, info.duration);
              return porCapitulos.length ? rangos.concat(porCapitulos) : rangos;
            }
            return rangos;
          })()
        : skipDePelicula(row.item_id ?? 0, capitulosFinales, info.duration),
      size: statFichero.size,
      bitrate: info.duration > 0 ? Math.round((statFichero.size * 8) / info.duration) : 0,
      video: info.video,
      plan,
      // No cabe ni en 1080p: la app lo dice antes de abrir el vídeo. No es un error porque la ficha también pide esto.
      ...(plan.videoAction === 'encode' && !cabe(puntosDe(info.video, Math.min(plan.targetHeight, 1080)), sesionDe(req)) ? { ocupado: MENSAJE_OCUPADO } : {}),
      enCasa: await enCasa(req),
      // Las calidades para iPhone, iPad y Safari; solo si las pide, que leer el índice toca el disco.
      ...((req.query as { apple?: string }).apple === '1'
        ? { calidades: (await peldanyos(row.path, statFichero.size, info, capsDeTrozos(req))).map((p) => ({ nombre: p.nombre, legible: p.legible, ancho: p.ancho, alto: p.alto, rango: p.rango, tasa: p.media })) }
        : {}),
      audio: info.audio.map((a) => ({
        id: a.streamIndex,
        codec: a.codec,
        language: a.language,
        channels: a.channels,
        title: a.title,
        default: a.default,
        atmos: a.atmos,
        compatible: audioCompatible((req.query as { perfil?: string }).perfil, a.codec),
      })),
      subtitles: (() => {
        const storedOffsets = db.prepare('SELECT track_id, offset_ms FROM sub_offsets WHERE file_id = ?').all(fileId) as { track_id: string; offset_ms: number }[];
        const offsetsMap = new Map(storedOffsets.map((o) => [o.track_id, o.offset_ms]));
        return [
          ...info.subs
            .filter((s) => s.textual || s.codec === 'hdmv_pgs_subtitle')
            .map((s) => {
              const tid = `embedded-${s.streamIndex}`;
              return {
                id: tid,
                language: s.language,
                title: s.title,
                forced: s.forced,
                codec: s.codec,
                source: 'embedded' as const,
                offsetMs: offsetsMap.get(tid) ?? 0,
              };
            }),
          ...external.map((s) => {
            const tid = `external-${s.id}`;
            return {
              id: tid,
              language: s.language,
              title: s.external.split(/[\\/]/).pop(),
              forced: Boolean(s.forced),
              codec: 'srt',
              source: 'external' as const,
              offsetMs: offsetsMap.get(tid) ?? offsetsMap.get(String(s.id)) ?? 0,
            };
          }),
        ];
      })(),
    };
  });

  /*
   * Dónde empezará de verdad un AV1 copiado si se pide desde `t` (14/12/2026): en su fotograma clave anterior (ver
   * media/claves.ts). La tele lo pregunta antes de reabrir para poner ahí su reloj. Con otros códecs, `t` tal cual.
   * Desde la tele 3.68.20 llega `modo` (reanudar, salto o exacto) y vale para cualquier códec: ver `corteLimpio`.
   */
  app.get('/api/play/:fileId/clave', async (req, reply) => {
    const fileId = Number((req.params as { fileId: string }).fileId);
    const row = fileRow(fileId);
    if (!row) return reply.code(404).send({ error: 'Fichero no encontrado' });
    if (!permitidoParaUsuario(row, currentUser(req))) return reply.code(403).send({ error: 'Contenido no disponible para este perfil' });
    const q = req.query as Record<string, string | undefined>;
    const t = Math.max(0, Number(q.t ?? 0)) || 0;
    const info = await mediaInfo(fileId);
    if (q.modo === 'reanudar' || q.modo === 'salto' || q.modo === 'exacto') {
      const corte = await corteLimpio(row.path, info.video?.codec, t, q.modo as ModoCorte, q.desde ? Number(q.desde) : undefined);
      // `colchon`: cuánto se retrasará el flujo si se pide con `cero=1` (el AV1 ya va cortado en su clave y no lo necesita).
      return { t: corte, colchon: corte > COLCHON && info.video?.codec !== 'av1' ? COLCHON : 0 };
    }
    return { t: info.video?.codec === 'av1' ? await claveAnterior(row.path, t) : t };
  });

  app.get('/api/play/:fileId/stream', async (req, reply) => {
    const fileId = Number((req.params as { fileId: string }).fileId);
    const q = req.query as Record<string, string | undefined>;
    const row = fileRow(fileId);
    if (!row) return reply.code(404).send({ error: 'Fichero no encontrado' });
    const user = currentUser(req);
    if (!permitidoParaUsuario(row, user)) {
      return reply.code(403).send({ error: 'Contenido no disponible para este perfil' });
    }
    if (user && estadoLimite(user.id)?.agotado) return reply.code(403).send({ error: MENSAJE_LIMITE, limite: true });
    const statFichero = await statAsync(row.path).catch(() => null);
    if (!statFichero) return reply.code(410).send({ error: 'El fichero ya no está en disco' });

    // Alguien está viendo algo: los trabajos de fondo se apartan del disco.
    marcarActividad();

    const pedida = pistaPedida(q.audio);
    if (pedida === null) return reply.code(400).send({ error: 'La pista de audio no es válida' });
    const info = await mediaInfo(fileId);
    const audioIndex = pedida ?? info.audio.find((a) => a.default)?.streamIndex ?? info.audio[0]?.streamIndex ?? 0;
    const plan = planPlayback(info, caps(req), audioIndex, tasaDe(statFichero.size, info));
    const start = Math.max(0, Number(q.t ?? 0)) || 0;
    const audioDelayMs = Math.max(-10_000, Math.min(10_000, Number(q.audiodelay ?? 0) || 0));

    /*
     * `raw=1` is for players that decode more than a browser does — the
     * television's AVPlay handles MKV, HEVC and AC3 natively, so remuxing for
     * it would burn CPU and lose the original audio for nothing.
     */
    const raw = q.raw === '1';

    // El historial se anota aquí, no en `/api/progress`: un fichero servido en
    // crudo puede reproducirse entero sin que el cliente informe ni una vez.
    if (user) {
      comenzar({
        userId: user.id,
        // En un episodio `item_id` viene vacío: el título es la serie.
        itemId: row.parent_id,
        episodeId: row.episode_id ?? null,
        extraId: row.extra_id ?? null,
        fileId,
        duracion: info.duration ?? null,
        modo: raw ? 'raw' : plan.mode,
        cliente: nombreCliente(req.headers['user-agent'] as string | undefined),
        sesion: sesionDe(req),
      });
    }
    rastrear(req, reply);

    /*
     * Pista que la tele no decodifica (DTS, TrueHD, FLAC): video copiado tal
     * cual y solo el audio convertido a DD+ 5.1, en Matroska por tuberia, que
     * AVPlay reproduce. Es lo minimo que hay que tocar para que suene.
     */
    const perfil = q.perfil;
    const pistaElegida = info.audio.find((a) => a.streamIndex === audioIndex);

    /*
     * Modo de escucha sobre el fichero en crudo.
     *
     * «Normal» es intocable: la pista DD+ JOC llega entera a la barra y suena
     * como Atmos. Los otros dos modos obligan a recodificar el audio —no hay
     * forma de comprimir el rango dinamico sin decodificarlo—, asi que solo
     * entran cuando se piden a mano, y se avisa en el cliente de lo que cuesta.
     */
    const modoAudio: AudioMode = q.audiomode === 'night' || q.audiomode === 'dialogue' ? q.audiomode : 'normal';
    const normalizar = q.normalize === '1';
    const incompatible = Boolean(perfil && pistaElegida && !audioCompatible(perfil, pistaElegida.codec));
    const forzarRemux = q.compat === '1';
    // AVPlay no prepara si el audio llega a 15 s o más del vídeo: se le rellena el principio con silencio.
    const rellenarInicio = raw && !!pistaElegida && audioTardio(await retrasoDeAudio(row.path, statFichero.size, audioIndex), start);
    /*
     * AV1 en la tele (09/12/2026). En crudo el plan no se mira, así que un AV1 llegaba tal cual a cualquier tele, la
     * descodificara o no. Si la tele no dice `av1=1` se recodifica SOLO el vídeo a HEVC de 8 bits (lo que la tele
     * lee siempre) y el audio, si no hay que tocarlo, va copiado: el Atmos sigue intacto. Solo con `perfil`, que lo
     * manda la tele; Android pide crudo únicamente cuando el plan ya dijo que el vídeo le vale.
     */
    const av1Recodificar = raw && !!perfil && info.video?.codec === 'av1' && !caps(req).av1;
    const audioIntacto = !(incompatible || modoAudio !== 'normal' || normalizar || forzarRemux || rellenarInicio);
    // Un AV1 que va copiado se corta EN su fotograma clave: con tiempos negativos AVPlay se cuelga (media/claves.ts).
    const corte = raw && start > 0 && info.video?.codec === 'av1' && !av1Recodificar ? await claveAnterior(row.path, start) : start;

    const colchon = argsColchon(q.cero === '1' && corte > 0 && info.video?.codec !== 'av1');

    if (raw && pistaElegida && (!audioIntacto || av1Recodificar)) {
      const salida = salidaDeAudio(perfil);
      const origen = pistaElegida.channels ?? 2;
      // «Voces claras» mezcla a estereo subiendo el canal central; el resto
      // conserva los canales que traia, hasta donde llegue el cliente: 5.1 en
      // la tele, que los pasa por eARC sin perder nada, y estereo en un movil.
      const downmix = modoAudio === 'dialogue' ? dialogueDownmix(origen, 'dialogue') : null;
      const canales = downmix ? 2 : Math.min(origen, salida.maxCanales);

      // Los mismos filtros que usa la transcodificacion completa, para que
      // «modo noche» suene igual se llegue por donde se llegue.
      const filtros: string[] = [];
      if (downmix) filtros.push(downmix);
      if (modoAudio === 'night') filtros.push('acompressor=threshold=-20dB:ratio=4:attack=20:release=250:makeup=2');
      if (downmix || modoAudio === 'night') filtros.push(`alimiter=limit=${modoAudio === 'night' ? '0.89' : '0.95'}:level=false`);
      if (normalizar) filtros.push('loudnorm=I=-16:TP=-1.5:LRA=11');
      if (rellenarInicio) filtros.unshift('aresample=async=1:first_pts=0');

      // AV1 que la tele no lee: el plan de siempre, pero con el vídeo recodificado a HEVC a su altura y sin tope de tasa.
      const planAv1: PlaybackPlan = { ...plan, videoAction: 'encode', targetHeight: info.video?.height ?? 0, maxKbps: 0, outputCodec: 'hevc' };
      const puntosAv1 = puntosDe(info.video, planAv1.targetHeight);
      if (av1Recodificar) await mirarPlex();
      if (av1Recodificar && !cabe(puntosAv1, sesionDe(req))) return reply.code(503).send({ error: MENSAJE_OCUPADO, ocupado: true });
      const args = [
        '-hide_banner', '-loglevel', 'error', '-nostdin',
        ...(corte > 0 ? ['-ss', String(corte)] : []),
        // La entrada tiene que casar con el filtro que pone `videoArgs` (AV1: D3D11VA + hwmap; ver media/decodificador.ts).
        ...(av1Recodificar && config.hwaccel === 'qsv' ? entradaQsv(info.video?.codec).antes : []),
        '-i', row.path,
        '-map', '0:v:0', '-map', `0:${audioIndex}`,
        // Los subtítulos de un MP4 (`mov_text`, o de mapa de bits) ni se copian ni se convierten a Matroska
        // y ffmpeg no escribe nada; la tele pide los suyos aparte por `/subtitle/`, así que se dejan fuera.
        ...mapaSubtitulos(info.container),
        ...(av1Recodificar ? videoArgs(planAv1, info) : ['-c:v', 'copy']), '-c:s', 'copy',
        ...(audioIntacto
          ? ['-c:a', 'copy']
          : [
              '-c:a', salida.codec,
              // `pan` ya ha dejado dos canales; pedir -ac otra vez volveria a mezclar.
              ...(downmix ? [] : ['-ac', String(canales)]),
              '-b:a', canales > 2 ? salida.bitrate : '224k',
              ...(filtros.length ? ['-af', filtros.join(',')] : []),
            ]),
        // Sin tope de intercalado el vídeo sale hasta 21 s por delante del audio (medido con «Lock & Stock»)
        // y AVPlay no prepara con 15 s o más; con 0 salen alternados (0,3 s).
        ...(rellenarInicio ? ['-max_interleave_delta', '0'] : []),
        '-max_muxing_queue_size', '4096',
        // Igual que en `copia-desde`: sin esto ffmpeg aplica make_non_negative y el 0 del flujo es el fotograma clave
        // anterior al segundo pedido (el audio convertido empezaba a +10 s), con el reloj de la app y los subtítulos 10 s mal.
        '-avoid_negative_ts', 'disabled', ...colchon,
        '-f', 'matroska', 'pipe:1',
      ];
      /*
       * ffmpeg escribe a `pipe:1`. Cuando el cliente cierra -parar el vídeo,
       * saltar, cambiar de pista-, la tubería muere y ffmpeg escupe «Error
       * submitting a packet to the muxer: Invalid argument» antes de que le
       * llegue el SIGKILL. Eso NO es una avería: es lo normal al parar. Pero
       * caía en `server.err`, que es justo el fichero al que manda mirar el
       * CLAUDE.md cuando algo falla de verdad -47 líneas falsas contadas el
       * 26/09/2026-. Tras el cierre, su stderr ya no interesa.
       */
      let cerrado = false;
      const proc = spawn(config.ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      prioridadDeReproduccion(proc);
      if (av1Recodificar) anotarConversion(proc, puntosAv1, sesionDe(req));
      proc.stderr.on('data', (d) => { if (!cerrado) console.error('[remux-audio]', String(d).trim()); });
      /*
 * Un `spawn` que no arranca —ffmpeg movido, bloqueado por el antivirus, disco
 * sin responder— emite «error» en el proceso hijo, y un «error» sin nadie
 * escuchando en Node no es un aviso: tumba el servidor entero. Estando viendo
 * una película eso es la película cortada y la aplicación sin servidor.
 */
      proc.on('error', (e) => console.error('[remux-audio] no arrancó ffmpeg:', e.message));
      req.raw.on('close', () => { cerrado = true; proc.kill('SIGKILL'); });
      return reply
        .header('Content-Type', 'video/x-matroska')
        .header('Cache-Control', 'no-store')
        .header('X-TvWatch-Mode', av1Recodificar ? 'transcode-av1' : modoAudio === 'normal' ? 'remux-audio' : 'remux-audio-' + modoAudio)
        .send(proc.stdout);
    }

    /*
     * Pista de audio elegida que no es la primera del contenedor.
     *
     * AVPlay arranca siempre con la primera pista, y cambiarla después con
     * `setSelectTrack` deja el audio descuadrado del vídeo (visto en «¡Rompe
     * Ralph!»: Atmos inglés primero, español AC3 segundo). Jellyfin en Tizen
     * hace lo mismo que aquí: no fiarse del cambio nativo y servir el fichero
     * con esa pista sola, copiada tal cual —ni el vídeo ni el Atmos se
     * tocan—. Cuesta un ffmpeg que solo copia, como al saltar.
     */
    const pistaNoPrimera = raw && q.audio !== undefined && !!pistaElegida && pistaElegida.streamIndex !== info.audio[0]?.streamIndex;
    if (pistaNoPrimera && audioDelayMs === 0) {
      const args = [
        '-hide_banner', '-loglevel', 'error', '-nostdin',
        ...(corte > 0 ? ['-ss', String(corte)] : []),
        '-i', row.path,
        '-map', '0:v:0', '-map', `0:${audioIndex}`, ...mapaSubtitulos(info.container),
        '-c', 'copy',
        // `disabled`, NO `make_zero`: con copia el corte empieza en el fotograma clave anterior y make_zero lo movia al 0 del flujo,
        // con lo que el segundo pedido caía hasta 10 s dentro del flujo y AVPlay sacaba los subtítulos de texto 10,0 s tarde cuando
        // el primero caía a más de ~8,7 s. Con `disabled` el 0 del flujo ES el segundo pedido y salen en hora (medido en la QN93A, 13/11/2026).
        '-avoid_negative_ts', 'disabled', ...colchon,
        '-max_muxing_queue_size', '4096',
        '-f', 'matroska', 'pipe:1',
      ];
      /*
       * ffmpeg escribe a `pipe:1`. Cuando el cliente cierra -parar el vídeo,
       * saltar, cambiar de pista-, la tubería muere y ffmpeg escupe «Error
       * submitting a packet to the muxer: Invalid argument» antes de que le
       * llegue el SIGKILL. Eso NO es una avería: es lo normal al parar. Pero
       * caía en `server.err`, que es justo el fichero al que manda mirar el
       * CLAUDE.md cuando algo falla de verdad -47 líneas falsas contadas el
       * 26/09/2026-. Tras el cierre, su stderr ya no interesa.
       */
      let cerrado = false;
      const proc = spawn(config.ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      prioridadDeReproduccion(proc);
      proc.stdout.on('data', () => marcarActividad());
      proc.stderr.on('data', (d) => { if (!cerrado) console.error('[copia-pista]', String(d).trim()); });
      proc.on('error', (e) => console.error('[copia-pista] no arrancó ffmpeg:', e.message));
      const matarPista = () => {
        if (!cerrado) {
          cerrado = true;
          try { proc.kill('SIGKILL'); } catch {}
        }
      };
      req.raw.on('close', matarPista);
      reply.raw.on('close', matarPista);
      return reply
        .header('Content-Type', 'video/x-matroska')
        .header('Cache-Control', 'no-store')
        .header('X-TvWatch-Mode', 'copia-pista')
        .send(proc.stdout);
    }

    /*
     * Saltar dentro de un fichero servido en crudo.
     *
     * Medido en la QN93A: AVPlay **no sabe buscar** en un MKV que le llega por
     * HTTP progresivo. `seekTo` responde `InvalidValuesError` aunque el destino
     * sea válido y el servidor conteste 206 a los rangos, `jumpForward` se
     * acepta pero no mueve nada, y en los dos casos la reproducción se queda
     * clavada: estado PLAYING, búfer lleno y el reloj parado.
     *
     * Así que el salto se hace aquí: se vuelve a pedir la película ya cortada
     * en el segundo que toca. Con `-c copy` no se recodifica nada —ni el vídeo
     * ni el Atmos— y se mandan todas las pistas, para que se pueda seguir
     * cambiando de audio o de subtítulos después de saltar. El corte cae en el
     * fotograma clave anterior, así que puede quedarse un par de segundos
     * corto; es lo mismo que hace Plex al saltar en reproducción directa.
     */
    if (raw && start > 0 && audioDelayMs === 0) {
      const args = [
        '-hide_banner', '-loglevel', 'error', '-nostdin',
        '-ss', String(corte),
        '-i', row.path,
        '-map', '0:v:0', '-map', '0:a?', ...mapaSubtitulos(info.container),
        '-c', 'copy',
        // `disabled`, NO `make_zero`: con copia el corte empieza en el fotograma clave anterior y make_zero lo movia al 0 del flujo,
        // con lo que el segundo pedido caía hasta 10 s dentro del flujo y AVPlay sacaba los subtítulos de texto 10,0 s tarde cuando
        // el primero caía a más de ~8,7 s. Con `disabled` el 0 del flujo ES el segundo pedido y salen en hora (medido en la QN93A, 13/11/2026).
        '-avoid_negative_ts', 'disabled', ...colchon,
        '-max_muxing_queue_size', '4096',
        '-f', 'matroska', 'pipe:1',
      ];
      /*
       * ffmpeg escribe a `pipe:1`. Cuando el cliente cierra -parar el vídeo,
       * saltar, cambiar de pista-, la tubería muere y ffmpeg escupe «Error
       * submitting a packet to the muxer: Invalid argument» antes de que le
       * llegue el SIGKILL. Eso NO es una avería: es lo normal al parar. Pero
       * caía en `server.err`, que es justo el fichero al que manda mirar el
       * CLAUDE.md cuando algo falla de verdad -47 líneas falsas contadas el
       * 26/09/2026-. Tras el cierre, su stderr ya no interesa.
       */
      let cerrado = false;
      const proc = spawn(config.ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      prioridadDeReproduccion(proc);
      proc.stdout.on('data', () => marcarActividad());
      proc.stderr.on('data', (d) => { if (!cerrado) console.error('[copia-desde]', String(d).trim()); });
      proc.on('error', (e) => console.error('[copia-desde] no arrancó ffmpeg:', e.message));
      const matarDesde = () => {
        if (!cerrado) {
          cerrado = true;
          try { proc.kill('SIGKILL'); } catch {}
        }
      };
      req.raw.on('close', matarDesde);
      reply.raw.on('close', matarDesde);
      return reply
        .header('Content-Type', 'video/x-matroska')
        .header('Cache-Control', 'no-store')
        .header('X-TvWatch-Mode', 'copia-desde')
        .send(proc.stdout);
    }

    // A delay has to be applied while muxing, so it rules out serving the raw file.
    if ((raw || plan.mode === 'direct') && start === 0 && audioDelayMs === 0) {
      // Asincrono: esta en E: y se pide en cada salto del reproductor.
      const stat = await statAsync(row.path);
      const mime =
        /\.mkv$/i.test(row.path) ? 'video/x-matroska' :
        /\.avi$/i.test(row.path) ? 'video/x-msvideo' :
        /\.(mov)$/i.test(row.path) ? 'video/quicktime' : 'video/mp4';
      reply.header('Accept-Ranges', 'bytes').header('Content-Type', mime);
      const rango = parsearRango(req.headers.range, stat.size);
      if (rango === null) return reply.code(416).header('Content-Range', `bytes */${stat.size}`).send();
      if (rango) {
        const { desde: startByte, hasta: endByte } = rango;
        const stream = createReadStream(row.path, { start: startByte, end: endByte });
        cerrarSiInactivo(stream, reply.raw);
        anotarCrudoDesdeElPrincipio(req, reply, row.id, startByte);
        return reply
          .code(206)
          .header('Content-Range', `bytes ${startByte}-${endByte}/${stat.size}`)
          .header('Content-Length', endByte - startByte + 1)
          .send(stream);
      }
      const streamCompleto = createReadStream(row.path);
      cerrarSiInactivo(streamCompleto, reply.raw);
      anotarCrudoDesdeElPrincipio(req, reply, row.id, 0);
      return reply.header('Content-Length', stat.size).send(streamCompleto);
    }

    // Sin sitio para sacarlo en 4K, en 1080p; y si tampoco, se dice, en vez de cortar a quien ya está viendo algo.
    let planFinal = plan;
    if (plan.videoAction === 'encode') await mirarPlex();
    if (plan.videoAction === 'encode' && !cabe(puntosDe(info.video, plan.targetHeight), sesionDe(req))) {
      planFinal = planPlayback(info, { ...caps(req), maxHeight: 1080, maxHeightHevc: 1080, maxHeightAv1: 1080 }, audioIndex, tasaDe(statFichero.size, info));
      const entra = cabe(puntosDe(info.video, planFinal.targetHeight), sesionDe(req));
      console.log(`[cupo] fichero ${fileId}: ${entra ? 'baja a 1080p' : 'rechazado'}`);
      if (!entra) return reply.code(503).send({ error: MENSAJE_OCUPADO, ocupado: true });
    }

    const session = startStream({
      sesion: sesionDe(req),
      path: row.path,
      info,
      plan: planFinal,
      startSeconds: start,
      audioStreamIndex: audioIndex,
      audioDelayMs,
      audioOptions: {
        downmixStereo: q.downmix !== '0',
        normalize: q.normalize === '1',
        mode: q.audiomode === 'dialogue' || q.audiomode === 'night' ? q.audiomode : 'normal',
        sourceChannels: info.audio.find((a) => a.streamIndex === audioIndex)?.channels ?? 2,
      },
      fileId,
      userId: user?.id ?? 0,
      title: row.title,
    });

    reply
      .header('Content-Type', 'video/mp4')
      .header('Cache-Control', 'no-store')
      .header('X-TvWatch-Mode', planFinal.mode)
      .header('X-TvWatch-Session', session.id);

    req.raw.on('close', () => stopSession(session.id));
    return reply.send(session.salida);
  });

  /*
   * HLS: para ver fuera de casa. La lista maestra ofrece tres calidades y el
   * reproductor elige según lo que aguante la línea; los trozos se fabrican
   * cuando se piden.
   *
   * Los parámetros de la consulta se arrastran a las listas hijas porque el
   * modo de audio y el desfase tienen que seguir aplicándose trozo a trozo.
   */
  const opcionesAudio = (q: Record<string, string | undefined>, canales: number) => ({
    downmixStereo: q.downmix !== '0',
    normalize: q.normalize === '1',
    mode: (q.audiomode === 'dialogue' || q.audiomode === 'night' ? q.audiomode : 'normal') as 'normal' | 'dialogue' | 'night',
    sourceChannels: canales,
  });

  const arrastrar = (q: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const k of ['audio', 'audiomode', 'downmix', 'normalize', 'audiodelay', 'token', 'surround', 'quemar']) {
      if (q[k] !== undefined) p.set(k, String(q[k]));
    }
    const s = p.toString();
    return s ? `?${s}` : '';
  };

  /** `kbps=5000`: una sola calidad, la elegida a mano. */
  const kbpsPedidos = (v: string | undefined) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 500 && n <= 100_000 ? n : 0;
  };
  /** `max=720` limita la lista maestra a esa altura; cualquier otra cosa no limita. */
  const maxAltoPedido = (v: string | undefined) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 240 && n <= 4320 ? n : Infinity;
  };

  /** El subtítulo que hay que dibujar sobre la imagen (`quemar=embedded-3`), con el desfase guardado. `null` si la pista no existe. */
  const quemadoDe = async (id: string, fileId: number, ruta: string, info: MediaInfo, segundo: number): Promise<Quemado | null> => {
    const m = /^(embedded|external)-(\d{1,9})$/.exec(id);
    if (!m) return null;
    const n = Number(m[2]);
    const pista = m[1] === 'embedded' ? info.subs.find((s) => s.streamIndex === n) : undefined;
    const externo = m[1] === 'external'
      ? (db.prepare('SELECT external FROM sub_tracks WHERE id = ? AND file_id = ? AND external IS NOT NULL').get(n, fileId) as { external: string } | undefined)?.external
      : undefined;
    if (!pista && !externo) return null;
    const desfase = (db.prepare('SELECT offset_ms FROM sub_offsets WHERE file_id = ? AND track_id = ?').get(fileId, id) as { offset_ms: number } | undefined)?.offset_ms ?? 0;
    const cache = join(SUBS_CACHE, `quemado-${fileId}-${id}.json`);
    return subtituloParaQuemar({
      ruta, id, indice: pista?.streamIndex, codec: pista?.codec, externo, desfase: desfase / 1000, cache,
      desde: segundo, paso: troceado(info).duracion,
      deVerdad: async () => {
        const entero = (i: number) => `${cache}-${i}.vtt`;
        const vtt = await extraerSubtituloIncrustado(ruta, n, [], entero);
        await unlink(entero(n)).catch(() => {});
        return vtt;
      },
    });
  };

  app.get('/api/play/:fileId/hls/master.m3u8', async (req, reply) => {
    const fileId = Number((req.params as { fileId: string }).fileId);
    const row = fileRow(fileId);
    if (!row) return reply.code(404).send({ error: 'Fichero no encontrado' });
    const user = currentUser(req);
    if (!permitidoParaUsuario(row, user)) {
      return reply.code(403).send({ error: 'Contenido no disponible para este perfil' });
    }
    if (user && estadoLimite(user.id)?.agotado) return reply.code(403).send({ error: MENSAJE_LIMITE, limite: true });
    const info = await mediaInfo(fileId);
    const q = req.query as Record<string, string | undefined>;
    const pedidaMaestro = pistaPedida(q.audio);
    if (pedidaMaestro === null) return reply.code(400).send({ error: 'La pista de audio no es válida' });
    // Solo al empezar: a quien ya está viendo no se le niegan los trozos.
    await mirarPlex();
    if (!cabe(puntosDe(info.video, 1080), sesionDe(req))) return reply.code(503).send({ error: MENSAJE_OCUPADO, ocupado: true });
    // Aquí y no en el primer trozo: si no se pueden sacar (o tardan, que solo pasa en los pocos ficheros sin índice), que lo diga.
    if (q.quemar) {
      const listo = quemadoDe(q.quemar, fileId, row.path, info, Math.max(0, Number(q.desde) || 0));
      listo.catch(() => {});
      const que = await Promise.race([listo.catch(() => 'mal' as const), new Promise<'tarde'>((r) => setTimeout(r, 25_000, 'tarde').unref())]);
      if (que === null) return reply.code(400).send({ error: 'Esa pista de subtítulos no existe' });
      if (que === 'mal') return reply.code(503).send({ error: 'No se han podido sacar esos subtítulos del vídeo' });
      if (que === 'tarde') return reply.code(503).send({ error: 'Los subtítulos de este vídeo tardan unos minutos la primera vez. Prueba en un rato o envíalo sin ellos.' });
    }
    const audioIndexMaestro = pedidaMaestro ?? info.audio.find((a) => a.default)?.streamIndex ?? info.audio[0]?.streamIndex ?? 0;

    return reply
      .header('Content-Type', 'application/vnd.apple.mpegurl')
      .header('Cache-Control', 'no-store')
      .send(listaMaestra(fileId, info, arrastrar(q), audioEnvolvente(info, audioIndexMaestro, q.surround === '1'), maxAltoPedido(q.max), kbpsPedidos(q.kbps)));
  });

  app.get('/api/play/:fileId/hls/:calidad.m3u8', async (req, reply) => {
    const fileId = Number((req.params as { fileId: string }).fileId);
    const calidad = (req.params as { calidad: string }).calidad;
    const row = fileRow(fileId);
    if (!row) return reply.code(404).send({ error: 'Fichero no encontrado' });
    // La lista maestra ya lo comprueba, pero las de calidad y los trozos se pueden pedir directamente:
    // sin esto un perfil infantil saltaba la clasificación pidiendo /hls/<calidad>.m3u8 (14/10/2026).
    if (!permitidoParaUsuario(row, currentUser(req))) {
      return reply.code(403).send({ error: 'Contenido no disponible para este perfil' });
    }
    const info = await mediaInfo(fileId);
    if (!escalera(info).some((c) => c.nombre === calidad) && !(/^\d+p\d+$/.test(calidad) && calidadDeNombre(calidad))) return reply.code(404).send({ error: 'Calidad desconocida' });

    return reply
      .header('Content-Type', 'application/vnd.apple.mpegurl')
      .header('Cache-Control', 'no-store')
      .send(listaDeCalidad(fileId, calidad, info, arrastrar(req.query as Record<string, string | undefined>)));
  });

  app.get('/api/play/:fileId/hls/:calidad/:n.ts', async (req, reply) => {
    const fileId = Number((req.params as { fileId: string }).fileId);
    const { calidad, n } = req.params as { calidad: string; n: string };
    const q = req.query as Record<string, string | undefined>;

    const row = fileRow(fileId);
    if (!row) return reply.code(404).send({ error: 'Fichero no encontrado' });
    // La lista maestra ya lo comprueba, pero las de calidad y los trozos se pueden pedir directamente:
    // sin esto un perfil infantil saltaba la clasificación pidiendo /hls/<calidad>.m3u8 (14/10/2026).
    if (!permitidoParaUsuario(row, currentUser(req))) {
      return reply.code(403).send({ error: 'Contenido no disponible para este perfil' });
    }
    const info = await mediaInfo(fileId);

    const cal = calidadDeNombre(calidad);
    if (!cal) return reply.code(404).send({ error: 'Calidad desconocida' });

    // El trozo tiene que ser uno que exista: entero, no negativo y dentro de la duración. Sin esto, `-5` o `99999999`
    // arrancaban un ffmpeg (y su carpeta de trabajo) para un trozo imposible.
    const numero = Number(n);
    // La misma cuenta que usa la lista de reproducción: si difirieran, se rechazaría el último trozo y la película se atascaría.
    const total = numeroDeSegmentos(info.duration, troceado(info).duracion);
    if (!/^\d+$/.test(n) || !Number.isInteger(numero) || numero < 0 || numero >= Math.max(total, 1)) {
      return reply.code(400).send({ error: 'Ese trozo no existe' });
    }
    const pedidaTrozo = pistaPedida(q.audio);
    if (pedidaTrozo === null) return reply.code(400).send({ error: 'La pista de audio no es válida' });
    const audioIndex = pedidaTrozo ?? info.audio.find((a) => a.default)?.streamIndex ?? info.audio[0]?.streamIndex ?? 0;

    try {
      const quemado = q.quemar ? await quemadoDe(q.quemar, fileId, row.path, info, numero * troceado(info).duracion) : undefined;
      if (quemado === null) return reply.code(400).send({ error: 'Esa pista de subtítulos no existe' });
      const datos = await segmento({
        fileId,
        path: row.path,
        info,
        calidad: cal,
        segmento: Number(n),
        audioStreamIndex: audioIndex,
        audioOptions: opcionesAudio(q, info.audio.find((a) => a.streamIndex === audioIndex)?.channels ?? 2),
        audioDelayMs: Math.max(-10_000, Math.min(10_000, Number(q.audiodelay ?? 0) || 0)),
        surround: q.surround === '1',
        quemado,
        dispositivo: sesionDe(req) ?? undefined,
      });
      return reply.header('Content-Type', 'video/mp2t').header('Cache-Control', 'no-store').send(datos);
    } catch (err) {
      return reply.code(503).send({ error: (err as Error).message });
    }
  });

  app.post('/api/play/:fileId/hls/cerrar', async (req) => {
    cerrarSesiones(Number((req.params as { fileId: string }).fileId), sesionDe(req) ?? undefined);
    cerrarApple(sesionDe(req) ?? undefined, Number((req.params as { fileId: string }).fileId));
    return { ok: true };
  });

  /** Datos al azar (no se comprimen) para que la web mida la línea antes de elegir con qué calidad empezar. */
  const relleno = randomBytes(4_000_000);
  app.get('/api/linea', async (_req, reply) => reply.header('Content-Type', 'application/octet-stream').header('Cache-Control', 'no-store').send(relleno));

  /*
   * HLS para aparatos de Apple: el vídeo original troceado sin recodificar (4K, HDR, Dolby) y calidades menores por si la
   * línea no da. Ver media/hls-apple.ts. Las cuatro rutas repiten la comprobación de permiso: se pueden pedir sueltas.
   */
  const prepararApple = async (req: FastifyRequest, reply: FastifyReply) => {
    const fileId = Number((req.params as { fileId: string }).fileId);
    const row = fileRow(fileId);
    if (!row) { reply.code(404).send({ error: 'Fichero no encontrado' }); return null; }
    const user = currentUser(req);
    if (!permitidoParaUsuario(row, user)) { reply.code(403).send({ error: 'Contenido no disponible para este perfil' }); return null; }
    if (user && estadoLimite(user.id)?.agotado) { reply.code(403).send({ error: MENSAJE_LIMITE, limite: true }); return null; }
    const q = req.query as Record<string, string | undefined>;
    const pedida = pistaPedida(q.audio);
    if (pedida === null) { reply.code(400).send({ error: 'La pista de audio no es válida' }); return null; }
    const st = await statAsync(row.path).catch(() => null);
    if (!st) { reply.code(410).send({ error: 'El fichero ya no está en disco' }); return null; }
    const info = await mediaInfo(fileId);
    const audioStreamIndex = pedida ?? info.audio.find((a) => a.default)?.streamIndex ?? info.audio[0]?.streamIndex ?? 0;
    const c = capsDeTrozos(req);
    const canales = info.audio.find((a) => a.streamIndex === audioStreamIndex)?.channels ?? 2;
    const retardo = Math.max(-10_000, Math.min(10_000, Number(q.audiodelay ?? 0) || 0));
    return {
      fileId, info, audioStreamIndex, path: row.path, q, user, row,
      calidades: await peldanyos(row.path, st.size, info, c),
      audio: salidaAudio(info, audioStreamIndex, c, opcionesAudio(q, canales), retardo, (await retrasoDeAudio(row.path, st.size, audioStreamIndex)) > 0.5),
      dispositivo: sesionDe(req) ?? undefined,
    };
  };
  const arrastrarApple = (req: FastifyRequest, fileId: number, q: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const k of ['audio', 'audiomode', 'normalize', 'audiodelay', 'hdr10', 'ac3', 'eac3', 'av1', 'nivel6']) if (q[k] !== undefined) p.set(k, String(q[k]));
    const pase = paseDeVideo(req, fileId);
    if (pase) p.set('pase', pase);
    const s = p.toString();
    return s ? `?${s}` : '';
  };

  app.get('/api/play/:fileId/apple/master.m3u8', async (req, reply) => {
    const a = await prepararApple(req, reply);
    if (!a) return reply;
    // `calidad=720`: esa y las de debajo. «original» va sola: quien la elige no quiere que baje.
    const i = a.calidades.findIndex((p) => p.nombre === a.q.calidad);
    let elegidas = i < 0 ? a.calidades : a.calidades[i].original ? [a.calidades[i]] : a.calidades.slice(i);
    if (!elegidas.length) return reply.code(415).send({ error: 'Este vídeo no se puede preparar' });
    // Sin sitio para convertir se ofrecen solo las que caben; el original copiado no gasta gráfica.
    if (elegidas.some((p) => p.codec !== 'copy')) await mirarPlex();
    elegidas = elegidas.filter((p) => p.codec === 'copy' || cabe(puntosDe(a.info.video, p.alto), sesionDe(req)));
    if (!elegidas.length) return reply.code(503).send({ error: MENSAJE_OCUPADO, ocupado: true });
    const desde = Math.max(0, Math.min(a.info.duration - 5, Number(a.q.t ?? 0) || 0));
    // El historial se anota aquí, como en /stream: es la única petición que se hace una vez por reproducción.
    if (a.user) {
      comenzar({
        userId: a.user.id, itemId: a.row.parent_id, episodeId: a.row.episode_id ?? null, extraId: a.row.extra_id ?? null, fileId: a.fileId,
        duracion: a.info.duration ?? null, modo: elegidas[0].original ? 'remux' : 'transcode',
        cliente: nombreCliente(req.headers['user-agent'] as string | undefined), sesion: sesionDe(req),
      });
    }
    return reply.header('Content-Type', 'application/vnd.apple.mpegurl').header('Cache-Control', 'no-store')
      .send(maestra(a.fileId, a.info, elegidas, a.audio, arrastrarApple(req, a.fileId, a.q), desde, a.q.nav === '1'));
  });

  app.get('/api/play/:fileId/apple/:calidad.m3u8', async (req, reply) => {
    const a = await prepararApple(req, reply);
    if (!a) return reply;
    const p = a.calidades.find((x) => x.nombre === (req.params as { calidad: string }).calidad);
    if (!p) return reply.code(404).send({ error: 'Calidad desconocida' });
    return reply.header('Content-Type', 'application/vnd.apple.mpegurl').header('Cache-Control', 'no-store').send(listaDe(a.fileId, p, arrastrarApple(req, a.fileId, a.q)));
  });

  app.get('/api/play/:fileId/apple/:calidad/:n', async (req, reply) => {
    const a = await prepararApple(req, reply);
    if (!a) return reply;
    const { calidad, n } = req.params as { calidad: string; n: string };
    const peldanyo = a.calidades.find((x) => x.nombre === calidad);
    if (!peldanyo) return reply.code(404).send({ error: 'Calidad desconocida' });
    const peticion = { ...a, peldanyo };
    const numero = /^(\d+)\.m4s$/.exec(n);
    if (n !== 'init.mp4' && !(numero && Number(numero[1]) < peldanyo.trozos.length)) return reply.code(400).send({ error: 'Ese trozo no existe' });
    try {
      marcarActividad();
      const datos = numero ? await trozo(peticion, Number(numero[1])) : await cabecera(peticion);
      return reply.header('Content-Type', numero ? 'video/iso.segment' : 'video/mp4').header('Cache-Control', 'no-store').send(datos);
    } catch (err) {
      return reply.code(503).send({ error: (err as Error).message });
    }
  });

  app.get('/api/play/:fileId/subtitle/:trackId', async (req, reply) => {
    const { fileId, trackId } = req.params as { fileId: string; trackId: string };
    // Los diálogos de un título que el perfil no puede ver tampoco: sin esto salían (y se extraían, o se pasaban por
    // OCR, gastando disco) por el número del fichero.
    if (!permitidoParaUsuario(fileRow(Number(fileId)), currentUser(req))) return reply.code(403).send('');
    // La pista PGS original, por ventanas de tiempo (`?v=0`, `?v=1`…), para pintarla como imagen.
    const original = /^embedded-(\d+)\.sup$/.exec(trackId);
    if (original) {
      const v = Number((req.query as { v?: string }).v ?? 0);
      if (!Number.isInteger(v) || v < 0 || v > 10_000) return reply.code(400).send('');
      const fila = fileRow(Number(fileId));
      if (!fila) return reply.code(404).send('');
      const pista = (await mediaInfo(Number(fileId))).subs.find((s) => s.streamIndex === Number(original[1]));
      if (pista?.codec !== 'hdmv_pgs_subtitle') return reply.code(404).send('');
      try {
        const datos = await ventanaPgs(fila.path, pista.streamIndex, v, (parar) => reply.raw.on('close', parar));
        return reply.header('Content-Type', 'application/octet-stream').header('Cache-Control', 'private, max-age=3600').send(datos);
      } catch (err) {
        if (!reply.raw.destroyed) console.error('[subtitulos-pgs] no se pudo sacar la ventana:', (err as Error).message);
        return reply.code(502).send('');
      }
    }
    const id = trackId.replace(/\.vtt$/, '');
    // `desde`: el vídeo va por tubería cortado en ese segundo, y los tiempos
    // tienen que ir restados para que cuadren. Sin él, tal cual.
    const consulta = req.query as { desde?: string; retardo?: string };
    const desde = Math.max(0, Number(consulta.desde ?? 0) || 0);
    /*
     * `retardo`: el desfase que pide el usuario, en milisegundos y con signo
     * (positivo = más tarde). Mismo tope de ±10 s que el desfase de audio y
     * que el ajuste de la tele. Se suma al corte de la tubería, que va
     * restado, así que el ajuste final es uno solo.
     */
    const storedOffset = (db.prepare('SELECT offset_ms FROM sub_offsets WHERE file_id = ? AND (track_id = ? OR track_id = ?)').get(Number(fileId), id, trackId) as { offset_ms: number } | undefined)?.offset_ms ?? 0;
    const retardoMs = consulta.retardo !== undefined
      ? Math.max(-10_000, Math.min(10_000, Number(consulta.retardo) || 0))
      : storedOffset;
    const ajuste = retardoMs / 1000 - desde;
    reply.header('Content-Type', 'text/vtt; charset=utf-8').header('Cache-Control', 'public, max-age=86400');

    const externalId = id.startsWith('external-') ? Number(id.slice(9)) : /^\d+$/.test(id) ? Number(id) : null;
    if (externalId !== null) {
      const row = db.prepare('SELECT external FROM sub_tracks WHERE id = ? AND file_id = ?').get(externalId, Number(fileId)) as { external: string } | undefined;
      if (!row?.external) return reply.code(404).send('');
      // Asíncrono: el .srt está junto al vídeo, en E:, y con el disco dormido la lectura síncrona congelaba
      // el servidor ~7 s. Si ya no existe, 404 (antes saltaba como error 500).
      const bruto = await readFile(row.external).catch(() => null);
      if (!bruto) return reply.code(404).send('');
      const text = decodeText(bruto);
      if (row.external.toLowerCase().endsWith('.vtt')) return reply.send(desplazarVtt(text, ajuste));
      if (/\.(ass|ssa)$/i.test(row.external)) {
        const proc = spawn(config.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', row.external, '-f', 'webvtt', 'pipe:1'], { windowsHide: true, timeout: 60_000 });
        proc.on('error', (e) => console.error('[subtitulos] no arrancó ffmpeg:', e.message));
        // Si el cliente se va antes de terminar, que no quede ffmpeg suelto.
        req.raw.on('close', () => proc.kill('SIGKILL'));
        if (ajuste !== 0) return reply.send(desplazarVtt(await recoger(proc), ajuste));
        return reply.send(proc.stdout);
      }
      return reply.send(desplazarVtt(srtToVtt(text), ajuste));
    }

    if (id.startsWith('embedded-')) {
      const streamIndex = Number(id.slice(9));
      const extra = Number(fileId) < 0 ? fileRow(Number(fileId)) : undefined;
      // SQLite reutiliza el número de un extra borrado: con la ruta en el nombre, el nuevo no hereda sus subtítulos.
      const cacheDe = (i: number) => join(SUBS_CACHE, `${extra ? 'extra-' + createHash('sha1').update(extra.path).digest('hex') : fileId}-${i}.vtt`);
      const cachePath = cacheDe(streamIndex);
      const file = extra ?? fileRow(Number(fileId));
      if (!file) return reply.code(404).send('');
      const enDisco = await videoDesde(file.path);
      if (guardadoVale(cachePath, enDisco)) {
        const vtt = readFileSync(cachePath, 'utf8');
        return reply.send(ajuste !== 0 ? desplazarVtt(vtt, ajuste) : vtt);
      }

      const info = await mediaInfo(Number(fileId));
      const subInfo = info.subs.find((s) => s.streamIndex === streamIndex);

      if (subInfo?.codec === 'hdmv_pgs_subtitle') {
        const vtt = await extraerYOcrPgs(file.path, streamIndex, subInfo.language, cachePath);
        if (!vtt) return reply.code(500).send('');
        return reply.send(ajuste !== 0 ? desplazarVtt(vtt, ajuste) : vtt);
      }

      const vtt = await extraerSubtituloIncrustado(file.path, streamIndex, info.subs.filter((s) => s.textual).map((s) => s.streamIndex), cacheDe, enDisco);
      return reply.send(ajuste !== 0 ? desplazarVtt(vtt, ajuste) : vtt);
    }

    return reply.code(400).send('');
  });

  app.get('/api/play/:fileId/trickplay', async (req, reply) => {
    const fileId = Number((req.params as { fileId: string }).fileId);
    if (!permitidoParaUsuario(fileRow(fileId), currentUser(req))) return reply.code(404).send({ error: 'Sin miniaturas' });

    const manifest = await readManifest(fileId);
    if (manifest) return reply.header('Cache-Control', 'public, max-age=86400').send(manifest);
    return reply.code(404).send({ error: 'Sin miniaturas' });
  });

  app.get('/api/play/:fileId/trickplay/:index', async (req, reply) => {
    const { fileId, index } = req.params as { fileId: string; index: string };
    if (!permitidoParaUsuario(fileRow(Number(fileId)), currentUser(req))) return reply.code(404).send({ error: 'Hoja no generada' });
    // El cliente pide `3` o `3.jpg`; lo que se sirve depende de lo que haya en disco (ver sheetPath).
    const path = await hojaServible(Number(fileId), Number(index.replace(/\.(jpg|webp)$/, '')));
    if (!path) return reply.code(404).send({ error: 'Hoja no generada' });
    return reply
      .header('Content-Type', path.endsWith('.webp') ? 'image/webp' : 'image/jpeg')
      .header('Cache-Control', 'public, max-age=2592000')
      .send(createReadStream(path));
  });

  /** La foto de un capítulo. `t` es su comienzo: solo valen los de ese fichero, para que nadie llene el disco pidiendo segundos. */
  app.get('/api/play/:fileId/capitulo', async (req, reply) => {
    const fileId = Number((req.params as { fileId: string }).fileId);
    const row = fileRow(fileId);
    if (!row || !permitidoParaUsuario(row, currentUser(req))) return reply.code(404).send({ error: 'Sin foto' });
    const t = Number((req.query as { t?: string }).t);
    const info = await mediaInfo(fileId);
    const inicios = info.chapters.concat(row.item_id ? obtenerCapitulosBd(row.item_id) : []);
    const capitulo = capitulosDentro(inicios, info.duration).find((c) => Math.abs(c.start - t) < 0.01);
    if (!capitulo) return reply.code(404).send({ error: 'Sin foto' });
    const foto = await fotoCapitulo(fileId, row.path, capitulo.start, Boolean(info.video?.hdr), capitulo.end);
    if (!foto) return reply.code(404).send({ error: 'Sin foto' });
    return reply.header('Content-Type', 'image/webp').header('Cache-Control', 'public, max-age=2592000').send(createReadStream(foto));
  });

  app.get('/api/trickplay/estado', async (req) => {
    requireUser(req);
    return { lote, cobertura: cobertura() };
  });

  app.post('/api/trickplay/lote', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede generarlas' });
    const { todo } = (req.body ?? {}) as { todo?: boolean };
    try {
      const total = await generarLote(Boolean(todo));
      return { started: true, total };
    } catch (err) {
      return reply.code(409).send({ error: (err as Error).message });
    }
  });

  app.post('/api/trickplay/parar', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede pararlo' });
    return { parando: pararLote() };
  });

  app.get('/api/play/:fileId/offsets', async (req, reply) => {
    const fileId = Number((req.params as { fileId: string }).fileId);
    if (!permitidoParaUsuario(fileRow(fileId), currentUser(req))) return reply.code(403).send({ error: 'Contenido no disponible para este perfil' });
    const rows = db.prepare('SELECT track_id, offset_ms, sigma, method FROM sub_offsets WHERE file_id = ?').all(fileId) as any[];
    return Object.fromEntries(rows.map((r) => [r.track_id, { offsetMs: r.offset_ms, sigma: r.sigma, method: r.method }]));
  });

  /*
   * El desfase de audio y la remedición son de todos: se guardan por fichero,
   * no por perfil, así que un invitado no puede tocarlos. Lo mismo con cortar
   * sesiones ajenas.
   */
  app.post('/api/play/:fileId/offsets/:trackId', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'Solo un administrador' });
    const { fileId, trackId } = req.params as { fileId: string; trackId: string };
    if (Number(fileId) < 0) return reply.code(400).send({ error: 'En los extras no se guarda el desfase' });
    const { offsetMs } = req.body as { offsetMs: number };
    if (typeof offsetMs !== 'number' || !Number.isFinite(offsetMs) || Math.abs(offsetMs) > 60000) {
      return reply.code(400).send({ error: 'Desfase inválido' });
    }
    if (offsetMs === 0) clearOffset(Number(fileId), trackId);
    else saveOffset(Number(fileId), trackId, offsetMs, 'manual', null);
    return { ok: true, offsetMs };
  });

  app.post('/api/play/:fileId/resync/:trackId', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'Solo un administrador' });
    const { fileId, trackId } = req.params as { fileId: string; trackId: string };
    const { audio } = req.body as { audio?: number };
    const id = Number(fileId);
    if (id < 0) return reply.code(400).send({ error: 'En los extras no se guarda el desfase' });

    if (isMeasuring(id, trackId)) return reply.code(409).send({ error: 'Ya se está midiendo esta pista' });

    const info = await mediaInfo(id);
    const audioIndex = audio ?? info.audio.find((a) => a.default)?.streamIndex ?? info.audio[0]?.streamIndex ?? 1;
    // Measuring reads the whole audio track, so it runs long; the client polls.
    measure(id, trackId, audioIndex).catch(() => undefined);
    return { started: true };
  });

  app.get('/api/play/:fileId/resync/:trackId', async (req, reply) => {
    const { fileId, trackId } = req.params as { fileId: string; trackId: string };
    const id = Number(fileId);
    if (!permitidoParaUsuario(fileRow(id), currentUser(req))) return reply.code(403).send({ error: 'Contenido no disponible para este perfil' });
    const stored = offsetFor(id, trackId);
    return {
      measuring: isMeasuring(id, trackId),
      offsetMs: stored?.offset_ms ?? null,
      sigma: stored?.sigma ?? null,
      method: stored?.method ?? null,
    };
  });

  app.get('/api/episodes/:id/skip', async (req) => {
    const ep = db.prepare('SELECT show_id FROM episodes WHERE id = ?').get(Number((req.params as { id: string }).id)) as { show_id: number } | undefined;
    if (ep && !itemPermitido(ep.show_id, currentUser(req))) return { ranges: [] };
    return { ranges: skipRangesFor(Number((req.params as { id: string }).id), (req.query as { resumen?: string }).resumen === '1') };
  });

  // La lista de series con tramos lleva títulos: un perfil infantil no debe ver los de adultos.
  app.get('/api/skip/status', async (req) => {
    const user = currentUser(req);
    return { job, cobertura: coberturaTramos(), shows: (showsWithRanges() as { id: number }[]).filter((s) => itemPermitido(s.id, user)) };
  });

  app.post('/api/skip/detect', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede lanzar la detección' });
    const { showId, kind } = req.body as { showId: number; kind?: 'cabecera' | 'creditos' };
    try {
      detectForShow(showId, kind ?? 'cabecera');
      return { started: true };
    } catch (err) {
      return reply.code(409).send({ error: (err as Error).message });
    }
  });

  app.post('/api/skip/detect-todo', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede lanzar la detección' });
    const { todas } = (req.body ?? {}) as { todas?: boolean };
    try {
      detectarTodas(!todas);
      return { started: true, total: job.total };
    } catch (err) {
      return reply.code(409).send({ error: (err as Error).message });
    }
  });

  app.post('/api/skip/parar', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede pararla' });
    return { parando: pararDeteccion() };
  });

  // Sincronización comunitaria de intros y créditos (IntroDB / SkipDB) con validación
  app.get('/api/skip/introdb', async () => ({ job: jobIntroDB }));

  app.post('/api/skip/introdb/sincronizar', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede sincronizar con IntroDB' });
    const { todas } = (req.body ?? {}) as { todas?: boolean };
    try {
      sincronizarBibliotecaIntroDB(!todas);
      return { started: true, total: jobIntroDB.total };
    } catch (err) {
      return reply.code(409).send({ error: (err as Error).message });
    }
  });

  app.post('/api/skip/introdb/parar', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede parar la sincronización' });
    return { parando: pararIntroDB() };
  });

  // Marcado manual de tramos (inicio/fin cabecera, inicio/fin créditos, escena post-créditos) desde TV, app o web
  app.post('/api/skip/marcar', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede marcar tramos' });

    const { fileId, tipo, segundo } = (req.body ?? {}) as {
      fileId?: number;
      tipo?: 'intro_inicio' | 'intro_fin' | 'creditos_inicio' | 'creditos_fin' | 'post_creditos' | 'borrar';
      segundo?: number;
    };

    if (!fileId || !tipo) {
      return reply.code(400).send({ error: 'Faltan parámetros obligatorios (fileId, tipo)' });
    }

    const file = db.prepare('SELECT item_id, episode_id, duration FROM media_files WHERE id = ?').get(fileId) as {
      item_id: number | null;
      episode_id: number | null;
      duration: number;
    } | undefined;

    if (!file) return reply.code(404).send({ error: 'Fichero no encontrado' });

    // Validacion (09/11/2026). La ruta aceptaba cualquier tipo y cualquier segundo: un tipo inventado o una marca de
    // cabecera en una pelicula devolvian 200 y convertian una deteccion automatica en «manual» (confianza 100) sin
    // cambiar nada; un segundo ausente guardaba 0, y uno mayor que la duracion, un rango con el fin antes del inicio.
    const TIPOS_EPISODIO = ['intro_inicio', 'intro_fin', 'creditos_inicio', 'creditos_fin', 'borrar'];
    const TIPOS_PELICULA = ['creditos_inicio', 'creditos_fin', 'post_creditos', 'borrar'];
    if (!file.episode_id && !file.item_id) {
      return reply.code(400).send({ error: 'El fichero no está vinculado a una película o episodio' });
    }
    if (![...TIPOS_EPISODIO, ...TIPOS_PELICULA].includes(tipo)) {
      return reply.code(400).send({ error: `Tipo de marca desconocido: ${String(tipo)}` });
    }
    // En la BD real los ficheros de episodio llevan episode_id y NO item_id.
    if (!(file.episode_id ? TIPOS_EPISODIO : TIPOS_PELICULA).includes(tipo)) {
      const motivo = tipo === 'post_creditos'
        ? 'La escena post-créditos solo se marca en películas'
        : tipo.startsWith('intro_')
          ? 'La cabecera solo se marca en episodios de series'
          : 'Esa marca no sirve para este título';
      return reply.code(400).send({ error: motivo });
    }

    const duracion = file.duration || 0;
    let seg = 0;
    if (tipo !== 'borrar') {
      if (typeof segundo !== 'number' || !Number.isFinite(segundo) || segundo < 0) {
        return reply.code(400).send({ error: 'Indica el segundo exacto de la marca (un número mayor o igual que 0)' });
      }
      if (!(duracion > 0)) return reply.code(400).send({ error: 'No se conoce la duración de este fichero' });
      if (segundo > duracion) {
        return reply.code(400).send({ error: `El segundo ${segundo} pasa de la duración del fichero (${Math.round(duracion)} s)` });
      }
      seg = Math.round(segundo * 10) / 10;
      // Un inicio no puede estar al final del todo: dejaria un rango vacio.
      if ((tipo.endsWith('_inicio') || tipo === 'post_creditos') && seg >= duracion) {
        return reply.code(400).send({ error: 'Esa marca no puede estar al final del fichero' });
      }
    }
    const now = new Date().toISOString();

    // 1. Episodios
    if (file.episode_id) {
      const epId = file.episode_id;
      if (tipo === 'borrar') {
        db.prepare('DELETE FROM skip_ranges WHERE episode_id = ?').run(epId);
        return { ok: true, fileId, tipo, borrado: true };
      }

      if (tipo === 'intro_inicio') {
        const actual = db.prepare('SELECT end_s FROM skip_ranges WHERE episode_id = ? AND kind = ?').get(epId, 'intro') as { end_s: number } | undefined;
        const end_s = actual && actual.end_s > seg ? actual.end_s : Math.min(seg + 60, duracion);
        db.prepare(`
          INSERT INTO skip_ranges (episode_id, kind, start_s, end_s, confidence, created_at)
          VALUES (?, 'intro', ?, ?, 100, ?)
          ON CONFLICT(episode_id, kind) DO UPDATE SET start_s = excluded.start_s, end_s = excluded.end_s, confidence = 100, created_at = excluded.created_at
        `).run(epId, seg, end_s, now);
        return { ok: true, fileId, tipo, tramo: { kind: 'intro', start_s: seg, end_s } };
      }

      if (tipo === 'intro_fin') {
        const actual = db.prepare('SELECT start_s FROM skip_ranges WHERE episode_id = ? AND kind = ?').get(epId, 'intro') as { start_s: number } | undefined;
        const start_s = actual ? actual.start_s : 0;
        if (seg <= start_s) {
          return reply.code(400).send({ error: `El fin de la cabecera (${seg} s) tiene que ser posterior a su inicio (${start_s} s)` });
        }
        db.prepare(`
          INSERT INTO skip_ranges (episode_id, kind, start_s, end_s, confidence, created_at)
          VALUES (?, 'intro', ?, ?, 100, ?)
          ON CONFLICT(episode_id, kind) DO UPDATE SET start_s = excluded.start_s, end_s = excluded.end_s, confidence = 100, created_at = excluded.created_at
        `).run(epId, start_s, seg, now);
        return { ok: true, fileId, tipo, tramo: { kind: 'intro', start_s, end_s: seg } };
      }

      if (tipo === 'creditos_inicio') {
        const actual = db.prepare('SELECT end_s FROM skip_ranges WHERE episode_id = ? AND kind = ?').get(epId, 'credits') as { end_s: number } | undefined;
        const end_s = actual && actual.end_s > seg ? actual.end_s : duracion;
        db.prepare(`
          INSERT INTO skip_ranges (episode_id, kind, start_s, end_s, confidence, created_at)
          VALUES (?, 'credits', ?, ?, 100, ?)
          ON CONFLICT(episode_id, kind) DO UPDATE SET start_s = excluded.start_s, end_s = excluded.end_s, confidence = 100, created_at = excluded.created_at
        `).run(epId, seg, end_s, now);
        return { ok: true, fileId, tipo, tramo: { kind: 'credits', start_s: seg, end_s } };
      }

      if (tipo === 'creditos_fin') {
        const actual = db.prepare('SELECT start_s FROM skip_ranges WHERE episode_id = ? AND kind = ?').get(epId, 'credits') as { start_s: number } | undefined;
        if (actual && actual.start_s >= seg) {
          return reply.code(400).send({ error: `El fin de los créditos (${seg} s) tiene que ser posterior a su inicio (${actual.start_s} s)` });
        }
        const start_s = actual ? actual.start_s : Math.max(0, seg - 60);
        if (!(seg > start_s)) return reply.code(400).send({ error: 'El fin de los créditos no puede estar al principio del fichero' });
        db.prepare(`
          INSERT INTO skip_ranges (episode_id, kind, start_s, end_s, confidence, created_at)
          VALUES (?, 'credits', ?, ?, 100, ?)
          ON CONFLICT(episode_id, kind) DO UPDATE SET start_s = excluded.start_s, end_s = excluded.end_s, confidence = 100, created_at = excluded.created_at
        `).run(epId, start_s, seg, now);
        return { ok: true, fileId, tipo, tramo: { kind: 'credits', start_s, end_s: seg } };
      }
    }

    // 2. Películas
    if (file.item_id) {
      const itemId = file.item_id;
      if (tipo === 'borrar') {
        db.prepare('DELETE FROM pelicula_creditos WHERE item_id = ?').run(itemId);
        return { ok: true, fileId, tipo, borrado: true };
      }

      const peli = db.prepare('SELECT rangos, escenas FROM pelicula_creditos WHERE item_id = ?').get(itemId) as { rangos: string; escenas: string } | undefined;
      let rangos: { start_s: number; end_s: number }[] = [];
      let escenas: { start_s: number; end_s: number }[] = [];

      try { if (peli?.rangos) rangos = JSON.parse(peli.rangos); } catch {}
      try { if (peli?.escenas) escenas = JSON.parse(peli.escenas); } catch {}

      if (tipo === 'creditos_inicio') {
        rangos = [{ start_s: seg, end_s: duracion }];
      } else if (tipo === 'creditos_fin') {
        if (rangos.length) {
          const ultimo = rangos[rangos.length - 1];
          if (seg <= ultimo.start_s) {
            return reply.code(400).send({ error: `El fin de los créditos (${seg} s) tiene que ser posterior a su inicio (${ultimo.start_s} s)` });
          }
          ultimo.end_s = seg;
        } else {
          if (!(seg > 0)) return reply.code(400).send({ error: 'El fin de los créditos no puede estar al principio del fichero' });
          rangos = [{ start_s: Math.max(0, seg - 120), end_s: seg }];
        }
      } else if (tipo === 'post_creditos') {
        if (rangos.length && seg <= rangos[0].start_s) {
          return reply.code(400).send({ error: `La escena post-créditos (${seg} s) tiene que ir después del inicio de los créditos (${rangos[0].start_s} s)` });
        }
        escenas = [{ start_s: seg, end_s: duracion }];
        if (rangos.length && rangos[0].end_s >= seg) {
          rangos[0].end_s = Math.max(rangos[0].start_s, seg - 1);
        }
      }

      db.prepare(`
        INSERT INTO pelicula_creditos (item_id, rangos, escenas, metodo, created_at)
        VALUES (?, ?, ?, 'manual', ?)
        ON CONFLICT(item_id) DO UPDATE SET rangos = excluded.rangos, escenas = excluded.escenas, metodo = 'manual', created_at = excluded.created_at
      `).run(itemId, JSON.stringify(rangos), JSON.stringify(escenas), now);

      return { ok: true, fileId, tipo, pelicula: { rangos, escenas } };
    }

    return reply.code(400).send({ error: 'El fichero no está vinculado a una película o episodio' });
  });

  // Créditos de las películas por el texto que sube; ver creditos-detector.ts.
  app.get('/api/skip/peliculas', async () => ({ job: jobPeliculas, ...resumenPeliculas(), afinado: { job: jobAfinado, ...resumenAfinado() } }));

  // Afinado del inicio de los créditos con el primer negro; ver creditos-afinado.ts. Reversible.
  app.post('/api/skip/peliculas/afinar', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede lanzar el afinado' });
    try {
      return { started: true, total: afinarPeliculas() };
    } catch (err) {
      return reply.code(409).send({ error: (err as Error).message });
    }
  });

  app.post('/api/skip/peliculas/afinar/parar', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede pararlo' });
    return { parando: pararAfinado() };
  });

  app.post('/api/skip/peliculas/afinar/deshacer', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede deshacerlo' });
    if (jobAfinado.running) return reply.code(409).send({ error: 'Hay un afinado en curso: párala antes' });
    return { vueltas: deshacerAfinado() };
  });

  app.post('/api/skip/peliculas/detectar', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede lanzar la detección' });
    const { ids } = (req.body ?? {}) as { ids?: number[] };
    try {
      return { started: true, total: detectarPeliculas(Array.isArray(ids) ? ids.map(Number).filter(Number.isFinite) : undefined) };
    } catch (err) {
      return reply.code(409).send({ error: (err as Error).message });
    }
  });

  app.post('/api/skip/peliculas/parar', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede pararla' });
    return { parando: pararPeliculas() };
  });

  app.get('/api/sessions', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'Solo un administrador' });
    return [...sessions.values()].map((s) => ({
      id: s.id,
      title: s.title,
      mode: s.plan.mode,
      reasons: s.plan.reasons,
      startedAt: new Date(s.startedAt).toISOString(),
      startSeconds: s.startSeconds,
      userId: s.userId,
    }));
  });

  app.delete('/api/sessions/:id', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'Solo un administrador' });
    stopSession((req.params as { id: string }).id);
    return { ok: true };
  });

  app.get('/api/items/:id/extras', async (req) => {
    const id = Number((req.params as { id: string }).id);
    const user = currentUser(req);
    return { extras: itemPermitido(id, user) ? extrasDe(id, user?.id ?? null) : [] };
  });

  /** Por dónde va este perfil en un extra. Aparte de `/api/progress`, que movería el punto de la película. */
  app.post('/api/extras/:id/progress', async (req, reply) => {
    const user = requireUser(req);
    const extra = extraPorId(Number((req.params as { id: string }).id));
    if (!extra || !itemPermitido(extra.item_id, user)) return reply.code(404).send({ error: 'Extra no encontrado' });
    const { position, duration, watched, audio, subtitle } = (req.body ?? {}) as {
      position: number; duration?: number; watched?: boolean; audio?: number | string | null; subtitle?: string | null;
    };
    if (typeof position !== 'number' || !Number.isFinite(position) || position < 0) {
      return reply.code(400).send({ error: 'Falta la posición, o no es un número válido' });
    }
    const duracion = typeof duration === 'number' && duration > 0 ? duration : null;
    const visto = watched ?? Boolean(duracion && position > duracion * 0.9);
    const anterior = db.prepare('SELECT position FROM extras_progreso WHERE user_id = ? AND extra_id = ?').get(user.id, extra.id) as { position: number } | undefined;
    // En pausa se sigue informando con la misma posición: eso no es «alguien viendo algo» (ver /api/progress).
    if (!anterior || watched || Math.abs(position - anterior.position) >= 1) marcarActividad();
    guardarProgresoExtra(user.id, extra.id, {
      position, duration: duracion, watched: visto,
      audio: audio != null ? String(audio) : null,
      subtitle: subtitle !== undefined ? subtitle ?? 'off' : null,
    });
    avanzar({ userId: user.id, itemId: extra.item_id, extraId: extra.id, position, duracion, vista: visto, sesion: sesionDe(req) });
    return { ok: true };
  });

  app.get('/api/items/:id/extras/tmdb', async (req) => {
    const user = requireUser(req);
    const id = Number((req.params as { id: string }).id);
    if (!itemPermitido(id, user)) return { videos: [] };
    return { videos: await extrasTmdb(id) };
  });

  app.post('/api/items/:id/extras/download', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede descargar extras' });
    if (deFuera(req)) return reply.code(403).send({ error: 'Descargar extras a la biblioteca se hace desde la red de casa' });
    const itemId = Number((req.params as { id: string }).id);
    const { youtubeKey, titulo, tipo } = (req.body ?? {}) as { youtubeKey: unknown; titulo: unknown; tipo: unknown };
    if (typeof youtubeKey !== 'string' || typeof titulo !== 'string' || !youtubeKey || !titulo) return reply.code(400).send({ error: 'Faltan parámetros' });
    if (tipo !== undefined && typeof tipo !== 'string') return reply.code(400).send({ error: 'Tipo inválido' });
    const res = await descargarExtraTmdb(itemId, youtubeKey, titulo, (tipo as string | undefined) || 'Featurette');
    return res;
  });

  app.patch('/api/extras/:id', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador' });
    const id = Number((req.params as { id: string }).id);
    const { tipo, titulo } = (req.body ?? {}) as { tipo?: string; titulo?: string };
    if (!tipo && !titulo) return reply.code(400).send({ error: 'Nada que actualizar' });
    if (tipo !== undefined && (typeof tipo !== 'string' || tipo.trim().length === 0 || tipo.length > 50)) return reply.code(400).send({ error: 'Tipo inválido' });
    if (titulo !== undefined && (typeof titulo !== 'string' || titulo.trim().length === 0 || titulo.length > 200)) return reply.code(400).send({ error: 'Título inválido' });
    const ok = actualizarExtra(id, { tipo: tipo?.trim(), titulo: titulo?.trim() });
    return { ok };
  });

  app.post('/api/items/:id/extras/identificar', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador' });
    const id = Number((req.params as { id: string }).id);
    return await identificarExtrasDeItem(id);
  });

  app.post('/api/mantenimiento/extras/identificar', async (req, reply) => {
    const user = requireUser(req);
    if (!user.is_admin) return reply.code(403).send({ error: 'Solo un administrador' });
    return await identificarExtrasBiblioteca();
  });

  app.get('/api/extras/:id/thumb', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const ex = extraPorId(id);
    if (!ex || !itemPermitido(ex.item_id, currentUser(req))) return reply.code(404).send({ error: 'Sin miniatura' });
    const ruta = await miniatura(id);
    if (!ruta) return reply.code(404).send({ error: 'Sin miniatura' });
    return reply
      .header('Content-Type', 'image/jpeg')
      .header('Cache-Control', 'public, max-age=604800')
      .send(createReadStream(ruta));
  });

  /*
   * El extra en crudo, para las aplicaciones sin actualizar. Desde el 16/12/2026 los clientes lo piden como un
   * fichero más, `/api/play/-<id>/…` (ver `fileRow`).
   */
  app.get('/api/extras/:id/stream', async (req, reply) => {
    const extra = extraPorId(Number((req.params as { id: string }).id));
    if (!extra || !itemPermitido(extra.item_id, currentUser(req))) return reply.code(404).send({ error: 'Extra no encontrado' });
    const stat = await statAsync(extra.path).catch(() => null);
    if (!stat) return reply.code(410).send({ error: 'El fichero ya no esta en disco' });

    marcarActividad();
    const mime =
      /\.mkv$/i.test(extra.path) ? 'video/x-matroska' :
      /\.avi$/i.test(extra.path) ? 'video/x-msvideo' :
      /\.mov$/i.test(extra.path) ? 'video/quicktime' : 'video/mp4';
    /*
     * `t`: el extra ya cortado en ese segundo. La tele no sabe buscar dentro de un MKV por HTTP (ver el salto de
     * `/api/play/:fileId/stream`): se quedaba clavada al primer ◀ ▶ (29/10/2026, «12 hombres sin piedad»).
     */
    const desde = Math.max(0, Number((req.query as Record<string, string | undefined>).t ?? 0)) || 0;
    if (desde > 0) {
      const args = [
        '-hide_banner', '-loglevel', 'error', '-nostdin',
        '-ss', String(desde),
        '-i', extra.path,
        '-map', '0:v:0?', '-map', '0:a?',
        '-c', 'copy',
        '-avoid_negative_ts', 'make_zero',
        '-max_muxing_queue_size', '4096',
        '-f', 'matroska', 'pipe:1',
      ];
      let cerrado = false;
      const proc = spawn(config.ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      prioridadDeReproduccion(proc);
      proc.stdout.on('data', () => marcarActividad());
      proc.stderr.on('data', (d) => { if (!cerrado) console.error('[extra-corte]', String(d).trim()); });
      proc.on('error', (e) => console.error('[extra-corte] no arrancó ffmpeg:', e.message));
      const matar = () => {
        if (!cerrado) {
          cerrado = true;
          try { proc.kill('SIGKILL'); } catch {}
        }
      };
      req.raw.on('close', matar);
      reply.raw.on('close', matar);
      return reply.header('Content-Type', 'video/x-matroska').header('Cache-Control', 'no-store').send(proc.stdout);
    }

    reply.header('Accept-Ranges', 'bytes').header('Content-Type', mime);

    const rango = parsearRango(req.headers.range, stat.size);
    if (rango === null) return reply.code(416).header('Content-Range', `bytes */${stat.size}`).send();
    if (rango) {
      const { desde, hasta } = rango;
      const trozo = createReadStream(extra.path, { start: desde, end: hasta });
      cerrarSiInactivo(trozo, reply.raw);
      return reply
        .code(206)
        .header('Content-Range', `bytes ${desde}-${hasta}/${stat.size}`)
        .header('Content-Length', hasta - desde + 1)
        .send(trozo);
    }
    const entero = createReadStream(extra.path);
    cerrarSiInactivo(entero, reply.raw);
    return reply.header('Content-Length', stat.size).send(entero);
  });
}
