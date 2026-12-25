/*
 * Fire TV Stick 4K en una tele de 1080p sin HDR (25/12/2026). Dice 2176 líneas y se leía como 1080p: todo el 4K se convertía.
 * Y en una tele sin HDR, el HDR lo pasa a color normal el servidor, a la resolución de la pantalla y en 10 bits.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MEDIAWATCH_DATA_DIR = mkdtempSync(join(tmpdir(), 'mw-sinhdr-'));
process.env.MEDIAWATCH_HWACCEL = 'qsv';
process.env.MEDIAWATCH_TRANSCODE_CODEC = 'hevc';
const { planPlayback, videoArgs } = await import('../src/media/transcode.ts');
const { probarPlacebo } = await import('../src/media/tono.ts');

const peli = (codec, hdr, height = 2160) => ({
  container: 'matroska,webm',
  video: { codec, width: 3840, height, hdr },
  audio: [{ streamIndex: 1, codec: 'ac3', channels: 6 }],
});
const fire = { hevc: true, ac3: true, eac3: true, av1: true, maxHeight: 2176, maxHeightHevc: 2176, maxHeightAv1: 2176 };
const vf = (args) => args[args.indexOf('-vf') + 1];

test('2160 a 2304 líneas es 4K apaisado: el original va tal cual', () => {
  for (const t of [2160, 2176, 2304]) {
    const c = { ...fire, maxHeight: t, maxHeightHevc: t, maxHeightAv1: t };
    for (const codec of ['hevc', 'av1']) assert.equal(planPlayback(peli(codec, null), c, 1).videoAction, 'copy', `${codec} ${t}`);
  }
});

test('los demás topes se leen como antes', () => {
  for (const [t, accion] of [[1088, 'encode'], [1920, 'encode'], [3840, 'copy'], [8192, 'copy']])
    assert.equal(planPlayback(peli('hevc', null), { ...fire, maxHeightHevc: t }, 1).videoAction, accion, String(t));
});

test('tele sin HDR: el HDR se convierte, sin pasar de la resolución de la pantalla; lo que no es HDR, no se toca', async () => {
  const c = { ...fire, sinHdr: true, hevc10: true };
  await probarPlacebo();
  for (const [codec, hdr] of [['av1', 'HDR10'], ['hevc', 'DOLBYVISION']]) {
    const info = peli(codec, hdr, 2076);
    const plan = planPlayback(info, c, 1);
    assert.equal(plan.videoAction, 'encode');
    assert.equal(plan.targetHeight, 2076);
    assert.equal(planPlayback(info, { ...c, pantalla: 2160 }, 1).targetHeight, 2076);
    assert.equal(planPlayback(info, { ...c, pantalla: 1080 }, 1).targetHeight, 1080);
    assert.ok(!plan.hdr10);
    const args = videoArgs(plan, info);
    assert.equal(args[args.indexOf('-global_quality') + 1], '15');
    if (vf(args).includes('libplacebo')) {
      assert.match(vf(args), /format=p010$/);
      assert.ok(args.includes('main10'));
    }
  }
  assert.equal(planPlayback(peli('av1', null), c, 1).videoAction, 'copy');
});

test('sin decir `sinHdr` (móviles y apps anteriores), el HDR sigue yendo original', () => {
  assert.equal(planPlayback(peli('hevc', 'HDR10'), fire, 1).videoAction, 'copy');
});

test('cualquier aparato que diga su pantalla: si hay que convertir, no se pasa de ella; el original no cambia', () => {
  const tablet = { ...fire, av1: false };
  // Líneas de un 16:9 a todo lo ancho: 2560x1600 -> 1440, 2400x1080 -> 1350, 1920x1200 -> 1080, 1280x800 -> 720, 4K -> 2160.
  for (const [pantalla, alto] of [[1440, 1440], [1350, 1440], [1080, 1080], [720, 720], [2160, 2160], [0, 2160]])
    assert.equal(planPlayback(peli('av1', null), { ...tablet, pantalla }, 1).targetHeight, alto, String(pantalla));
  assert.equal(planPlayback(peli('hevc', null), { ...tablet, pantalla: 1080 }, 1).videoAction, 'copy');
});
