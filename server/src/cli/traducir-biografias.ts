/**
 * Traduce al español las biografías de personas que quedaron en inglés.
 *
 * El 11/12/2026 el barrido de biografías guardó ~13.200 en inglés porque Gemini agotó su cupo (429) y el script
 * guarda el original cuando no puede traducir. Aquí se usa el traductor web de Google (sin clave; no es una API
 * oficial: si empieza a negarse, el script se para y se reanuda otro día, porque solo coge las que siguen en inglés).
 *
 * Primero se prueba Gemini (traduce con más naturalidad); si no hay cupo, Google, despacio. Si Google corta
 * (429), se espera 30 min y se sigue: el script no se para hasta acabar.
 *
 *   node src/cli/traducir-biografias.ts [--limite 20]
 *
 * Cada biografía se guarda con su propio UPDATE (la base no se retiene) y, si está ocupada, se reintenta.
 */
import { db } from '../db.ts';
import { esTextoEnIngles, traducirConGemini } from '../scanner/people.ts';

const args = process.argv.slice(2);
const i = args.indexOf('--limite');
const limite = i !== -1 ? Number(args[i + 1]) : Infinity;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Trozos de hasta ~1.500 caracteres, cortando por párrafos o frases. */
function trocear(texto: string): string[] {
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

async function traducir(texto: string): Promise<string> {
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

const filas = (db.prepare(`SELECT person_id, biography FROM people_details WHERE biography IS NOT NULL AND biography <> ''`).all() as { person_id: number; biography: string }[])
  .filter((f) => esTextoEnIngles(f.biography));
const lista = filas.slice(0, limite);
console.log(`En inglés: ${filas.length}; esta pasada: ${lista.length}`);

let gemini = 0, google = 0, geminiFallosSeguidos = 0;
async function traducirAlternando(texto: string): Promise<string> {
  // Tras 5 fallos seguidos de Gemini (sin cupo), se vuelve a probar cada 50 biografías.
  if (geminiFallosSeguidos < 5 || (gemini + google) % 50 === 0) {
    const g = await traducirConGemini(texto);
    if (g) { geminiFallosSeguidos = 0; gemini++; return g; }
    geminiFallosSeguidos++;
  }
  for (;;) {
    try {
      const t = await traducir(texto);
      google++;
      await espera(3_000);
      return t;
    } catch (err) {
      if (!(err instanceof Negado)) throw err;
      console.log(`${new Date().toISOString().slice(11, 19)}  Google corta (${err.message}): espero 30 min`);
      await espera(30 * 60_000);
    }
  }
}

const guardar = db.prepare('UPDATE people_details SET biography = ? WHERE person_id = ? AND biography = ?');
let hechas = 0, fallos = 0;
for (const [n, f] of lista.entries()) {
  try {
    const es = await traducirAlternando(f.biography);
    if (hechas < 3) console.log(`MUESTRA\n  EN: ${f.biography.slice(0, 300)}\n  ES: ${es.slice(0, 300)}`);
    if (es.length < f.biography.length * 0.5) throw new Error('traducción demasiado corta');
    for (let intento = 1; ; intento++) {
      try { guardar.run(es, f.person_id, f.biography); break; } catch (err) {
        if (!/locked|BUSY/i.test((err as Error).message) || intento >= 120) throw err;
        await espera(15_000);
      }
    }
    hechas++;
  } catch (err) {
    fallos++;
  }
  if ((n + 1) % 200 === 0) console.log(`${new Date().toISOString().slice(11, 19)}  ${n + 1}/${lista.length} · traducidas ${hechas} (Gemini ${gemini}, Google ${google}) · fallos ${fallos}`);
  await espera(300);
}
console.log(`Traducidas: ${hechas} (Gemini ${gemini}, Google ${google}) · fallos: ${fallos}`);
