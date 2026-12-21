/* Cliente de escritorio: con que tarjeta se lanza mpv. La primera lista es la salida real de mpv en el HTPC (21/12/2026). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerAdaptadores, mejorAdaptador } from '../../desktop/src/gpu.ts';

const HTPC = `Available DXGI adapters:\r
Adapter 0: vendor: 32902, description: Intel(R) UHD Graphics\r
Adapter 1: vendor: 32902, description: Intel(R) Arc(TM) A730M Graphics\r
Adapter 2: vendor: 5140, description: Microsoft Basic Render Driver\r
`;
const lista = (...l) => l.map(([fabricante, nombre]) => ({ fabricante, nombre }));
const UHD = [0x8086, 'Intel(R) UHD Graphics 630'];

test('se lee la lista que da mpv', () => {
  assert.deepEqual(leerAdaptadores(HTPC).map((a) => a.nombre), ['Intel(R) UHD Graphics', 'Intel(R) Arc(TM) A730M Graphics', 'Microsoft Basic Render Driver']);
  assert.deepEqual(leerAdaptadores(''), []);
});

test('gana la dedicada, este en el orden que este', () => {
  assert.equal(mejorAdaptador(leerAdaptadores(HTPC)), 'Intel(R) Arc(TM) A730M Graphics');
  assert.equal(mejorAdaptador(lista(UHD, [0x10de, 'NVIDIA GeForce GTX 1650'])), 'NVIDIA GeForce GTX 1650', 'el portatil que fallaba');
  assert.equal(mejorAdaptador(lista([0x1002, 'AMD Radeon(TM) Graphics'], [0x1002, 'AMD Radeon RX 7600M XT'])), 'AMD Radeon RX 7600M XT');
  assert.equal(mejorAdaptador(lista([0x8086, 'Intel(R) Arc(TM) Graphics'], [0x10de, 'NVIDIA GeForce RTX 4060'])), 'NVIDIA GeForce RTX 4060');
});

test('con solo la integrada se usa esa; sin ninguna de verdad, decide mpv', () => {
  assert.equal(mejorAdaptador(lista(UHD)), UHD[1]);
  assert.equal(mejorAdaptador(lista([5140, 'Microsoft Basic Render Driver'])), null);
  assert.equal(mejorAdaptador([]), null);
});

test('la elegida a mano manda solo si esta en el equipo', () => {
  const hay = lista(UHD, [0x10de, 'NVIDIA GeForce GTX 1650']);
  assert.equal(mejorAdaptador(hay, 'intel(r) uhd'), UHD[1]);
  assert.equal(mejorAdaptador(hay, 'Intel(R) Arc(TM) A730M Graphics'), 'NVIDIA GeForce GTX 1650');
});
