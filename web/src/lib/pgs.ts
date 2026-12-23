/**
 * Subtítulos PGS (los de imagen de los Blu-ray) pintados tal cual, sin OCR y sin transcodificar el vídeo.
 *
 * Lo usan la web y la tele (`tv/src/video.ts` lo importa de aquí): el formato es uno y el arreglo también.
 * El servidor manda la pista por ventanas de `VENTANA_S` segundos (`/subtitle/embedded-N.sup?v=K`), así que el
 * primer subtítulo no espera a que se lea la película entera.
 *
 * Tiene que correr en el motor de la tele (Chrome 76).
 */

/** Debe coincidir con `VENTANA_S` de `server/src/media/pgs-original.ts` (lo comprueba una prueba). */
export const VENTANA_S = 120;

type Objeto = { w: number; h: number; trozos: Uint8Array[] };
type Parte = { x: number; y: number; recorte: [number, number, number, number] | null; objeto: Objeto };
export type Composicion = { t: number; w: number; h: number; paleta: Uint32Array; partes: Parte[] };

const tope = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/** `.sup` → composiciones en orden. No descodifica ninguna imagen: eso se hace al pintarla. */
export function leerSup(datos: ArrayBuffer): Composicion[] {
  const b = new Uint8Array(datos);
  const d = new DataView(datos);
  const lista: Composicion[] = [];
  let paletas: Record<number, Uint32Array> = {};
  let objetos: Record<number, Objeto> = {};
  let actual: { t: number; w: number; h: number; paleta: number; partes: { id: number; x: number; y: number; recorte: Parte['recorte'] }[] } | null = null;

  let p = 0;
  while (p + 13 <= b.length) {
    if (d.getUint16(p) !== 0x5047) break; // «PG»: si falta, lo que sigue no es de fiar
    const t = d.getUint32(p + 2) / 90000;
    const tipo = b[p + 10];
    const o = p + 13;
    const fin = o + d.getUint16(p + 11);
    if (fin > b.length) break;

    if (tipo === 0x16) {
      // Principio de época: lo anterior ya no vale.
      if (b[o + 7] & 0x80) {
        paletas = {};
        objetos = {};
      }
      actual = { t, w: d.getUint16(o), h: d.getUint16(o + 2), paleta: b[o + 9], partes: [] };
      let k = o + 11;
      for (let i = 0; i < b[o + 10]; i++) {
        const recortado = (b[k + 3] & 0x80) !== 0;
        actual.partes.push({
          id: d.getUint16(k),
          x: d.getUint16(k + 4),
          y: d.getUint16(k + 6),
          recorte: recortado ? [d.getUint16(k + 8), d.getUint16(k + 10), d.getUint16(k + 12), d.getUint16(k + 14)] : null,
        });
        k += recortado ? 16 : 8;
      }
    } else if (tipo === 0x14) {
      // Copia: una composición anterior conserva la paleta que tenía (así se hacen los fundidos).
      const paleta = paletas[b[o]] ? paletas[b[o]].slice() : new Uint32Array(256);
      const hd = !actual || actual.h > 576; // BT.709 en HD, BT.601 en DVD
      for (let i = o + 2; i + 5 <= fin; i += 5) {
        const y = 1.164384 * (b[i + 1] - 16);
        const cr = b[i + 2] - 128;
        const cb = b[i + 3] - 128;
        const r = tope(y + (hd ? 1.792741 : 1.596027) * cr);
        const g = tope(y - (hd ? 0.532909 : 0.812968) * cr - (hd ? 0.213249 : 0.391762) * cb);
        const az = tope(y + (hd ? 2.112402 : 2.017232) * cb);
        paleta[b[i]] = ((b[i + 4] << 24) | (az << 16) | (g << 8) | r) >>> 0;
      }
      paletas[b[o]] = paleta;
    } else if (tipo === 0x15) {
      const id = d.getUint16(o);
      if (b[o + 3] & 0x80) objetos[id] = { w: d.getUint16(o + 7), h: d.getUint16(o + 9), trozos: [b.subarray(o + 11, fin)] };
      else if (objetos[id]) objetos[id].trozos.push(b.subarray(o + 4, fin));
    } else if (tipo === 0x80 && actual) {
      const partes: Parte[] = [];
      for (const q of actual.partes) if (objetos[q.id]) partes.push({ x: q.x, y: q.y, recorte: q.recorte, objeto: objetos[q.id] });
      lista.push({ t: actual.t, w: actual.w, h: actual.h, paleta: paletas[actual.paleta] || new Uint32Array(256), partes });
      actual = null;
    }
    p = fin;
  }
  return lista;
}

/** Píxeles RGBA de un objeto (viene comprimido por tiradas de un mismo color). */
export function pixeles(objeto: Objeto, paleta: Uint32Array): Uint8ClampedArray {
  let s = objeto.trozos[0];
  if (objeto.trozos.length > 1) {
    s = new Uint8Array(objeto.trozos.reduce((n, x) => n + x.length, 0));
    let i = 0;
    for (const x of objeto.trozos) {
      s.set(x, i);
      i += x.length;
    }
  }
  const { w, h } = objeto;
  const salida = new Uint32Array(w * h);
  let x = 0;
  let y = 0;
  let i = 0;
  while (i < s.length && y < h) {
    let color = s[i++];
    let largo = 1;
    if (color === 0) {
      const f = s[i++];
      if (f === 0) {
        x = 0;
        y++;
        continue;
      }
      largo = f & 0x3f;
      if (f & 0x40) largo = (largo << 8) | s[i++];
      color = f & 0x80 ? s[i++] : 0;
    }
    const desde = y * w + x;
    salida.fill(paleta[color], desde, Math.min(desde + largo, (y + 1) * w));
    x += largo;
  }
  return new Uint8ClampedArray(salida.buffer);
}

/** La composición vigente en el segundo `t`: la última que ya ha empezado. */
export function vigente(lista: Composicion[], t: number): Composicion | null {
  let a = 0;
  let z = lista.length - 1;
  let r = -1;
  while (a <= z) {
    const m = (a + z) >> 1;
    if (lista[m].t <= t) {
      r = m;
      a = m + 1;
    } else z = m - 1;
  }
  return r < 0 ? null : lista[r];
}

type Ventana = { lista: Composicion[] | null; reintentarEn: number };

/**
 * Pinta una pista en un lienzo: pide las ventanas que tocan, guarda solo las vecinas y repinta cuando cambia.
 * `tiempo` devuelve el segundo de la PELÍCULA (no el del flujo, que vuelve a cero al saltar), o null si no hay vídeo.
 */
export class PintorPgs {
  private ventanas: Record<number, Ventana> = {};
  private actual: Composicion | null = null;
  private sucio: [number, number, number, number][] = [];
  private cerrado = false;
  private avisado = false;
  private reloj: number;
  private lienzo: HTMLCanvasElement;
  private tiempo: () => number | null;
  private pedir: (ventana: number) => Promise<ArrayBuffer>;
  private alFallar: () => void;
  private alPintar?: (caja: [number, number, number, number] | null) => void;

  constructor(lienzo: HTMLCanvasElement, tiempo: () => number | null, pedir: (ventana: number) => Promise<ArrayBuffer>, alFallar: () => void,
    alPintar?: (caja: [number, number, number, number] | null) => void) {
    this.lienzo = lienzo;
    this.tiempo = tiempo;
    this.pedir = pedir;
    this.alFallar = alFallar;
    this.alPintar = alPintar;
    // 40 ms: un fotograma a 25 por segundo.
    this.reloj = window.setInterval(() => this.paso(), 40);
  }

  cerrar() {
    this.cerrado = true;
    window.clearInterval(this.reloj);
    this.pintar(null);
    this.ventanas = {};
  }

  private asegurar(k: number) {
    const v = this.ventanas[k];
    if (v && (v.lista || Date.now() < v.reintentarEn)) return;
    const nueva: Ventana = { lista: null, reintentarEn: Infinity };
    this.ventanas[k] = nueva;
    this.pedir(k).then(
      (datos) => { nueva.lista = leerSup(datos); },
      () => {
        nueva.reintentarEn = Date.now() + 5000;
        if (!this.cerrado && !this.avisado) {
          this.avisado = true;
          this.alFallar();
        }
      },
    );
  }

  private paso() {
    const t = this.tiempo();
    if (t === null || t < 0) return;
    const k = Math.floor(t / VENTANA_S);
    this.asegurar(k);
    // La siguiente, con un minuto de margen.
    if (t - k * VENTANA_S > VENTANA_S / 2) this.asegurar(k + 1);
    for (const n of Object.keys(this.ventanas)) if (Math.abs(Number(n) - k) > 1) delete this.ventanas[Number(n)];

    const lista = this.ventanas[k].lista;
    const anterior = this.ventanas[k - 1];
    // Un subtítulo que empezó en la ventana anterior y sigue puesto.
    const toca = (lista && vigente(lista, t)) || (anterior && anterior.lista && vigente(anterior.lista, t)) || null;
    if (toca !== this.actual) this.pintar(toca);
  }

  private pintar(c: Composicion | null) {
    this.actual = c;
    const cx = this.lienzo.getContext('2d');
    if (!cx) return;
    if (c && (this.lienzo.width !== c.w || this.lienzo.height !== c.h)) {
      this.lienzo.width = c.w;
      this.lienzo.height = c.h;
      this.sucio = [];
    }
    // Se borra solo lo pintado antes: en la tele, limpiar el lienzo entero cuesta más.
    for (const r of this.sucio) cx.clearRect(r[0], r[1], r[2], r[3]);
    this.sucio = [];
    if (!c) { if (this.alPintar) this.alPintar(null); return; }
    for (const q of c.partes) {
      const { w, h } = q.objeto;
      if (!w || !h) continue;
      const r = q.recorte || [0, 0, w, h];
      const imagen = new ImageData(w, h);
      imagen.data.set(pixeles(q.objeto, c.paleta));
      cx.putImageData(imagen, q.x - r[0], q.y - r[1], r[0], r[1], r[2], r[3]);
      this.sucio.push([q.x, q.y, r[2], r[3]]);
    }
    // Lo que ocupa en el lienzo, para quien quiera agrandarlo o moverlo (la tele).
    if (this.alPintar) {
      const p = this.sucio;
      this.alPintar(p.length
        ? [Math.min(...p.map((r) => r[0])), Math.min(...p.map((r) => r[1])), Math.max(...p.map((r) => r[0] + r[2])), Math.max(...p.map((r) => r[1] + r[3]))]
        : null);
    }
  }
}
