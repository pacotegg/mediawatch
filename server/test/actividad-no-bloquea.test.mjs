// Con C: saturado, escribir data/actividad.timestamp de forma síncrona paraba el servidor hasta 5,9 s (22/12/2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'mw-actividad-'));
process.env.MEDIAWATCH_DATA_DIR = dir;
const fichero = join(dir, 'actividad.timestamp');
const sincronas = [];
const original = fs.writeFileSync;
fs.writeFileSync = (f, ...r) => { sincronas.push(String(f)); return original(f, ...r); };
syncBuiltinESMExports();
const { marcarActividad, hayAlguienViendo } = await import('../src/media/ocupado.ts');

test('un fichero a medio escribir cuenta por su fecha, no como «nadie viendo»', () => {
  original(fichero, '');
  assert.equal(hayAlguienViendo(), true);
});
test('marcar actividad no escribe en disco de forma síncrona y el dato llega', async () => {
  const antes = Date.now();
  marcarActividad();
  assert.deepEqual(sincronas.filter((f) => f.endsWith('actividad.timestamp')), []);
  for (let i = 0; i < 100 && !(existsSync(fichero) && Number(readFileSync(fichero, 'utf8')) >= antes); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(Number(readFileSync(fichero, 'utf8')) >= antes);
});
