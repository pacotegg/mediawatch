import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUTOMATICA, ORIGINAL, calidadesGuardadas, pistaDeEntrada } from '../src/lib/calidad.ts';

test('sin nada elegido: original en casa y automática fuera', () => {
  assert.deepEqual(calidadesGuardadas({ maxHeight: 0, adaptativo: 'auto' }), { calidadCasa: ORIGINAL, calidadFuera: AUTOMATICA });
});
test('los ajustes de antes se respetan', () => {
  assert.deepEqual(calidadesGuardadas({ maxHeight: 720, adaptativo: 'auto' }), { calidadCasa: 720, calidadFuera: 720 });
  assert.deepEqual(calidadesGuardadas({ maxHeight: 0, adaptativo: 'siempre' }), { calidadCasa: AUTOMATICA, calidadFuera: AUTOMATICA });
  assert.deepEqual(calidadesGuardadas({ maxHeight: 0, adaptativo: 'nunca' }), { calidadCasa: ORIGINAL, calidadFuera: ORIGINAL });
});
test('lo elegido ahora manda sobre lo de antes, también «Automática», que es un cero', () => {
  assert.deepEqual(calidadesGuardadas({ maxHeight: 720, calidadCasa: AUTOMATICA, calidadFuera: 480 }), { calidadCasa: AUTOMATICA, calidadFuera: 480 });
});

const en = { language: 'eng', default: true }, es = { language: 'spa', default: false }, es2 = { language: 'spa', default: true };
test('el idioma de entrada', () => {
  assert.equal(pistaDeEntrada([en, es], 'spa'), es);
  assert.equal(pistaDeEntrada([en, es], 'orig'), en);
  assert.equal(pistaDeEntrada([en], 'spa'), en);
  assert.equal(pistaDeEntrada([es, es2], 'spa'), es2, 'entre dos en español, la marcada');
  assert.equal(pistaDeEntrada([], 'spa'), undefined);
});
