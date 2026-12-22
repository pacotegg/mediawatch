/*
 * La revision de «Al dia» va en su propio hilo (paraba el servidor hasta 8 s) y el escaneo aguanta que otro hilo escriba a la vez.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const base = mkdtempSync(join(tmpdir(), 'mediawatch-hilo-'));
const datos = join(base, 'datos');
const pelis = join(base, 'peliculas');
for (const d of [datos, pelis]) mkdirSync(d);
process.env.MEDIAWATCH_DATA_DIR = datos;
writeFileSync(join(datos, 'config.json'), JSON.stringify({ libraries: [{ name: 'Pelis', path: pelis, kind: 'movie' }], transcodeDir: join(base, 'tmp') }));
const { enTransaccion, scanLibrary } = await import('../src/scanner/scan.ts');
const { config } = await import('../src/config.ts');
const { db } = await import('../src/db.ts');
const { revisarEnWorker, revision } = await import('../src/scanner/gestor.ts');

const revisados = () => db.prepare('SELECT i.title FROM gestor_estado g JOIN items i ON i.id = g.item_id ORDER BY i.title').all().map((x) => x.title);

before(async () => {
  for (const t of ['Alfa', 'Beta', 'Gamma']) {
    mkdirSync(join(pelis, `${t} (2001)`));
    writeFileSync(join(pelis, `${t} (2001)`, `${t} (2001).mkv`), Buffer.alloc(6 * 1024 * 1024));
  }
  await scanLibrary(config.libraries[0]);
});
after(() => { db.close(); rmSync(base, { recursive: true, force: true, maxRetries: 5 }); });

test('tras un escaneo parcial solo se revisan esas carpetas', async () => {
  await revisarEnWorker([join(pelis, 'Beta (2001)')]);
  assert.equal(revision.error, null);
  assert.equal(revision.total, 1);
  assert.deepEqual(revisados(), ['Beta']);
});

test('la revision completa no para el hilo principal y deja el estado a la vista', async () => {
  const p = revisarEnWorker();
  assert.equal(revision.corriendo, true, 'se ve en marcha desde el primer momento');
  await revisarEnWorker(); // otra a la vez no arranca
  await p;
  assert.equal(revision.corriendo, false);
  assert.equal(revision.error, null);
  assert.equal(revision.hechos, 3);
  assert.ok(revision.ultima && revision.terminado);
  assert.deepEqual(revisados(), ['Alfa', 'Beta', 'Gamma']);
});

test('una carpeta se repite si otro hilo escribe entre su lectura y su escritura', () => {
  const otra = new DatabaseSync(join(datos, 'tvwatch.db'));
  let veces = 0;
  try {
    enTransaccion(() => {
      veces++;
      db.prepare('SELECT COUNT(*) FROM items').get();
      if (veces === 1) otra.prepare("UPDATE items SET tagline = 'otro' WHERE title = 'Alfa'").run();
      db.prepare("UPDATE items SET tagline = 'escaneo' WHERE title = 'Beta'").run();
    });
  } finally { otra.close(); }
  assert.equal(veces, 2);
  assert.equal(db.prepare("SELECT tagline FROM items WHERE title = 'Alfa'").get().tagline, 'otro');
  assert.equal(db.prepare("SELECT tagline FROM items WHERE title = 'Beta'").get().tagline, 'escaneo');
});

test('un error que no es de base ocupada no se repite', () => {
  let veces = 0;
  assert.throws(() => enTransaccion(() => { veces++; throw new Error('roto'); }), /roto/);
  assert.equal(veces, 1);
});
