/*
 * Dónde se puede cortar un MKV sin recodificar: sus fotogramas clave, leídos del índice del propio fichero («Cues»).
 *
 * Con `ffprobe` habría que recorrer la película entera (varios GB de E:); el índice son unos KB. Trae el segundo de cada clave
 * y el byte donde empieza, así que también sale cuánto pesa cada trozo.
 */
import { open, type FileHandle } from 'node:fs/promises';

export type Clave = { t: number; byte: number };

export const ID = { ebml: 0x1a45dfa3, segmento: 0x18538067, seekHead: 0x114d9b74, info: 0x1549a966, pistas: 0x1654ae6b, cues: 0x1c53bb6b, cluster: 0x1f43b675, etiquetas: 0x1254c367 };
/** Un índice de verdad ocupa KB; más que esto es un fichero roto y no se carga en memoria. */
const MAX_CUES = 32 * 1024 * 1024;

type Elemento = { id: number; datos: number; largo: number };

/** Cabecera EBML en `p`: identificador y tamaño. `largo` = -1 si el tamaño es desconocido (grabaciones en directo). */
export function cabecera(b: Buffer, p: number): Elemento | null {
  if (p >= b.length || b[p] === 0) return null;
  const nId = Math.clz32(b[p]) - 23;
  if (nId > 4 || p + nId >= b.length) return null;
  const id = b.readUIntBE(p, nId);
  const q = p + nId;
  if (b[q] === 0) return null;
  const nTam = Math.clz32(b[q]) - 23;
  if (q + nTam > b.length) return null;
  let largo = b[q] & (0xff >> nTam);
  let todosUnos = largo === (0xff >> nTam);
  for (let i = 1; i < nTam; i++) {
    largo = largo * 256 + b[q + i];
    if (b[q + i] !== 0xff) todosUnos = false;
  }
  return { id, datos: q + nTam, largo: todosUnos ? -1 : largo };
}

export function* hijos(b: Buffer, desde: number, hasta: number): Generator<Elemento> {
  for (let p = desde; p < hasta; ) {
    const e = cabecera(b, p);
    if (!e || e.largo < 0 || e.datos + e.largo > hasta) return;
    yield e;
    p = e.datos + e.largo;
  }
}

export function entero(b: Buffer, e: Elemento): number {
  let n = 0;
  for (let i = 0; i < e.largo; i++) n = n * 256 + b[e.datos + i];
  return n;
}

export async function leer(f: FileHandle, desde: number, largo: number): Promise<Buffer> {
  const b = Buffer.alloc(largo);
  const { bytesRead } = await f.read(b, 0, largo, desde);
  return b.subarray(0, bytesRead);
}

/** Los claves del vídeo, en orden. `null` si no es un MKV o no trae índice: entonces no se puede trocear sin recodificar. */
export async function clavesDeMkv(ruta: string): Promise<Clave[] | null> {
  const f = await open(ruta, 'r').catch(() => null);
  if (!f) return null;
  try {
    const cab = await leer(f, 0, 4096);
    const ebml = cabecera(cab, 0);
    if (!ebml || ebml.id !== ID.ebml || ebml.largo < 0) return null;
    const seg = cabecera(cab, ebml.datos + ebml.largo);
    if (!seg || seg.id !== ID.segmento) return null;
    const base = seg.datos;

    let escala = 1_000_000;
    let pistaVideo: number | null = null;
    let cues: Buffer | null = null;
    const porMirar: number[] = [base];
    const vistos = new Set<number>();

    const tratar = async (pos: number): Promise<number | null> => {
      const c = await leer(f, pos, 16);
      const e = cabecera(c, 0);
      if (!e || e.id === ID.cluster || e.largo < 0) return null;
      const inicio = pos + e.datos;
      if (!vistos.has(pos)) {
        vistos.add(pos);
        if (e.id === ID.seekHead || e.id === ID.info || e.id === ID.pistas || e.id === ID.cues) {
          if (e.largo > MAX_CUES) return null;
          const b = await leer(f, inicio, e.largo);
          if (b.length < e.largo) return null;
          if (e.id === ID.seekHead) {
            for (const s of hijos(b, 0, b.length)) {
              if (s.id !== 0x4dbb) continue;
              let cual = 0;
              let donde = -1;
              for (const x of hijos(b, s.datos, s.datos + s.largo)) {
                if (x.id === 0x53ab) cual = entero(b, x);
                if (x.id === 0x53ac) donde = entero(b, x);
              }
              if (donde >= 0 && (cual === ID.cues || cual === ID.seekHead || cual === ID.info || cual === ID.pistas)) porMirar.push(base + donde);
            }
          } else if (e.id === ID.info) {
            for (const x of hijos(b, 0, b.length)) if (x.id === 0x2ad7b1) escala = entero(b, x);
          } else if (e.id === ID.pistas) {
            for (const t of hijos(b, 0, b.length)) {
              if (t.id !== 0xae || pistaVideo !== null) continue;
              let numero = 0;
              let tipo = 0;
              for (const x of hijos(b, t.datos, t.datos + t.largo)) {
                if (x.id === 0xd7) numero = entero(b, x);
                if (x.id === 0x83) tipo = entero(b, x);
              }
              if (tipo === 1) pistaVideo = numero;
            }
          } else cues = b;
        }
      }
      return inicio + e.largo;
    };

    // Los elementos del principio, uno detrás de otro, hasta el primer cluster; y lo que apunte el índice de posiciones.
    for (let i = 0; i < porMirar.length && i < 16; i++) {
      let p: number | null = porMirar[i];
      for (let n = 0; p !== null && n < (i === 0 ? 32 : 1); n++) p = await tratar(p);
    }
    if (!cues || pistaVideo === null) return null;

    const b = cues as Buffer;
    const claves: Clave[] = [];
    for (const punto of hijos(b, 0, b.length)) {
      if (punto.id !== 0xbb) continue;
      let t = -1;
      let byte = -1;
      for (const x of hijos(b, punto.datos, punto.datos + punto.largo)) {
        if (x.id === 0xb3) t = (entero(b, x) * escala) / 1e9;
        if (x.id === 0xb7) {
          let pista = 0;
          let donde = 0;
          for (const y of hijos(b, x.datos, x.datos + x.largo)) {
            if (y.id === 0xf7) pista = entero(b, y);
            if (y.id === 0xf1) donde = entero(b, y);
          }
          if (pista === pistaVideo) byte = base + donde;
        }
      }
      if (t >= 0 && byte >= 0) claves.push({ t, byte });
    }
    claves.sort((a, c) => a.t - c.t);
    return claves.length > 1 ? claves : null;
  } catch {
    return null;
  } finally {
    await f.close().catch(() => undefined);
  }
}
