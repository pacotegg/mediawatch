/*
 * Panorámicas 4K en un aparato de 1080p (24/12/2026). Se fijaba solo el alto, y una de 3840x1600 salía a 2592x1080: más
 * ancha de lo que lee un decodificador de 1920 (Chromecast HD). Tiene que caber entera en 1920x1080. El HLS del Chromecast
 * ya se corrigió el 22/12; esta es la vía de la app. Falla con el código anterior.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MEDIAWATCH_DATA_DIR = mkdtempSync(join(tmpdir(), 'mw-panoramicas-'));
process.env.MEDIAWATCH_HWACCEL = 'qsv';
process.env.MEDIAWATCH_TRANSCODE_CODEC = 'hevc';
const { planPlayback, videoArgs } = await import('../src/media/transcode.ts');

const chromecastHd = { hevc: true, ac3: true, eac3: true, hdr10: true, maxHeight: 1920, maxHeightHevc: 1920 };
const medidas = (width, height, caps = chromecastHd) => {
  const info = { container: 'matroska,webm', video: { codec: 'hevc', width, height, hdr: 'HDR10' }, audio: [{ streamIndex: 1, codec: 'eac3', channels: 6 }] };
  const args = videoArgs(planPlayback(info, caps, 1, 20_000_000), info);
  const vf = args[args.indexOf('-vf') + 1] ?? '';
  return [vf.match(/w=(\d+)/)?.[1], vf.match(/[:=]h=(\d+)/)?.[1]].map(Number);
};

test('3840x1600 cabe en 1920x1080, sin deformar', () => assert.deepEqual(medidas(3840, 1600), [1920, 800]));
test('3840x2160 sigue a 1920x1080', () => assert.deepEqual(medidas(3840, 2160), [1920, 1080]));
test('4:3 en 4K manda el alto', () => assert.deepEqual(medidas(2880, 2160), [1440, 1080]));
test('con tope de 720p también cabe a lo ancho', () =>
  assert.deepEqual(medidas(3840, 1600, { ...chromecastHd, maxHeight: 720, maxHeightHevc: 720 }), [1280, 534]));
