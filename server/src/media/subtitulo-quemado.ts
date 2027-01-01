/*
 * Subtítulos dibujados sobre la imagen al convertir (`quemar=<pista>` en el HLS), para aparatos que no saben ponerlos: los
 * decodificadores y teles por DLNA. Medido en la Arc (01/01/2027): un 8 % de un núcleo en 1080p y nada en 4K HDR.
 *
 * Los de texto salen del índice del MKV (`subtitulo-rapido.ts`). Para no hacer esperar al empezar, primero solo los del próximo
 * cuarto de hora; el resto se lee por detrás y se guarda. Una conversión que arranca con una parte acaba donde acaba la parte,
 * y el trozo siguiente abre otra ya con todos. Los de imagen (PGS, DVD) los saca ffmpeg de la misma lectura del vídeo.
 */
import { spawn } from 'node:child_process';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config.ts';
import { aSrt, deTexto, frasesDeMkv, type Frase } from './subtitulo-rapido.ts';

const TRAMO_S = 900;
const DE_IMAGEN = new Set(['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle']);

export type Quemado =
  | { id: string; desfase: number; imagen: number }
  /** `hasta`: segundo de la película hasta el que se tienen; `null` si están todas. */
  | { id: string; desfase: number; frases: Frase[]; hasta: number | null };

export type PeticionQuemado = {
  ruta: string;
  id: string;
  /** La pista dentro del vídeo, o el fichero suelto. */
  indice?: number;
  codec?: string;
  externo?: string;
  desfase: number;
  /** Dónde guardarlas. */
  cache: string;
  /** El segundo que se va a convertir y lo que dura un trozo: una parte acaba siempre en un límite entre trozos. */
  desde: number;
  paso: number;
  /** Sacarlos leyendo la película entera, para los que no traen índice. */
  deVerdad: () => Promise<string>;
};

type Guardado = { clave: string; todas: Promise<Frase[]> | null; lista: Frase[] | null; parte: { desde: number; hasta: number; frases: Frase[] } | null };
const enMemoria = new Map<string, Guardado>();

const comoTexto = (b: Buffer) => {
  const t = b.toString('utf8');
  return t.includes('\uFFFD') ? b.toString('latin1') : t;
};

function aSrtConFfmpeg(ruta: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(config.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-i', ruta, '-f', 'srt', 'pipe:1'], { windowsHide: true, timeout: 60_000, stdio: ['ignore', 'pipe', 'ignore'] });
    const trozos: Buffer[] = [];
    proc.stdout.on('data', (d: Buffer) => trozos.push(d));
    proc.on('error', reject);
    proc.on('close', (c) => (c === 0 ? resolve(Buffer.concat(trozos).toString('utf8')) : reject(new Error(`ffmpeg ${c}`))));
  });
}

/** Lo que hay que dibujar a partir de `desde`. Lanza si no se pueden sacar. */
export async function subtituloParaQuemar(p: PeticionQuemado): Promise<Quemado> {
  const base = { id: p.id, desfase: p.desfase };
  if (p.indice !== undefined && DE_IMAGEN.has(p.codec ?? '')) return { ...base, imagen: p.indice };

  const origen = p.externo ?? p.ruta;
  const s = await stat(origen);
  // Con el tamaño y la fecha: si se sustituye la película, los de la anterior no valen.
  const clave = `${origen}|${p.indice ?? ''}|${s.size}|${Math.round(s.mtimeMs)}`;
  let g = enMemoria.get(p.cache);
  if (g?.clave !== clave) {
    g = { clave, todas: null, lista: null, parte: null };
    enMemoria.set(p.cache, g);
    if (enMemoria.size > 30) enMemoria.delete(enMemoria.keys().next().value!);
    const deDisco = await readFile(p.cache, 'utf8').then((t) => JSON.parse(t) as { clave: string; frases: Frase[] }).catch(() => null);
    if (deDisco?.clave === clave) g.lista = deDisco.frases;
  }
  const mio = g;
  if (mio.lista) return { ...base, frases: mio.lista, hasta: null };

  const completar = () => (mio.todas ??= (async () => {
    let frases: Frase[] | null;
    if (p.externo) frases = deTexto(/\.(ass|ssa)$/i.test(p.externo) ? await aSrtConFfmpeg(p.externo) : comoTexto(await readFile(p.externo)));
    // De dos en dos: por detrás, sin quitarle el disco a la conversión.
    else frases = (await frasesDeMkv(p.ruta, p.indice!, undefined, 2)) ?? deTexto(await p.deVerdad());
    if (!frases.length) throw new Error('No se han podido sacar los subtítulos');
    mio.lista = frases;
    await writeFile(p.cache, JSON.stringify({ clave, frases })).catch(() => undefined);
    return frases;
  })().finally(() => { mio.todas = null; }));

  if (!p.externo) {
    const quiere = p.desde - p.desfase;
    if (!mio.parte || quiere < mio.parte.desde || p.desde >= mio.parte.hasta) {
      const hasta = Math.ceil((p.desde + TRAMO_S) / p.paso) * p.paso;
      const frases = await frasesDeMkv(p.ruta, p.indice!, [quiere, hasta - p.desfase]);
      if (frases) mio.parte = { desde: quiere, hasta, frases };
      else return { ...base, frases: await completar(), hasta: null };
    }
    const { frases, hasta } = mio.parte!;
    completar().catch((e) => console.error('[subtitulos] no se pudieron completar:', (e as Error).message));
    return { ...base, frases, hasta };
  }
  return { ...base, frases: await completar(), hasta: null };
}

/** Letra blanca con borde, sin fondo, y con el aire de abajo justo para que una tele que recorta los bordes no se la coma. */
const ESTILO = 'FontName=Arial,FontSize=17,Outline=1.1,Shadow=0.4,MarginV=16,MarginL=24,MarginR=24';

/** El `.srt` de una conversión que empieza en `inicio`, y el filtro que lo dibuja (con ffmpeg corriendo en su carpeta). */
export const srtDesde = (q: { frases: Frase[]; desfase: number }, inicio: number) => aSrt(q.frases, q.desfase - inicio);
export const NOMBRE_SRT = 'sub.srt';
export const filtroTexto = (ancho: number, alto: number) => `subtitles=${NOMBRE_SRT}:charenc=UTF-8:original_size=${ancho}x${alto}:force_style='${ESTILO}'`;

/** Los de imagen se ajustan enteros al cuadro: en una panorámica recortada, los de la franja negra se perderían. */
export function grafoImagen(video: string, q: { imagen: number; desfase: number }, ancho: number, alto: number): string {
  const tiempo = q.desfase ? `setpts=PTS+${q.desfase.toFixed(3)}/TB,` : '';
  return `[0:v:0]${video}[v];[0:${q.imagen}]${tiempo}scale=${ancho}:${alto}:force_original_aspect_ratio=decrease[s];[v][s]overlay=(W-w)/2:(H-h)/2:eof_action=pass,format=nv12[o]`;
}
