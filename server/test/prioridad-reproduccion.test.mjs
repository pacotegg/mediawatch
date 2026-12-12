/*
 * El ffmpeg de una reproducción sube a High: en Windows un hijo de un proceso High nace en Normal, y el encode pone sus
 * ffmpeg en AboveNormal, así que sin esto lo que se está viendo iba por detrás del encode (12/12/2026).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { getPriority, constants } from 'node:os';

const { prioridadDeReproduccion } = await import('../src/media/prioridad.ts');

test('el proceso de reproducción queda en prioridad alta', { skip: process.platform !== 'win32' && 'subir prioridad en Linux pide root' }, async () => {
  const p = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 5000)']);
  try {
    prioridadDeReproduccion(p);
    assert.equal(getPriority(p.pid), constants.priority.PRIORITY_HIGH);
  } finally { p.kill(); }
});

test('un proceso ya muerto no rompe nada', () => {
  prioridadDeReproduccion({ pid: undefined });
  prioridadDeReproduccion({ pid: 999999 });
});
