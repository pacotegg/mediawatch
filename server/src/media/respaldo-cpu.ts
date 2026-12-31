/*
 * Plan B cuando la gráfica deja de leer vídeo.
 *
 * El 17/12/2026 la Arc estuvo más de una hora contestando «device failed (-17)». ffmpeg no se cae: sigue sacando solo el sonido, así que
 * la web se quedaba sin imagen (o sin nada) y con 503 durante 40 minutos. Ahora esa conversión se corta y se repite con el procesador.
 * Medido en el i7-12650H: 1080p a 6,4x, 4K HDR a 1080p a 2,1x. Una a la vez: el procesador es para el resto del equipo.
 */
import type { ChildProcess } from 'node:child_process';
import { config } from '../config.ts';

/** Pasado este tiempo se vuelve a probar con la gráfica: si sigue mal, se nota en un par de segundos. */
const DESCANSO_MS = 5 * 60_000;
/** Un error suelto puede ser de un fichero dañado; con la gráfica caída salen cientos por segundo. */
const ERRORES_MINIMOS = 5;

let averiaHasta = 0;
let enUso: { proc: ChildProcess; sesion: string } | null = null;

export const usaGrafica = () => config.hwaccel === 'qsv';
export const graficaAveriada = () => usaGrafica() && Date.now() < averiaHasta;

export function anotarAveria(donde: string) {
  if (Date.now() >= averiaHasta) console.error(`[respaldo] la gráfica no lee vídeo (${donde}): se convierte con el procesador durante ${DESCANSO_MS / 60_000} min`);
  averiaHasta = Date.now() + DESCANSO_MS;
}

/** Solo para las pruebas. */
export function olvidarAveria() { averiaHasta = 0; }

/** Llama a `alFallar` una vez, en cuanto el error de la gráfica se repite. */
export function vigilarGrafica(proc: ChildProcess, alFallar: () => void) {
  let cuantos = 0;
  proc.stderr?.on('data', (d) => {
    if (cuantos >= ERRORES_MINIMOS) return;
    cuantos += String(d).split('device failed').length - 1;
    if (cuantos >= ERRORES_MINIMOS) alFallar();
  });
}

const vivo = (p: ChildProcess) => p.exitCode === null && p.signalCode === null;

/** El mismo aparato puede sustituir la suya (al saltar o cambiar de calidad); otro tiene que esperar. */
export const cpuLibre = (sesion?: string | null) => !enUso || !vivo(enUso.proc) || enUso.sesion === (sesion ?? '');

export function ocuparCpu(proc: ChildProcess, sesion?: string | null) {
  if (enUso && vivo(enUso.proc)) enUso.proc.kill('SIGKILL');
  enUso = { proc, sesion: sesion ?? '' };
}

/** Escalado (y HDR a color normal) sin gráfica. Se reduce antes de tocar el color: hacerlo a 4K no llega a tiempo real. */
export function filtroCpu(ancho: number, alto: number, hdr: boolean): string {
  const escala = `scale=${ancho || -2}:${alto}:flags=fast_bilinear`;
  if (!hdr) return `${escala},format=yuv420p`;
  return `${escala},format=yuv420p10le,zscale=t=linear:npl=100,format=gbrpf32le,tonemap=hable:desat=0,zscale=p=bt709:t=bt709:m=bt709:r=tv,format=yuv420p`;
}
