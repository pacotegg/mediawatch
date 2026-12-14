/*
 * El registro de los clientes no puede esperar al disco en el hilo principal (14/12/2026): la tele manda su registro a
 * menudo y la poda síncrona de la carpeta paró el servidor 6,5 s con C: saturado por una recodificación.
 * Con el código anterior falla: usaba appendFileSync, readdirSync, statSync…
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('registro-cliente.ts no usa llamadas síncronas de disco', () => {
  const fuente = readFileSync(new URL('../src/routes/registro-cliente.ts', import.meta.url), 'utf8');
  const sincronas = fuente.match(/\b\w+Sync\s*\(/g) ?? [];
  assert.deepEqual(sincronas, []);
});
