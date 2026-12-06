/*
 * El códec de la recodificación lo decide el aparato, no solo config.transcodeCodec (06/12/2026).
 * La tablet Lenovo de Pardos (HEVC solo hasta 1080p) recibió una película 4K HDR recodificada... a HEVC, y al
 * rebajarse la app a hevc=0 se le volvió a mandar HEVC: ERROR_CODE_DECODING_FAILED.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MEDIAWATCH_DATA_DIR = mkdtempSync(join(tmpdir(), 'mw-codec-'));
process.env.MEDIAWATCH_HWACCEL = 'qsv';
process.env.MEDIAWATCH_TRANSCODE_CODEC = 'hevc';
const { planPlayback, videoArgs } = await import('../src/media/transcode.ts');

const peli4k = {
  container: 'matroska,webm',
  video: { codec: 'hevc', width: 3840, height: 2160, hdr: 'HDR10' },
  audio: [{ streamIndex: 1, codec: 'ac3', channels: 6 }],
};
const base = { ac3: true, eac3: true, maxHeight: 1920 };
const encoder = (args) => args[args.indexOf('-c:v') + 1];
const vf = (args) => args[args.indexOf('-vf') + 1];

test('aparato sin HEVC: se recodifica a H.264 aunque el servidor prefiera HEVC', () => {
  const plan = planPlayback(peli4k, { ...base, hevc: false, maxHeight: 720, maxKbps: 4000 }, 1);
  assert.equal(encoder(videoArgs(plan, peli4k)), 'h264_qsv');
});

test('HEVC solo hasta 1080p y fuente 4K: sale a 1080 (no 1088), y en HEVC de 8 bits', () => {
  const plan = planPlayback(peli4k, { ...base, hevc: true, maxHeightHevc: 1088 }, 1);
  assert.equal(plan.targetHeight, 1080);
  const args = videoArgs(plan, peli4k);
  assert.equal(encoder(args), 'hevc_qsv');
  assert.match(vf(args), /format=nv12/);
});

test('Android dice maxHeight=1920 (decodificador 1920x1088 contado en vertical) y sin HEVC: H.264 a 1080, no 1440', () => {
  const plan = planPlayback(peli4k, { ...base, hevc: false }, 1);
  assert.equal(plan.targetHeight, 1080);
  assert.equal(encoder(videoArgs(plan, peli4k)), 'h264_qsv');
});

test('la web pide 2160 de verdad: no se rebaja', () => {
  const plan = planPlayback(peli4k, { ...base, hevc: true, maxHeight: 2160 }, 1);
  assert.equal(plan.videoAction, 'copy');
});

test('aparato con HEVC a 4K: sigue en crudo', () => {
  const plan = planPlayback(peli4k, { ...base, hevc: true, maxHeight: 3840, maxHeightHevc: 3840 }, 1);
  assert.equal(plan.videoAction, 'copy');
});
