/*
 * Tarea «Actores y actrices» de Ajustes (23/12/2026). Lo puro (detector de inglés, orden, guardado) y las reglas de
 * completarDetalles, sin red: TMDb y el traductor son de mentira.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const datos = mkdtempSync(join(tmpdir(), 'mw-actores-'));
process.env.MEDIAWATCH_DATA_DIR = datos;
writeFileSync(join(datos, 'config.json'), JSON.stringify({ tmdbApiKey: 'de-prueba' }));
const { db } = await import('../src/db.ts');
const { esTextoEnIngles } = await import('../src/scanner/people.ts');
const { biografiasEnIngles, cuadra, enLotes, traducirBiografias, trocear } = await import('../src/scanner/traducir-biografias.ts');
const { completarDetalles } = await import('../src/scanner/detalles-personas.ts');
after(() => { db.close(); rmSync(datos, { recursive: true, force: true }); });

test('detector de inglés: una tilde no lo hace español, ni «actor» inglés', () => {
  assert.equal(esTextoEnIngles('Noémie Lenoir (born 19 September 1979) is a French model and actress. She is known for her work with Gucci.'), true);
  assert.equal(esTextoEnIngles('Christian Rubeck es un actor noruego.'), false);
  assert.equal(esTextoEnIngles('Orso Maria Guerrini (25 de octubre de 1943 en Florencia, Toscana) es un actor italiano'), false);
  assert.equal(esTextoEnIngles('Owen Kline is an American director based in New York City.'), true);
  assert.equal(esTextoEnIngles(''), false);
});

const EN = 'She is an American actress known for her work in the theatre and for the films of the nineties.';
const viejo = new Date(Date.now() - 60 * 86_400_000).toISOString();
const persona = (id, nombre, thumb = null) => db.prepare('INSERT INTO people (id, name, search_name, thumb) VALUES (?,?,?,?)').run(id, nombre, nombre.toLowerCase(), thumb);
const detalle = (id, tmdb, bio, fecha) => db.prepare('INSERT INTO people_details (person_id, tmdb_id, biography, birthday, fetched_at) VALUES (?,?,?,?,?)').run(id, tmdb, bio, bio ? '1970-01-01' : null, fecha);

db.exec('PRAGMA foreign_keys = OFF');
persona(1, 'Figurante', 'x.jpg'); detalle(1, 11, EN, viejo);
persona(2, 'Protagonista', 'x.jpg'); detalle(2, 12, EN, viejo);
persona(3, 'Ya en espanol', 'x.jpg'); detalle(3, 13, 'Es una actriz española conocida por su trabajo en el teatro.', viejo);
persona(4, 'Principal sin foto'); detalle(4, 14, 'Es un actor de teatro que vive en la ciudad de Madrid.', viejo);
persona(5, 'Reciente sin foto'); detalle(5, 15, 'Es un actor de cine.', new Date().toISOString());
persona(6, 'Sin ficha'); detalle(6, 16, null, viejo);
const papel = db.prepare('INSERT INTO item_people (item_id, person_id, role, character, ord) VALUES (1,?,?,?,?)');
papel.run(1, 'actor', 'Vecina', 90); papel.run(2, 'actor', 'Ana', 0); papel.run(4, 'actor', 'Luis', 1); papel.run(5, 'actor', 'Eva', 2); papel.run(6, 'actor', 'Extra', 80);

test('se traducen los principales primero, se guarda y no se repite', async () => {
  assert.deepEqual(biografiasEnIngles().map((p) => p.person_id), [2, 1]);
  let esperas = 0;
  const r = await traducirBiografias({ limite: 1, antes: async () => { esperas++; }, traductor: async () => 'Es una actriz estadounidense conocida por su trabajo en el teatro y por el cine de los noventa.' });
  assert.equal(r.traducidas, 1);
  assert.equal(esperas, 1);
  assert.deepEqual(biografiasEnIngles().map((p) => p.person_id), [1]);
});

test('una traducción cortada o fallida no pisa la original', async () => {
  assert.equal((await traducirBiografias({ traductor: async () => 'Es.' })).fallos, 1);
  assert.equal((await traducirBiografias({ traductor: async () => { throw new Error('caído'); } })).fallos, 1);
  assert.equal(db.prepare('SELECT biography b FROM people_details WHERE person_id = 1').get().b, EN);
});

test('fichas: las que faltan y los principales sin foto de hace más de 30 días, sin pisar la biografía', async () => {
  const pedidas = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const id = /person\/(\d+)/.exec(String(url))[1];
    if (!pedidas.includes(id)) pedidas.push(id);
    return new Response(JSON.stringify({ biography: 'Texto nuevo de TMDb.', birthday: null, deathday: null, place_of_birth: null, profile_path: null, imdb_id: null }), { status: 200 });
  };
  try { await completarDetalles(); } finally { globalThis.fetch = real; }
  assert.deepEqual(pedidas, ['14', '16']);
  const bio = (id) => db.prepare('SELECT biography b FROM people_details WHERE person_id = ?').get(id).b;
  assert.match(bio(4), /ciudad de Madrid/);
  assert.equal(bio(6), 'Texto nuevo de TMDb.');
});

test('lotes: Gemini por su número, lo que no cuadra o falta va a Google', async () => {
  const bio = (ano) => `She was born in ${ano} and she is an American actress known for her work in the theatre and for the films of the nineties.`;
  const es = (ano) => `Nació en ${ano} y es una actriz estadounidense conocida por su trabajo en el teatro y por las películas de los años noventa.`;
  db.exec('DELETE FROM people_details');
  const anos = [1941, 1952, 1963, 1974];
  anos.forEach((a, i) => { persona(20 + i, 'Lote ' + a, 'x.jpg'); detalle(20 + i, 30 + i, bio(a), viejo); });
  const pedidas = [];
  const real = globalThis.fetch;
  const clave = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'de-prueba';
  // Desordenadas, la 2 con el texto de otra persona y sin la 3: solo valen la 0 y la 1.
  let gemini = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify([{ n: 1, texto: es(1952) }, { n: 0, texto: es(1941) }, { n: 2, texto: es(1888) }, { n: 9, texto: es(1) }]) }] } }] }));
  globalThis.fetch = async (url, op) => {
    if (String(url).includes('generativelanguage')) { pedidas.push('gemini'); return gemini(); }
    const ano = /(19\d\d)/.exec(decodeURIComponent(op.body))[1];
    pedidas.push(ano);
    return new Response(JSON.stringify([[[es(ano) + ' G', '']]]));
  };
  const leer = () => db.prepare('SELECT biography b FROM people_details ORDER BY person_id').all().map((x) => x.b);
  const esperas = [];
  const espera = async (ms) => { esperas.push(ms); };
  try {
    const r = await traducirBiografias({ espera });
    assert.deepEqual([r.gemini, r.google, r.fallos, r.traducidas], [2, 2, 0, 4]);
    assert.deepEqual(pedidas, ['gemini', '1963', '1974']);
    assert.deepEqual(leer(), [es(1941), es(1952), es(1963) + ' G', es(1974) + ' G']);

    // Sin cupo: un reintento al minuto y todo por Google, sin perder ninguna.
    anos.forEach((a, i) => db.prepare('UPDATE people_details SET biography = ? WHERE person_id = ?').run(bio(a), 20 + i));
    pedidas.length = 0; esperas.length = 0;
    gemini = () => new Response('{}', { status: 429 });
    const s = await traducirBiografias({ espera });
    assert.deepEqual([s.gemini, s.google, s.fallos], [0, 4, 0]);
    assert.deepEqual(pedidas.slice(0, 2), ['gemini', 'gemini']);
    assert.equal(esperas[0], 60_000);
  } finally {
    globalThis.fetch = real;
    if (clave === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = clave;
  }
});

test('enLotes: tope de 20 y de letras, sin perder ni desordenar', () => {
  const lista = Array.from({ length: 45 }, (_, i) => ({ i, biography: 'x'.repeat(i === 30 ? 40_000 : 100) }));
  const lotes = enLotes(lista);
  assert.deepEqual(lotes.flat(), lista);
  assert.ok(lotes.every((l) => l.length <= 20));
  assert.deepEqual(lotes.find((l) => l.some((x) => x.i === 30)).map((x) => x.i), [30]);
  assert.equal(cuadra('He was born in 1950 and died in 1999 in the city of Paris.', 'Nació en 1950 y murió en 1999 en la ciudad de París.'), true);
  assert.equal(cuadra('He was born in 1950 and died in 1999 in the city of Paris.', 'He was born in 1950 and died in 1999 in the city of Paris.'), false);
});

test('trocear no pierde texto', () => {
  const t = Array.from({ length: 80 }, (_, i) => `Frase número ${i} de la biografía.`).join(' ');
  const trozos = trocear(t);
  assert.ok(trozos.length > 1 && trozos.every((x) => x.length <= 1500));
  assert.equal(trozos.join(' '), t);
});
