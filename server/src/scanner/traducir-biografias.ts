/**
 * Traduce al español las biografías de personas que quedaron en inglés. Lo usan `cli/traducir-biografias.ts` y la tarea
 * «Actores y actrices» de Ajustes (`cli/personas-lote.ts`).
 *
 * Primero se prueba Gemini (traduce con más naturalidad); si no hay cupo, el traductor web de Google (sin clave; no es
 * una API oficial), despacio. Si Google corta (403/429) se espera 30 min y se sigue. Solo coge las que siguen en inglés,
 * así que se puede parar en cualquier momento: cada biografía se guarda con su propio UPDATE.
 */
import { db } from '../db.ts';
import { esTextoEnIngles, traducirConGemini } from './people.ts';

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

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

async function traducirConGoogle(texto: string): Promise<string> {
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
  /** Se llama antes de cada una; puede esperar (alguien viendo algo). */
  antes?: () => Promise<unknown>;
  alAvanzar?: (e: Traducidas) => void;
  /** Solo para las pruebas: cambia Gemini y Google por esto. */
  traductor?: (texto: string) => Promise<string>;
};

export async function traducirBiografias(op: OpcionesTraducir = {}): Promise<Traducidas> {
  const lista = biografiasEnIngles().slice(0, op.limite ?? Infinity);
  const e: Traducidas = { hechas: 0, total: lista.length, traducidas: 0, fallos: 0, gemini: 0, google: 0, esperandoTraductor: false, ultimo: '' };
  const avisar = () => op.alAvanzar?.({ ...e });
  avisar();

  let geminiFallosSeguidos = 0;
  const alternando = async (texto: string): Promise<string> => {
    // Tras 5 fallos seguidos de Gemini (sin cupo), se vuelve a probar cada 50 biografías.
    if (geminiFallosSeguidos < 5 || (e.gemini + e.google) % 50 === 0) {
      const g = await traducirConGemini(texto);
      if (g) { geminiFallosSeguidos = 0; e.gemini++; return g; }
      geminiFallosSeguidos++;
    }
    for (;;) {
      try {
        const t = await traducirConGoogle(texto);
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
  for (const f of lista) {
    await op.antes?.();
    try {
      const es = await (op.traductor ?? alternando)(f.biography);
      if (es.length < f.biography.length * 0.5) throw new Error('traducción demasiado corta');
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
    if (!op.traductor) await espera(300);
  }
  return e;
}
