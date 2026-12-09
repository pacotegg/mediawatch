/*
 * AV1 solo si el aparato lo descodifica (09/12/2026). Antes `planPlayback` daba AV1 por bueno en cualquier aparato:
 * los dos episodios AV1 de Los Simpson (1080p, Main 8 bits) llegaban tal cual a móviles y teles sin decodificador.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MEDIAWATCH_DATA_DIR = mkdtempSync(join(tmpdir(), 'mw-av1-'));
process.env.MEDIAWATCH_HWACCEL = 'qsv';
process.env.MEDIAWATCH_TRANSCODE_CODEC = 'hevc';
const { planPlayback, videoArgs } = await import('../src/media/transcode.ts');

const episodio = {
  container: 'mov,mp4,m4a,3gp,3g2,mj2',
  video: { codec: 'av1', width: 1920, height: 1080 },
  audio: [{ streamIndex: 1, codec: 'aac', channels: 2 }],
};
const peli4k = { ...episodio, video: { codec: 'av1', width: 3840, height: 2160 } };
const base = { hevc: true, ac3: true, eac3: true, maxHeight: 2160 };

test('aparato que no dice av1=1: el vídeo AV1 se recodifica', () => {
  const plan = planPlayback(episodio, base, 1);
  assert.equal(plan.videoAction, 'encode');
  assert.equal(plan.mode, 'transcode');
  assert.ok(plan.reasons.some((r) => r.includes('av1')));
});

test('aparato con av1=1: el AV1 va tal cual', () => {
  const plan = planPlayback(episodio, { ...base, av1: true }, 1);
  assert.equal(plan.videoAction, 'copy');
  assert.equal(plan.mode, 'direct');
});

test('AV1 4K en un aparato que solo descodifica AV1 hasta 1080p: se rebaja, aunque el H.264 llegue a 4K', () => {
  const plan = planPlayback(peli4k, { ...base, av1: true, maxHeightAv1: 1080 }, 1);
  assert.equal(plan.videoAction, 'encode');
  assert.equal(plan.targetHeight, 1080);
});

test('el tope de AV1 no afecta a un HEVC', () => {
  const hevc = { ...peli4k, video: { codec: 'hevc', width: 3840, height: 2160 } };
  const plan = planPlayback(hevc, { ...base, av1: true, maxHeightAv1: 1080 }, 1);
  assert.equal(plan.videoAction, 'copy');
});

test('la recodificación de la tele (HEVC a su altura, sin tope de tasa) sale en hevc_qsv de 8 bits', () => {
  const plan = { ...planPlayback(episodio, {}, 1), videoAction: 'encode', targetHeight: 1080, maxKbps: 0, outputCodec: 'hevc' };
  const args = videoArgs(plan, episodio);
  assert.equal(args[args.indexOf('-c:v') + 1], 'hevc_qsv');
  assert.match(args[args.indexOf('-vf') + 1], /format=nv12/);
  assert.ok(!args.includes('-maxrate'));
});
