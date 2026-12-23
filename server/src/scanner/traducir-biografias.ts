/**
 * Traduce al español las biografías de personas que quedaron en inglés. Lo usan `cli/traducir-biografias.ts` y la tarea
 * «Actores y actrices» de Ajustes (`cli/personas-lote.ts`).
 *
 * Van en lotes a Gemini Flash-Lite. Lo que no traduzca (sin cupo, caído, o una respuesta que no cuadra) va al traductor
 * web de Google (sin clave; no es una API oficial), una a una y despacio; el lote siguiente vuelve a probar Gemini. Si Google corta (403/429) se espera 30 min y se sigue. Solo coge las que siguen en inglés,
 * así que se puede parar en cualquier momento: cada biografía se guarda con su propio UPDATE.
 */
import { db } from '../db.ts';
import { esTextoEnIngles, MODELO_TRADUCTOR } from './people.ts';

const dormir = (ms: number): Promise<unknown> => new Promise((ok) => setTimeout(ok, ms));

/** Los que de verdad se ven en una ficha: 15 primeros del reparto, dirección y guion. */
export const PRINCIPALES = "SELECT person_id FROM item_people WHERE ord < 15 OR role <> 'actor'";

/** Trozos de hasta ~1.500 caracteres, cortando por párrafos o frases. */
export function trocear(texto: string): string[] {
  const trozos: string[] = [];
  let actual = '';
  for (const frase of texto.split(/(?<=[.!?\n])\s+/)) {
    if (actual && (actual + ' ' + frase).length > 1500) { trozos.push(actual); actual = ''; }
    actual = actual ? actual + ' ' + frase : frase;
  }
  if (actual) trozos.push(actual);
  return trozos;
}

class Negado extends Error {}

async function traducirConGoogle(texto: string, espera: typeof dormir): Promise<string> {
  const partes: string[] = [];
  for (const trozo of trocear(texto)) {
    const res = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=es&dt=t', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: 'q=' + encodeURIComponent(trozo),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 429 || res.status === 403) throw new Negado(`el traductor respondió ${res.status}`);
    if (!res.ok) throw new Error(`el traductor respondió ${res.status}`);
    const j = (await res.json()) as [[string, string][]];
    partes.push(j[0].map((x) => x[0]).join(''));
    await espera(400);
  }
  return partes.join(' ').trim();
}

const POR_LOTE = 20;
const LETRAS_POR_LOTE = 30_000;

/** Lotes de hasta 20 biografías o 30.000 letras, sin cambiar el orden. */
export function enLotes<T extends { biography: string }>(lista: T[]): T[][] {
  const lotes: T[][] = [];
  let letras = 0;
  for (const f of lista) {
    const actual = lotes[lotes.length - 1];
    if (!actual || actual.length >= POR_LOTE || letras + f.biography.length > LETRAS_POR_LOTE) { lotes.push([f]); letras = 0; }
    else actual.push(f);
    letras += f.biography.length;
  }
  return lotes;
}

/** ¿Puede ser la traducción de ese texto? Ni cortada, ni en inglés, ni la de otra persona (se comparan los años). */
export function cuadra(original: string, traducida: string): boolean {
  if (traducida.length < original.length * 0.5 || esTextoEnIngles(traducida)) return false;
  const anos = [...new Set(original.match(/\b(1[89]|20)\d\d\b/g) ?? [])];
  return anos.filter((a) => traducida.includes(a)).length >= anos.length / 2;
}

const INSTRUCCIONES = 'Traduce al español de España, de forma natural y profesional, el campo «texto» de cada una de estas biografías de cine y televisión. '
  + 'Traduce el texto entero, sin resumir ni añadir nada. Respeta los títulos de las obras. Sin formato Markdown. '
  + 'Devuelve un array JSON con un objeto {"n", "texto"} por biografía, con el mismo «n» que traía:\n';

/** Traduce un lote. Devuelve las que cuadran, por su posición; `null` si Gemini no contestó y 'cupo' si no queda cupo. */
async function loteConGemini(textos: string[]): Promise<Map<number, string> | 'cupo' | null> {
  const clave = process.env.GEMINI_API_KEY;
  if (!clave) return 'cupo';
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELO_TRADUCTOR}:generateContent`, {
      method: 'POST',
      signal: AbortSignal.timeout(120_000),
      headers: { 'content-type': 'application/json', 'x-goog-api-key': clave },
      body: JSON.stringify({
        contents: [{ parts: [{ text: INSTRUCCIONES + JSON.stringify(textos.map((texto, n) => ({ n, texto }))) }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) {
      console.log(`${new Date().toISOString().slice(11, 19)}  Gemini respondió ${res.status}`);
      return res.status === 429 ? 'cupo' : null;
    }
    const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const filas = JSON.parse((j.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('')) as { n?: unknown; texto?: unknown }[];
    const buenas = new Map<number, string>();
    for (const f of filas) {
      const n = Number(f?.n);
      if (typeof f?.texto !== 'string' || textos[n] === undefined) continue;
      const texto = f.texto.trim();
      if (cuadra(textos[n], texto)) buenas.set(n, texto);
    }
    return buenas;
  } catch (err) {
    console.log(`${new Date().toISOString().slice(11, 19)}  Gemini: ${(err as Error).name}`);
    return null;
  }
}

export type Pendiente = { person_id: number; name: string; biography: string };

/** Biografías que siguen en inglés, las de los principales primero. */
export function biografiasEnIngles(): Pendiente[] {
  return (db.prepare(`SELECT d.person_id, p.name, d.biography FROM people_details d JOIN people p ON p.id = d.person_id
                      WHERE d.biography <> '' ORDER BY d.person_id IN (${PRINCIPALES}) DESC, d.person_id`).all() as Pendiente[])
    .filter((f) => esTextoEnIngles(f.biography));
}

export type Traducidas = { hechas: number; total: number; traducidas: number; fallos: number; gemini: number; google: number; esperandoTraductor: boolean; ultimo: string };

export type OpcionesTraducir = {
  limite?: number;
  /** Se llama antes de cada lote y de cada una que vaya a Google; puede esperar (alguien viendo algo). */
  antes?: () => Promise<unknown>;
  alAvanzar?: (e: Traducidas) => void;
  /** Solo para las pruebas: cambia Gemini y Google por esto. */
  traductor?: (texto: string) => Promise<string>;
  /** Solo para las pruebas: no esperar de verdad. */
  espera?: typeof dormir;
};

export async function traducirBiografias(op: OpcionesTraducir = {}): Promise<Traducidas> {
  const lista = biografiasEnIngles().slice(0, op.limite ?? Infinity);
  const e: Traducidas = { hechas: 0, total: lista.length, traducidas: 0, fallos: 0, gemini: 0, google: 0, esperandoTraductor: false, ultimo: '' };
  const avisar = () => op.alAvanzar?.({ ...e });
  avisar();

  const espera = op.espera ?? dormir;
  let sinCupo = false;
  /** Un segundo intento si falla: el límite por minuto se pasa solo. Sin cupo del día, se prueba una vez por lote. */
  const conGemini = async (textos: string[]): Promise<Map<number, string>> => {
    let r = await loteConGemini(textos);
    if (r === null || (r === 'cupo' && !sinCupo && process.env.GEMINI_API_KEY)) {
      await espera(r === 'cupo' ? 60_000 : 10_000);
      r = await loteConGemini(textos);
    }
    sinCupo = r === 'cupo';
    return r instanceof Map ? r : new Map();
  };

  const conGoogle = async (texto: string): Promise<string> => {
    for (;;) {
      try {
        const t = await traducirConGoogle(texto, espera);
        e.google++;
        await espera(3_000);
        return t;
      } catch (err) {
        if (!(err instanceof Negado)) throw err;
        console.log(`${new Date().toISOString().slice(11, 19)}  Google corta (${err.message}): espero 30 min`);
        e.esperandoTraductor = true;
        avisar();
        await espera(30 * 60_000);
        e.esperandoTraductor = false;
      }
    }
  };

  const guardar = db.prepare('UPDATE people_details SET biography = ? WHERE person_id = ? AND biography = ?');
  for (const lote of enLotes(lista)) {
    await op.antes?.();
    const deGemini = op.traductor ? new Map<number, string>() : await conGemini(lote.map((f) => f.biography));
    for (const [n, f] of lote.entries()) {
      try {
        let es = deGemini.get(n);
        if (es) e.gemini++;
        else {
          if (n > 0) await op.antes?.();
          es = await (op.traductor ?? conGoogle)(f.biography);
          if (es.length < f.biography.length * 0.5) throw new Error('traducción demasiado corta');
        }
        for (let intento = 1; ; intento++) {
          try { guardar.run(es, f.person_id, f.biography); break; } catch (err) {
            if (!/locked|BUSY/i.test((err as Error).message) || intento >= 120) throw err;
            await espera(15_000);
          }
        }
        e.traducidas++;
      } catch (err) {
        e.fallos++;
        console.log(`${f.name}: ${(err as Error).message}`);
      }
      e.hechas++;
      e.ultimo = f.name;
      avisar();
    }
  }
  return e;
}
