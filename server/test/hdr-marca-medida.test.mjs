/*
 * La marca HDR de la base la decide lo medido, no el .nfo (14/12/2026). Antes el sondeo guardaba
 * `hdr = COALESCE(medido, lo_que_hubiera)`: un SDR que tinyMediaManager marcó Dolby Vision (Indiana Jones y la última
 * cruzada) se quedaba así para siempre. En el repaso de 1.013 ficheros salieron 17 SDR marcados HDR y 162 Dolby Vision
 * marcados solo HDR10. Necesita ffmpeg (en el CI no hay: se salta lo que lo usa). Falla con el código anterior.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MEDIAWATCH_DATA_DIR = mkdtempSync(join(tmpdir(), 'mw-hdr-marca-'));
const { db } = await import('../src/db.ts');
const { mediaInfo, etiquetaHdrBd } = await import('../src/media/probe.ts');

const hayFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
let dir;
const hacer = (nombre, color) => {
  const f = join(dir, nombre);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=gray:s=64x64:r=2:d=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p10le', ...color, f]);
  assert.equal(r.status, 0, String(r.stderr));
  return f;
};
const marca = (id) => db.prepare('SELECT hdr FROM media_files WHERE id = ?').get(id).hdr;

before(() => { if (hayFfmpeg) dir = mkdtempSync(join(tmpdir(), 'hdr-marca-')); });
after(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

test('un SDR marcado Dolby Vision por el .nfo pierde la marca al medirlo', { skip: !hayFfmpeg }, async () => {
  const f = hacer('sdr.mkv', ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709']);
  const id = Number(db.prepare("INSERT INTO media_files (path, hdr) VALUES (?, 'DOLBYVISION')").run(f).lastInsertRowid);
  await mediaInfo(id);
  assert.equal(marca(id), null);
});

test('un PQ queda como HDR10, y un HDR10+ ya marcado se respeta', { skip: !hayFfmpeg }, async () => {
  // Con h264_metadata: -color_trc solo no llega a la cabecera del vídeo con este ffmpeg (sale «unknown»).
  const pq = ['-bsf:v', 'h264_metadata=colour_primaries=9:transfer_characteristics=16:matrix_coefficients=9'];
  const a = Number(db.prepare("INSERT INTO media_files (path, hdr) VALUES (?, 'HDR')").run(hacer('pq.mkv', pq)).lastInsertRowid);
  const b = Number(db.prepare("INSERT INTO media_files (path, hdr) VALUES (?, 'HDR10PLUS')").run(hacer('pq-plus.mkv', pq)).lastInsertRowid);
  await mediaInfo(a);
  await mediaInfo(b);
  assert.equal(marca(a), 'HDR10');
  assert.equal(marca(b), 'HDR10PLUS');
});

test('clasificación por lo que dice el flujo', () => {
  assert.equal(etiquetaHdrBd({ color_transfer: 'smpte2084', side_data_list: [{ side_data_type: 'DOVI configuration record' }] }), 'DOLBYVISION');
  assert.equal(etiquetaHdrBd({ color_transfer: 'smpte2084' }), 'HDR10');
  assert.equal(etiquetaHdrBd({ color_transfer: 'smpte2084' }, 'HDR10PLUS'), 'HDR10PLUS');
  assert.equal(etiquetaHdrBd({ color_transfer: 'arib-std-b67' }), 'HLG');
  assert.equal(etiquetaHdrBd({ color_transfer: 'bt709' }), null);
  assert.equal(etiquetaHdrBd({}), null);
});
