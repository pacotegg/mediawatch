import test from 'node:test';
import assert from 'node:assert/strict';
import { dondeSeguir, pendientes } from '../src/lib/puntos.ts';

const p = (x) => ({ itemId: 1, episodeId: null, position: 600, duration: 6000, cuando: 1, enviado: false, ...x });

test('solo se manda lo que falta, y en el orden en que se vio', () => {
  const l = pendientes({ 1: p({ cuando: 30 }), 2: p({ enviado: true }), 3: p({ cuando: 10 }), 4: p({ itemId: null }) });
  assert.deepEqual(l.map(([id]) => id), ['3', '1']);
});

test('se sigue donde se dejó; acabada o recién empezada, desde el principio', () => {
  assert.equal(dondeSeguir(null), 0);
  assert.equal(dondeSeguir(p({})), 600);
  assert.equal(dondeSeguir(p({ position: 5 })), 0);
  assert.equal(dondeSeguir(p({ position: 5900 })), 0);
  assert.equal(dondeSeguir(p({ watched: true })), 0);
  assert.equal(dondeSeguir(p({ duration: 0 })), 600, 'sin duración conocida también se sigue');
});
