/* Pedir a la vez las pistas de texto de un fichero lo lee UNA vez y las deja todas guardadas. Necesita ffmpeg (sin el, se salta). */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const hay = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
const base = mkdtempSync(join(tmpdir(), 'mediawatch-subs-'));
process.env.MEDIAWATCH_DATA_DIR = base;
writeFileSync(join(base, 'config.json'), JSON.stringify({ libraries: [], transcodeDir: join(base, 'tmp') }));
const { extraerSubtituloIncrustado, lecturasDeSubtitulos } = await import('../src/routes/play.ts');
const { db } = await import('../src/db.ts');
after(() => { db.close(); rmSync(base, { recursive: true, force: true, maxRetries: 5 }); });

test('tres pistas pedidas a la vez: una lectura, y ninguna a medias', { skip: !hay && 'sin ffmpeg' }, async () => {
  const srt = (t) => { const f = join(base, `${t}.srt`); writeFileSync(f, `1\n00:00:01,000 --> 00:00:02,000\n${t}\n`); return f; };
  const video = join(base, 'v.mkv');
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=duration=3:size=160x90:rate=5', '-i', srt('uno'), '-i', srt('dos'), '-i', srt('tres'),
    '-map', '0', '-map', '1', '-map', '2', '-map', '3', '-c:v', 'libx264', '-c:s', 'srt', video]);
  const donde = (i) => join(base, 'subtitles', `7-${i}.vtt`);
  const antes = lecturasDeSubtitulos();
  const r = await Promise.all([1, 2, 3].map((i) => extraerSubtituloIncrustado(video, i, [1, 2, 3], donde)));
  assert.deepEqual(r.map((t) => /uno|dos|tres/.exec(t)?.[0]), ['uno', 'dos', 'tres']);
  assert.equal(lecturasDeSubtitulos() - antes, 1);
  assert.match(readFileSync(donde(2), 'utf8'), /^WEBVTT/);
  assert.ok(!readdirSync(join(base, 'subtitles')).some((f) => f.endsWith('.parte')));
});

test('una pista que no se puede sacar no deja sin subtitulo a la pedida', { skip: !hay && 'sin ffmpeg' }, async () => {
  const donde = (i) => join(base, 'subtitles', `8-${i}.vtt`);
  assert.match(await extraerSubtituloIncrustado(join(base, 'v.mkv'), 1, [1, 99], donde), /uno/);
});
