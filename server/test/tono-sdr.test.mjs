/*
 * HDR a SDR: las cinco vías que recodifican con la gráfica usan `vppSdr`. `tonemap=1` de vpp_qsv perdía entre un 15 y un 32 % de
 * brillo (24/12/2026); solo queda para equipos sin libplacebo. Con el código anterior la primera prueba falla.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MEDIAWATCH_DATA_DIR = mkdtempSync(join(tmpdir(), 'mw-tono-'));
const { vppSdr, probarPlacebo } = await import('../src/media/tono.ts');

test('nadie escribe `tonemap=1` a mano fuera de tono.ts', () => {
  for (const f of ['transcode', 'hls', 'hls-apple', 'descarga-apple', 'descargas']) {
    const fuente = readFileSync(new URL(`../src/media/${f}.ts`, import.meta.url), 'utf8');
    assert.ok(!/tonemap=1/.test(fuente), f);
    assert.match(fuente, /vppSdr\(/, f);
  }
});

test('sin comprobar libplacebo se usa el de la gráfica, y un SDR no se toca', async () => {
  assert.equal(vppSdr(['w=1920', 'h=1080'], true), 'vpp_qsv=w=1920:h=1080:tonemap=1:format=nv12');
  assert.equal(vppSdr(['w=1920'], false), 'vpp_qsv=w=1920:format=nv12');
  if (await probarPlacebo()) {
    assert.match(vppSdr(['w=1920'], true), /^vpp_qsv=w=1920:format=p010,hwdownload,format=p010,libplacebo=.*format=nv12$/);
    assert.equal(vppSdr(['w=1920'], false), 'vpp_qsv=w=1920:format=nv12');
  }
});

test('de 10 bits y sin escalar, no pasa antes por vpp_qsv; en los demás casos, sí', async () => {
  if (!(await probarPlacebo())) return;
  assert.match(vppSdr([], true, true, true), /^hwdownload,format=p010,libplacebo=.*format=p010$/);
  assert.match(vppSdr([], true, true, false), /^vpp_qsv=format=p010,hwdownload/);
  assert.match(vppSdr(['w=1920'], true, true, true), /^vpp_qsv=w=1920:format=p010,hwdownload/);
  assert.equal(vppSdr([], false, true, true).includes('hwdownload'), false);
});
