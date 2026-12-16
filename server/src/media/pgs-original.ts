/**
 * Subtítulos PGS sin tocar, para que la web y la tele pinten la imagen original (`web/src/lib/pgs.ts`).
 *
 * Se sirven por ventanas y no enteros: en un MKV los subtítulos van repartidos por todo el fichero, así que sacar la
 * pista completa obliga a leer la película (204 s en una de 9,8 GB en E:). Una ventana de 2 min tarda 1-3 s
 * (medido el 16/12/2026 con una de 30 GB en C:) y ese trozo lo va a pedir el reproductor enseguida de todos modos.
 */
import { spawn } from 'node:child_process';
import { config } from '../config.ts';

/** Debe coincidir con `VENTANA_S` de `web/src/lib/pgs.ts` (lo comprueba una prueba). */
export const VENTANA_S = 120;
/** Se empieza un poco antes: un subtítulo puesto justo antes del corte tiene que verse al saltar ahí. */
const MARGEN_S = 20;

/** Argumentos de ffmpeg para la ventana `k` (0, 1, 2…) de la pista `streamIndex`. */
export function argumentosVentana(ruta: string, streamIndex: number, k: number): string[] {
  const desde = Math.max(0, k * VENTANA_S - MARGEN_S);
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    // `-copyts`: los tiempos siguen siendo los de la película, no los del corte.
    '-ss', String(desde), '-t', String((k + 1) * VENTANA_S - desde), '-copyts', '-i', ruta,
    '-map', `0:${streamIndex}`, '-c', 'copy', '-f', 'sup', 'pipe:1',
    // El vídeo, a la basura: sin él ffmpeg no ve pasar el tiempo y sigue leyendo hasta el siguiente subtítulo,
    // que en una pista de forzados puede estar tres cuartos de hora más allá.
    '-map', '0:v:0?', '-c', 'copy', '-f', 'null', '-',
  ];
}

/** La ventana en formato `.sup` (vacía si ahí no hay subtítulos). Lanza si ffmpeg falla. */
export function ventanaPgs(ruta: string, streamIndex: number, k: number, alCancelar?: (parar: () => void) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const proc = spawn(config.ffmpeg, argumentosVentana(ruta, streamIndex, k), { windowsHide: true, timeout: 60_000 });
    const trozos: Buffer[] = [];
    let error = '';
    proc.stdout.on('data', (d: Buffer) => trozos.push(d));
    proc.stderr.on('data', (d: Buffer) => { error = (error + d).slice(-500); });
    proc.on('error', reject);
    proc.on('close', (codigo) => (codigo === 0 ? resolve(Buffer.concat(trozos)) : reject(new Error(`ffmpeg ${codigo}: ${error.trim()}`))));
    alCancelar?.(() => proc.kill('SIGKILL'));
  });
}
