import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cuandoFue } from '../src/fechas.ts';

const ahora = new Date(2026, 11, 30, 23, 0);
test('hoy, ayer (aunque haga pocas horas) y otro día', () => {
  assert.equal(cuandoFue(new Date(2026, 11, 30, 2, 5).toISOString(), ahora), 'hoy 02:05');
  assert.equal(cuandoFue(new Date(2026, 11, 29, 23, 59).toISOString(), ahora), 'ayer 23:59');
  assert.equal(cuandoFue(new Date(2026, 11, 8, 9, 0).toISOString(), ahora), '08/12 09:00');
});
