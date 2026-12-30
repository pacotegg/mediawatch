/**
 * Si hay alguien viendo algo, el servidor no se pone a trabajar por su cuenta.
 *
 * La biblioteca vive en un disco mecánico de 12 TB. Los trabajos por lotes
 * —huellas acústicas para detectar cabeceras, miniaturas de la barra— leen ese
 * mismo plato, y con los dos a la vez el vídeo se queda sin datos: la película
 * no arranca y las peticiones a la API empiezan a agotar el tiempo de espera.
 * Pasó de verdad, en el salón, mientras los dos lotes corrían de fondo.
 *
 * No hace falta nada sofisticado: cada petición de vídeo deja su hora aquí, y
 * los lotes miran el reloj antes de empezar cada pieza. El margen es generoso
 * a propósito —una reproducción directa pide el fichero una sola vez y luego se
 * pasa dos horas sin volver a hablar— así que se cuenta también el progreso que
 * el cliente va guardando mientras ve algo.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { config, DATA_DIR } from '../config.ts';

/** Cuánto se considera «todavía viendo» desde la última señal. */
const MARGEN_MS = 5 * 60_000;

const ARCHIVO_ACTIVIDAD = join(DATA_DIR, 'actividad.timestamp');
let ultimaSenal = 0;
let ultimoEscrito = 0;
let escribiendo = false;

/**
 * La llaman la ruta de vídeo y la de progreso. Se escribe sin esperar: con C: saturado (descompresiones) la escritura
 * síncrona paraba el servidor entero hasta 5,9 s (medido el 22/12/2026).
 */
export function marcarActividad() {
  ultimaSenal = Date.now();
  if (!escribiendo && ultimaSenal - ultimoEscrito > 5000) {
    ultimoEscrito = ultimaSenal;
    escribiendo = true;
    writeFile(ARCHIVO_ACTIVIDAD, String(ultimaSenal), 'utf-8').catch(() => {}).finally(() => { escribiendo = false; });
  }
}

/** Si se está viendo algo en Plex, que lee el mismo disco. Solo frena los lotes largos, no lo que pide una persona. */
let plexViendo = false;
export function anotarViendoPlex(viendo: boolean) { plexViendo = viendo; }
/** Lo mismo que `hayAlguienViendo`, contando también Plex: para las tandas largas (cabeceras, créditos y miniaturas). */
export const hayAlguienViendoOPlex = () => plexViendo || hayAlguienViendo();

export function hayAlguienViendo(): boolean {
  let senal = ultimaSenal;
  try {
    if (existsSync(ARCHIVO_ACTIVIDAD)) {
      // Vacío = otro proceso lo está escribiendo ahora: vale la fecha del fichero.
      const leido = parseInt(readFileSync(ARCHIVO_ACTIVIDAD, 'utf-8'), 10);
      const fsSenal = Number.isFinite(leido) ? leido : statSync(ARCHIVO_ACTIVIDAD).mtimeMs;
      if (Number.isFinite(fsSenal) && fsSenal > senal) {
        senal = fsSenal;
      }
    }
  } catch {}
  return Date.now() - senal < MARGEN_MS;
}

/** Solo frena lo que cae dentro de una biblioteca: las carpetas de entrada del scraper no son el disco que se está leyendo. */
export function hayAlguienViendoEn(ruta: string): boolean {
  const r = resolve(ruta).toLowerCase();
  const enBiblioteca = config.libraries.some((l) => {
    const p = resolve(l.path).toLowerCase();
    return r === p || r.startsWith(p + sep);
  });
  return enBiblioteca && hayAlguienViendo();
}

/**
 * Espera a que la casa se quede tranquila. Devuelve false si le dicen que pare
 * mientras espera, para que el lote pueda cortar sin terminar la pieza.
 */
export async function esperarSiHayAlguienViendo(sigueEnMarcha: () => boolean, hay = hayAlguienViendo): Promise<boolean> {
  while (hay()) {
    if (!sigueEnMarcha()) return false;
    await new Promise((r) => setTimeout(r, 30_000));
  }
  return sigueEnMarcha();
}
