import test from 'node:test';
import assert from 'node:assert/strict';
import { fraseEn } from '../src/frase.ts';

const frases = [{ start: 10, end: 12, text: 'hola' }, { start: 20, end: 22, text: 'adios' }];

test('sin desfase, en su sitio', () => {
  assert.equal(fraseEn(frases, 11, 0), 'hola');
  assert.equal(fraseEn(frases, 15, 0), '');
});
test('desfase positivo = sale mas tarde', () => {
  assert.equal(fraseEn(frases, 11, 3000), '');
  assert.equal(fraseEn(frases, 14, 3000), 'hola');
});
test('desfase negativo = sale antes', () => {
  assert.equal(fraseEn(frases, 18, -3000), 'adios');
  assert.equal(fraseEn(frases, 21, -3000), '');
});
