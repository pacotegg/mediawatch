/*
 * Convertir una copia deprisa: el vídeo se parte por fotogramas clave en tres tramos que van a la vez, el sonido y los subtítulos por
 * su lado, y al final se une todo sin recodificar.
 *
 * Medido el 23/12/2026 con un 4K HDR a 1080p en la Arc A730M: del tirón, 4-5x; escalando en modo `compute`, 9x; tres tramos así, 18x.
 * Si algo no cuadra se lanza un error y quien llama la hace del tirón, que no falla: esto es solo para ir más rápido.
 */
import { spawn } from 'node:child_process';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config.ts';
import { argumentosConOpciones, segundosHechos, type AjustesPerfil, type Opciones, type SubExterno } from './descarga-apple.ts';
import { clavesDeMkv } from './indice-mkv.ts';
import { hayAlguienViendo } from './ocupado.ts';
import { probeFile, type MediaInfo } from './probe.ts';

/** Dónde cortar: el fotograma clave más cercano a cada parte igual. Vacío: no merece la pena o no se puede. */
export function cortes(claves: { t: number }[], duracion: number, partes: number): number[] {
  if (duracion < 300 || claves.length < partes * 2) return [];
  const l: number[] = [];
  for (let i = 1; i < partes; i++) {
    const quiero = (duracion * i) / partes;
    l.push(claves.reduce((a, b) => (Math.abs(b.t - quiero) < Math.abs(a - quiero) ? b.t : a), 0));
  }
  return l.every((t, i) => t > (l[i - 1] ?? 0) + 60 && t < duracion - 60) ? l : [];
}

export async function convertirPorPartes(p: {
  id: number; dir: string; origen: string; destino: string; info: MediaInfo; opciones: Opciones; perfil: string; ajustes: AjustesPerfil; codec: 'h265' | 'h264';
  externos: SubExterno[]; procesos: Set<ReturnType<typeof spawn>>; cancelada: () => boolean; alAvanzar: (parte: number) => void;
}): Promise<void> {
  const { info, procesos } = p;
  const fps = info.video?.fps ?? 0;
  // Si alguien está viendo algo se deja gráfica libre.
  const claves = await clavesDeMkv(p.origen).catch(() => null);
  const donde = claves && fps > 0 && claves[0] && claves[0].t < 30 ? cortes(claves, info.duration, hayAlguienViendo() ? 2 : 3) : [];
  if (p.cancelada()) throw new Error('quitada');

  // Hay vídeos que empiezan algo después que el sonido (1,1 s en «2013: Rescate en L.A.»): al unir hay que devolverles ese hueco.
  const hueco = donde.length ? claves![0]!.t : 0;
  const limites = [0, ...donde];
  const ruta = (s: string) => join(p.dir, `${p.id}-parte-${s}`).replace(/\\/g, '/');
  // ffmpeg cuenta la duración desde el primer fotograma, no desde el cero del fichero.
  const tramos = limites.map((desde, i) => ({ desde, dura: i + 1 < limites.length ? limites[i + 1]! - (desde || hueco) : null, fichero: ruta(`${i}.mp4`), hechos: 0 }));
  const resto = ruta('resto.mp4');
  const lista = ruta('lista.txt');
  const hayResto = info.audio.length > 0 || p.externos.length > 0 || (p.opciones.subs === true && info.subs.some((s) => s.textual));

  let fallo: Error | null = null;
  const correr = (args: string[], alAvanzar?: (s: number) => void) => new Promise<void>((bien, mal) => {
    if (fallo || p.cancelada()) { mal(fallo ?? new Error('quitada')); return; }
    const proc = spawn(config.ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    procesos.add(proc);
    let errores = '';
    let marca = '';
    let vivo = Date.now();
    // Un disco que no contesta dejaba la cola parada para siempre.
    const vigia = setInterval(() => { if (Date.now() - vivo > 5 * 60_000) { errores += ' sin avanzar en 5 minutos'; proc.kill('SIGKILL'); } }, 30_000);
    const acabar = (e: Error | null) => {
      clearInterval(vigia);
      procesos.delete(proc);
      if (!e) { bien(); return; }
      // Caído uno, los demás sobran.
      fallo ??= e;
      procesos.forEach((x) => x.kill('SIGKILL'));
      mal(e);
    };
    proc.stderr.on('data', (d) => { errores = (errores + String(d)).slice(-1500); });
    proc.stdout.on('data', (d) => {
      const texto = String(d);
      // El tamaño también cuenta como avance: con pocos subtítulos el tiempo se queda parado.
      const ahora = /frame=.*|total_size=.*/.exec(texto)?.[0] + /total_size=.*/.exec(texto)?.[0]!;
      if (ahora !== marca) { marca = ahora; vivo = Date.now(); }
      alAvanzar?.(segundosHechos(texto, fps));
    });
    proc.on('error', acabar);
    proc.on('close', (c) => acabar(c === 0 ? null : new Error(errores.trim() || `ffmpeg ${c}`)));
  });

  try {
    const trabajos = tramos.map((t) => correr(argumentosConOpciones({ ...p, destino: t.fichero, parte: t }), (s) => {
      t.hechos = Math.max(t.hechos, s);
      p.alAvanzar((tramos.reduce((n, x) => n + x.hechos, 0) / info.duration) * 0.97);
    }));
    if (hayResto) trabajos.push(correr(argumentosConOpciones({ ...p, destino: resto, parte: 'resto' })));
    const r = await Promise.allSettled(trabajos);
    const malo = r.find((x) => x.status === 'rejected');
    if (malo) throw fallo ?? (malo.reason as Error);
    // Un corte mal hecho desplazaría el sonido de ahí en adelante: cada tramo tiene que durar lo suyo.
    for (const t of tramos) {
      const real = t.dura === null ? null : (await probeFile(t.fichero)).duration;
      if (real !== null && Math.abs(real - t.dura!) > 0.15) throw new Error(`un tramo dura ${real.toFixed(2)} s y debía durar ${t.dura!.toFixed(2)}`);
    }

    writeFileSync(lista, tramos.map((t) => `file '${t.fichero.split('/').pop()}'\n${t.dura !== null ? `duration ${t.dura.toFixed(6)}\n` : ''}`).join(''));
    await correr([
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...(hueco > 0 ? ['-itsoffset', hueco.toFixed(3)] : []), '-f', 'concat', '-safe', '0', '-i', lista, ...(hayResto ? ['-i', resto] : []),
      '-map', '0:v:0', ...(hayResto ? ['-map', '1:a?', '-map', '1:s?'] : []), '-c', 'copy', ...(p.codec === 'h265' ? ['-tag:v', 'hvc1'] : []),
      '-movflags', '+faststart', '-progress', 'pipe:1', p.destino,
    ]);
  } finally {
    for (const f of [...tramos.map((t) => t.fichero), resto, lista]) if (existsSync(f)) try { unlinkSync(f); } catch { /* aún abierto: se pisa la próxima vez */ }
  }
}
