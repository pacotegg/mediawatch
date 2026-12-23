import test from 'node:test';
import assert from 'node:assert/strict';
import { colocarPgs } from '../src/colocar-pgs.ts';

/** Dónde queda la caja en pantalla después del transform. */
const donde = (caja, w, h, tam, subir) => {
  const [x, y, s] = colocarPgs(caja, w, h, tam, subir).match(/-?[\d.]+/g).map(Number);
  const e = Math.min(1920 / w, 1080 / h), ox = (1920 - w * e) / 2, oy = (1080 - h * e) / 2;
  return [ox + caja[0] * e, oy + caja[1] * e, ox + caja[2] * e, oy + caja[3] * e].map((v, i) => Math.round(v * s + (i % 2 ? y : x)));
};

test('sin tocar nada, el PGS se queda donde lo puso el disco', () => {
  assert.equal(colocarPgs([600, 700, 1300, 780], 1920, 796, 100, 0), '');
  assert.equal(colocarPgs(null, 1920, 1080, 150, 40), '');
});
test('crece desde abajo y centrado', () => {
  assert.deepEqual(donde([700, 900, 1220, 1000], 1920, 1080, 150, 0), [570, 850, 1350, 1000]);
});
test('sube los pixeles pedidos, tambien en un lienzo panoramico', () => {
  assert.deepEqual(donde([700, 700, 1220, 780], 1920, 796, 100, 100), [700, 742, 1220, 822]);
});
test('un rotulo de arriba crece hacia abajo y no se mueve con la altura', () => {
  assert.deepEqual(donde([700, 50, 1220, 150], 1920, 1080, 150, 200), [570, 50, 1350, 200]);
});
test('nunca se sale de la pantalla', () => {
  for (const caja of [[100, 900, 1820, 1050], [40, 900, 500, 1060], [1500, 950, 1900, 1070], [300, 30, 1600, 1050]])
    for (const tam of [80, 100, 125, 150]) for (const subir of [-60, 20, 360]) {
      const [a, b, c, d] = donde(caja, 1920, 1080, tam, subir);
      assert.ok(a >= 19 && b >= 19 && c <= 1901 && d <= Math.max(1061, caja[3] + 1), [caja, tam, subir, a, b, c, d].join());
    }
});
