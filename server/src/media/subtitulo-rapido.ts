/*
 * Sacar un subtítulo de texto de un MKV leyendo solo sus frases, no la película.
 *
 * El índice del fichero («Cues») dice en qué byte está cada frase y cuánto dura: se leen unos KB por cada una en vez de los
 * varios GB que recorre ffmpeg (204 s en una de 9,8 GB). Lo traen 9 de cada 10 pistas de la biblioteca (01/01/2027, muestra de
 * 60 ficheros). Ante cualquier cosa rara devuelve `null` y se saca como siempre, con ffmpeg.
 */
import { open } from 'node:fs/promises';
import { ID, cabecera, entero, hijos, leer } from './indice-mkv.ts';

const MAX_INDICE = 32 * 1024 * 1024;
/** Una frase con su cabecera cabe de sobra; si no, se vuelve a leer entera. */
const PRIMERA_LECTURA = 1024;

export type Frase = { ini: number; fin: number; texto: string };

/**
 * `streamIndex`: el de ffmpeg, que numera las pistas en el orden en que salen en el fichero.
 * `tramo`: solo las que se ven entre esos dos segundos (con 1.900 frases, todas son 37 s de disco; un cuarto de hora, 3).
 */
export async function frasesDeMkv(ruta: string, streamIndex: number, tramo?: [number, number], aLaVez = 8): Promise<Frase[] | null> {
  const f = await open(ruta, 'r').catch(() => null);
  if (!f) return null;
  try {
    const principio = await leer(f, 0, 4096);
    const ebml = cabecera(principio, 0);
    if (!ebml || ebml.id !== ID.ebml || ebml.largo < 0) return null;
    const seg = cabecera(principio, ebml.datos + ebml.largo);
    if (!seg || seg.id !== ID.segmento) return null;
    const base = seg.datos;

    const sitios = new Map<number, number>();
    const abrir = async (pos: number) => {
      const e = cabecera(await leer(f, pos, 16), 0);
      return e && { id: e.id, desde: pos + e.datos, largo: e.largo };
    };
    const entera = async (id: number) => {
      const pos = sitios.get(id);
      const e = pos === undefined ? null : await abrir(pos);
      if (!e || e.id !== id || e.largo < 0 || e.largo > MAX_INDICE) return null;
      const b = await leer(f, e.desde, e.largo);
      return b.length === e.largo ? b : null;
    };
    for (let p = base, n = 0; n < 32; n++) {
      const e = await abrir(p);
      if (!e || e.id === ID.cluster || e.largo < 0) break;
      sitios.set(e.id, p);
      if (e.id === ID.seekHead && e.largo < MAX_INDICE) {
        const b = await leer(f, e.desde, e.largo);
        for (const s of hijos(b, 0, b.length)) {
          let cual = 0;
          let donde = -1;
          for (const x of hijos(b, s.datos, s.datos + s.largo)) {
            if (x.id === 0x53ab) cual = entero(b, x);
            if (x.id === 0x53ac) donde = entero(b, x);
          }
          if (donde >= 0 && !sitios.has(cual)) sitios.set(cual, base + donde);
        }
      }
      p = e.desde + e.largo;
    }

    const pistas = await entera(ID.pistas);
    const indice = await entera(ID.cues);
    const datos = await entera(ID.info);
    if (!pistas || !indice || !datos) return null;
    let escala = 1_000_000;
    for (const x of hijos(datos, 0, datos.length)) if (x.id === 0x2ad7b1) escala = entero(datos, x);

    const pista = [...hijos(pistas, 0, pistas.length)].filter((t) => t.id === 0xae)[streamIndex];
    if (!pista) return null;
    let numero = 0;
    let uid = '';
    let codec = '';
    for (const x of hijos(pistas, pista.datos, pista.datos + pista.largo)) {
      if (x.id === 0xd7) numero = entero(pistas, x);
      if (x.id === 0x73c5) uid = pistas.toString('hex', x.datos, x.datos + x.largo).replace(/^0+/, '');
      if (x.id === 0x86) codec = pistas.toString('latin1', x.datos, x.datos + x.largo).replace(/\0+$/, '');
      if (x.id === 0x6d80) return null; // comprimida o cifrada
    }
    const ass = codec === 'S_TEXT/ASS' || codec === 'S_TEXT/SSA';
    if (!ass && codec !== 'S_TEXT/UTF8') return null;

    const puntos: { t: number; dura: number; byte: number; dentro: number }[] = [];
    for (const punto of hijos(indice, 0, indice.length)) {
      if (punto.id !== 0xbb) continue;
      let t = -1;
      for (const x of hijos(indice, punto.datos, punto.datos + punto.largo)) {
        if (x.id === 0xb3) t = entero(indice, x);
        if (x.id !== 0xb7) continue;
        let cual = 0;
        let byte = -1;
        let dentro = -1;
        let dura = -1;
        for (const y of hijos(indice, x.datos, x.datos + x.largo)) {
          if (y.id === 0xf7) cual = entero(indice, y);
          if (y.id === 0xf1) byte = entero(indice, y);
          if (y.id === 0xf0) dentro = entero(indice, y);
          if (y.id === 0xb2) dura = entero(indice, y);
        }
        if (cual !== numero) continue;
        if (byte < 0 || dentro < 0 || dura < 0 || t < 0) return null;
        puntos.push({ t, dura, byte, dentro });
      }
    }
    if (!puntos.length) return null;
    // Un índice a medias dejaría la película casi sin subtítulos y sin avisar: se contrasta con las frases que dice tener.
    const dichas = cuantasFrases(await entera(ID.etiquetas), uid);
    if (dichas !== null && dichas !== puntos.length) return null;

    const utiles = !tramo ? puntos : puntos.filter((c) => (c.t * escala) / 1e9 < tramo[1] && ((c.t + c.dura) * escala) / 1e9 > tramo[0]);
    if (!utiles.length) return [];

    /*
     * La posición de la frase se cuenta desde los datos de su bloque grande («cluster»), no desde su cabecera. Esa cabecera mide
     * lo mismo en todo el fichero: con mirar la primera se ahorra una lectura (y un movimiento del disco) por frase.
     */
    const primero = await abrir(base + utiles[0].byte);
    if (primero?.id !== ID.cluster) return null;
    const cabeceraMide = primero.desde - base - utiles[0].byte;
    utiles.sort((a, b) => a.byte + a.dentro - b.byte - b.dentro);
    const frases: (Frase | null)[] = new Array(utiles.length).fill(null);
    let siguiente = 0;
    let mal = false;
    const lector = async () => {
      while (!mal && siguiente < utiles.length) {
        const i = siguiente++;
        const c = utiles[i];
        let texto = await textoEn(base + c.byte + cabeceraMide + c.dentro);
        if (texto === null) {
          const grande = await abrir(base + c.byte);
          texto = grande?.id === ID.cluster ? await textoEn(grande.desde + c.dentro) : null;
        }
        if (texto === null) { mal = true; return; }
        const ini = (c.t * escala) / 1e9;
        frases[i] = { ini, fin: ini + (c.dura * escala) / 1e9, texto: ass ? sinAdornos(texto) : texto };
      }
    };
    const textoEn = async (pos: number): Promise<string | null> => {
      let b = await leer(f, pos, PRIMERA_LECTURA);
      const e = cabecera(b, 0);
      if (!e || (e.id !== 0xa0 && e.id !== 0xa3) || e.largo < 0 || e.largo > 1_000_000) return null;
      if (e.datos + e.largo > b.length) b = await leer(f, pos, e.datos + e.largo);
      const bloque = e.id === 0xa3 ? e : [...hijos(b, e.datos, e.datos + e.largo)].find((x) => x.id === 0xa1);
      // Pista (un byte hasta la 127), tiempo (dos) y marcas (uno).
      if (!bloque || b[bloque.datos] !== (0x80 | numero) || b[bloque.datos + 3] & 0x06) return null;
      return b.toString('utf8', bloque.datos + 4, bloque.datos + bloque.largo).replace(/\0+$/, '');
    };
    await Promise.all(Array.from({ length: aLaVez }, lector));
    if (mal) return null;
    return (frases as Frase[]).filter((x) => x.texto.trim() && x.fin > x.ini).sort((a, b) => a.ini - b.ini);
  } catch {
    return null;
  } finally {
    await f.close().catch(() => undefined);
  }
}

/** Las frases que el fichero dice que tiene esa pista (la etiqueta NUMBER_OF_FRAMES de mkvmerge), o `null` si no lo dice. */
function cuantasFrases(b: Buffer | null, uid: string): number | null {
  if (!b) return null;
  for (const t of hijos(b, 0, b.length)) {
    if (t.id !== 0x7373) continue;
    let suya = false;
    let cuantas: number | null = null;
    for (const x of hijos(b, t.datos, t.datos + t.largo)) {
      if (x.id === 0x63c0) {
        for (const y of hijos(b, x.datos, x.datos + x.largo)) if (y.id === 0x63c5) suya = b.toString('hex', y.datos, y.datos + y.largo).replace(/^0+/, '') === uid;
      } else if (x.id === 0x67c8) {
        let nombre = '';
        let valor = '';
        for (const y of hijos(b, x.datos, x.datos + x.largo)) {
          if (y.id === 0x45a3) nombre = b.toString('utf8', y.datos, y.datos + y.largo);
          if (y.id === 0x4487) valor = b.toString('utf8', y.datos, y.datos + y.largo);
        }
        if (/^NUMBER_OF_FRAMES/.test(nombre) && /^\d+/.test(valor)) cuantas = parseInt(valor, 10);
      }
    }
    if (suya && cuantas !== null) return cuantas;
  }
  return null;
}

/** El texto de una línea ASS: detrás de sus ocho campos, sin órdenes de estilo ni dibujos. */
function sinAdornos(linea: string): string {
  const texto = linea.split(',').slice(8).join(',');
  if (/\{[^}]*\\p[1-9]/.test(texto)) return '';
  return texto.replace(/\{[^}]*\}/g, '').replace(/\\N|\\n/g, '\n').replace(/\\h/g, ' ');
}

const hora = (s: number) => new Date(Math.max(0, Math.round(s * 1000))).toISOString().slice(11, 23).replace('.', ',');

/** Las frases en `.srt`, corridas `desfase` segundos; lo que acabe antes del cero se quita. */
export function aSrt(frases: Frase[], desfase = 0): string {
  return frases
    .map((x) => ({ ...x, ini: x.ini + desfase, fin: x.fin + desfase }))
    .filter((x) => x.fin > 0)
    .map((x, i) => `${i + 1}\n${hora(x.ini)} --> ${hora(x.fin)}\n${x.texto.replace(/\r/g, '').replace(/\n{2,}/g, '\n').trim()}\n`)
    .join('\n');
}

/** Las frases de un `.srt` o un WebVTT. */
export function deTexto(texto: string): Frase[] {
  const seg = (h: string | undefined, m: string, s: string, ms: string) => Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
  const frases: Frase[] = [];
  for (const bloque of texto.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const m = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})[^\n]*\n([\s\S]+)/.exec(bloque);
    if (m) frases.push({ ini: seg(m[1], m[2], m[3], m[4]), fin: seg(m[5], m[6], m[7], m[8]), texto: m[9] });
  }
  return frases;
}
