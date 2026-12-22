import test from 'node:test';
import assert from 'node:assert/strict';
import { trozoAlVolver, trozoDeArriba } from '../src/rejilla.ts';

test('sin sitio guardado, la primera página', () => {
  assert.deepEqual(trozoAlVolver(null, 120), { base: 0, cuantos: 120 });
});

test('la tarjeta en la que se estaba entra siempre, con margen por los dos lados', () => {
  for (const columnas of [6, 7, 8]) {
    for (let indice = 0; indice < 1430; indice += 13) {
      const { base, cuantos } = trozoAlVolver({ indice, base: 0, columnas }, 120);
      assert.ok(indice >= base && indice < base + cuantos, 'título ' + indice);
      assert.ok(base === 0 || indice - base >= 120, 'margen por arriba');
      assert.ok(base + cuantos - indice >= 120, 'margen por abajo');
      assert.ok(cuantos <= 500, 'el servidor no da más de 500');
      assert.equal(indice % columnas, (indice - base) % columnas, 'misma columna');
    }
  }
});

test('tras saltar a una letra se respeta de dónde partía la lista', () => {
  const { base } = trozoAlVolver({ indice: 905, base: 700, columnas: 7 }, 120);
  assert.equal((base - 700) % 7, 0);
  assert.ok(base >= 700);
});

test('hacia arriba se añaden filas enteras y se llega justo al principio', () => {
  assert.equal(trozoDeArriba(840, 7, 120), 119);
  assert.equal(trozoDeArriba(840, 8, 120), 120);
  assert.equal(trozoDeArriba(50, 7, 120), 50);
  assert.equal(trozoDeArriba(0, 7, 120), 0);
});
