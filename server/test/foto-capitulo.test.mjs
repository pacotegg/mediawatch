/*
 * Fotos de los capítulos (23/12/2026): 640 px, sin deformar, una sola vez aunque se pidan a la vez, y nada de capítulos que caen
 * fuera de la película («Resident Evil» trae marcas a 47.000 s y dura 5.630).
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const datos = mkdtempSync(join(tmpdir(), 'foto-capitulo-'));
process.env.MEDIAWATCH_DATA_DIR = datos;
const { capitulosDentro, fotoCapitulo } = await import('../src/media/foto-capitulo.ts');
// La carpeta de datos no: la base sigue abierta y Windows no deja (igual que en corte-limpio).
const videos = mkdtempSync(join(tmpdir(), 'foto-capitulo-video-'));
after(() => rmSync(videos, { recursive: true, force: true }));

test('fuera los capítulos que empiezan después del final', () => {
  const caps = [{ start: 0 }, { start: 646 }, { start: 5629.6 }, { start: 47000 }];
  assert.deepEqual(capitulosDentro(caps, 5629.6).map((c) => c.start), [0, 646]);
  assert.equal(capitulosDentro(caps, 0).length, 4, 'sin duración conocida no se quita nada');
});

const hay = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
test('la foto sale a 640 px con su proporción, se comparte y se reutiliza', { skip: !hay && 'sin ffmpeg' }, async () => {
  const video = join(videos, 'ancha.mkv');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=1280x536:r=24:d=20', '-c:v', 'libx264', '-g', '24', video]);
  assert.equal(r.status, 0, String(r.stderr));
  const [a, b] = await Promise.all([fotoCapitulo(7, video, 5, false), fotoCapitulo(7, video, 5, false)]);
  assert.ok(a);
  assert.equal(a, b);
  const t = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', a], { encoding: 'utf8' }).stdout.trim();
  assert.equal(t, '640,268');
  const hecha = statSync(a).mtimeMs;
  assert.equal(await fotoCapitulo(7, video, 5, false), a);
  assert.equal(statSync(a).mtimeMs, hecha, 'la segunda vez no se rehace');
  // Un capítulo pegado al final, y uno marcado HDR en un vídeo que no lo es: foto igualmente.
  assert.ok(await fotoCapitulo(7, video, 19.5, false));
  assert.ok(await fotoCapitulo(7, video, 10, true));
  assert.equal(await fotoCapitulo(7, join(videos, 'no-hay.mkv'), 5.4 + 20, false), null);
  // Empieza en negro 10 s: la foto se saca más adelante, dentro del capítulo.
  const negro = join(videos, 'negro.mkv');
  const n = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=640x360:r=24:d=30', '-vf', "drawbox=t=fill:color=black:enable='lt(t,10)'", '-c:v', 'libx264', '-g', '24', negro]);
  assert.equal(n.status, 0, String(n.stderr));
  assert.ok(statSync(await fotoCapitulo(8, negro, 0, false, 5)).size < 1000, 'capítulo corto: se queda con la negra');
  assert.ok(statSync(await fotoCapitulo(9, negro, 0, false, 28)).size > 1000);
  assert.ok(readdirSync(join(datos, 'trickplay', '7')).every((f) => !f.endsWith('.parcial')));
});
