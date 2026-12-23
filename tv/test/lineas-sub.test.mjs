import test from 'node:test';
import assert from 'node:assert/strict';
import { juntarLineas, limpiarTextoAvplay } from '../src/lineas-sub.ts';
const cabe = (n) => (t) => t.length <= n;
test('si la frase entera cabe, va en una linea', () => {
  assert.deepEqual(juntarLineas(['No podia usar', 'la pistola.'], cabe(40)), ['No podia usar la pistola.']);
});
test('si no cabe, se queda como venia', () => {
  assert.deepEqual(juntarLineas(['No podia usar', 'la pistola.'], cabe(20)), ['No podia usar', 'la pistola.']);
});
test('dialogos y canciones no se juntan', () => {
  for (const l of [['- Hola.', '- Adios.'], ['Hola.', '—Adios.'], ['♪ La la', 'la ♪']]) assert.deepEqual(juntarLineas(l, cabe(99)), l);
});
test('texto real de AVPlay en la QN93A: una linea por persona', () => {
  assert.equal(limpiarTextoAvplay("- Hmm. Won't work.\r<br>- Why?\r\u0000"), "- Hmm. Won't work.\n- Why?");
  assert.equal(limpiarTextoAvplay('{\\an8}<i>Hola</i>\\Nmundo'), 'Hola\nmundo');
  assert.equal(limpiarTextoAvplay('\r\u0000'), '');
});
