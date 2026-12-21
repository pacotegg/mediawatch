import { execFile } from 'node:child_process';

/*
 * Con qué tarjeta gráfica se reproduce en Windows. Hasta la 0.6.2 se mandaba a mpv una «Intel Arc A730M» fija, la del HTPC:
 * en un equipo sin ella mpv se cerraba nada más nacer y se acababa viendo en el reproductor de la web (portátil con una GTX 1650).
 */
export type Adaptador = { fabricante: number; nombre: string };

/** La lista que da `mpv --d3d11-adapter=help`: «Adapter 0: vendor: 32902, description: Intel(R) UHD Graphics». */
export function leerAdaptadores(texto: string): Adaptador[] {
  return [...texto.matchAll(/^Adapter \d+: vendor: (\d+), description: (.+?)\s*$/gm)].map((m) => ({ fabricante: Number(m[1]), nombre: m[2] }));
}

const NVIDIA = 0x10de, AMD = 0x1002, INTEL = 0x8086;

/** Dedicada antes que integrada. Lo que no es de un fabricante conocido (Microsoft Basic Render, pantallas virtuales) no cuenta. */
function puntos({ fabricante, nombre }: Adaptador): number {
  if (fabricante === NVIDIA) return 3;
  if (fabricante === AMD) return /\bRX\b|\bPro\b|\bVII\b/i.test(nombre) ? 3 : 1; // «AMD Radeon(TM) Graphics» a secas es la integrada
  if (fabricante === INTEL) return /\bArc\b.*\b[AB]\d{2,3}[A-Z]?\b/i.test(nombre) ? 3 : 1; // «Arc A730M» o «Arc B580»; «Arc Graphics» a secas es la integrada
  return 0;
}

/** La mejor de las que hay, o `null` para que decida mpv. Una elegida a mano (`gpuAdapter`) manda, pero solo si está en el equipo. */
export function mejorAdaptador(hay: Adaptador[], elegido?: string): string | null {
  const aMano = elegido ? hay.find((a) => a.nombre.toLowerCase().startsWith(elegido.toLowerCase())) : undefined;
  if (aMano) return aMano.nombre;
  let mejor: Adaptador | null = null;
  for (const a of hay) if (puntos(a) > (mejor ? puntos(mejor) : 0)) mejor = a;
  return mejor?.nombre ?? null;
}

/** Se pregunta al propio mpv (~0,2 s): así el nombre es exactamente el que él acepta. Si falla, lista vacía y decide mpv. */
export function adaptadoresDe(exe: string): Promise<Adaptador[]> {
  return new Promise((resolve) => {
    execFile(exe, ['--no-config', '--d3d11-adapter=help'], { timeout: 5000, windowsHide: true }, (_err, stdout) => resolve(leerAdaptadores(String(stdout ?? ''))));
  });
}
