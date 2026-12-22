import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLAVE_PORTADA, guardarPortada, leerPortada } from '../src/portada-guardada.ts';

const almacen = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const datos = { hero: [{ id: 1 }], rows: [] };

test('lo guardado vuelve igual, y caduca a los siete días', () => {
  const a = almacen();
  guardarPortada(a, datos, [{ id: 1 }], 1000);
  assert.deepEqual(leerPortada(a, 2000).datos, datos);
  assert.equal(leerPortada(a, 1000 + 8 * 86_400_000), null);
});

test('sin bibliotecas no se guarda, y lo estropeado no rompe el arranque', () => {
  const a = almacen();
  guardarPortada(a, datos, []);
  assert.equal(leerPortada(a), null);
  for (const malo of ['{', '5', '{"datos":{}}', '{"datos":{"hero":[],"rows":[]},"bibliotecas":[]}']) {
    a.setItem(CLAVE_PORTADA, malo);
    assert.equal(leerPortada(a), null);
  }
});

test('si no cabe, no se cae', () => {
  guardarPortada({ setItem() { throw new Error('QuotaExceeded'); } }, datos, [{ id: 1 }]);
});
