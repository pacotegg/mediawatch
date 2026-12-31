import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { prioridadDeReproduccion } from './prioridad.ts';
import { entradaQsv } from './decodificador.ts';
import { anotarConversion, puntosDe } from './cupo.ts';
import { vppSdr } from './tono.ts';
import { anotarAveria, cpuLibre, filtroCpu, graficaAveriada, ocuparCpu, usaGrafica, vigilarGrafica } from './respaldo-cpu.ts';
import { PassThrough, type Readable } from 'node:stream';
import { config } from '../config.ts';
import type { MediaInfo } from './probe.ts';

export type ClientCaps = {
  hevc: boolean;
  ac3: boolean;
  eac3: boolean;
  maxHeight: number;
  /*
   * Hasta qué altura descodifica HEVC, que no tiene por qué ser la misma que en
   * H.264. Un móvil corriente descodifica H.264 a 4K y HEVC solo hasta 1080p, y
   * con un único tope para los dos se elige mal en la mitad de los casos: o se
   * transcodifica un H.264 que iba bien, o se manda un HEVC 4K que el aparato
   * no puede con él. Cero significa «no lo sé, usa el tope general».
   */
  maxHeightHevc?: number;
  /*
   * AV1 (09/12/2026). Antes se daba por bueno en CUALQUIER aparato y se servía tal cual: un móvil o una tele sin
   * decodificador AV1 se quedaban en negro. Ahora solo vale si el aparato dice `av1=1`; si no, se recodifica.
   * `maxHeightAv1` es como `maxHeightHevc`: cero es «usa el tope general».
   */
  av1?: boolean;
  maxHeightAv1?: number;
  /*
   * Tope de tasa de bits en kb/s, elegido a mano por quien ve desde fuera de
   * casa: «1080p a 8 Mb/s», «720p a 4». Cero es «sin tope». Si el fichero lo
   * supera se recodifica aunque el aparato pudiera con él tal cual, que es
   * justo lo que se quiere con datos del móvil.
   */
  maxKbps?: number;
  /*
   * HDR10 (14/12/2026): el aparato descodifica HEVC Main 10 Y su pantalla muestra HDR10. Solo entonces una conversión
   * conserva el HDR (10 bits, sin pasar a SDR); sin ello los colores saldrían lavados. Medido en la Arc con un 4K
   * HDR10 real a 1080p: 5,7-6,0x tiempo real frente a 4,8-4,9x pasándolo a SDR, con los metadatos HDR intactos.
   */
  hdr10?: boolean;
  /*
   * Tele sin HDR (25/12/2026): el HDR se pasa a color normal aquí en vez de fiarlo al aparato. `pantalla` son
   * sus líneas (desde la app 5.6, las de cualquier aparato, contadas como 16:9; solo mandan si hay que convertir): en una de 1080p se convierte a 1080p (4,6x tiempo real) y no a 4K (1,8x), que ella misma reduciría.
   * `hevc10`: lee HEVC de 10 bits, y así no aparecen bandas.
   */
  sinHdr?: boolean;
  pantalla?: number;
  hevc10?: boolean;
};

export type PlaybackPlan = {
  mode: 'direct' | 'remux' | 'transcode';
  videoAction: 'copy' | 'encode';
  audioAction: 'copy' | 'encode';
  reasons: string[];
  targetHeight: number;
  /** Tope de vídeo en kb/s si se pidió uno; si no, cero. */
  maxKbps: number;
  /*
   * Códec de la recodificación, según lo que acepta el aparato (06/12/2026). Antes salía siempre de
   * config.transcodeCodec: la tablet de Pardos (HEVC solo hasta 1080p) recibió HEVC y, al rebajarse a hevc=0,
   * otra vez HEVC (ERROR_CODE_DECODING_FAILED).
   */
  outputCodec: 'h264' | 'hevc';
  /** La recodificación conserva el HDR10 (HEVC Main 10, sin tonemap). Solo con `caps.hdr10` y salida HEVC. */
  hdr10?: boolean;
  /** Tele sin HDR: se recodifica solo para pasarlo a color normal, así que con más calidad. */
  aSdr?: boolean;
  /** HDR pasado a SDR, pero en 10 bits. */
  diezBits?: boolean;
};

/** 1088 (lo que dicen muchos decodificadores) y similares se quedan en la altura estándar de debajo. */
function alturaEstandar(h: number): number {
  for (const e of [2160, 1440, 1080, 720, 576, 480]) if (h >= e) return e;
  return h;
}

/*
 * El tope que manda Android es `supportedHeights.upper` del decodificador, que cuenta el vídeo en VERTICAL: uno de
 * 1920x1088 dice «1920». La web manda alturas de verdad (720, 1080, 2160). Así que 1920, 3840, 4096… (que no son
 * alturas de vídeo apaisado) se leen como el lado largo: 1920 -> 1080p, 3840 -> 2160p. Sin esto, la tablet de Pardos
 * («1920») habría recibido 1440p H.264, que su decodificador tampoco puede.
 */
function alturaReal(tope: number): number {
  // 2176 (Fire TV Stick 4K) o 2304 son un 4K apaisado redondeado al bloque del decodificador, no un lado largo: se
  // leían como 1224 y todo el 4K se le convertía a 1080p (25/12/2026).
  if (tope >= 2160 && tope <= 2304) return 2160;
  if (tope >= 1920) return alturaEstandar(Math.round((tope * 9) / 16));
  return tope;
}

const MP4_CONTAINERS = /mp4|m4v|mov/;
const BROWSER_AUDIO = new Set(['aac', 'mp3', 'flac', 'opus', 'vorbis']);

export function planPlayback(info: MediaInfo, caps: ClientCaps, audioIndex: number, bitrateBps = 0): PlaybackPlan {
  const reasons: string[] = [];
  const video = info.video;
  const audio = info.audio.find((a) => a.streamIndex === audioIndex) ?? info.audio[0];

  // Un 15 % de margen: la tasa media del fichero incluye audio y subtítulos,
  // y no merece la pena recodificar un 7.800 kb/s para quedarse en 8.000.
  const maxKbps = caps.maxKbps ?? 0;
  const demasiadoPesado = Boolean(video && maxKbps && bitrateBps > maxKbps * 1000 * 1.15);
  if (demasiadoPesado) reasons.push(`${Math.round(bitrateBps / 1000)} kb/s supera el tope pedido (${maxKbps} kb/s)`);

  const videoOk =
    !video ||
    video.codec === 'h264' ||
    (video.codec === 'hevc' && caps.hevc) ||
    video.codec === 'vp9' ||
    (video.codec === 'av1' && Boolean(caps.av1));
  if (!videoOk) reasons.push(`vídeo ${video?.codec} no soportado por el cliente`);

  const topeCodec =
    video?.codec === 'hevc' && caps.maxHeightHevc ? caps.maxHeightHevc :
    video?.codec === 'av1' && caps.maxHeightAv1 ? caps.maxHeightAv1 :
    caps.maxHeight;
  const tope = alturaReal(topeCodec);
  const tooTall = Boolean(video && tope && video.height > tope);
  if (tooTall) reasons.push(`${video!.height}p supera el máximo del cliente (${tope}p)`);

  const audioCodec = audio?.codec ?? '';
  const audioOk =
    !audio ||
    BROWSER_AUDIO.has(audioCodec) ||
    (audioCodec === 'ac3' && caps.ac3) ||
    (audioCodec === 'eac3' && caps.eac3);
  if (!audioOk) reasons.push(`audio ${audioCodec} no soportado por el cliente`);

  const containerOk = MP4_CONTAINERS.test(info.container);
  if (!containerOk) reasons.push(`contenedor ${info.container} no reproducible en navegador`);

  // Solo con la gráfica de Intel: es la única vía que sabe pasar el HDR a SDR.
  const aSdr = Boolean(caps.sinHdr && video?.hdr && config.tonemap && config.hwaccel === 'qsv');
  if (aSdr) reasons.push('la pantalla no muestra HDR');

  const videoAction: 'copy' | 'encode' = videoOk && !tooTall && !demasiadoPesado && !aSdr ? 'copy' : 'encode';

  // Por debajo de 4 Mb/s, un AC3 de 640 kb/s copiado tal cual es un tercio del
  // presupuesto: se recodifica a AAC estéreo, que con la calidad baja ya
  // pedida es lo coherente.
  const audioPesado = Boolean(audio && maxKbps && maxKbps < 4000 && !['aac', 'opus', 'mp3', 'vorbis'].includes(audioCodec));
  if (audioPesado) reasons.push(`audio ${audioCodec} recodificado para caber en ${maxKbps} kb/s`);
  const audioAction: 'copy' | 'encode' = audioOk && !audioPesado ? 'copy' : 'encode';

  const alturaPosible = tooTall ? alturaEstandar(tope) : video?.height ?? 0;
  // El 15 % de margen: una pantalla de 2400x1080 cuenta como 1350 líneas y merece 1440p, no 1080p.
  const targetHeight = videoAction === 'encode' && caps.pantalla ? Math.min(alturaPosible, alturaEstandar(caps.pantalla * 1.15)) : alturaPosible;
  // HEVC solo si el servidor lo prefiere, el aparato lo acepta y la salida cabe en su tope HEVC; si no, H.264.
  const topeHevc = alturaReal(caps.maxHeightHevc || caps.maxHeight);
  const outputCodec: 'h264' | 'hevc' =
    config.transcodeCodec === 'hevc' && caps.hevc && (!topeHevc || targetHeight <= topeHevc) ? 'hevc' : 'h264';
  const hdr10 = videoAction === 'encode' && outputCodec === 'hevc' && Boolean(caps.hdr10) && video?.hdr === 'HDR10';
  const diezBits = videoAction === 'encode' && outputCodec === 'hevc' && !hdr10 && Boolean(caps.hevc10 && video?.hdr);

  if (containerOk && videoAction === 'copy' && audioAction === 'copy') {
    return { mode: 'direct', videoAction, audioAction, reasons: ['compatible tal cual'], targetHeight: video?.height ?? 0, maxKbps: 0, outputCodec };
  }
  return {
    mode: videoAction === 'encode' ? 'transcode' : 'remux',
    videoAction,
    audioAction,
    reasons,
    targetHeight,
    maxKbps: videoAction === 'encode' ? maxKbps : 0,
    outputCodec,
    hdr10,
    aSdr,
    diezBits,
  };
}

/**
 * Tope de tasa para el codificador. Sin tope, calidad constante (como hasta
 * ahora); con él, VBR con techo, que es lo único que garantiza que por 4G no
 * se pare a cargar. El búfer del doble del tope deja que las escenas de acción
 * pidan prestado a las quietas.
 */
function topeDeTasa(plan: PlaybackPlan): string[] {
  if (!plan.maxKbps) return [];
  return ['-maxrate', `${plan.maxKbps}k`, '-bufsize', `${plan.maxKbps * 2}k`];
}

/**
 * El vídeo entero dentro de la caja 16:9 de esa altura. Fijando solo el alto, una panorámica de 3840x1600 salía a 2592x1080,
 * que un decodificador de 1080p no lee (Chromecast HD, 24/12/2026). Lo mismo que `dimensiones` en hls.ts.
 */
function encajar(v: { width: number; height: number }, alto: number): { w: number; h: number } {
  const par = (n: number) => Math.round(n / 2) * 2;
  const factor = Math.min(alto / v.height, (alto * 16) / 9 / v.width);
  return { w: par(v.width * factor), h: par(v.height * factor) };
}

/** `exacta`: igual que en la entrada, que tiene que casar con el filtro (ver decodificador.ts). */
export function videoArgs(plan: PlaybackPlan, info: MediaInfo, exacta = false, cpu = false): string[] {
  if (plan.videoAction === 'copy') return ['-c:v', 'copy'];
  // Con la gráfica averiada: H.264 de 1080p como mucho, que lo lee cualquier aparato y el procesador lo hace a tiempo.
  if (cpu && info.video) {
    const v = info.video;
    const alto = Math.min(plan.targetHeight > 0 && v.height > plan.targetHeight ? plan.targetHeight : 1080, 1080);
    const { w, h } = v.height > alto || v.width > 1920 ? encajar(v, alto) : { w: v.width, h: v.height };
    return [
      '-vf', filtroCpu(w, h, Boolean(info.video.hdr) && config.tonemap),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', ...topeDeTasa(plan), '-g', '120',
    ];
  }

  const filters: string[] = [];
  const qsv = config.hwaccel === 'qsv';
  const isHevc = plan.outputCodec === 'hevc';
  const needsScale = plan.targetHeight > 0 && info.video && info.video.height > plan.targetHeight;

  if (qsv) {
    // 8 bits (nv12) salvo `plan.hdr10`: h264_qsv no acepta otra cosa, y un HEVC Main10 no lo decodifican muchos
    // aparatos que dicen «HEVC sí» (y tras el tonemap a SDR los 10 bits no aportan). Con `hdr10` el aparato ha dicho
    // que lee Main 10 y que su pantalla es HDR: 10 bits (p010) y sin tonemap; los metadatos HDR pasan solos.
    const vpp: string[] = [];
    if (needsScale && info.video) {
      const { w, h } = encajar(info.video, plan.targetHeight);
      vpp.push(`w=${w}`, `h=${h}`);
    }
    const filtro = plan.hdr10 ? `vpp_qsv=${[...vpp, 'format=p010'].join(':')}` : vppSdr(vpp, Boolean(info.video?.hdr) && config.tonemap, plan.diezBits, Boolean(info.video?.pixFmt?.includes('10')));
    const main10 = plan.hdr10 || filtro.endsWith('format=p010');
    // Si solo hay que sacar la imagen de la gráfica, no hace falta pasarla antes a QSV.
    filters.push(`${filtro.startsWith('hwdownload') ? '' : entradaQsv(info.video?.codec, exacta).filtro}${filtro}`);

    const encoder = isHevc ? 'hevc_qsv' : 'h264_qsv';
    return [
      '-vf', filters.join(','),
      '-c:v', encoder,
      '-preset', 'veryfast',
      ...(plan.maxKbps ? ['-b:v', `${plan.maxKbps}k`] : ['-global_quality', String(plan.aSdr ? Math.min(config.transcodeQuality, 15) : config.transcodeQuality)]),
      ...topeDeTasa(plan),
      '-look_ahead', '0',
      ...(isHevc ? (main10 ? ['-profile:v', 'main10'] : []) : ['-profile:v', 'high']),
      '-g', '120',
    ];
  }

  if (needsScale && info.video) {
    const { w, h } = encajar(info.video, plan.targetHeight);
    filters.push(`scale=${w}:${h}`);
  }

  if (config.hwaccel === 'nvenc') {
    const encoder = isHevc ? 'hevc_nvenc' : 'h264_nvenc';
    return [
      ...(filters.length ? ['-vf', filters.join(',')] : []),
      '-c:v', encoder,
      '-preset', 'p4',
      ...(plan.maxKbps ? ['-b:v', `${plan.maxKbps}k`] : ['-cq', String(config.transcodeQuality)]),
      ...topeDeTasa(plan),
      '-g', '120',
    ];
  }

  if (config.hwaccel === 'amf') {
    const encoder = isHevc ? 'hevc_amf' : 'h264_amf';
    return [
      ...(filters.length ? ['-vf', filters.join(',')] : []),
      '-c:v', encoder,
      '-quality', 'speed',
      ...(plan.maxKbps ? ['-b:v', `${plan.maxKbps}k`] : ['-rc', 'cqp', '-qp_i', String(config.transcodeQuality), '-qp_p', String(config.transcodeQuality)]),
      ...topeDeTasa(plan),
      '-g', '120',
    ];
  }

  const encoder = isHevc ? 'libx265' : 'libx264';
  const crf = isHevc ? '24' : '21';
  return [
    ...(filters.length ? ['-vf', filters.join(',')] : []),
    '-c:v', encoder,
    '-preset', 'veryfast',
    '-crf', crf,
    ...topeDeTasa(plan),
    '-g', '120',
  ];
}

export type AudioMode = 'normal' | 'dialogue' | 'night';

export type AudioOptions = {
  /** Force a 2.0 downmix; browsers handle multichannel AAC inconsistently. */
  downmixStereo: boolean;
  /** EBU R128 loudness normalisation, evens out level between films. */
  normalize: boolean;
  mode: AudioMode;
  sourceChannels: number;
};

/**
 * A plain 5.1 downmix buries dialogue: the centre channel gets folded in at
 * -3 dB and then competes with music and effects from every other channel.
 * These weights lift the centre and pull the surrounds back instead.
 *
 * Channels are addressed by index, not by name (c2 rather than FC): the
 * pipeline has hit six-channel tracks with no declared layout, where the
 * by-name filter refuses to build. Index order is L R C LFE ... in both
 * 5.1 and 7.1, so c2 is the centre either way.
 */
export function dialogueDownmix(channels: number, mode: AudioMode): string | null {
  if (mode === 'normal' || channels < 6) return null;
  const surroundL = channels >= 6 ? '+0.22*c4' : '';
  const surroundR = channels >= 6 ? '+0.22*c5' : '';
  return `pan=stereo|c0=0.45*c0+1.0*c2+0.12*c3${surroundL}|c1=0.45*c1+1.0*c2+0.12*c3${surroundR}`;
}

export type StreamOptions = {
  path: string;
  info: MediaInfo;
  plan: PlaybackPlan;
  startSeconds: number;
  audioStreamIndex: number;
  audioOptions: AudioOptions;
  /** Positive delays the audio relative to the picture. */
  audioDelayMs?: number;
};

export function audioArgs(plan: Pick<PlaybackPlan, 'audioAction'>, options: AudioOptions, delayMs = 0): string[] {
  const downmix = options.downmixStereo ? dialogueDownmix(options.sourceChannels, options.mode) : null;
  const needsFiltering = options.normalize || Boolean(downmix) || delayMs !== 0;

  if (plan.audioAction === 'copy' && !needsFiltering) return ['-c:a', 'copy'];

  const filters: string[] = [];
  if (downmix) filters.push(downmix);

  /*
   * A deliberate offset has to be built into the audio itself. Doing it with
   * `-itsoffset` on a second input does not survive: `aresample=async=1` exists
   * precisely to pull audio back onto the video's timeline and quietly undoes
   * it, so the correction is dropped whenever the viewer asked for a shift.
   */
  if (delayMs > 0) filters.push(`adelay=${Math.round(delayMs)}:all=1`);
  else if (delayMs < 0) filters.push(`atrim=start=${(-delayMs / 1000).toFixed(3)}`, 'asetpts=PTS-STARTPTS');
  else filters.push('aresample=async=1');

  // Night mode also tames the explosions, which is the other half of the
  // "I can't hear the dialogue without waking the house" problem.
  if (options.mode === 'night') filters.push('acompressor=threshold=-20dB:ratio=4:attack=20:release=250:makeup=2');

  // The boosted mix can sum past full scale on loud scenes, so cap it.
  // `level=false` matters: the limiter otherwise auto-levels back up to ~0 dBFS,
  // which measured -0.1 dB peaks and defeats the point of leaving headroom.
  if (downmix) filters.push(`alimiter=limit=${options.mode === 'night' ? '0.89' : '0.95'}:level=false`);

  if (options.normalize) filters.push('loudnorm=I=-16:TP=-1.5:LRA=11');

  return [
    '-c:a', 'aac',
    // `pan` already produced two channels; asking for -ac again would re-downmix.
    ...(downmix ? [] : ['-ac', options.downmixStereo ? '2' : '6']),
    '-b:a', options.downmixStereo ? '256k' : '448k',
    '-af', filters.join(','),
  ];
}

export function buildFfmpegArgs(opts: StreamOptions, cpu = false): string[] {
  const { plan, info, startSeconds, audioStreamIndex } = opts;
  const hwDecode =
    plan.videoAction === 'encode' && config.hwaccel === 'qsv' && !cpu
      ? entradaQsv(info.video?.codec, startSeconds > 0).antes
      : [];

  // Copiando la imagen, el corte cae en el fotograma clave anterior: el sonido convertido tiene que salir también de ahí, no del
  // segundo pedido (hasta 10 s después, y solo constaba en la lista de edición; ver abajo).
  const seek = startSeconds > 0 ? [...(plan.videoAction === 'copy' ? ['-noaccurate_seek'] : []), '-ss', String(startSeconds)] : [];

  return [
    '-hide_banner',
    '-loglevel', 'error',
    ...seek,
    ...hwDecode,
    '-i', opts.path,
    '-map', '0:v:0',
    '-map', `0:${audioStreamIndex}`,
    '-sn', '-dn',
    '-map_chapters', '-1',
    ...videoArgs(plan, info, startSeconds > 0, cpu),
    ...audioArgs(plan, opts.audioOptions, opts.audioDelayMs ?? 0),
    /*
     * Imagen y sonido tienen que empezar a la vez. El sonido copiado salía desde el fotograma clave anterior al salto (hasta
     * 10 s antes) y la imagen recodificada desde el segundo pedido; la diferencia solo iba en una lista de edición de dos
     * entradas, que Media3 (la app Android) no lee: «Endgame» iba 7 s descuadrada (24/12/2026). Sin fotogramas B
     * porque su retardo (83 ms) también iba en esa lista.
     */
    ...(plan.videoAction === 'encode' ? ['-bf', '0', '-copypriorss:a', '0'] : []),
    '-max_muxing_queue_size', '4096',
    '-avoid_negative_ts', 'make_zero',
    /*
     * `delay_moov`: sin él, copiar AC3 (o E-AC3) a MP4 fragmentado falla al
     * escribir la cabecera —«Cannot write moov atom before AC3 packets»— y
     * el flujo muere sin un solo byte. Salía en cualquier móvil que descodifica
     * AC3 al recodificar solo el vídeo de una película con audio AC3.
     */
    '-movflags', '+frag_keyframe+empty_moov+default_base_moof+delay_moov',
    '-f', 'mp4',
    'pipe:1',
  ];
}

export type Session = {
  id: string;
  fileId: number;
  userId: number;
  /** El aparato (ocho caracteres del token), para poder pararle solo a él. */
  sesion?: string | null;
  /** El ffmpeg de ahora: cambia si la gráfica falla y se repite con el procesador. */
  proc: ChildProcessByStdio<null, Readable, Readable>;
  /** Lo que se envía al aparato, venga del ffmpeg que venga. */
  salida: Readable;
  plan: PlaybackPlan;
  startedAt: number;
  startSeconds: number;
  title: string;
};

export const sessions = new Map<string, Session>();

type Lanzar = (args: string[], opciones: { windowsHide: true; stdio: ['ignore', 'pipe', 'pipe'] }) => ChildProcessByStdio<null, Readable, Readable>;
let lanzar: Lanzar = (args, opciones) => spawn(config.ffmpeg, args, opciones);
/** Solo para las pruebas. */
export function usarFfmpegDeTuberia(otro: Lanzar) { lanzar = otro; }

export function startStream(opts: StreamOptions & { fileId: number; userId: number; title: string; sesion?: string | null }): Session {
  const id = `${opts.fileId}-${Date.now().toString(36)}`;
  const convierte = opts.plan.videoAction === 'encode';
  const salida = new PassThrough();
  let enviado = false;

  const arrancar = (cpu: boolean) => {
    const proc = lanzar(buildFfmpegArgs(opts, cpu), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    if (cpu) ocuparCpu(proc, opts.sesion);
    else {
      prioridadDeReproduccion(proc);
      if (convierte) anotarConversion(proc, puntosDe(opts.info.video, opts.plan.targetHeight), opts.sesion);
    }

    let sustituido = false;
    const pasarACpu = () => {
      if (sustituido || !sessions.has(id)) return;
      sustituido = true;
      proc.stdout.unpipe(salida);
      proc.kill('SIGKILL');
      // Con algo ya enviado no se puede empezar otro vídeo en la misma respuesta: se corta, y al volver a pedirlo va por el procesador.
      if (enviado || !cpuLibre(opts.sesion)) {
        sessions.delete(id);
        salida.destroy(new Error('La gráfica dejó de convertir'));
      } else session.proc = arrancar(true);
    };
    if (convierte && !cpu && usaGrafica()) vigilarGrafica(proc, () => { if (sessions.has(id)) anotarAveria(`fichero ${opts.fileId}`); pasarACpu(); });

    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    /*
     * Un `spawn` que no arranca —ffmpeg movido, bloqueado por el antivirus, disco
     * sin responder— emite «error» en el proceso hijo, y un «error» sin nadie
     * escuchando en Node no es un aviso: tumba el servidor entero. Estando viendo
     * una película eso es la película cortada y la aplicación sin servidor.
     */
    proc.on('error', (e) => {
      console.error(`[ffmpeg ${id}] no arrancó: ${e.message}`);
      if (sustituido) return;
      sessions.delete(id);
      salida.end();
    });
    proc.on('close', (code) => {
      if (sustituido) return;
      if (code && code !== 255) console.error(`[ffmpeg ${id}] salida ${code}: ${stderr.trim()}`);
      if (code && convierte && !cpu && !enviado && usaGrafica() && sessions.has(id) && cpuLibre(opts.sesion)) return pasarACpu();
      sessions.delete(id);
      salida.end();
    });
    proc.stdout.once('data', () => { enviado = true; });
    proc.stdout.pipe(salida, { end: false });
    return proc;
  };

  const session: Session = {
    id,
    fileId: opts.fileId,
    userId: opts.userId,
    sesion: opts.sesion ?? null,
    proc: arrancar(convierte && graficaAveriada() && cpuLibre(opts.sesion)),
    salida,
    plan: opts.plan,
    startedAt: Date.now(),
    startSeconds: opts.startSeconds,
    title: opts.title,
  };
  sessions.set(id, session);
  return session;
}

export function stopSession(id: string) {
  const s = sessions.get(id);
  if (!s) return;
  s.proc.kill('SIGKILL');
  sessions.delete(id);
}
