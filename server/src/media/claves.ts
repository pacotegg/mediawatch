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

/*
 * Corte limpio para los demás códecs (22/12/2026). Al reanudar en un segundo cualquiera, la tele recibía el vídeo desde el clave
 * anterior (hasta 10 s de 4K de más; mediana 3,4 s en 93 aperturas reales) y el audio solo desde el punto pedido: tardaba en juntarlos.
 * Cortar EXACTAMENTE en el clave es peor: con fotogramas B, ffmpeg busca 3/23 s (0,130 s) antes de lo pedido y cae en el clave ANTERIOR
 * (medido: de 134 a 240 fotogramas de más). Pidiendo el clave + 0,2 s sobran 5 y el audio empieza a la vez que el vídeo.
 * Con 0,135 s bastaba en ffmpeg 8.1.1 (Windows), pero no en el 8.0.1 de Ubuntu con MKV: caía un clave antes (lo vio el CI).
 */
export const MARGEN_CORTE = 0.2;
/*
 * Lo que se retrasa el flujo cortado para que su fotograma clave tenga hora. Pidiendo el clave + 0,2 s, el clave sale en −0,2 s y
 * Matroska no admite horas negativas: se leía SIN hora, la tele lo perdía y la imagen quedaba congelada con el audio sonando.
 * Visto en la QN93A el 22/12/2026 con dos películas: sin retraso se congela en las dos, con él en ninguna. 0,4 y no 0,2 porque el
 * audio puede empezar 0,32 s antes. Solo si el cliente lo pide (`cero=1`), que tiene que restarlo de su reloj.
 */
export const COLCHON = 0.4;
export const argsColchon = (pedido: boolean) => (pedido ? ['-output_ts_offset', String(COLCHON)] : []);
/** Más lejos que esto no compensa volver atrás: mejor el punto exacto, como siempre. */
const MAX_ATRAS = 12;
/** En los saltos a un punto con sentido (capítulo, fin de la cabecera) solo se mueve si el clave está así de cerca. */
const CERCA = 1.5;

export type ModoCorte = 'reanudar' | 'salto' | 'exacto';

/** De los claves que hay alrededor de `t`, cuál usar; `null` si ninguno sirve. `desde`: por dónde iba (solo en un salto). */
export function elegirClave(claves: number[], t: number, modo: ModoCorte, desde = NaN): number | null {
  let sirven = claves;
  if (modo === 'reanudar') sirven = claves.filter((k) => k <= t + HOLGURA && t - k <= MAX_ATRAS);
  else if (modo === 'exacto') sirven = claves.filter((k) => Math.abs(k - t) <= CERCA);
  else {
    sirven = claves.filter((k) => Math.abs(k - t) <= MAX_ATRAS);
    // Avanzar siempre avanza y retroceder siempre retrocede, aunque el clave más cercano quede al otro lado.
    if (desde < t) sirven = sirven.filter((k) => k > desde + 1);
    else if (desde > t) sirven = sirven.filter((k) => k < desde - 1);
  }
  return sirven.length ? sirven.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a)) : null;
}

/** Segundo por el que pedir el flujo para que vídeo y audio empiecen juntos cerca de `t`; el mismo `t` si no se puede. */
export async function corteLimpio(ruta: string, codec: string | undefined, t: number, modo: ModoCorte, desde?: number): Promise<number> {
  if (!(t > 0)) return 0;
  const claves = await clavesEntre(ruta, Math.max(0, t - MAX_ATRAS), t + (modo === 'reanudar' ? HOLGURA : MAX_ATRAS));
  const k = claves && elegirClave(claves, t, modo, desde);
  // Un AV1 fuera de su clave cuelga AVPlay: si no hay uno que guste, el anterior.
  if (codec === 'av1') return k ?? claveAnterior(ruta, t);
  if (k === null) return t;
  return k > 0 ? Math.round((k + MARGEN_CORTE) * 1000) / 1000 : 0;
}
