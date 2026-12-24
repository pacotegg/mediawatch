/*
 * Argumentos de ffmpeg para las copias con opciones (23/12/2026): idioma elegido, subtítulos dentro del MP4, HDR conservado y el
 * perfil «apple», que no recodifica. Las copias de siempre (las que pide la app de Android) siguen como estaban, en descargas.ts.
 *
 * Un MKV no lo abre ni Archivos ni Safari; el mismo vídeo en MP4 marcado `hvc1` sí, con su HDR10, su Dolby Vision y su Dolby.
 */
import { config } from '../config.ts';
import { entradaQsv } from './decodificador.ts';
import { vppSdr } from './tono.ts';
import type { MediaInfo } from './probe.ts';

export type Opciones = { audio?: number; subs?: boolean; hdr?: boolean };
/** Un `.srt` de al lado del vídeo, ya pasado a UTF-8 en un temporal. */
export type SubExterno = { ruta: string; idioma: string | null; forzado: boolean };
export type AjustesPerfil = { alto: number; crf: number; techoKbps: number; audio: string };

/** Lo que llega del cliente, limpio y siempre en el mismo orden: se guarda como texto para saber si ya hay una copia igual. */
export function limpiarOpciones(v: unknown): Opciones | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const audio = Number(o.audio);
  return { ...(o.audio != null && Number.isInteger(audio) && audio >= 0 && audio < 1000 ? { audio } : {}), subs: o.subs === true, hdr: o.hdr === true };
}

const IDIOMA3: Record<string, string> = { es: 'spa', en: 'eng', fr: 'fra', de: 'deu', it: 'ita', pt: 'por', ca: 'cat', ja: 'jpn', gl: 'glg', eu: 'eus' };
const idioma = (l: string | null | undefined) => (l && /^[a-z]{2,3}$/i.test(l) ? IDIOMA3[l.toLowerCase()] ?? l.toLowerCase() : 'und');

/** Si el vídeo puede ir tal cual en un MP4 que abra un iPhone o un iPad. */
export function sePuedeCopiar(info: MediaInfo): boolean {
  const v = info.video;
  if (!v) return false;
  if (v.codec === 'h264') return !v.pixFmt || v.pixFmt === 'yuv420p';
  // Dolby Vision 5 no lleva HDR10 debajo: en una pantalla sin Dolby Vision se vería verde y morado.
  // Nivel 6: no se sabe que ningún iPhone o iPad lo abra (ver codecOriginal en hls-apple.ts).
  return v.codec === 'hevc' && (v.nivel ?? 0) <= 156 && !(v.dolby && v.dolby.perfil === 5);
}

export function argumentosConOpciones(p: {
  origen: string; destino: string; info: MediaInfo; opciones: Opciones; perfil: string; ajustes: AjustesPerfil; codec: 'h265' | 'h264'; externos: SubExterno[];
  /** Para hacerla por partes: un tramo del vídeo sin nada más, o todo menos el vídeo. */
  parte?: { desde: number; dura: number | null } | 'resto';
}): string[] {
  const tramo = typeof p.parte === 'object' ? p.parte : null;
  const { info, opciones, ajustes, externos } = p;
  const v = info.video;
  const copia = p.perfil === 'apple' && sePuedeCopiar(info);
  const hw = config.hwaccel;

  // --- vídeo ---
  let antes: string[] = [];
  let video: string[];
  if (copia) {
    // `unofficial` es lo que deja escribir la caja de Dolby Vision en un MP4.
    video = ['-c:v', 'copy', ...(v!.codec === 'hevc' ? ['-tag:v', 'hvc1'] : []), '-strict', 'unofficial'];
  } else {
    const hdr = v?.hdr === 'HDR10' && opciones.hdr === true && p.codec === 'h265';
    const factor = v && v.height > 0 ? Math.min(1, ajustes.alto / v.height, (ajustes.alto * 16) / 9 / v.width) : 1;
    const par = (n: number) => Math.max(2, Math.round((n * factor) / 2) * 2);
    const w = v ? par(v.width) : -2;
    const h = v ? par(v.height) : ajustes.alto;
    const h264 = p.codec === 'h264';
    /*
     * Con la calidad sola, QSV no hace caso del techo: una 4K «ligera» salió a 16,7 Mb/s de un original de 6,7 (medido). Dándole
     * también una tasa media sí la respeta. Y nunca más del 70 % del original, o no sería ligera.
     */
    const original = info.bytes && info.duration ? (info.bytes * 8) / info.duration / 1000 : Infinity;
    const kbps = Math.round(Math.max(400, Math.min(ajustes.techoKbps * (h264 ? 1.1 : 0.75), p.perfil === 'uhd' ? original * 0.7 : Infinity)));
    const topes = ['-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.35)}k`, '-bufsize', `${kbps * 2}k`];
    if (hw === 'qsv') {
      const q = entradaQsv(v?.codec, tramo !== null);
      antes = q.antes;
      const vpp = [`w=${w}`, `h=${h}`, ...(tramo ? ['scale_mode=compute'] : [])];
      video = [
        '-vf', `${q.filtro}${hdr ? `vpp_qsv=${vpp.join(':')}:format=p010` : vppSdr(vpp, Boolean(v?.hdr))}`,
        '-c:v', h264 ? 'h264_qsv' : 'hevc_qsv', '-preset', 'veryfast', '-profile:v', h264 ? 'high' : hdr ? 'main10' : 'main',
        '-global_quality', String(ajustes.crf), ...topes,
      ];
    } else {
      const familia = hw === 'nvenc' || hw === 'amf' ? hw : null;
      video = [
        '-vf', `scale=${w}:${h},format=${hdr ? (familia ? 'p010le' : 'yuv420p10le') : 'yuv420p'}`,
        '-c:v', familia ? `${h264 ? 'h264' : 'hevc'}_${familia}` : h264 ? 'libx264' : 'libx265',
        ...(familia ? topes : ['-preset', 'veryfast', '-crf', String(ajustes.crf), ...topes.slice(2)]),
      ];
    }
    if (!h264) video.push('-tag:v', 'hvc1');
  }

  // --- audio: la elegida primero y marcada; en la copia de Apple van todas, en las ligeras una por idioma para poder cambiar sin red ---
  const elegida = info.audio.find((a) => a.streamIndex === opciones.audio) ?? info.audio.find((a) => a.default) ?? info.audio[0];
  const grande = p.perfil === 'apple' || p.perfil === 'uhd';
  const pistas = !elegida ? [] : [elegida, ...info.audio.filter((a) => a !== elegida)]
    .filter((a, i, l) => p.perfil === 'apple' || l.findIndex((b) => b.language === a.language) === i).slice(0, p.perfil === 'apple' ? undefined : 4);
  const audio = pistas.flatMap((a, i) => {
    const s = (x: string) => `${x}:a:${i}`;
    if (grande && ['aac', 'ac3', 'eac3'].includes(a.codec)) return [s('-c'), 'copy'];
    if (grande && (a.channels ?? 2) > 2) return [s('-c'), 'eac3', s('-ac'), '6', s('-b'), '640k'];
    return [s('-c'), 'aac', s('-ac'), '2', s('-b'), grande ? '256k' : ajustes.audio];
  });

  // --- subtítulos: solo los de texto; los de imagen (PGS) no existen en MP4 ---
  const dentro = opciones.subs ? info.subs.filter((x) => x.textual) : [];
  const fuera = opciones.subs ? externos : [];
  const subs = [...dentro.map((x) => ({ idioma: x.language ?? null, forzado: x.forced })), ...fuera];

  const comun = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];
  if (tramo) {
    return [
      ...comun, ...antes, ...(tramo.desde > 0 ? ['-ss', tramo.desde.toFixed(3)] : []), ...(tramo.dura !== null ? ['-t', tramo.dura.toFixed(3)] : []), '-i', p.origen,
      '-map', '0:v:0', '-map_chapters', '-1', ...video, '-progress', 'pipe:1', p.destino,
    ];
  }
  const conVideo = p.parte !== 'resto';
  return [
    ...comun,
    ...(conVideo ? antes : []), '-i', p.origen,
    ...fuera.flatMap((x) => ['-i', x.ruta]),
    ...(conVideo ? ['-map', '0:v:0'] : []),
    ...pistas.flatMap((a) => ['-map', `0:${a.streamIndex}`]),
    ...dentro.flatMap((x) => ['-map', `0:${x.streamIndex}`]),
    ...fuera.flatMap((_x, i) => ['-map', `${i + 1}:0`]),
    ...(conVideo ? video : []), ...audio,
    ...(pistas.length ? ['-disposition:a', '0', '-disposition:a:0', 'default'] : []),
    ...pistas.flatMap((a, i) => [`-metadata:s:a:${i}`, `language=${idioma(a.language)}`]),
    ...(subs.length ? ['-c:s', 'mov_text', '-disposition:s', '0'] : []),
    ...subs.flatMap((x, i) => [
      `-metadata:s:s:${i}`, `language=${idioma(x.idioma)}`,
      ...(x.forzado ? [`-metadata:s:s:${i}`, 'handler_name=Forzados'] : []),
    ]),
    '-max_muxing_queue_size', '4096',
    // El índice al principio: sin él no se puede empezar a ver hasta tenerlo entero.
    '-movflags', '+faststart',
    '-progress', 'pipe:1',
    p.destino,
  ];
}

/**
 * Segundos de película que lleva ffmpeg, leídos de `-progress`. Con subtítulos dentro da el tiempo de la pista más atrasada: se queda
 * parado, o en N/A, hasta que alguien habla (medido el 23/12/2026: 8 % hecho y decía 1 %, y a los 5 min se daba por colgado).
 * Los fotogramas sí avanzan siempre.
 */
export function segundosHechos(texto: string, fps?: number | null): number {
  const tiempo = Number(/out_time_ms=(\d+)/.exec(texto)?.[1] ?? 0) / 1e6;
  const fotogramas = Number(/frame=\s*(\d+)/.exec(texto)?.[1] ?? 0);
  return Math.max(tiempo, fps ? fotogramas / fps : 0);
}
