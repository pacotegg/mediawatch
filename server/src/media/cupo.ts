import type { ChildProcess } from 'node:child_process';
import { config } from '../config.ts';

/*
 * Cupo de conversiones a la vez (25/12/2026). Sin él, una conversión de más ralentizaba todas y se cortaban las que ya iban.
 * Medido en la Arc A730M con el ffmpeg de siempre: 2 de 4K a 4K (con 3, 0,96x), 3 de 4K a 1440p (a 1,65x; con 4, 1,13x), 4 de 4K a 1080p (con 6, 0,77x) y 12 de 1080p
 * (a 2,9x). En puntos: 4 (3 si sale a 1440p), 2 y medio, con 10 de tope (`config.cupoConversion`; 0 = sin límite, lo de fábrica): caben dos 4K más una a 1080p, a 1,2x.
 * Se suman los procesos VIVOS, no un contador: una conversión mal cerrada no puede dejar el cupo ocupado para siempre.
 */
export const MENSAJE_OCUPADO = 'El servidor está ocupado convirtiendo otros vídeos. Prueba en unos minutos.';

type Conversion = { proc: ChildProcess; puntos: number; sesion: string | null };
const vivas = new Set<Conversion>();

/** Lo que cuesta convertir un vídeo de ese tamaño a esa altura. */
export function puntosDe(video: { width: number; height: number } | null | undefined, altoSalida: number): number {
  if (!video || (video.width <= 2000 && video.height <= 1200)) return 0.5;
  return altoSalida > 1500 ? 4 : altoSalida > 1200 ? 3 : 2;
}

export function anotarConversion(proc: ChildProcess, puntos: number, sesion?: string | null) {
  const c: Conversion = { proc, puntos, sesion: sesion ?? null };
  vivas.add(c);
  const quitar = () => vivas.delete(c);
  proc.once('close', quitar);
  proc.once('error', quitar);
}

/** Lo que está convirtiendo Plex, que usa la misma gráfica. Lo pone `mirarPlex` justo antes de cada comprobación. */
let dePlex = 0;
export function anotarPlex(puntos: number) { dePlex = puntos; }

/** Puntos en uso. Lo del propio aparato no cuenta: al saltar, su conversión nueva llega antes de que se cierre la vieja. */
export function puntosEnUso(sesion?: string | null): number {
  let total = dePlex;
  for (const c of vivas) {
    if (c.proc.exitCode !== null || c.proc.signalCode !== null) continue;
    if (sesion && c.sesion === sesion) continue;
    total += c.puntos;
  }
  return total;
}

export function cabe(puntos: number, sesion?: string | null): boolean {
  return !(config.cupoConversion > 0) || puntosEnUso(sesion) + puntos <= config.cupoConversion;
}
