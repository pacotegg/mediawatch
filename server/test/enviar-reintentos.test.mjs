/*
 * Enviar a la biblioteca: el renombrado final de `_enviando-X` a `X` fallaba con EPERM en Windows si algo (antivirus, Plex, un
 * handle recien cerrado) tenia abierto un fichero de dentro, y la limpieza se llevaba una copia YA verificada (11/12/2026, Dune).
 * `renombrarConReintentos` reintenta unos segundos ante los errores de "fichero en uso" y falla de inmediato ante cualquier otro.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = mkdtempSync(join(tmpdir(), 'mediawatch-reintentos-'));
process.env.MEDIAWATCH_DATA_DIR = join(base, 'datos');
mkdirSync(process.env.MEDIAWATCH_DATA_DIR);
const { renombrarConReintentos } = await import('../src/scanner/enviar.ts');
const { db } = await import('../src/db.ts');
after(() => { try { db.close(); } catch { /* ya cerrada */ } rmSync(base, { recursive: true, force: true }); });

const error = (code) => Object.assign(new Error(`${code}, operation not permitted`), { code });

test('reintenta ante EPERM y acaba renombrando cuando el fichero se libera', async () => {
  let llamadas = 0;
  const renombrar = () => { llamadas++; if (llamadas < 3) throw error('EPERM'); };
  await renombrarConReintentos('a', 'b', { renombrar, esperaMs: 1 });
  assert.equal(llamadas, 3);
});

test('reintenta tambien ante EBUSY y EACCES', async () => {
  for (const code of ['EBUSY', 'EACCES']) {
    let llamadas = 0;
    await renombrarConReintentos('a', 'b', { renombrar: () => { if (++llamadas < 2) throw error(code); }, esperaMs: 1 });
    assert.equal(llamadas, 2, code);
  }
});

test('si el fichero no se libera nunca, agota los intentos y lanza el error original', async () => {
  let llamadas = 0;
  await assert.rejects(
    renombrarConReintentos('a', 'b', { renombrar: () => { llamadas++; throw error('EPERM'); }, intentos: 4, esperaMs: 1 }),
    (e) => e.code === 'EPERM',
  );
  assert.equal(llamadas, 4);
});

test('un error que no es de "en uso" (ENOENT) no se reintenta', async () => {
  let llamadas = 0;
  await assert.rejects(
    renombrarConReintentos('a', 'b', { renombrar: () => { llamadas++; throw error('ENOENT'); }, intentos: 5, esperaMs: 1 }),
    (e) => e.code === 'ENOENT',
  );
  assert.equal(llamadas, 1);
});
