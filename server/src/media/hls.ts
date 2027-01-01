/**
 * HLS con bitrate adaptativo.
 *
 * La reproducción normal es una tubería de MP4 fragmentado: una sola conexión,
 * una sola calidad. En la red de casa va perfecta, pero fuera —por Tailscale, o
 * con datos del móvil— basta con que la línea baje un momento para que se corte
 * y haya que volver a empezar.
 *
 * Con HLS el vídeo se parte en trozos de 4 segundos y se ofrecen tres calidades.
 * Eso arregla dos cosas a la vez:
 *  - si la red baja, el reproductor se pasa solo a una calidad menor;
 *  - si un trozo falla, se reintenta ese trozo, no la película entera.
 *
 * Dos decisiones que hacen que esto funcione de verdad:
 *
 * 1. **La lista de reproducción se calcula entera de antemano.** Se sabe la
 *    duración, así que se pueden enumerar todos los trozos desde el principio y
 *    el reproductor puede saltar a donde quiera al instante. Los trozos se
 *    fabrican cuando alguien los pide, no antes.
 * 2. **Los cortes caen en un número entero de fotogramas**, igual en las tres
 *    calidades. Sin eso, al cambiar de calidad los trozos no encajan y se oye
 *    el salto; ver `troceado()` para por qué no vale pedirlos por tiempo.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { prioridadDeReproduccion } from './prioridad.ts';
import { entradaQsv } from './decodificador.ts';
import { anotarConversion, MENSAJE_OCUPADO, puntosDe } from './cupo.ts';
import { anotarAveria, cpuLibre, filtroCpu, graficaAveriada, ocuparCpu, usaGrafica, vigilarGrafica } from './respaldo-cpu.ts';
import { vppSdr } from './tono.ts';
import { filtroTexto, grafoImagen, NOMBRE_SRT, srtDesde, type Quemado } from './subtitulo-quemado.ts';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config.ts';
import type { MediaInfo } from './probe.ts';
import type { AudioOptions } from './transcode.ts';

/** Duración objetivo de cada trozo. Cuatro segundos es el punto medio habitual:
 *  más corto reacciona antes a la caída de red pero multiplica las peticiones. */
const SEG_OBJETIVO = 4;

/**
 * Duración real de un trozo, redondeada a un número entero de fotogramas.
 *
 * Esto no es una manía: h264_qsv **ignora `-force_key_frames`** (medido: pedía
 * cortes cada 4 s y salían trozos de 10,677 s, que son los 256 fotogramas de su
 * GOP por defecto). La única forma de mandar es fijar el GOP en fotogramas con
 * `-g` y `-forced_idr`, y entonces el trozo dura GOP/fps exactos. A 24000/1001
 * son 96 fotogramas = 4,004 s, no 4,000: si la lista dijera 4,000 el desfase
 * acumulado a lo largo de una película de dos horas rompería los saltos.
 */
export function troceado(info: MediaInfo) {
  const fps = info.video?.fps && info.video.fps > 0 ? info.video.fps : 24;
  const gop = Math.max(1, Math.round(fps * SEG_OBJETIVO));
  return { fps, gop, duracion: gop / fps };
}

const RAIZ = join(config.transcodeDir, 'hls');
mkdirSync(RAIZ, { recursive: true });

export type Calidad = { nombre: string; alto: number; bitrate: number; nombreLegible: string };

/*
 * Escalera de calidades. Los bitrates son de vídeo; el audio va aparte y es el
 * mismo en las tres, para que al cambiar de calidad no se corte el sonido.
 */
export const CALIDADES: Calidad[] = [
  { nombre: 'alta', alto: 1080, bitrate: 6_000_000, nombreLegible: '1080p' },
  { nombre: 'media', alto: 720, bitrate: 3_000_000, nombreLegible: '720p' },
  { nombre: 'baja', alto: 480, bitrate: 1_200_000, nombreLegible: '480p' },
];

/*
 * Las que se eligen a mano en la ficha (`kbps=` en la lista maestra). No entran en la escalera: quien pide 720p a 2,5 Mb/s
 * quiere eso y no que el reproductor suba por su cuenta.
 */
const ELEGIBLES: Calidad[] = ([[1080, 12_000], [1080, 8_000], [1080, 5_000], [720, 4_000], [720, 2_500], [480, 1_500]] as const)
  .map(([alto, kbps]) => ({ nombre: `${alto}p${kbps}`, alto, bitrate: kbps * 1000, nombreLegible: `${alto}p` }));

export const calidadDeNombre = (nombre: string) => [...CALIDADES, ...ELEGIBLES].find((c) => c.nombre === nombre);

const AUDIO_BITRATE = 128_000;

/** No se ofrece más alto que el original: subir de escala no añade detalle. */
export function escalera(info: MediaInfo, maxAlto = Infinity, kbps = 0): Calidad[] {
  const alto = info.video?.height ?? 1080;
  if (kbps > 0) {
    const caben = ELEGIBLES.filter((c) => c.alto <= maxAlto && c.bitrate <= kbps * 1000);
    // Una panorámica de 1920x800 es un 1080p: se mira también el ancho.
    const comoDe = Math.max(alto, ((info.video?.width ?? 0) * 9) / 16);
    return [caben.find((c) => c.alto <= comoDe * 1.08) ?? ELEGIBLES[ELEGIBLES.length - 1]];
  }
  // Con margen: un 1036p (2,40:1 en 1920) es un 1080p a todos los efectos.
  // `maxAlto`: tope que pide el cliente (el Chromecast fuera de casa elegía 1080p y se cortaba por falta de subida).
  const utiles = CALIDADES.filter((c) => c.alto <= alto * 1.08 && c.alto <= maxAlto);
  return utiles.length > 0 ? utiles : [CALIDADES[CALIDADES.length - 1]];
}

/**
 * Tamaño de salida de un peldaño. El de 1080p cabe entero en 1920x1080: fijar solo el alto daba 2592x1080 y H.264 nivel
 * 5.0 en una panorámica 4K, anunciado como 4.1, y el Chromecast se quedaba en 720p (22/12/2026).
 */
function dimensiones(info: MediaInfo, c: Calidad): { ancho: number; alto: number } {
  const v = info.video;
  if (!v) return { ancho: 0, alto: c.alto };
  const alto = Math.min(c.alto, v.height);
  const ancho = Math.round((v.width * alto) / v.height / 2) * 2;
  return ancho > 1920 ? { ancho: 1920, alto: Math.round((v.height * 1920) / v.width / 2) * 2 } : { ancho, alto };
}

export function numeroDeSegmentos(duracion: number, paso: number) {
  return Math.max(1, Math.ceil(duracion / paso));
}

/**
 * Sonido envolvente para el Chromecast (`surround=1`).
 *
 * El HLS normal lleva AAC estéreo porque va a un navegador. Un Chromecast
 * conectado a una tele o una barra que descodifique Dolby pasa AC3 y DD+ tal
 * cual por HDMI, así que si la pista original ya es AC3 o DD+ **se copia**
 * —y un DD+ con Atmos llega con su Atmos— y si es otra cosa (DTS, TrueHD) se
 * convierte a DD+ 5.1. Solo entra cuando el cliente lo pide, porque en un
 * aparato que no lo descodifica el resultado es silencio.
 */
export function audioEnvolvente(info: MediaInfo, audioStreamIndex: number, surround: boolean): { codec: string; canales: number; copiar: boolean } | null {
  if (!surround) return null;
  const pista = info.audio.find((a) => a.streamIndex === audioStreamIndex) ?? info.audio[0];
  if (!pista || (pista.channels ?? 2) <= 2) return null;
  if (pista.codec === 'ac3' || pista.codec === 'eac3') return { codec: pista.codec, canales: pista.channels ?? 6, copiar: true };
  return { codec: 'eac3', canales: 6, copiar: false };
}

const SURROUND_BITRATE = 640_000;

export function listaMaestra(fileId: number, info: MediaInfo, consulta: string, envolvente: { codec: string } | null = null, maxAlto = Infinity, kbps = 0) {
  const lineas = ['#EXTM3U', '#EXT-X-VERSION:6', '#EXT-X-INDEPENDENT-SEGMENTS'];
  if (envolvente) {
    const codecAudio = envolvente.codec === 'ac3' ? 'ac-3' : 'ec-3';
    for (const c of escalera(info, maxAlto, kbps)) {
      const { ancho, alto } = dimensiones(info, c);
      lineas.push(
        `#EXT-X-STREAM-INF:BANDWIDTH=${c.bitrate + SURROUND_BITRATE},RESOLUTION=${ancho}x${alto},CODECS="avc1.640029,${codecAudio}",NAME="${c.nombreLegible} 5.1"`,
        `/api/play/${fileId}/hls/${c.nombre}.m3u8${consulta}`,
      );
    }
    // Variantes estéreo (AAC) de respaldo: si el cliente (Chromecast Web Receiver / navegador)
    // no soporta decodificación de Dolby por MediaSource Extensions (MSE), Shaka Player
    // salta a la pista estéreo en vez de fallar y cerrar la emisión.
    const paramsSinSurround = new URLSearchParams(consulta.startsWith('?') ? consulta.slice(1) : consulta);
    paramsSinSurround.delete('surround');
    const qEstereo = paramsSinSurround.toString() ? `?${paramsSinSurround.toString()}` : '';
    for (const c of escalera(info, maxAlto, kbps)) {
      const { ancho, alto } = dimensiones(info, c);
      lineas.push(
        `#EXT-X-STREAM-INF:BANDWIDTH=${c.bitrate + AUDIO_BITRATE},RESOLUTION=${ancho}x${alto},CODECS="avc1.640029,mp4a.40.2",NAME="${c.nombreLegible}"`,
        `/api/play/${fileId}/hls/${c.nombre}.m3u8${qEstereo}`,
      );
    }
  } else {
    for (const c of escalera(info, maxAlto, kbps)) {
      const { ancho, alto } = dimensiones(info, c);
      lineas.push(
        `#EXT-X-STREAM-INF:BANDWIDTH=${c.bitrate + AUDIO_BITRATE},RESOLUTION=${ancho}x${alto},CODECS="avc1.640029,mp4a.40.2",NAME="${c.nombreLegible}"`,
        `/api/play/${fileId}/hls/${c.nombre}.m3u8${consulta}`,
      );
    }
  }
  return lineas.join('\n') + '\n';
}

export function listaDeCalidad(fileId: number, calidad: string, info: MediaInfo, consulta: string) {
  const { duracion: paso } = troceado(info);
  const duracion = info.duration;
  const total = numeroDeSegmentos(duracion, paso);
  const lineas = [
    '#EXTM3U',
    '#EXT-X-VERSION:6',
    `#EXT-X-TARGETDURATION:${Math.ceil(paso)}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    '#EXT-X-INDEPENDENT-SEGMENTS',
  ];
  for (let i = 0; i < total; i++) {
    const dura = i === total - 1 ? duracion - i * paso : paso;
    lineas.push(`#EXTINF:${Math.max(0.001, dura).toFixed(6)},`, `/api/play/${fileId}/hls/${calidad}/${i}.ts${consulta}`);
  }
  lineas.push('#EXT-X-ENDLIST');
  return lineas.join('\n') + '\n';
}

// --- Sesiones ---------------------------------------------------------------

type Sesion = {
  clave: string;
  dir: string;
  proc: ChildProcess;
  desde: number;
  ultimoUso: number;
  muerta: boolean;
  dispositivo?: string;
  cpu: boolean;
  /** La gráfica dejó de leer vídeo: hay que repetirla con el procesador. */
  sinImagen: boolean;
  /** Primer trozo que ya no hace (solo si se convierte hasta donde llegan los subtítulos que hay). */
  acaba: number;
};

const sesiones = new Map<string, Sesion>();

/** Cuántos trozos por delante puede ir ffmpeg antes de que valga la pena esperarle
 *  en vez de reiniciarlo en otro punto. */
const ALCANCE = 3;
const CADUCIDAD_MS = 90_000;

function ultimoSegmentoEnDisco(dir: string, desde: number): number {
  try {
    const archivos = readdirSync(dir);
    let max = desde - 1;
    for (const f of archivos) {
      if (f.endsWith('.ts')) {
        const n = parseInt(f, 10);
        if (!Number.isNaN(n) && n > max) max = n;
      }
    }
    return max;
  } catch {
    return desde - 1;
  }
}

const vivo = (s: Sesion) => s.proc.exitCode === null && s.proc.signalCode === null;
const rutaSegmento = (dir: string, n: number) => join(dir, `${n}.ts`);

function matar(s: Sesion) {
  s.muerta = true;
  try {
    s.proc.kill('SIGKILL');
  } catch {
    /* ya estaba muerto */
  }
  sesiones.delete(s.clave);
  try {
    rmSync(s.dir, { recursive: true, force: true });
  } catch {
    /* lo borrará la próxima limpieza */
  }
}

setInterval(() => {
  const ahora = Date.now();
  for (const s of sesiones.values()) if (ahora - s.ultimoUso > CADUCIDAD_MS) matar(s);
}, 30_000).unref();

export type PeticionSegmento = {
  fileId: number;
  path: string;
  info: MediaInfo;
  calidad: Calidad;
  segmento: number;
  audioStreamIndex: number;
  audioOptions: AudioOptions;
  audioDelayMs?: number;
  /** AC3/DD+ 5.1 en vez de AAC estéreo: para un Chromecast con Dolby detrás. */
  surround?: boolean;
  /** El subtítulo que se dibuja sobre la imagen. */
  quemado?: Quemado;
  /** Token de sesión del aparato que pide el trozo, para poder cortarlo desde Actividad. */
  dispositivo?: string;
};

// El aparato va en la clave: dos personas viendo la misma película con los mismos ajustes compartían
// ffmpeg, y cuando una saltaba o cerraba, `arrancar`/`cerrarSesiones` se llevaba por delante el de la otra.
function clave(p: PeticionSegmento) {
  const a = p.audioOptions;
  return [p.fileId, p.calidad.nombre, p.audioStreamIndex, a.mode, a.downmixStereo, a.normalize, p.audioDelayMs ?? 0, p.surround ? 's' : '', ...(p.quemado ? [p.quemado.id, p.quemado.desfase] : []), p.dispositivo ?? ''].join('|');
}

export function argumentos(p: PeticionSegmento, desde: number, dir: string, cpu = false): string[] {
  const qsv = config.hwaccel === 'qsv' && !cpu;
  const { gop, duracion: paso } = troceado(p.info);
  const { ancho, alto } = dimensiones(p.info, p.calidad);
  const bitrate = String(Math.round(p.calidad.bitrate / 1000)) + 'k';

  /*
   * HLS siempre en H.264, aunque `transcodeCodec` sea 'hevc': la lista maestra anuncia `avc1` y lo usan el Chromecast
   * (receptor por defecto, sin HEVC en los de 3.ª gen) y hls.js en el navegador. Con HEVC aquí, los trozos no
   * casaban con lo anunciado (Chromecast HD «receptor parado por error», 20/11/2026).
   */
  const isHevc = false;
  const entrada = entradaQsv(p.info.video?.codec, desde > 0);
  let video: string[];
  if (qsv) {
    const encoder = isHevc ? 'hevc_qsv' : 'h264_qsv';
    video = [
      '-vf', `${entrada.filtro}${vppSdr([`w=${ancho}`, `h=${alto}`], Boolean(p.info.video?.hdr) && config.tonemap)}`,
      '-c:v', encoder,
      '-preset', 'veryfast',
      '-b:v', bitrate,
      '-maxrate', bitrate,
      '-bufsize', String(Math.round(p.calidad.bitrate / 500)) + 'k',
      '-look_ahead', '0',
      ...(isHevc ? [] : ['-profile:v', 'high']),
      '-g', String(gop),
      '-forced_idr', '1',
    ];
  } else if (config.hwaccel === 'nvenc') {
    const encoder = isHevc ? 'hevc_nvenc' : 'h264_nvenc';
    video = [
      '-vf', `scale=${ancho || -2}:${alto}`,
      '-c:v', encoder,
      '-preset', 'p4',
      '-b:v', bitrate,
      '-maxrate', bitrate,
      '-bufsize', String(Math.round(p.calidad.bitrate / 500)) + 'k',
      '-g', String(gop),
      '-forced_idr', '1',
    ];
  } else if (config.hwaccel === 'amf') {
    const encoder = isHevc ? 'hevc_amf' : 'h264_amf';
    video = [
      '-vf', `scale=${ancho || -2}:${alto}`,
      '-c:v', encoder,
      '-quality', 'speed',
      '-b:v', bitrate,
      '-maxrate', bitrate,
      '-bufsize', String(Math.round(p.calidad.bitrate / 500)) + 'k',
      '-g', String(gop),
    ];
  } else {
    const encoder = isHevc ? 'libx265' : 'libx264';
    video = [
      '-vf', cpu ? filtroCpu(ancho, alto, Boolean(p.info.video?.hdr) && config.tonemap) : `scale=${ancho || -2}:${alto}`,
      '-c:v', encoder,
      '-preset', 'veryfast',
      '-b:v', bitrate,
      '-maxrate', bitrate,
      '-bufsize', String(Math.round(p.calidad.bitrate / 500)) + 'k',
      '-g', String(gop),
      '-keyint_min', String(gop),
      '-sc_threshold', '0',
    ];
  }

  const q = p.quemado;
  if (q) {
    // Se dibuja en memoria normal. Con libplacebo la imagen ya ha salido de la gráfica; si no, se baja.
    const filtro = qsv && !video[1].includes('libplacebo') ? `${video[1]},hwdownload,format=nv12` : video[1];
    if ('imagen' in q) video.splice(0, 2, '-filter_complex', grafoImagen(filtro, q, ancho, alto));
    else video[1] = `${filtro},${filtroTexto(ancho, alto)}`;
  }

  const filtrosAudio: string[] = [];
  const retardo = p.audioDelayMs ?? 0;
  if (retardo > 0) filtrosAudio.push(`adelay=${Math.round(retardo)}:all=1`);
  else if (retardo < 0) filtrosAudio.push(`atrim=start=${(-retardo / 1000).toFixed(3)}`, 'asetpts=PTS-STARTPTS');
  if (p.audioOptions.mode === 'night') {
    filtrosAudio.push('acompressor=threshold=-20dB:ratio=4:attack=20:release=250:makeup=2');
  }
  if (p.audioOptions.normalize) filtrosAudio.push('loudnorm=I=-18:TP=-1.5:LRA=11');
  filtrosAudio.push(`alimiter=limit=${p.audioOptions.mode === 'night' ? '0.89' : '0.95'}:level=false`);

  // Envolvente: copiar si ya es Dolby y no hay que filtrar nada; si no, DD+ 5.1.
  // Con filtros (noche, normalizar, retardo) no se puede copiar.
  const envolvente = audioEnvolvente(p.info, p.audioStreamIndex, Boolean(p.surround));
  const hayFiltros = retardo !== 0 || p.audioOptions.mode !== 'normal' || p.audioOptions.normalize;
  const audio = envolvente
    ? envolvente.copiar && !hayFiltros
      ? ['-c:a', 'copy']
      : ['-c:a', 'eac3', '-ac', String(Math.min(6, envolvente.canales)), '-b:a', String(SURROUND_BITRATE / 1000) + 'k', ...(filtrosAudio.length ? ['-af', filtrosAudio.join(',')] : [])]
    : ['-c:a', 'aac', '-ac', '2', '-b:a', String(AUDIO_BITRATE / 1000) + 'k', ...(filtrosAudio.length ? ['-af', filtrosAudio.join(',')] : [])];

  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    ...(desde > 0 ? ['-ss', (desde * paso).toFixed(6)] : []),
    ...(qsv ? entrada.antes : []),
    '-i', p.path,
    '-map', q && 'imagen' in q ? '[o]' : '0:v:0', '-map', `0:${p.audioStreamIndex}`,
    '-sn', '-dn', '-map_chapters', '-1',
    ...video,
    ...audio,
    // Copiado (Dolby), el sonido saldría desde el fotograma clave anterior: 4 s de más en el primer trozo (medido).
    '-copypriorss:a', '0',
    '-max_muxing_queue_size', '4096',
    // Con solo una parte de los subtítulos se convierte hasta donde llegan; el trozo siguiente abre otra con todos.
    ...(q && 'frases' in q && q.hasta !== null ? ['-t', (q.hasta - desde * paso).toFixed(6)] : []),
    // Los tiempos del trozo tienen que coincidir con su posición real en la
    // película, o el reproductor la coloca donde no es al cambiar de calidad.
    '-output_ts_offset', (desde * paso).toFixed(6),
    '-f', 'hls',
    '-hls_time', paso.toFixed(6),
    '-hls_playlist_type', 'vod',
    '-hls_segment_type', 'mpegts',
    '-hls_flags', 'independent_segments+temp_file',
    '-hls_list_size', '0',
    '-start_number', String(desde),
    '-hls_segment_filename', join(dir, '%d.ts'),
    join(dir, 'interna.m3u8'),
  ];
}

type Opciones = { stdio: ['ignore', 'ignore', 'pipe']; cwd?: string };
type Lanzar = (args: string[], opciones: Opciones) => ReturnType<typeof lanzarFfmpeg>;
const lanzarFfmpeg = (args: string[], opciones: Opciones) => spawn(config.ffmpeg, args, opciones);
let lanzar: Lanzar = lanzarFfmpeg;
/** Solo para las pruebas: un ffmpeg que se cae cuando se le dice. */
export function usarFfmpegDePrueba(otro: Lanzar) { lanzar = otro; }

function arrancar(p: PeticionSegmento, desde: number, cpu = graficaAveriada()): Sesion {
  if (cpu && !cpuLibre(p.dispositivo)) throw new Error(MENSAJE_OCUPADO);
  const k = clave(p);
  const anterior = sesiones.get(k);
  if (anterior) matar(anterior);

  const dir = join(RAIZ, `${k.replace(/[|]/g, '_')}-${desde}`);
  mkdirSync(dir, { recursive: true });

  const conTexto = p.quemado && 'frases' in p.quemado ? p.quemado : null;
  if (conTexto) writeFileSync(join(dir, NOMBRE_SRT), srtDesde(conTexto, desde * troceado(p.info).duracion));
  // En su carpeta, para nombrar el `.srt` sin ruta: la «:» de «C:» y las barras rompen el filtro.
  const proc = lanzar(argumentos(p, desde, dir, cpu), { stdio: ['ignore', 'ignore', 'pipe'], ...(conTexto ? { cwd: dir } : {}) });
  if (cpu) ocuparCpu(proc, p.dispositivo);
  else {
    prioridadDeReproduccion(proc);
    anotarConversion(proc, puntosDe(p.info.video, p.calidad.alto), p.dispositivo);
  }
  const sesion: Sesion = { clave: k, dir, proc, desde, ultimoUso: Date.now(), muerta: false, dispositivo: p.dispositivo, cpu, sinImagen: false,
    acaba: conTexto && conTexto.hasta !== null ? Math.round(conTexto.hasta / troceado(p.info).duracion) : Infinity };
  if (!cpu && usaGrafica()) {
    vigilarGrafica(proc, () => {
      if (sesion.muerta) return;
      anotarAveria(`fichero ${p.fileId}`);
      sesion.sinImagen = true;
      matar(sesion);
    });
  }

  let errores = '';
  proc.stderr.on('data', (d) => {
    errores = (errores + d.toString()).slice(-1500);
  });
  proc.on('error', (e) => {
    sesion.muerta = true;
    console.error('[hls] no arrancó ffmpeg:', e.message);
  });
  proc.on('close', (code) => {
    if (code !== 0 && !sesion.muerta && errores.trim()) {
      console.error(`[hls] ffmpeg salió con ${code}: ${errores.trim()}`);
    }
  });

  sesiones.set(k, sesion);
  return sesion;
}

/**
 * Devuelve el trozo pedido, fabricándolo si hace falta.
 *
 * Si el trozo está por detrás de donde va la sesión, o muy por delante, es que
 * alguien ha saltado: se reinicia ffmpeg en ese punto en vez de esperar a que
 * llegue codificando, que podrían ser minutos.
 */
export async function segmento(p: PeticionSegmento, esperaMs = 40_000, reintento = false): Promise<Buffer> {
  const k = clave(p);
  let sesion = sesiones.get(k);

  const ruta = sesion ? rutaSegmento(sesion.dir, p.segmento) : '';
  const yaEstaba = Boolean(ruta && existsSync(ruta));

  // Si ya tenemos el fichero generado en disco, lo devolvemos al vuelo sin
  // tocar la sesión ni esperar a nadie.
  if (sesion && yaEstaba) {
    sesion.ultimoUso = Date.now();
    return readFileSync(ruta);
  }

  // Si no estaba en disco, comprobamos si la sesión actual puede producirlo pronto.
  // Ffmpeg avanza en orden: si el trozo pedido está por detrás del punto de inicio,
  // o si va más de ALCANCE trozos por delante de lo que ffmpeg ya ha escrito en disco,
  // es un salto del usuario (seek) y hay que reiniciar ffmpeg directamente en ese punto.
  let sirve = false;
  // Un ffmpeg que ya termino no va a producir nada mas. Sin mirarlo, una sesion rota contestaba 503 al instante a cada peticion y cada peticion le
  // renovaba la vida: no se recuperaba nunca (17/12/2026, 31 seguidos en dos minutos).
  if (sesion && !sesion.muerta && vivo(sesion) && p.segmento >= sesion.desde && p.segmento < sesion.acaba) {
    const ultimo = ultimoSegmentoEnDisco(sesion.dir, sesion.desde);
    sirve = p.segmento > ultimo && p.segmento <= ultimo + ALCANCE;
  }

  if (!sesion || !sirve) sesion = arrancar(p, p.segmento);
  sesion.ultimoUso = Date.now();

  const rutaFinal = rutaSegmento(sesion.dir, p.segmento);
  const limite = Date.now() + esperaMs;

  while (Date.now() < limite) {
    // ffmpeg escribe a un temporal y renombra (`temp_file`), así que si el
    // fichero existe con su nombre definitivo está completo.
    if (existsSync(rutaFinal)) {
      sesion.ultimoUso = Date.now();
      return readFileSync(rutaFinal);
    }
    // Un `kill()` deja `exitCode` en null y pone `signalCode`: sin mirar los dos (y `muerta`), quien esperaba un trozo de
    // una sesión sustituida por un salto se quedaba los 40 s enteros en vez de fallar al momento.
    if ((sesion.muerta || !vivo(sesion)) && !existsSync(rutaFinal)) {
      // Se cayo solo (no lo sustituyo un salto ni lo cerro nadie): un segundo intento limpio antes de rendirse.
      // Si iba con la gráfica, el segundo va con el procesador.
      if ((!sesion.muerta || sesion.sinImagen) && !reintento) {
        if (!sesion.cpu && usaGrafica() && cpuLibre(p.dispositivo) && (sesiones.get(k) ?? sesion) === sesion) arrancar(p, p.segmento, true);
        return segmento(p, Math.max(5_000, limite - Date.now()), true);
      }
      throw new Error('La conversión terminó sin producir ese trozo');
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  // Vivo pero atascado: se quita, para que la siguiente peticion empiece de cero en vez de esperar otros 40 s al mismo proceso.
  console.error(`[hls] fichero ${p.fileId}, ${p.calidad.nombre}, trozo ${p.segmento}: ${Math.round(esperaMs / 1000)} s sin salir (la sesion empezaba en ${sesion.desde})`);
  if (sesiones.get(k) === sesion) matar(sesion);
  throw new Error('El trozo tardó demasiado en prepararse');
}

/** Para liberar la GPU cuando alguien cierra el reproductor: solo las sesiones de su aparato. */
export function cerrarSesiones(fileId: number, dispositivo?: string) {
  for (const s of sesiones.values()) if (s.clave.startsWith(`${fileId}|`) && s.dispositivo === dispositivo) matar(s);
}

/**
 * Corta las sesiones HLS de un aparato. Sin esto, pulsar «parar» en Actividad
 * sobre alguien viendo por HLS —el modo pensado justo para fuera de casa— no
 * hacía nada: ese ffmpeg vive aquí, no en `sessions` ni en `flujosCrudos`, y
 * seguía consumiendo GPU sirviendo trozos al aparato que se creía cortado.
 */
export function cerrarSesionesDe(dispositivo: string) {
  for (const s of sesiones.values()) if (s.dispositivo === dispositivo) matar(s);
}
