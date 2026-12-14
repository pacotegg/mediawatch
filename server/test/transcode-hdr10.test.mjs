/*
 * Conversión que conserva el HDR10 (14/12/2026). Antes toda recodificación salía a 8 bits y con el HDR pasado a SDR,
 * aunque el aparato tuviera pantalla HDR. Ahora, si dice `hdr10=1` (lee HEVC Main 10 y su pantalla muestra HDR10) y
 * la salida es HEVC, sale en 10 bits sin tonemap. Sin `hdr10`, igual que antes. Falla con el código anterior.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MEDIAWATCH_DATA_DIR = mkdtempSync(join(tmpdir(), 'mw-hdr10-'));
process.env.MEDIAWATCH_HWACCEL = 'qsv';
process.env.MEDIAWATCH_TRANSCODE_CODEC = 'hevc';
const { planPlayback, videoArgs } = await import('../src/media/transcode.ts');

const peli = (hdr) => ({
  container: 'matroska,webm',
  video: { codec: 'hevc', width: 3840, height: 2160, hdr },
  audio: [{ streamIndex: 1, codec: 'eac3', channels: 6 }],
});
// Desde fuera con tope de 8 Mb/s: obliga a recodificar aunque el aparato lea el original.
const movil = { hevc: true, ac3: true, eac3: true, maxHeight: 2160, maxHeightHevc: 2160, maxKbps: 8000 };
const vf = (args) => args[args.indexOf('-vf') + 1];
const perfil = (args) => (args.includes('-profile:v') ? args[args.indexOf('-profile:v') + 1] : '');

test('pantalla HDR10 y salida HEVC: 10 bits, Main 10 y sin pasar a SDR', () => {
  const info = peli('HDR10');
  const plan = planPlayback(info, { ...movil, hdr10: true }, 1, 40_000_000);
  assert.equal(plan.videoAction, 'encode');
  assert.equal(plan.hdr10, true);
  const args = videoArgs(plan, info);
  assert.match(vf(args), /format=p010/);
  assert.doesNotMatch(vf(args), /tonemap/);
  assert.equal(perfil(args), 'main10');
});

test('sin hdr10 del aparato: como siempre, 8 bits y tonemap a SDR', () => {
  const info = peli('HDR10');
  const args = videoArgs(planPlayback(info, movil, 1, 40_000_000), info);
  assert.match(vf(args), /tonemap=1/);
  assert.match(vf(args), /format=nv12/);
  assert.equal(perfil(args), '');
});

test('salida H.264 (aparato sin HEVC): nunca HDR10, aunque diga hdr10', () => {
  const info = peli('HDR10');
  const plan = planPlayback(info, { ...movil, hevc: false, hdr10: true }, 1, 40_000_000);
  assert.ok(!plan.hdr10);
  assert.match(vf(videoArgs(plan, info)), /format=nv12/);
});

test('Dolby Vision puro o HLG: no se trata como HDR10', () => {
  for (const hdr of ['DV', 'HLG']) {
    const plan = planPlayback(peli(hdr), { ...movil, hdr10: true }, 1, 40_000_000);
    assert.ok(!plan.hdr10, hdr);
  }
});

test('fuente SDR con aparato HDR: sigue en 8 bits', () => {
  const info = peli(undefined);
  const plan = planPlayback(info, { ...movil, hdr10: true }, 1, 40_000_000);
  assert.ok(!plan.hdr10);
  assert.match(vf(videoArgs(plan, info)), /format=nv12/);
});
