/*
 * Al retomar una conversión, imagen y sonido salen a la vez SIN depender de la lista de edición del MP4 (Media3 no lee las de dos
 * entradas). Con el código anterior el sonido copiado empezaba en el fotograma clave de antes: aquí, 4 s de diferencia.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'mw-alavez-'));
process.env.MEDIAWATCH_DATA_DIR = dir;
process.env.MEDIAWATCH_HWACCEL = 'none';
const { buildFfmpegArgs } = await import('../src/media/transcode.ts');
const { argumentos, CALIDADES } = await import('../src/media/hls.ts');
const ff = (args, opciones = {}) => spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { maxBuffer: 1e8, timeout: 60_000, ...opciones });
const hayFfmpeg = ff(['-version']).status === 0;

test('retomar a mitad: el primer fotograma y el primer sonido coinciden', { skip: !hayFfmpeg }, () => {
  const origen = join(dir, 'o.mkv');
  const r = ff(['-f', 'lavfi', '-i', 'testsrc=s=320x180:r=24:d=16', '-f', 'lavfi', '-i', 'sine=d=16', '-c:v', 'libx264', '-g', '240', '-keyint_min', '240', '-sc_threshold', '0', '-c:a', 'ac3', '-y', origen]);
  assert.equal(r.status, 0, String(r.stderr));
  const plan = { mode: 'transcode', videoAction: 'encode', audioAction: 'copy', reasons: [], targetHeight: 180, maxKbps: 0, outputCodec: 'h264' };
  const info = { container: 'matroska', duration: 16, video: { codec: 'h264', width: 320, height: 180 }, audio: [{ streamIndex: 1, codec: 'ac3', channels: 1 }] };
  const args = buildFfmpegArgs({ path: origen, info, plan, startSeconds: 4, audioStreamIndex: 1, audioOptions: { downmixStereo: true, normalize: false, mode: 'normal', sourceChannels: 1 } });
  const salida = join(dir, 's.mp4');
  const s = spawnSync('ffmpeg', args, { maxBuffer: 1e8, timeout: 60_000 });
  assert.equal(s.status, 0, String(s.stderr));
  writeFileSync(salida, s.stdout);
  const paquetes = (pista) => spawnSync('ffprobe', ['-v', 'error', '-ignore_editlist', '1', '-select_streams', pista, '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', salida], { encoding: 'utf8' })
    .stdout.trim().split(/\r?\n/).map((l) => l.split(',').map(Number)).sort((a, b) => a[0] - b[0]);
  const v = paquetes('v'), a = paquetes('a');
  assert.ok(Math.abs(v[0][0] - a[0][0]) < 0.045, `imagen ${v[0][0]} y sonido ${a[0][0]}`);
  // Los dos arrancan en 0 si se ignora la lista: lo que delata el sobrante es que el sonido dure más que la imagen.
  const fin = (p) => p.at(-1)[0] + (p.at(-1)[1] || 0);
  assert.ok(Math.abs(fin(v) - fin(a)) < 0.15, `imagen acaba en ${fin(v)} y sonido en ${fin(a)}`);
});

/** Un vídeo con un solo fotograma clave cada 10 s, para que cualquier salto caiga lejos de uno. */
function origenDePrueba(nombre) {
  const origen = join(dir, nombre);
  const r = ff(['-f', 'lavfi', '-i', 'testsrc=s=320x180:r=24:d=16', '-f', 'lavfi', '-i', 'sine=d=16', '-c:v', 'libx264', '-g', '240', '-keyint_min', '240', '-sc_threshold', '0', '-c:a', 'ac3', '-ac', '6', '-y', origen]);
  assert.equal(r.status, 0, String(r.stderr));
  return origen;
}
const duraciones = (salida) => ['v', 'a'].map((p) => {
  const l = spawnSync('ffprobe', ['-v', 'error', '-ignore_editlist', '1', '-select_streams', p, '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', salida], { encoding: 'utf8' })
    .stdout.trim().split(/\r?\n/).map(parseFloat).filter((x) => !Number.isNaN(x)).sort((x, y) => x - y);
  return { desde: l[0], hasta: l.at(-1) };
});

test('imagen copiada y sonido convertido: el sonido sale también desde el fotograma clave', { skip: !hayFfmpeg }, () => {
  const plan = { mode: 'remux', videoAction: 'copy', audioAction: 'encode', reasons: [], targetHeight: 180, maxKbps: 0, outputCodec: 'h264' };
  const info = { container: 'matroska', duration: 16, video: { codec: 'h264', width: 320, height: 180 }, audio: [{ streamIndex: 1, codec: 'ac3', channels: 6 }] };
  const args = buildFfmpegArgs({ path: origenDePrueba('c.mkv'), info, plan, startSeconds: 4, audioStreamIndex: 1, audioOptions: { downmixStereo: true, normalize: false, mode: 'normal', sourceChannels: 6 } });
  const s = spawnSync('ffmpeg', args, { maxBuffer: 1e8, timeout: 60_000 });
  assert.equal(s.status, 0, String(s.stderr));
  const salida = join(dir, 'c.mp4');
  writeFileSync(salida, s.stdout);
  const [v, a] = duraciones(salida);
  assert.ok(Math.abs(v.hasta - a.hasta) < 0.2, `imagen hasta ${v.hasta} y sonido hasta ${a.hasta}`);
});

test('HLS con Dolby copiado: el primer trozo no lleva sonido de antes de la imagen', { skip: !hayFfmpeg }, () => {
  const info = { container: 'matroska', duration: 16, video: { codec: 'h264', width: 320, height: 180, fps: 24 }, audio: [{ streamIndex: 1, codec: 'ac3', channels: 6 }] };
  const args = argumentos({ fileId: 1, path: origenDePrueba('h.mkv'), info, calidad: CALIDADES[0], segmento: 1, audioStreamIndex: 1, surround: true, audioOptions: { downmixStereo: true, normalize: false, mode: 'normal', sourceChannels: 6 } }, 1, dir);
  assert.equal(args[args.indexOf('-c:a') + 1], 'copy');
  const s = spawnSync('ffmpeg', args, { timeout: 60_000 });
  assert.equal(s.status, 0, String(s.stderr));
  const [v, a] = duraciones(join(dir, '1.ts'));
  assert.ok(Math.abs(v.desde - a.desde) < 0.1, `imagen desde ${v.desde} y sonido desde ${a.desde}`);
});
