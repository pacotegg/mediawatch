/*
 * Reanudar con vídeo y audio juntos (22/12/2026). Con fotogramas B, ffmpeg busca 0,130 s antes de lo pedido: cortar justo en el clave caía en el
 * ANTERIOR y mandaba un GOP entero de vídeo de más. Las pruebas con ffmpeg se saltan donde no lo hay.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MEDIAWATCH_DATA_DIR = mkdtempSync(join(tmpdir(), 'corte-limpio-datos-'));
const { argsColchon, COLCHON, corteLimpio, elegirClave, MARGEN_CORTE } = await import('../src/media/claves.ts');
const claves = [0, 10, 20, 30, 40];

test('reanudar va al clave de antes; si queda lejísimos, se deja el punto exacto', () => {
  assert.equal(elegirClave(claves, 27, 'reanudar'), 20);
  assert.equal(elegirClave(claves, 20, 'reanudar'), 20);
  assert.equal(elegirClave([0], 60, 'reanudar'), null);
});

test('un salto va al más cercano, pero nunca en la dirección contraria ni se queda en el sitio', () => {
  assert.equal(elegirClave(claves, 28, 'salto', 18), 30);
  assert.equal(elegirClave(claves, 21.6, 'salto', 11.6), 20);
  assert.equal(elegirClave(claves, 29.9, 'salto', 19.9), 30);
  // De 20,1 atrás 5 s: el más cercano a 15,1 es 20 (o 10), y 20 sería no moverse.
  assert.equal(elegirClave(claves, 15.1, 'salto', 20.1), 10);
  // Adelante sin ningún clave por delante: exacto.
  assert.equal(elegirClave([0, 10], 15, 'salto', 11), null);
});

test('capítulos y fin de cabecera: solo si el clave está al lado', () => {
  assert.equal(elegirClave(claves, 20.8, 'exacto'), 20);
  assert.equal(elegirClave(claves, 25, 'exacto'), null);
});

const hay = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
let dir, fichero;
before(() => {
  if (!hay) return;
  dir = mkdtempSync(join(tmpdir(), 'corte-limpio-'));
  fichero = join(dir, 'b.mkv');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=160x90:r=24:d=45', '-f', 'lavfi', '-i', 'sine=d=45',
    '-c:v', 'libx264', '-bf', '3', '-g', '240', '-keyint_min', '240', '-sc_threshold', '0', '-c:a', 'aac', fichero]);
  assert.equal(r.status, 0, String(r.stderr));
});
after(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

/** Fotogramas anteriores al 0 del flujo, con los mismos argumentos que `play.ts`. */
function sobran(t) {
  const a = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', fichero, '-map', '0:v:0', '-map', '0:a?', '-c', 'copy',
    '-avoid_negative_ts', 'disabled', '-f', 'matroska', 'pipe:1'], { maxBuffer: 1e8 });
  const o = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', '-'], { input: a.stdout, encoding: 'utf8' });
  return o.stdout.split(/\r?\n/).filter((l) => l && !(parseFloat(l) >= 0)).length;
}

test('con un vídeo con fotogramas B, el corte limpio no arrastra un tramo entero', { skip: !hay && 'sin ffmpeg' }, async () => {
  const t = await corteLimpio(fichero, 'h264', 27, 'reanudar');
  assert.ok(Math.abs(t - (20 + MARGEN_CORTE)) < 0.001);
  assert.ok(sobran(27) > 100, 'como iba antes sí arrastra');
  assert.ok(sobran(t) <= 8, `sobran ${sobran(t)}`);
});

test('con el colchón, el primer fotograma (el clave) y el audio tienen hora', { skip: !hay && 'sin ffmpeg' }, async () => {
  const t = await corteLimpio(fichero, 'h264', 27, 'reanudar');
  const horas = (extra) => {
    const a = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', fichero, '-map', '0:v:0', '-map', '0:a?', '-c', 'copy',
      '-avoid_negative_ts', 'disabled', ...extra, '-f', 'matroska', 'pipe:1'], { maxBuffer: 1e8 });
    const o = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', '-'], { input: a.stdout, encoding: 'utf8' });
    return o.stdout.split(/\r?\n/).filter(Boolean).map((l) => parseFloat(l));
  };
  assert.ok(horas(argsColchon(false)).some((h) => !(h >= 0)), 'sin colchón hay paquetes sin hora');
  const con = horas(argsColchon(true));
  assert.ok(con.length > 100 && con.every((h) => h >= 0), 'con colchón, ninguno');
  assert.ok(Math.abs(con[0] - (COLCHON - MARGEN_CORTE)) < 0.05, `el clave sale en ${con[0]}`);
});

test('AV1 sigue exactamente en su clave, y un fichero ilegible devuelve lo pedido', { skip: !hay && 'sin ffmpeg' }, async () => {
  assert.equal(await corteLimpio(fichero, 'av1', 27, 'reanudar'), 20);
  assert.equal(await corteLimpio(join(dir, 'no-hay.mkv'), 'hevc', 33, 'salto', 23), 33);
  assert.equal(await corteLimpio(fichero, 'hevc', 0, 'reanudar'), 0);
});
