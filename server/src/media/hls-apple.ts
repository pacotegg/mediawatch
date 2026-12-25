/*
 * HLS para iPhone, iPad y Safari, con el vídeo ORIGINAL como primera calidad.
 *
 * El HLS de siempre (`hls.ts`) recodifica todo a H.264 de 1080p como mucho, estéreo y sin HDR: es lo que entiende cualquier
 * navegador y el Chromecast. Un aparato de Apple lee HEVC de 10 bits, HDR10, Dolby Vision 8.1 y Dolby Digital (Plus, con Atmos)
 * por hardware, pero solo si el HEVC llega en fMP4 y marcado `hvc1`. Así que aquí el original se trocea SIN recodificar, por
 * sus fotogramas clave, y las calidades menores existen para cuando la línea no da.
 *
 * Los trozos del original no duran todos lo mismo: van de clave en clave. La lista sale del índice del MKV (`indice-mkv.ts`) y
 * ffmpeg escribe un fichero por fotograma clave, así que un trozo es la suma de uno o más de esos ficheros.
 *
 * LA HORA DE CADA TROZO. ffmpeg empieza cada sesión en cero y deja la hora de verdad en la cabecera (`elst`), que por eso sería
 * distinta tras cada salto; pero la lista solo admite una. Se pasa la hora al propio trozo (`tfdt`) y se anula en la cabecera,
 * que queda idéntica en todas las sesiones (medido el 23/12/2026).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { readFile, readdir, rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config.ts';
import { entradaQsv } from './decodificador.ts';
import { anotarConversion, puntosDe } from './cupo.ts';
import { vppSdr } from './tono.ts';
import { clavesDeMkv, type Clave } from './indice-mkv.ts';
import { prioridadDeReproduccion } from './prioridad.ts';
import type { MediaInfo } from './probe.ts';
import { audioArgs, type AudioOptions } from './transcode.ts';
import { MARGEN_CORTE } from './claves.ts';

const RAIZ = join(config.transcodeDir, 'hls-apple');
mkdirSync(RAIZ, { recursive: true });

/** Un trozo del original junta fotogramas clave hasta llegar a esto. */
const SEG_MINIMO = 4;
/** Con claves más separados que esto un salto tardaría demasiado y Safari no guarda bien el ritmo: se recodifica. */
const HUECO_MAXIMO = 12.5;
/** Con fotogramas B, el primero se descodifica antes de mostrarse: su hora saldría negativa en el segundo cero. */
const ADELANTO = 0.2;

export type CapsApple = { hdr10: boolean; ac3: boolean; eac3: boolean; av1?: boolean; nivel6?: boolean };
type Trozo = { t: number; dura: number; desde: number; hasta: number };
export type Peldanyo = {
  nombre: string;
  legible: string;
  original: boolean;
  codec: 'copy' | 'hevc' | 'h264';
  ancho: number;
  alto: number;
  /** Tasa de vídeo en b/s; en el original, la mayor que se ha medido en un trozo. */
  tasa: number;
  media: number;
  codecs: string;
  suplemento?: string;
  rango: 'SDR' | 'PQ' | 'HLG';
  trozos: Trozo[];
};

// --- Qué se puede ofrecer ----------------------------------------------------

const cacheClaves = new Map<string, Promise<Clave[] | null>>();

function clavesDe(ruta: string, bytes: number): Promise<Clave[] | null> {
  const k = `${ruta}|${bytes}`;
  let p = cacheClaves.get(k);
  if (!p) {
    if (cacheClaves.size > 200) cacheClaves.clear();
    p = clavesDeMkv(ruta);
    cacheClaves.set(k, p);
  }
  return p;
}

/** Trozos de un vídeo copiado: de fotograma clave en fotograma clave, juntándolos hasta el mínimo. */
export function trozosDeClaves(claves: Clave[], total: number): Trozo[] | null {
  const utiles = claves.filter((k) => k.t < total - 0.05);
  if (utiles.length < 2) return null;
  // En 113 de 991 películas 4K el sonido sigue hasta 7 min después de la última imagen (medido): la lista acaba con la imagen.
  const duracion = Math.min(total, utiles[utiles.length - 1].t + HUECO_MAXIMO);
  const trozos: Trozo[] = [];
  let desde = 0;
  for (let i = 1; i <= utiles.length; i++) {
    const fin = i === utiles.length ? duracion : utiles[i].t;
    const previo = utiles[i - 1].t;
    if (fin - previo > HUECO_MAXIMO) return null;
    // La lista empieza en cero aunque el primer fotograma llegue un poco después.
    const inicio = desde === 0 ? 0 : utiles[desde].t;
    if (i < utiles.length && fin - inicio < SEG_MINIMO) continue;
    trozos.push({ t: inicio, dura: fin - inicio, desde, hasta: i });
    desde = i;
  }
  return trozos;
}

/** Códec del vídeo original tal como lo pide Apple en la lista, o `null` si sus aparatos no lo leen tal cual. */
function codecOriginal(info: MediaInfo, caps: CapsApple): { codecs: string; suplemento?: string } | null {
  const v = info.video;
  if (!v || !v.nivel || !v.pixFmt) return null;
  if (v.codec === 'hevc') {
    const diez = v.profile === 'Main 10';
    if (!diez && v.profile !== 'Main') return null;
    // Los 4K de nivel 6 (1 de cada 100) lo son de verdad: usan 7 imágenes de referencia y el 5.1 admite 6. Rebajarles la etiqueta
    // los estropeaba («error de decodificación» en 6 de 6; 23/12/2026), así que van solo a quien dice que lee ese nivel.
    if (v.nivel > (caps.nivel6 ? 186 : 156)) return null;
    const codecs = `hvc1.${diez ? '2.4' : '1.6'}.L${v.nivel}.B0`;
    if (!v.dolby) return { codecs };
    // El perfil 8.1 lleva un HDR10 completo debajo. El 5 no: sin Dolby Vision se ve verde y morado.
    if (v.dolby.compatible !== 1) return null;
    return v.dolby.perfil === 8 && v.dolby.nivel
      ? { codecs, suplemento: `dvh1.08.${String(v.dolby.nivel).padStart(2, '0')}/db1p` }
      : { codecs };
  }
  // Solo los aparatos con decodificador de AV1 lo anuncian (iPhone 15 Pro, iPad y Mac con M3 en adelante).
  if (v.codec === 'av1' && caps.av1 && v.profile === 'Main' && !v.dolby && /^yuv420p(10le)?$/.test(v.pixFmt)) {
    return { codecs: `av01.0.${String(v.nivel).padStart(2, '0')}M.${v.pixFmt === 'yuv420p' ? '08' : '10'}` };
  }
  if (v.codec === 'h264' && v.pixFmt === 'yuv420p' && v.nivel <= 52) return { codecs: `avc1.6400${v.nivel.toString(16)}` };
  return null;
}

const ESCALONES = [
  { nombre: '2160', alto: 2160, hevc: 14_000_000, h264: 0 },
  { nombre: '1440', alto: 1440, hevc: 9_000_000, h264: 0 },
  { nombre: '1080', alto: 1080, hevc: 5_000_000, h264: 6_500_000 },
  { nombre: '720', alto: 720, hevc: 2_500_000, h264: 3_000_000 },
  { nombre: '480', alto: 480, hevc: 1_000_000, h264: 1_200_000 },
];

/** Cabe entero en una pantalla 16:9 de ese alto: una panorámica «1080p» mide 1920x816, no 2592x1080. */
function medidas(v: { width: number; height: number }, alto: number) {
  const factor = Math.min(1, alto / v.height, (alto * 16) / 9 / v.width);
  const par = (n: number) => Math.max(2, Math.round((n * factor) / 2) * 2);
  return { ancho: par(v.width), alto: par(v.height) };
}

/** Las calidades de un fichero, de mejor a peor. */
export async function peldanyos(ruta: string, bytes: number, info: MediaInfo, caps: CapsApple): Promise<Peldanyo[]> {
  const v = info.video;
  if (!v || !(info.duration > 0)) return [];
  const salida: Peldanyo[] = [];
  const esHdr = Boolean(v.hdr) || Boolean(v.dolby);
  const original = codecOriginal(info, caps);
  // Un HDR en una pantalla que no lo es va convertido: Safari descarta las calidades HDR y no quedaría ninguna.
  if (original && (!esHdr || caps.hdr10)) {
    const claves = await clavesDe(ruta, bytes);
    const trozos = claves && trozosDeClaves(claves, info.duration);
    if (claves && trozos) {
      let pico = 0;
      for (const x of trozos) {
        const fin = x.hasta < claves.length ? claves[x.hasta].byte : bytes;
        if (x.dura >= 2) pico = Math.max(pico, ((fin - claves[x.desde].byte) * 8) / x.dura);
      }
      const media = Math.round((bytes * 8) / info.duration);
      salida.push({
        nombre: 'original', legible: 'Original', original: true, codec: 'copy', ancho: v.width, alto: v.height,
        tasa: Math.round(Math.max(pico, media)), media, ...original,
        rango: v.hdr === 'HLG' ? 'HLG' : esHdr ? 'PQ' : 'SDR', trozos,
      });
    }
  }
  const hdr = esHdr && caps.hdr10 && v.hdr === 'HDR10';
  // Un solo códec en toda la lista: cambiar de H.264 a HEVC a mitad de película es donde más tropiezan los reproductores.
  const hevc = hdr || v.codec !== 'h264' || (!salida.length && v.height > 1080);
  const paso = pasoFijo(info);
  const total = Math.max(1, Math.ceil(info.duration / paso.dura - 0.001));
  for (const e of ESCALONES) {
    const orig = salida[0]?.original ? salida[0] : null;
    // Entre el original y 1080p solo hay sitio para un 4K más ligero, y solo si el original pesa: por debajo, el 1080p ya va casi igual
    // (de 987 películas 4K, unas 300 pasan de 8,5 Mb/s; 23/12/2026). La gráfica lo hace a 5-7 veces la velocidad de reproducción.
    if (orig && e.alto > 1080 && (e.alto !== 2160 || orig.media < 8_500_000)) continue;
    const m = medidas(v, e.alto);
    // No se agranda. Con margen: 1920x1036 es un 1080p a todos los efectos.
    if (v.height * 1.08 < e.alto && v.width * 1.08 < (e.alto * 16) / 9 && e.nombre !== '480') continue;
    let tasa = hevc ? e.hevc : e.h264;
    if (orig) {
      // Recodificar al mismo tamaño y con más datos que el original solo lo empeora (un 1080p de la biblioteca va a 3 Mb/s).
      // La última se queda siempre, por si el aparato no puede con el original.
      if (m.ancho >= orig.ancho * 0.95 && tasa > orig.media * 0.75 && e.nombre !== '480' && e.nombre !== '2160') continue;
      tasa = Math.max(600_000, Math.min(tasa, Math.round(orig.media * (e.nombre === '2160' ? 0.7 : 0.75))));
    }
    salida.push({
      nombre: e.nombre, legible: e.alto === 2160 ? (salida[0]?.original ? '4K ligera' : '4K') : `${e.nombre}p`, original: false, codec: hevc ? 'hevc' : 'h264', ...m, tasa, media: tasa,
      codecs: hevc ? `hvc1.${hdr ? '2.4' : '1.6'}.L${e.alto > 1080 ? 153 : 123}.B0` : 'avc1.640029',
      rango: hdr ? 'PQ' : 'SDR',
      trozos: Array.from({ length: total }, (_, i) => ({ t: i * paso.dura, dura: Math.min(paso.dura, info.duration - i * paso.dura), desde: i, hasta: i + 1 })),
    });
  }
  return salida;
}

/** Los trozos recodificados duran un número entero de fotogramas (ver `troceado` en hls.ts). */
function pasoFijo(info: MediaInfo) {
  const fps = info.video?.fps && info.video.fps > 0 ? info.video.fps : 24;
  const gop = Math.max(1, Math.round(fps * SEG_MINIMO));
  return { gop, dura: gop / fps };
}

// --- Audio -------------------------------------------------------------------

export type SalidaAudio = { codecs: string; args: string[]; tasa: number };

/**
 * Dolby y AAC pasan tal cual; lo demás se convierte. La misma salida en todas las calidades, para que al cambiar no se corte.
 *
 * `tardio`: el sonido no empieza con la imagen. ffmpeg no puede escribir la cabecera hasta ver el primer sonido y junta los
 * trozos de mientras (medido en 007 al servicio secreto: empieza en 4,1 s), así que se convierte rellenando con silencio.
 */
export function salidaAudio(info: MediaInfo, indice: number, caps: CapsApple, opciones: AudioOptions, retardoMs = 0, tardio = false): SalidaAudio | null {
  const a = info.audio.find((x) => x.streamIndex === indice) ?? info.audio[0];
  if (!a) return null;
  const tocar = opciones.mode !== 'normal' || opciones.normalize || retardoMs !== 0;
  const relleno = 'aresample=async=1:first_pts=0';
  if (!tocar) {
    const copia = tardio ? null : a.codec === 'aac' ? (/HE-AAC/.test(a.profile ?? '') ? 'mp4a.40.5' : 'mp4a.40.2') : a.codec === 'ac3' && caps.ac3 ? 'ac-3' : a.codec === 'eac3' && caps.eac3 ? 'ec-3' : null;
    if (copia) return { codecs: copia, args: ['-c:a', 'copy'], tasa: a.codec === 'aac' ? 384_000 : 768_000 };
    if ((a.channels ?? 2) > 2 && caps.eac3) {
      return { codecs: 'ec-3', args: ['-c:a', 'eac3', '-ac', '6', '-b:a', '640k', '-af', relleno], tasa: 640_000 };
    }
  }
  const plan = { audioAction: 'encode' as const };
  return { codecs: 'mp4a.40.2', args: audioArgs(plan, { ...opciones, downmixStereo: true }, retardoMs).map((x) => x.replace('aresample=async=1', relleno)), tasa: 256_000 };
}

// --- Listas ------------------------------------------------------------------

export function maestra(fileId: number, info: MediaInfo, ps: Peldanyo[], audio: SalidaAudio | null, consulta: string, desde = 0, navegador = false): string {
  const lineas = ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-INDEPENDENT-SEGMENTS'];
  if (desde > 0) lineas.push(`#EXT-X-START:TIME-OFFSET=${desde.toFixed(3)},PRECISE=YES`);
  for (const p of ps) {
    const a = audio?.tasa ?? 0;
    // La tasa del original ya cuenta todas sus pistas de audio.
    // hls.js solo mira el pico, y el de un original es el de su peor trozo (63 Mb/s en una película de 10): nunca lo elegiría.
    // Guarda 30 s por delante, así que le basta con la media y margen.
    const pico = p.original ? (navegador ? Math.min(p.tasa, Math.round(p.media * 1.5)) : p.tasa) : Math.round(p.tasa * 1.1) + a;
    lineas.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${pico},AVERAGE-BANDWIDTH=${p.original ? p.media : p.media + a},CODECS="${[p.codecs, audio?.codecs].filter(Boolean).join(',')}"`
        + (p.suplemento ? `,SUPPLEMENTAL-CODECS="${p.suplemento}"` : '')
        + `,RESOLUTION=${p.ancho}x${p.alto},FRAME-RATE=${(info.video?.fps ?? 24).toFixed(3)},VIDEO-RANGE=${p.rango},CLOSED-CAPTIONS=NONE`,
      `/api/play/${fileId}/apple/${p.nombre}.m3u8${consulta}`,
    );
  }
  return lineas.join('\n') + '\n';
}

export function listaDe(fileId: number, p: Peldanyo, consulta: string): string {
  const lineas = [
    '#EXTM3U', '#EXT-X-VERSION:7',
    `#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...p.trozos.map((x) => x.dura)))}`,
    '#EXT-X-MEDIA-SEQUENCE:0', '#EXT-X-PLAYLIST-TYPE:VOD', '#EXT-X-INDEPENDENT-SEGMENTS',
    `#EXT-X-MAP:URI="/api/play/${fileId}/apple/${p.nombre}/init.mp4${consulta}"`,
  ];
  p.trozos.forEach((x, i) => lineas.push(`#EXTINF:${Math.max(0.001, x.dura).toFixed(6)},`, `/api/play/${fileId}/apple/${p.nombre}/${i}.m4s${consulta}`));
  lineas.push('#EXT-X-ENDLIST');
  return lineas.join('\n') + '\n';
}

// --- La hora de los trozos ---------------------------------------------------

type Horario = Map<number, number>;

function* cajas(b: Buffer, desde: number, hasta: number): Generator<{ tipo: string; ini: number; datos: number; fin: number }> {
  for (let p = desde; p + 8 <= hasta; ) {
    let n = b.readUInt32BE(p);
    let datos = p + 8;
    if (n === 1) { n = Number(b.readBigUInt64BE(p + 8)); datos = p + 16; }
    if (n < 8 || p + n > hasta) return;
    yield { tipo: b.toString('latin1', p + 4, p + 8), ini: p, datos, fin: p + n };
    p += n;
  }
}

/**
 * Saca de la cabecera cuánto hay que sumar a cada pista y anula ahí esa corrección. Devuelve la cabecera ya neutra, igual para
 * todas las sesiones de una misma calidad.
 */
export function cabeceraNeutra(original: Buffer): { init: Buffer; horario: Horario } {
  const init = Buffer.from(original);
  const horario: Horario = new Map();
  let escalaPelicula = 1000;
  for (const c of cajas(init, 0, init.length)) {
    if (c.tipo !== 'moov') continue;
    for (const m of cajas(init, c.datos, c.fin)) {
      if (m.tipo === 'mvhd') escalaPelicula = init.readUInt32BE(m.datos + (init[m.datos] === 1 ? 20 : 12));
      if (m.tipo !== 'trak') continue;
      let pista = 0;
      let escala = 1;
      let edts: { ini: number; datos: number; fin: number } | null = null;
      for (const t of cajas(init, m.datos, m.fin)) {
        if (t.tipo === 'tkhd') pista = init.readUInt32BE(t.datos + (init[t.datos] === 1 ? 20 : 12));
        if (t.tipo === 'edts') edts = t;
        if (t.tipo === 'mdia') for (const h of cajas(init, t.datos, t.fin)) if (h.tipo === 'mdhd') escala = init.readUInt32BE(h.datos + (init[h.datos] === 1 ? 20 : 12));
      }
      let suma = 0;
      if (edts) {
        for (const e of cajas(init, edts.datos, edts.fin)) {
          if (e.tipo !== 'elst') continue;
          const v1 = init[e.datos] === 1;
          const cuantas = init.readUInt32BE(e.datos + 4);
          let p = e.datos + 8;
          for (let i = 0; i < cuantas; i++) {
            const dura = v1 ? Number(init.readBigUInt64BE(p)) : init.readUInt32BE(p);
            const donde = v1 ? Number(init.readBigInt64BE(p + 8)) : init.readInt32BE(p + 4);
            // -1 es un hueco al principio (la hora a la que empieza la sesión); el resto, dónde empieza el medio.
            if (donde === -1) suma += Math.round((dura * escala) / escalaPelicula);
            else { suma -= donde; break; }
            p += v1 ? 20 : 12;
          }
        }
      }
      horario.set(pista, suma + Math.round(ADELANTO * escala));
    }
  }
  return { init: sinEdiciones(init), horario };
}

/** Quita las cajas `edts` rehaciendo los tamaños: su largo cambia de una sesión a otra y la cabecera tiene que ser la misma. */
function sinEdiciones(b: Buffer): Buffer {
  const limpiar = (desde: number, hasta: number): Buffer[] => {
    const partes: Buffer[] = [];
    for (const c of cajas(b, desde, hasta)) {
      if (c.tipo === 'edts') continue;
      if (c.tipo === 'moov' || c.tipo === 'trak') {
        const dentro = Buffer.concat(limpiar(c.datos, c.fin));
        const cab = Buffer.from(b.subarray(c.ini, c.ini + 8));
        cab.writeUInt32BE(dentro.length + 8, 0);
        partes.push(cab, dentro);
      } else partes.push(b.subarray(c.ini, c.fin));
    }
    return partes;
  };
  return Buffer.concat(limpiar(0, b.length));
}

/** Escribe la hora absoluta en cada fragmento. `sidx` se anula: llevaría la hora vieja. */
export function ponerHora(trozo: Buffer, horario: Horario): Buffer {
  for (const c of cajas(trozo, 0, trozo.length)) {
    if (c.tipo === 'sidx') trozo.write('free', c.ini + 4, 'latin1');
    if (c.tipo !== 'moof') continue;
    for (const t of cajas(trozo, c.datos, c.fin)) {
      if (t.tipo !== 'traf') continue;
      let pista = 0;
      for (const x of cajas(trozo, t.datos, t.fin)) {
        if (x.tipo === 'tfhd') pista = trozo.readUInt32BE(x.datos + 4);
        if (x.tipo !== 'tfdt') continue;
        const suma = horario.get(pista) ?? 0;
        if (trozo[x.datos] === 1) {
          const v = trozo.readBigUInt64BE(x.datos + 4) + BigInt(suma);
          trozo.writeBigUInt64BE(v > 0n ? v : 0n, x.datos + 4);
        } else trozo.writeUInt32BE(Math.max(0, trozo.readUInt32BE(x.datos + 4) + suma) >>> 0, x.datos + 4);
      }
    }
  }
  return trozo;
}

// --- Sesiones de ffmpeg ------------------------------------------------------

export type PeticionApple = {
  fileId: number;
  path: string;
  info: MediaInfo;
  peldanyo: Peldanyo;
  audioStreamIndex: number;
  audio: SalidaAudio | null;
  dispositivo?: string;
};

type Sesion = {
  clave: string;
  fileId: number;
  dispositivo?: string;
  dir: string;
  proc: ChildProcess;
  /** Primer fichero que escribe. */
  desde: number;
  ultimo: number;
  borradoHasta: number;
  ultimoUso: number;
  muerta: boolean;
  horario: Promise<Horario> | null;
};

const sesiones = new Map<string, Sesion>();
const CADUCIDAD_MS = 90_000;
/** Cuántos trozos por delante de ffmpeg se esperan antes de dar la petición por un salto. */
const ALCANCE = 4;
/** Lo ya enviado que se conserva por si el reproductor lo vuelve a pedir (retroceder 10 s, reintentar). */
const CONSERVAR = 12;
let contador = 0;

const vivo = (s: Sesion) => s.proc.exitCode === null && s.proc.signalCode === null;
const claveDe = (p: PeticionApple) => [p.fileId, p.peldanyo.nombre, p.peldanyo.rango, p.audioStreamIndex, p.audio?.args.join(' ') ?? '', p.dispositivo ?? ''].join('|');

function matar(s: Sesion) {
  s.muerta = true;
  if (sesiones.get(s.clave) === s) sesiones.delete(s.clave);
  const limpiar = () => void rm(s.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => undefined);
  // Windows no deja borrar lo que ffmpeg tiene abierto: se espera a que acabe.
  if (vivo(s)) { s.proc.once('close', limpiar); s.proc.kill('SIGKILL'); } else limpiar();
}

setInterval(() => {
  const ahora = Date.now();
  for (const s of [...sesiones.values()]) if (ahora - s.ultimoUso > CADUCIDAD_MS) matar(s);
}, 30_000).unref();

function argumentos(p: PeticionApple, fichero: number, dir: string, prueba: boolean): string[] {
  const { info, peldanyo } = p;
  const trozo = peldanyo.trozos.find((x) => x.desde === fichero) ?? peldanyo.trozos[0];
  const copia = peldanyo.codec === 'copy';
  // Copiando, se pide un poco DESPUÉS del fotograma clave: justo en él, ffmpeg cae en el anterior (ver claves.ts).
  const ss = fichero > 0 ? trozo.t + (copia ? MARGEN_CORTE : 0) : 0;
  const ultimo = peldanyo.trozos[peldanyo.trozos.length - 1];
  const fin = ultimo.t + ultimo.dura;
  const carpeta = dir.replaceAll('\\', '/');
  const { gop } = pasoFijo(info);
  const esQsv = config.hwaccel === 'qsv';
  const entrada = !copia && esQsv ? entradaQsv(info.video?.codec, ss > 0) : { antes: [], filtro: '' };
  const hdr = peldanyo.rango !== 'SDR';
  const kb = (n: number) => `${Math.round(n / 1000)}k`;
  const tasa = ['-b:v', kb(peldanyo.tasa), '-maxrate', kb(peldanyo.tasa), '-bufsize', kb(peldanyo.tasa * 2)];
  const hevc = peldanyo.codec === 'hevc';
  let video: string[];
  if (copia) {
    video = ['-c:v', 'copy', ...(info.video?.codec === 'hevc' ? ['-tag:v', 'hvc1'] : []), '-strict', 'unofficial'];
  } else if (esQsv) {
    const medidasVpp = [`w=${peldanyo.ancho}`, `h=${peldanyo.alto}`];
    video = [
      '-vf', `${entrada.filtro}${hdr ? `vpp_qsv=${medidasVpp.join(':')}:format=p010` : vppSdr(medidasVpp, Boolean(info.video?.hdr) && config.tonemap)}`,
      '-c:v', hevc ? 'hevc_qsv' : 'h264_qsv', '-preset', 'veryfast', ...tasa, '-look_ahead', '0',
      '-profile:v', hevc ? (hdr ? 'main10' : 'main') : 'high', '-g', String(gop), '-forced_idr', '1',
    ];
  } else {
    const familia = config.hwaccel === 'nvenc' ? 'nvenc' : config.hwaccel === 'amf' ? 'amf' : null;
    video = [
      '-vf', `scale=${peldanyo.ancho}:${peldanyo.alto},format=${hdr ? (familia ? 'p010le' : 'yuv420p10le') : 'yuv420p'}`,
      '-c:v', familia ? `${hevc ? 'hevc' : 'h264'}_${familia}` : hevc ? 'libx265' : 'libx264',
      ...(familia === 'nvenc' ? ['-preset', 'p4', '-forced-idr', '1'] : familia === 'amf' ? ['-quality', 'speed'] : ['-preset', 'veryfast', '-sc_threshold', '0', '-keyint_min', String(gop)]),
      ...tasa, '-g', String(gop),
    ];
  }
  if (hevc) video.push('-tag:v', 'hvc1');
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    // Copiar va a más de 100x: sin freno, cada salto dejaría la película entera en C:.
    // Recodificando, seguía hasta el final con la película en pausa y la gráfica ocupada (visto: 15 min seguidos).
    ...(!prueba ? ['-readrate', copia ? '2' : '3', '-readrate_initial_burst', copia ? '60' : '90'] : []),
    ...(ss > 0 ? ['-ss', ss.toFixed(6)] : []),
    ...entrada.antes,
    '-i', p.path,
    ...(prueba ? ['-t', '2'] : copia ? ['-t', (fin - ss).toFixed(3)] : []),
    '-map', '0:v:0', ...(p.audio ? ['-map', `0:${p.audioStreamIndex}`] : []),
    '-sn', '-dn', '-map_chapters', '-1', '-map_metadata', '-1',
    ...video, ...(p.audio?.args ?? []),
    // Al saltar, el sonido copiado saldría desde el fotograma clave anterior: hasta 10 s repetidos.
    ...(!copia ? ['-copypriorss:a', '0'] : []),
    '-max_muxing_queue_size', '4096',
    '-avoid_negative_ts', 'disabled',
    '-output_ts_offset', ss.toFixed(6),
    // Un objetivo ínfimo hace que corte en TODOS los fotogramas clave: un fichero por cada uno.
    '-f', 'hls', '-hls_time', '0.001', '-hls_playlist_type', 'vod', '-hls_segment_type', 'fmp4',
    '-hls_flags', 'independent_segments+temp_file', '-hls_list_size', '0',
    '-start_number', String(fichero), '-hls_fmp4_init_filename', 'init.mp4',
    // Con barras de Windows, ffmpeg no reconoce la carpeta y deja init.mp4 en la del servidor.
    '-hls_segment_filename', `${carpeta}/%d.m4s`, `${carpeta}/interna.m3u8`,
  ];
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

function lanzar(p: PeticionApple, fichero: number, prueba = false): Sesion {
  const clave = claveDe(p) + (prueba ? '|cabecera' : '');
  const anterior = sesiones.get(clave);
  if (anterior) matar(anterior);
  const dir = join(RAIZ, `${p.fileId}-${p.peldanyo.nombre}-${process.pid}-${++contador}`);
  mkdirSync(dir, { recursive: true });
  const proc = spawn(config.ffmpeg, argumentos(p, fichero, dir, prueba), { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, ...(prueba ? { timeout: 60_000 } : {}) });
  prioridadDeReproduccion(proc);
  if (p.peldanyo.codec !== 'copy') anotarConversion(proc, puntosDe(p.info.video, p.peldanyo.alto), p.dispositivo);
  const s: Sesion = { clave, fileId: p.fileId, dispositivo: p.dispositivo, dir, proc, desde: fichero, ultimo: fichero - 1, borradoHasta: fichero, ultimoUso: Date.now(), muerta: false, horario: null };
  let errores = '';
  proc.stderr!.on('data', (d) => { errores = (errores + d.toString()).slice(-1500); });
  proc.on('error', (e) => { s.muerta = true; console.error('[hls-apple] no arrancó ffmpeg:', e.message); });
  proc.on('close', (code) => { if (code && !s.muerta) console.error(`[hls-apple] ffmpeg salió con ${code}: ${errores.trim()}`); });
  sesiones.set(clave, s);
  return s;
}

/** Espera a que ffmpeg deje listo un fichero (escribe a un temporal y renombra: si existe, está entero). */
async function esperarFichero(s: Sesion, nombre: string, hasta: number): Promise<Buffer> {
  for (;;) {
    const acabado = s.muerta || !vivo(s);
    const datos = await readFile(join(s.dir, nombre)).catch(() => null);
    if (datos?.length) return datos;
    if (acabado) throw new Error('La conversión terminó sin producir ese trozo');
    if (Date.now() > hasta) throw new Error('El trozo tardó demasiado en prepararse');
    await esperar(60);
  }
}

/** `init.mp4` no se escribe con temporal: solo está completo cuando ya existe el primer trozo. */
async function cabeceraDe(s: Sesion, hasta: number) {
  await esperarFichero(s, `${s.desde}.m4s`, hasta);
  return cabeceraNeutra(await esperarFichero(s, 'init.mp4', hasta));
}

const cabeceras = new Map<string, Promise<Buffer>>();

/** La cabecera de una calidad. Es la misma para todas las sesiones, así que se hace una vez con medio segundo de vídeo. */
export function cabecera(p: PeticionApple): Promise<Buffer> {
  const k = `${claveDe({ ...p, dispositivo: undefined })}|${p.path}|${p.peldanyo.media}`;
  let c = cabeceras.get(k);
  if (!c) {
    if (cabeceras.size > 200) cabeceras.clear();
    c = (async () => {
      const s = lanzar(p, 0, true);
      try { return (await cabeceraDe(s, Date.now() + 40_000)).init; } finally { matar(s); }
    })();
    cabeceras.set(k, c);
    c.catch(() => cabeceras.delete(k));
  }
  return c;
}

async function ultimoEscrito(s: Sesion): Promise<number> {
  let max = s.ultimo;
  for (const f of await readdir(s.dir).catch(() => [] as string[])) {
    if (f.endsWith('.m4s')) max = Math.max(max, parseInt(f, 10) || 0);
  }
  return (s.ultimo = max);
}

/** Un trozo listo para enviar; si hay que saltar, reinicia ffmpeg en él. */
export async function trozo(p: PeticionApple, n: number, esperaMs = 40_000, reintento = false): Promise<Buffer> {
  const x = p.peldanyo.trozos[n];
  const k = claveDe(p);
  const limite = Date.now() + esperaMs;
  let s = sesiones.get(k);
  if (s) {
    const escrito = await ultimoEscrito(s);
    const tope = p.peldanyo.trozos[Math.max(0, p.peldanyo.trozos.findIndex((y) => y.hasta > escrito)) + ALCANCE]?.hasta ?? Infinity;
    const alcanza = vivo(s) ? x.hasta <= tope : x.hasta - 1 <= escrito;
    if (s.muerta || x.desde < s.borradoHasta || !alcanza) s = undefined;
  }
  // Mientras se miraba el disco, otra petición ha podido arrancar la sesión buena.
  s ??= sesiones.get(k)?.desde === x.desde ? sesiones.get(k)! : lanzar(p, x.desde);
  s.ultimoUso = Date.now();
  try {
    s.horario ??= cabeceraDe(s, limite).then((c) => c.horario);
    const horario = await s.horario;
    const partes: Buffer[] = [];
    for (let i = x.desde; i < x.hasta; i++) partes.push(await esperarFichero(s, `${i}.m4s`, limite));
    s.ultimoUso = Date.now();
    void podar(s, p, n);
    return ponerHora(partes.length === 1 ? partes[0] : Buffer.concat(partes), horario);
  } catch (err) {
    const caidaSola = !s.muerta;
    if (caidaSola) matar(s);
    if (caidaSola && !reintento && limite - Date.now() > 3_000) return trozo(p, n, limite - Date.now(), true);
    throw err;
  }
}

/** Lo ya visto se va borrando de la carpeta temporal: un 4K entero son varios GB. */
async function podar(s: Sesion, p: PeticionApple, n: number) {
  const hasta = p.peldanyo.trozos[n - CONSERVAR]?.desde ?? 0;
  const desde = s.borradoHasta;
  if (hasta <= desde) return;
  s.borradoHasta = hasta;
  for (let i = desde; i < hasta; i++) await unlink(join(s.dir, `${i}.m4s`)).catch(() => undefined);
}

/** `fileId` sin decir: todas las del aparato («parar» desde Actividad). */
export function cerrarApple(dispositivo: string | undefined, fileId?: number) {
  for (const s of [...sesiones.values()]) if (s.dispositivo === dispositivo && (fileId === undefined || s.fileId === fileId)) matar(s);
}
