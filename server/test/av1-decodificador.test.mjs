/*
 * AV1 se decodifica por D3D11VA y pasa a QSV con hwmap (14/12/2026): av1_qsv no sacaba ni un fotograma con un AV1 4K HDR
 * de 10 bits (error -17 al montar los filtros). Sin `-extra_hw_frames` se perdían fotogramas (229 de 360).
 * Con el código anterior estas pruebas fallan: AV1 iba con `-hwaccel qsv` como todo lo demás.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MEDIAWATCH_DATA_DIR = mkdtempSync(join(tmpdir(), 'mw-av1dec-'));
process.env.MEDIAWATCH_HWACCEL = 'qsv';
process.env.MEDIAWATCH_TRANSCODE_CODEC = 'hevc';
const { buildFfmpegArgs } = await import('../src/media/transcode.ts');
const { argumentos, CALIDADES } = await import('../src/media/hls.ts');

const conCodec = (codec) => ({
  container: 'matroska,webm', duration: 600,
  video: { codec, width: 3840, height: 1600, hdr: 'HDR10', fps: 23.976 },
  audio: [{ index: 0, streamIndex: 1, codec: 'eac3', channels: 6, default: true, atmos: false }],
  subs: [],
});
const plan = { mode: 'transcode', videoAction: 'encode', audioAction: 'encode', reasons: [], targetHeight: 1080, maxKbps: 0, outputCodec: 'hevc' };
const audioOptions = { mode: 'normal', downmixStereo: true, normalize: false };
const directo = (codec, inicio = 120) => buildFfmpegArgs({ plan, info: conCodec(codec), startSeconds: inicio, audioStreamIndex: 1, path: 'x.mkv', audioOptions });
const trozos = (codec, inicio = 3) => argumentos({ fileId: 1, path: 'x.mkv', info: conCodec(codec), calidad: CALIDADES[0], segmento: inicio, audioStreamIndex: 1, audioOptions }, inicio, 'dir');
const vf = (a) => a[a.indexOf('-vf') + 1];
const antesDeEntrada = (a) => a.slice(0, a.indexOf('-i'));

/*
 * La entrada y el filtro van juntos: c06fd83 cambió el filtro de `videoArgs` y dejó la tubería de play.ts (la que usa la
 * tele para AV1) con `-hwaccel qsv` escrito a mano, que no casa con `hwmap`. Quien recodifica con QSV pide la entrada
 * a `entradaQsv`, nunca la escribe.
 */
test('play.ts, hls.ts y transcode.ts no escriben a mano la entrada QSV', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['../src/routes/play.ts', '../src/media/hls.ts', '../src/media/transcode.ts']) {
    const fuente = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.ok(!fuente.includes("'-hwaccel', 'qsv'"), `${f} escribe '-hwaccel', 'qsv' a mano`);
  }
});

for (const [nombre, args] of [['flujo directo', directo], ['HLS', trozos]]) {
  test(`${nombre}: AV1 entra por D3D11VA con fotogramas de reserva y pasa a QSV con hwmap`, () => {
    const a = args('av1');
    const entrada = antesDeEntrada(a);
    assert.equal(entrada[entrada.indexOf('-hwaccel') + 1], 'd3d11va');
    assert.equal(entrada[entrada.indexOf('-extra_hw_frames') + 1], '16');
    assert.ok(entrada.includes('qsv=hw@d3'));
    assert.match(vf(a), /^hwmap=derive_device=qsv,vpp_qsv=/);
  });

  // hevc_qsv y h264_qsv ponen a cada imagen la hora de unas anteriores tras un `-ss` (23/12/2026: tarde en 19 de 34 vídeos).
  test(`${nombre}: tras un salto, HEVC y H.264 entran por D3D11VA y el filtro casa`, { skip: process.platform !== 'win32' }, () => {
    for (const codec of ['hevc', 'h264']) {
      const a = args(codec);
      assert.equal(antesDeEntrada(a)[antesDeEntrada(a).indexOf('-hwaccel') + 1], 'd3d11va');
      assert.match(vf(a), /^hwmap=derive_device=qsv,vpp_qsv=/);
    }
  });

  test(`${nombre}: HEVC desde el principio sigue con -hwaccel qsv y sin hwmap`, () => {
    const a = args('hevc', 0);
    const entrada = antesDeEntrada(a);
    assert.equal(entrada[entrada.indexOf('-hwaccel') + 1], 'qsv');
    assert.ok(!entrada.includes('-init_hw_device'));
    assert.match(vf(a), /^vpp_qsv=/);
  });
}
