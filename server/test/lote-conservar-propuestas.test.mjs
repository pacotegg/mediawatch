/*
 * Buscar un titulo no puede borrar las propuestas de los demas: en la bandeja se analizan de uno en uno o por tandas y luego se procesan juntos.
 * Al reves, la busqueda de TorrentDWN (sin `conservar`) tiene que empezar vacia: coge el ultimo resultado, y uno viejo seria otro titulo.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = mkdtempSync(join(tmpdir(), 'mediawatch-conservar-'));
process.env.MEDIAWATCH_DATA_DIR = join(base, 'datos');
mkdirSync(process.env.MEDIAWATCH_DATA_DIR);
globalThis.fetch = async () => new Response(JSON.stringify({ results: [] }), { headers: { 'content-type': 'application/json' } });
const { scanLibrary } = await import('../src/scanner/scan.ts');
const { buscarNuevos, busqueda, marcarEntradas } = await import('../src/scanner/lote.ts');
const { config } = await import('../src/config.ts');
const { db } = await import('../src/db.ts');

const entrada = join(base, 'Videos');
const video = (r) => { mkdirSync(join(r, '..'), { recursive: true }); const fd = openSync(r, 'w'); ftruncateSync(fd, 6 * 1024 * 1024); closeSync(fd); };
const id = (c) => db.prepare('SELECT id FROM items WHERE folder LIKE ?').get(`%${c}`).id;
const ids = () => busqueda.resultados.map((r) => r.itemId);

before(async () => {
  for (const n of ['Una.2024', 'Dos.2025']) video(join(entrada, n, `${n}.mkv`));
  config.tmdbApiKey = 'prueba';
  config.libraries = [];
  config.fuentesScraper = [{ name: 'Videos', path: entrada, kind: 'movie' }];
  await scanLibrary(config.fuentesScraper[0]);
  marcarEntradas();
});
after(() => { try { db.close(); } catch { /* ya cerrada */ } rmSync(base, { recursive: true, force: true }); });

test('buscar otro titulo conserva las propuestas anteriores, y repetir uno no lo duplica', async () => {
  const [una, dos] = [id('Una.2024'), id('Dos.2025')];
  await buscarNuevos([una], [], undefined, true);
  await buscarNuevos([dos], [], undefined, true);
  assert.deepEqual(ids(), [una, dos]);
  assert.equal(busqueda.hechos, 1);
  await buscarNuevos([una], [], undefined, true);
  assert.deepEqual(ids(), [dos, una]);
});

test('sin conservar (TorrentDWN) no queda ningun resultado viejo, aunque no se encuentre nada', async () => {
  await buscarNuevos([999999]);
  assert.deepEqual(ids(), []);
});
