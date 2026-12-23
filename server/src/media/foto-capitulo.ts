/*
 * La foto de cada capítulo (23/12/2026). La tele usaba las miniaturas de la barra, de 160 px, estiradas a 300 y forzadas a 16:9:
 * borrosas y deformadas, y sin ninguna foto en las películas que aún no las tienen hechas. Esto saca un fotograma de 640 px de la
 * propia película, una sola vez, y lo guarda en la carpeta de miniaturas del fichero (se limpia con ella).
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { config } from '../config.ts';
import { dirFor } from './trickplay.ts';

const run = promisify(execFile);
/** Los capítulos empiezan a menudo en un fundido a negro: se mira un poco después, y más allá si aún sale en negro. */
const DESPUES = [3, 15, 35];
/** Un fotograma negro de 640 px ocupa unos cientos de bytes en WebP; una escena oscura de verdad, más de 1.500. */
const NEGRO = 1000;
/** Dos a la vez como mucho: leen del mismo disco que el vídeo que se está viendo. */
const A_LA_VEZ = 2;
const ESCALA = 'scale=640:trunc(640/dar/2)*2,setsar=1';
/** De HDR a SDR; sin esto salen lavadas. */
const TONO =
  'zscale=tin=smpte2084:min=bt2020nc:pin=bt2020:rin=tv:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,' +
  'zscale=t=bt709:m=bt709:r=tv,format=yuv420p';

let enMarcha = 0;
const cola: (() => void)[] = [];
async function conTurno<T>(f: () => Promise<T>): Promise<T> {
  if (enMarcha >= A_LA_VEZ) await new Promise<void>((r) => cola.push(r));
  else enMarcha++;
  try {
    return await f();
  } finally {
    const siguiente = cola.shift();
    if (siguiente) siguiente();
    else enMarcha--;
  }
}

/** Los capítulos que caen dentro de la película: hay ficheros con marcas a 47.000 s en una de 5.630. */
export const capitulosDentro = <T extends { start: number }>(capitulos: T[], duracion: number): T[] =>
  duracion > 0 ? capitulos.filter((c) => c.start < duracion) : capitulos;

const pedidas = new Map<string, Promise<string | null>>();

export function fotoCapitulo(fileId: number, ruta: string, inicio: number, hdr: boolean, fin = 0): Promise<string | null> {
  const destino = join(dirFor(fileId), `cap-${Math.round(inicio)}.webp`);
  if (existsSync(destino)) return Promise.resolve(destino);
  const ya = pedidas.get(destino);
  if (ya) return ya;
  const sacar = async (filtro: string, segundo: number) => {
    const parcial = destino + '.parcial';
    try {
      await run(config.ffmpeg, [
        '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-skip_frame', 'nokey', '-ss', String(segundo), '-i', ruta,
        '-map', '0:v:0', '-frames:v', '1', '-vf', filtro, '-c:v', 'libwebp', '-quality', '78', '-f', 'webp', parcial,
      ], { windowsHide: true, timeout: 20_000 });
      // Se renombra al final: una foto a medias no puede quedar como buena. Si no hubo fotograma, no hay fichero y falla.
      renameSync(parcial, destino);
      return true;
    } catch {
      return false;
    }
  };
  const tarea = conTurno(async () => {
    mkdirSync(dirFor(fileId), { recursive: true });
    let hecha = false;
    for (const d of DESPUES) {
      if (d !== DESPUES[0] && !(inicio + d < fin)) break;
      // Sin HDR, o si la conversión de color no vale para ese fichero, tal cual.
      const bien = (hdr && (await sacar(`${ESCALA},${TONO}`, inicio + d))) || (await sacar(ESCALA, inicio + d));
      hecha = hecha || bien;
      if (!bien || statSync(destino).size > NEGRO) break;
    }
    // Un capítulo pegado al final: detrás ya no queda ningún fotograma clave.
    return hecha || (await sacar(ESCALA, Math.max(0, inicio - 10))) ? destino : null;
  }).finally(() => pedidas.delete(destino));
  pedidas.set(destino, tarea);
  return tarea;
}
