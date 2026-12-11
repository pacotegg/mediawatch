// El paso de personas casaba el reparto del NFO con TMDb solo por nombre exacto (tras normalize):
// 2.408 personas se quedaban sin id ni foto. Medido el 10/12/2026: con nombre flexible y, si no, por personaje,
// 71 de 80 protagonistas sin id tenían foto en TMDb.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { casarCredito } from '../src/scanner/personas.ts';

const creditos = [
  { id: 1, name: 'Nancy Kyes', character: 'Annie Brackett', profile_path: '/a.jpg' },
  { id: 2, name: 'Kerri Kenney', character: 'Ms. Wallace', profile_path: '/b.jpg' },
  { id: 3, name: 'Jean-Luc Picard', character: 'Capitán', profile_path: null },
  { id: 4, name: 'Otro', character: 'Policía', profile_path: null },
  { id: 5, name: 'Otro Más', character: 'Policía', profile_path: null },
  { id: 6, name: 'Gareth M.', roles: [{ character: 'Roy' }], profile_path: '/c.jpg' },
];

test('por nombre exacto, como antes', () => {
  assert.equal(casarCredito({ name: 'Nancy Kyes' }, creditos)?.id, 1);
});
test('nombre con guiones o espacios distintos', () => {
  assert.equal(casarCredito({ name: 'JeanLuc Picard' }, creditos)?.id, 3);
});
test('nombre distinto en el NFO, mismo personaje', () => {
  assert.equal(casarCredito({ name: 'Kerri Kenney-Silver', character: 'Ms. Wallace' }, creditos)?.id, 2);
});
test('personaje en roles[] (series)', () => {
  assert.equal(casarCredito({ name: 'Gareth Morinan', character: 'Roy' }, creditos)?.id, 6);
});
test('personaje repetido: no se adivina', () => {
  assert.equal(casarCredito({ name: 'Fulano', character: 'Policía' }, creditos), null);
});
test('sin nombre ni personaje que case: null', () => {
  assert.equal(casarCredito({ name: 'Nadie', character: 'Nadie' }, creditos), null);
});
