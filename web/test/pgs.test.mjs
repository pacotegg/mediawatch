import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { leerSup, pixeles, vigente, VENTANA_S } from '../src/lib/pgs.ts';

const u16 = (n) => [(n >> 8) & 255, n & 255];
const u24 = (n) => [(n >> 16) & 255, ...u16(n)];
const seg = (t, tipo, d) => {
  const h = Buffer.alloc(13);
  h.write('PG');
  h.writeUInt32BE(Math.round(t * 90000), 2);
  h[10] = tipo;
  h.writeUInt16BE(d.length, 11);
  return Buffer.concat([h, Buffer.from(d)]);
};
const pcs = (t, estado, objetos) =>
  seg(t, 0x16, [...u16(1920), ...u16(1080), 0x10, 0, 0, estado, 0, 0, objetos.length,
    ...objetos.flatMap((o) => [...u16(o.id), 0, o.recorte ? 0x80 : 0, ...u16(o.x), ...u16(o.y), ...(o.recorte ?? []).flatMap(u16)])]);
// Color 1 blanco opaco; color 2 rojo a media transparencia.
const paleta = (t, alfa = 255) => seg(t, 0x14, [0, 0, 1, 235, 128, 128, alfa, 2, 63, 240, 102, 128]);
const objeto = (t, id, w, h, rle) => seg(t, 0x15, [...u16(id), 0, 0xc0, ...u24(rle.length + 4), ...u16(w), ...u16(h), ...rle]);
const fin = (t) => seg(t, 0x80, []);
const sup = (...x) => { const b = Buffer.concat(x); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const rgba = (px, i) => [...px.slice(i * 4, i * 4 + 4)];

// 4x2: fila 1 = blanco, blanco, nada, rojo; fila 2 = tirada de 4 rojos.
const RLE = [1, 1, 0, 1, 2, 0, 0, 0, 0x84, 2, 0, 0];

test('lee posición, tiempos y descodifica las tiradas con su transparencia', () => {
  const l = leerSup(sup(pcs(5, 0x80, [{ id: 7, x: 533, y: 91 }]), paleta(5), objeto(5, 7, 4, 2, RLE), fin(5), pcs(8, 0, []), fin(8)));
  assert.equal(l.length, 2);
  assert.deepEqual([l[0].t, l[0].w, l[0].h, l[0].partes[0].x, l[0].partes[0].y], [5, 1920, 1080, 533, 91]);
  const px = pixeles(l[0].partes[0].objeto, l[0].paleta);
  assert.deepEqual(rgba(px, 0), [255, 255, 255, 255]);
  assert.deepEqual(rgba(px, 2), [0, 0, 0, 0]);
  const rojo = rgba(px, 3);
  assert.ok(rojo[0] > 240 && rojo[1] < 12 && rojo[2] < 12 && rojo[3] === 128, String(rojo));
  for (let i = 4; i < 8; i++) assert.deepEqual(rgba(px, i), rojo);
  assert.equal(l[1].partes.length, 0);
});

test('un objeto partido en varios segmentos se junta', () => {
  const primero = seg(1, 0x15, [...u16(0), 0, 0x80, ...u24(RLE.length + 4), ...u16(4), ...u16(2), ...RLE.slice(0, 5)]);
  const resto = seg(1, 0x15, [...u16(0), 0, 0x40, ...RLE.slice(5)]);
  const l = leerSup(sup(pcs(1, 0x80, [{ id: 0, x: 0, y: 0 }]), paleta(1), primero, resto, fin(1)));
  assert.equal(rgba(pixeles(l[0].partes[0].objeto, l[0].paleta), 7)[3], 128);
});

test('un fundido cambia la paleta sin tocar la composición anterior', () => {
  const l = leerSup(sup(pcs(1, 0x80, [{ id: 0, x: 0, y: 0 }]), paleta(1, 50), objeto(1, 0, 4, 2, RLE), fin(1), pcs(1.04, 0, [{ id: 0, x: 0, y: 0 }]), paleta(1.04, 200), fin(1.04)));
  assert.deepEqual(l.map((c) => rgba(pixeles(c.partes[0].objeto, c.paleta), 0)[3]), [50, 200]);
});

test('datos cortados o vacíos no revientan', () => {
  assert.deepEqual(leerSup(new ArrayBuffer(0)), []);
  const entero = new Uint8Array(sup(pcs(5, 0x80, [{ id: 7, x: 1, y: 1 }]), paleta(5), objeto(5, 7, 4, 2, RLE), fin(5)));
  for (let n = 0; n < entero.length; n++) assert.equal(leerSup(entero.slice(0, n).buffer).length, 0);
});

test('vigente da la última composición que ya empezó', () => {
  const l = [{ t: 1 }, { t: 3 }, { t: 9 }];
  assert.equal(vigente(l, 0.5), null);
  assert.equal(vigente(l, 3), l[1]);
  assert.equal(vigente(l, 100), l[2]);
});

test('web y servidor usan la misma ventana', () => {
  const servidor = readFileSync(new URL('../../server/src/media/pgs-original.ts', import.meta.url), 'utf8');
  assert.equal(Number(/VENTANA_S = (\d+)/.exec(servidor)[1]), VENTANA_S);
});
