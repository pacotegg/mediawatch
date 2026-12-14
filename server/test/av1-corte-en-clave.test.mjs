/*
 * AV1 copiado se corta EN su fotograma clave (14/12/2026): con `-ss` + `-avoid_negative_ts disabled` el flujo empezaba
 * en el clave anterior con tiempos negativos y AVPlay (QN93A) se quedaba en IDLE con AV1 (con HEVC no). Medido: cortado
 * en 5 s se cuelga; cortado en su clave (10,218 s) prepara en 0,3 s.
 * La búsqueda del clave necesita ffmpeg/ffprobe (en el CI no hay: se salta). La guarda sobre play.ts falla con el
 * código anterior, que cortaba siempre en `start`.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MEDIAWATCH_DATA_DIR = mkdtempSync(join(tmpdir(), 'av1-corte-datos-'));
const { claveAnterior } = await import('../src/media/claves.ts');

const hayFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
let dir, fichero;

before(() => {
  if (!hayFfmpeg) return;
  dir = mkdtempSync(join(tmpdir(), 'av1-corte-'));
  fichero = join(dir, 'claves.mkv');
  // Un fotograma clave cada 10 s exactos (2 fps, GOP de 20, sin claves por cambio de escena).
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=2:d=60',
    '-c:v', 'libx264', '-g', '20', '-keyint_min', '20', '-sc_threshold', '0', fichero]);
  assert.equal(r.status, 0, String(r.stderr));
});
after(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

test('el clave anterior a un segundo es el último clave en ese segundo o antes', { skip: !hayFfmpeg }, async () => {
  assert.equal(await claveAnterior(fichero, 25), 20);
  assert.equal(await claveAnterior(fichero, 20), 20);
  assert.equal(await claveAnterior(fichero, 19.99), 20, 'redondeo de la tele: dentro de la holgura cuenta el clave');
  assert.equal(await claveAnterior(fichero, 5), 0);
  assert.equal(await claveAnterior(fichero, 59.5), 50);
  assert.equal(await claveAnterior(fichero, 0), 0);
});

test('un fichero que no existe no rompe: devuelve el segundo pedido', async () => {
  assert.equal(await claveAnterior(join(tmpdir(), 'no-existe-av1.mkv'), 33), 33);
});

test('play.ts no corta un flujo copiado en `start` a pelo: usa el corte en clave', () => {
  const fuente = readFileSync(new URL('../src/routes/play.ts', import.meta.url), 'utf8');
  assert.ok(!/'-ss', String\(start\)/.test(fuente), "queda un '-ss', String(start)");
  assert.match(fuente, /claveAnterior\(row\.path, start\)/);
});
