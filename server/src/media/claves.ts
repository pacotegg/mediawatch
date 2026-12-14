/*
 * Fotograma clave anterior a un segundo, para cortar un AV1 copiado sin tiempos negativos (14/12/2026).
 *
 * Al recortar con `-ss` + `-c copy` + `-avoid_negative_ts disabled` (lo que necesita la tele para que los subtítulos
 * salgan en hora), el flujo empieza en el fotograma clave anterior con tiempos negativos. AVPlay (QN93A) se lo traga
 * con HEVC, pero con AV1 se queda en IDLE sin preparar ni dar error. Medido con un AV1 real: cortado en 5 s se
 * cuelga; cortado justo en su fotograma clave (10,218 s) prepara en 0,3 s. Así que con AV1 se corta EN el clave y
 * la tele pide antes cuál es (`/api/play/:id/clave`) para poner ahí su reloj.
 */
import { spawn } from 'node:child_process';
import { config } from '../config.ts';

/** Margen por redondeo: la tele manda el segundo con tres decimales. */
const HOLGURA = 0.05;

/** Tiempos de los paquetes clave de vídeo entre `desde` y `hasta` (segundos), según ffprobe; `null` si ffprobe falla. */
function clavesEntre(ruta: string, desde: number, hasta: number): Promise<number[] | null> {
  return new Promise((resolver) => {
    const args = [
      '-v', 'error', '-select_streams', 'v:0',
      '-read_intervals', `${desde.toFixed(3)}%${hasta.toFixed(3)}`,
      '-show_entries', 'packet=pts_time,flags', '-of', 'csv=p=0', ruta,
    ];
    let salida = '';
    const p = spawn(config.ffprobe, args, { windowsHide: true, timeout: 10_000 });
    p.stdout.on('data', (d) => { salida += d; });
    p.on('error', () => resolver(null));
    p.on('close', (codigo) => {
      if (codigo !== 0) return resolver(null);
      resolver(salida.split(/\r?\n/)
        .map((l) => l.split(','))
        .filter((c) => c.length >= 2 && c[1].includes('K'))
        .map((c) => Number(c[0]))
        .filter((n) => Number.isFinite(n)));
    });
  });
}

/** El último fotograma clave en `t` o antes. Si no se puede saber, devuelve `t` (y la tele, si no prepara, convierte). */
export async function claveAnterior(ruta: string, t: number): Promise<number> {
  if (!(t > 0)) return 0;
  for (const ventana of [30, 300]) {
    const leidas = await clavesEntre(ruta, Math.max(0, t - ventana), t + HOLGURA);
    // Si ffprobe falla, NUNCA 0: la película volvería al principio.
    if (leidas === null) return t;
    const claves = leidas.filter((k) => k <= t + HOLGURA);
    if (claves.length) return Math.max(...claves);
    if (t - ventana <= 0) return 0;
  }
  return t;
}
