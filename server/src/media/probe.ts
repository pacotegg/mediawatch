import { execFile } from 'node:child_process';
import { stat as statAsync } from 'node:fs/promises';
import { promisify } from 'node:util';
import { config } from '../config.ts';
import { db } from '../db.ts';

const run = promisify(execFile);

export type ProbeStream = {
  index: number;
  codec_type: string;
  codec_name?: string;
  width?: number;
  height?: number;
  sample_aspect_ratio?: string;
  display_aspect_ratio?: string;
  channels?: number;
  tags?: Record<string, string>;
  disposition?: Record<string, number>;
  color_transfer?: string;
  color_primaries?: string;
  side_data_list?: { side_data_type?: string; dv_profile?: number; dv_level?: number; dv_bl_signal_compatibility_id?: number }[];
  profile?: string;
  level?: number;
  pix_fmt?: string;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
};

export type Capitulo = { start: number; end: number; title: string };

export type MediaInfo = {
  duration: number;
  bytes?: number;
  container: string;
  /** Marcas del contenedor; la mayoria de MKV de la biblioteca las traen. */
  chapters: Capitulo[];
  video: { codec: string; width: number; height: number; hdr?: string; hdrBd?: string | null; profile?: string; fps: number; dar?: string; sar?: string; nivel?: number; pixFmt?: string; dolby?: { perfil: number; nivel?: number; compatible?: number } } | null;
  audio: { index: number; streamIndex: number; codec: string; language?: string; channels?: number; title?: string; default: boolean; profile?: string; atmos: boolean }[];
  subs: { index: number; streamIndex: number; codec: string; language?: string; title?: string; forced: boolean; textual: boolean }[];
};

/**
 * Los fotogramas por segundo vienen como fracción («24000/1001»), no como
 * decimal. Hacen falta exactos para trocear en HLS: un trozo tiene que durar un
 * número entero de fotogramas o los cortes se van desplazando poco a poco.
 */
function fotogramasPorSegundo(s: ProbeStream): number {
  for (const campo of [s.avg_frame_rate, s.r_frame_rate]) {
    if (!campo) continue;
    const [num, den] = campo.split('/').map(Number);
    if (num > 0 && den > 0) return num / den;
  }
  return 24;
}

const TEXT_SUB_CODECS = new Set(['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text']);

/*
 * La marca HDR que se guarda en la base (14/12/2026), con el vocabulario del .nfo (HDR10, HDR10PLUS, DOLBYVISION) que
 * usan las etiquetas. Manda lo medido: antes se guardaba `COALESCE(medido, lo_que_hubiera)` y una marca equivocada del
 * .nfo no se borraba nunca (17 SDR marcados HDR, entre ellos Indiana Jones, y 162 Dolby Vision marcados solo HDR10).
 * HDR10+ no se ve sin leer fotogramas: si ya estaba marcado y el vídeo es PQ, se respeta (`anterior`).
 */
export function etiquetaHdrBd(s: ProbeStream, anterior: string | null = null): string | null {
  if ((s.side_data_list || []).some((d) => /DOVI/i.test(d.side_data_type || '')) || s.profile?.includes('Dolby')) return 'DOLBYVISION';
  if (s.color_transfer === 'smpte2084') return anterior === 'HDR10PLUS' ? 'HDR10PLUS' : 'HDR10';
  if (s.color_transfer === 'arib-std-b67') return 'HLG';
  return null;
}

function dolbyDe(s: ProbeStream) {
  const d = s.side_data_list?.find((x) => /DOVI/i.test(x.side_data_type || ''));
  return d?.dv_profile ? { perfil: d.dv_profile, nivel: d.dv_level, compatible: d.dv_bl_signal_compatibility_id } : undefined;
}

function hdrOf(s: ProbeStream): string | undefined {
  const t = s.color_transfer;
  if (t === 'smpte2084') return s.profile?.includes('Dolby') ? 'DV' : 'HDR10';
  if (t === 'arib-std-b67') return 'HLG';
  return undefined;
}

/**
 * Duración en la que se puede confiar.
 *
 * La del contenedor miente más de lo que parece: en esta biblioteca 105
 * ficheros la traían a cero o desbordada (4.294.967 s, que es 2^32/1000), y
 * como el código antiguo hacía `info.duration || anterior`, un cero se
 * conservaba para siempre. Sin duración no hay barra de progreso, ni reanudar,
 * ni «Seguir viendo», ni lista de HLS.
 *
 * Se prueban por orden el contenedor y las pistas, y solo se acepta un valor
 * que pueda ser el de una película.
 */
/** `02:05:02.453000000` -> 7502.45. Es como Matroska guarda la duración real. */
function deEtiqueta(texto: string | undefined): number {
  if (!texto) return NaN;
  const m = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(texto.trim());
  if (!m) return NaN;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/*
 * Valores que delatan un desbordamiento y no una película larga: 2^32/1000 y el
 * entorno de 2^16. Se descartan por lo que son, no por ser grandes, porque hay
 * grabaciones que duran de verdad más de seis horas —el concierto de despedida
 * de Ozzy son 9 h 31 min, medidas— y el tope viejo las tiraba a la basura.
 */
function esDesbordamiento(d: number): boolean {
  return Math.abs(d - 4294967.296) < 1 || (d > 65500 && d < 65560);
}

function duracionFiable(formato: string | undefined, streams: ProbeStream[]): number {
  const candidatos = [
    Number(formato),
    ...streams.map((s) => Number(s.duration)),
    // Matroska deja la duración de cada pista en una etiqueta de texto; cuando
    // la cabecera del contenedor miente, esta suele estar bien.
    ...streams.map((s) => deEtiqueta(s.tags?.DURATION ?? (s.tags as Record<string, string> | undefined)?.duration)),
  ];
  for (const d of candidatos) {
    if (Number.isFinite(d) && d > 0 && d < 86400 && !esDesbordamiento(d)) return d;
  }
  return 0;
}

export async function probeFile(path: string): Promise<MediaInfo> {
  const { stdout } = await run(
    config.ffprobe,
    // `-show_chapters` sale gratis en la misma llamada: no hay que abrir el
    // fichero dos veces para saber si trae capitulos.
    ['-v', 'quiet', '-print_format', 'json', '-show_streams', '-show_format', '-show_chapters', path],
    // Con tope: un fichero que no responde (disco que se muere, USB dormido a medias) dejaba la petición colgada para siempre.
    { maxBuffer: 12 * 1024 * 1024, windowsHide: true, timeout: 90_000 },
  );
  const json = JSON.parse(stdout) as {
    streams: ProbeStream[];
    format: { duration?: string; format_name?: string; size?: string };
    chapters?: { start_time?: string; end_time?: string; tags?: { title?: string } }[];
  };
  const streams = json.streams ?? [];
  const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);

  const audio = streams
    .filter((s) => s.codec_type === 'audio')
    .map((s, i) => {
      // ffprobe no distingue Atmos en `codec_name`: un DD+ con JOC sigue siendo
      // «eac3». Lo dice en `profile` («Dolby Digital Plus + Dolby Atmos»), y
      // eso es lo que decide si la barra lo recibe como Atmos.
      const atmos = /atmos/i.test(s.profile ?? '');
      return {
        index: i,
        streamIndex: s.index,
        codec: s.codec_name ?? 'unknown',
        language: s.tags?.language,
        channels: s.channels,
        title: s.tags?.title,
        default: Boolean(s.disposition?.default),
        profile: s.profile,
        atmos,
      };
    });

  const subs = streams
    .filter((s) => s.codec_type === 'subtitle')
    .map((s, i) => ({
      index: i,
      streamIndex: s.index,
      codec: s.codec_name ?? 'unknown',
      language: s.tags?.language,
      title: s.tags?.title,
      forced: Boolean(s.disposition?.forced || /forced|forzado/i.test(s.tags?.title ?? '')),
      textual: TEXT_SUB_CODECS.has(s.codec_name ?? ''),
    }));

  // Un capitulo sin titulo se numera: «Capitulo 3» es mas util que una linea en
  // blanco, y hay MKV que solo traen los tiempos.
  const chapters: Capitulo[] = (json.chapters ?? [])
    .map((c, i) => ({
      start: Number(c.start_time ?? 0),
      end: Number(c.end_time ?? 0),
      title: c.tags?.title?.trim() || `Capítulo ${i + 1}`,
    }))
    .filter((c) => Number.isFinite(c.start) && c.start >= 0);

  return {
    duration: duracionFiable(json.format?.duration, streams),
    bytes: Number(json.format?.size) || undefined,
    container: json.format?.format_name ?? '',
    chapters,
    video: v
      ? {
          codec: v.codec_name ?? 'unknown',
          width: v.width ?? 0,
          height: v.height ?? 0,
          hdr: hdrOf(v),
          hdrBd: etiquetaHdrBd(v),
          profile: v.profile,
          fps: fotogramasPorSegundo(v),
          dar: v.display_aspect_ratio,
          sar: v.sample_aspect_ratio,
          nivel: v.level,
          pixFmt: v.pix_fmt,
          dolby: dolbyDe(v),
        }
      : null,
    audio,
    subs,
  };
}

/** La marca es tamaño y fecha: si cambia, lo guardado ya no vale. */
const cache = new Map<number, { info: MediaInfo; marca: string }>();

/** Probes on first use and persists real ffmpeg stream indices, which NFO data does not carry. */
const enCurso = new Map<number, Promise<MediaInfo & { path: string }>>();

/** El navegador pide `info` y el flujo a la vez: un solo ffprobe por fichero, no uno por petición. */
export function mediaInfo(fileId: number): Promise<MediaInfo & { path: string }> {
  const ya = enCurso.get(fileId);
  if (ya) return ya;
  const tarea = medirFichero(fileId).finally(() => enCurso.delete(fileId));
  enCurso.set(fileId, tarea);
  return tarea;
}

async function medirFichero(fileId: number): Promise<MediaInfo & { path: string }> {
  // En negativo es un extra (ver `fileRow`): se mide igual, pero vive en otra tabla.
  const file = (fileId < 0
    ? db.prepare('SELECT id, path, 0 AS probed, duration, NULL AS hdr FROM extras WHERE id = ?').get(-fileId)
    : db.prepare('SELECT id, path, probed, duration, hdr FROM media_files WHERE id = ?').get(fileId)) as
    | { id: number; path: string; probed: number; duration: number | null; hdr: string | null }
    | undefined;
  if (!file) throw new Error(`Fichero ${fileId} no encontrado`);

  /*
   * La cache tiene que caducar cuando el fichero cambia. El pipeline de
   * codificacion reescribe peliculas en su sitio, con la misma ruta: sin esta
   * comprobacion el servidor seguiria creyendo que es HEVC 4K despues de
   * haberlo recodificado, y decidiria mal como reproducirlo.
   *
   * Asincrono a proposito: el fichero esta en E:, un disco duro USB que se
   * duerme, y el primer acceso tras un rato parado tarda ~7 s en volver. Con
   * `statSync` esos 7 s congelaban el servidor entero (latido.log, 08/10/2026).
   */
  const cached = cache.get(fileId);
  if (cached) {
    let sigueIgual = true;
    try {
      const st = await statAsync(file.path);
      sigueIgual = cached.marca === st.size + ':' + Math.round(st.mtimeMs);
    } catch {
      sigueIgual = false;
    }
    if (sigueIgual) return { ...cached.info, path: file.path };
    cache.delete(fileId);
  }

  const info = await probeFile(file.path);
  try {
    const st = await statAsync(file.path);
    cache.set(fileId, { info, marca: st.size + ':' + Math.round(st.mtimeMs) });
  } catch {
    cache.set(fileId, { info, marca: '' });
  }

  if (fileId < 0) {
    if (info.duration) db.prepare('UPDATE extras SET duration = ? WHERE id = ?').run(info.duration, -fileId);
    return { ...info, path: file.path };
  }

  // Si ffprobe no encuentra pista de vídeo en esta pasada (fichero a medio
  // reescribir, JSON incompleto), `info.video` viene null: COALESCE conserva
  // lo ya medido en vez de borrar codec/ancho/alto buenos.
  // Sin pista de video no se da por medido: con probed = 1 nadie volvia a mirarlo y el titulo se
  // quedaba sin resolucion ni codec (102 clips de Monologos, 13/10/2026).
  // La marca HDR: con vídeo medido manda lo medido, también para quitarla (ver etiquetaHdrBd); sin vídeo, se conserva.
  const hdrBd = info.video ? (info.video.hdrBd === 'HDR10' && file.hdr === 'HDR10PLUS' ? 'HDR10PLUS' : info.video.hdrBd ?? null) : null;
  db.prepare(`UPDATE media_files SET probed = CASE WHEN ? = 1 OR video_codec IS NOT NULL THEN 1 ELSE probed END, duration = ?, video_codec = COALESCE(?, video_codec), width = COALESCE(?, width), height = COALESCE(?, height), hdr = CASE WHEN ? = 1 THEN ? ELSE hdr END WHERE id = ?`)
    .run(info.video ? 1 : 0, info.duration || file.duration || null, info.video?.codec ?? null, info.video?.width ?? null, info.video?.height ?? null, info.video ? 1 : 0, hdrBd, fileId);

  db.prepare('DELETE FROM audio_tracks WHERE file_id = ?').run(fileId);
  const insA = db.prepare('INSERT INTO audio_tracks (file_id, idx, codec, language, channels, title) VALUES (?,?,?,?,?,?)');
  for (const a of info.audio) {
    const nombre = a.atmos ? (a.codec === 'truehd' ? 'truehd_atmos' : a.codec === 'eac3' ? 'eac3_ddp_atmos' : a.codec) : a.codec;
    insA.run(fileId, a.streamIndex, nombre, a.language ?? null, a.channels ?? null, a.title ?? null);
  }

  db.prepare('DELETE FROM sub_tracks WHERE file_id = ? AND external IS NULL').run(fileId);
  const insS = db.prepare('INSERT INTO sub_tracks (file_id, idx, codec, language, title, forced, external) VALUES (?,?,?,?,?,?,NULL)');
  for (const s of info.subs) insS.run(fileId, s.streamIndex, s.codec, s.language ?? null, s.title ?? null, s.forced ? 1 : 0);

  return { ...info, path: file.path };
}

const inicioCache = new Map<string, number>();

/**
 * Segundos que el audio elegido llega después del vídeo (0 si no se puede medir).
 *
 * AVPlay de la QN93A no termina de preparar un MKV cuyo primer paquete de audio llega a 15 s o más del
 * vídeo: se queda en IDLE sin error (medido el 26/10/2026: a 14 s prepara, a 15 s no). El
 * `start_time` que da ffprobe no sirve, dice 0 aunque el primer paquete esté en el segundo 19.
 */
export async function retrasoDeAudio(path: string, size: number, streamIndex: number): Promise<number> {
  const clave = `${path}:${size}:${streamIndex}`;
  const guardado = inicioCache.get(clave);
  if (guardado !== undefined) return guardado;
  const primero = async (seleccion: string) => {
    const { stdout } = await run(
      config.ffprobe,
      ['-v', 'error', '-select_streams', seleccion, '-read_intervals', '%+#1', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', path],
      { timeout: 15_000, windowsHide: true },
    );
    const v = parseFloat(stdout.trim().split('\n')[0]);
    return Number.isFinite(v) ? v : null;
  };
  let retraso = 0;
  try {
    const [v, a] = await Promise.all([primero('v:0'), primero(String(streamIndex))]);
    if (v !== null && a !== null) retraso = Math.max(0, a - v);
  } catch {
    /* sin dato: se sirve como hasta ahora */
  }
  inicioCache.set(clave, retraso);
  return retraso;
}

/** Margen bajo los 15 s en que AVPlay se cuelga; `start` es lo que ya se salta al reanudar. */
export function audioTardio(retraso: number, start: number): boolean {
  return retraso - start >= 12;
}
