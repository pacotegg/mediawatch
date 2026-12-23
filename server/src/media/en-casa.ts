/*
 * ¿Este aparato está en casa? Solo para elegir calidad: NUNCA para dar permisos (eso es `deFuera`).
 *
 * La web instalada en un iPad entra siempre por el dominio, también desde el sofá, y Caddy la ve llegar con la dirección pública de la
 * propia línea (23/12/2026: las 203 peticiones del iPad). Es la misma a la que apunta el dominio, y así se reconoce.
 */
import { lookup } from 'node:dns/promises';
import type { FastifyRequest } from 'fastify';
import { deFuera } from '../routes/auth.ts';

const vistas = new Map<string, { hasta: number; ips: Promise<string[]> }>();

function direccionesDe(nombre: string): Promise<string[]> {
  const v = vistas.get(nombre);
  if (v && v.hasta > Date.now()) return v.ips;
  if (vistas.size > 20) vistas.clear();
  // El DNS puede no contestar: a los 2 s se da por «fuera», que es lo prudente.
  const ips = Promise.race([
    lookup(nombre, { all: true }).then((l) => l.map((x) => x.address), () => [] as string[]),
    new Promise<string[]>((r) => { setTimeout(() => r([]), 2_000).unref(); }),
  ]);
  vistas.set(nombre, { hasta: Date.now() + 5 * 60_000, ips });
  return ips;
}

/** Las IPv6 de una misma casa comparten los primeros 64 bits. */
const red = (ip: string) => {
  const l = ip.replace(/^::ffff:/, '');
  return l.includes(':') && !l.includes('::') ? l.split(':').slice(0, 4).join(':') : l;
};

export async function enCasa(req: Pick<FastifyRequest, 'ip' | 'headers' | 'hostname'>, resolver = direccionesDe): Promise<boolean> {
  if (!deFuera(req as FastifyRequest)) return true;
  const nombre = req.hostname?.replace(/:\d+$/, '') ?? '';
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(nombre) || /^[\d.]+$/.test(nombre)) return false;
  return (await resolver(nombre)).some((ip) => red(ip) === red(req.ip));
}
