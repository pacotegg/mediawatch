/*
 * Un iPad entra siempre por el dominio: en casa, Caddy lo ve llegar con la dirección pública de la propia línea, que es la del dominio.
 * Direcciones de los rangos de documentación (RFC 5737 y 3849).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MEDIAWATCH_DATA_DIR = mkdtempSync(join(tmpdir(), 'mw-casa-'));
const { enCasa } = await import('../src/media/en-casa.ts');
const dns = async (n) => (n === 'tv.example.org' ? ['203.0.113.7', '2001:db8:1:2:3:4:5:6'] : []);
const de = (ip, hostname = 'tv.example.org', headers = { 'x-forwarded-for': ip }) => enCasa({ ip, hostname, headers }, dns);

test('red local, sin pasar por Caddy: en casa', async () => assert.equal(await de('192.168.1.20', '192.168.1.5', {}), true));
test('por el dominio, desde la misma línea: en casa', async () => {
  assert.equal(await de('203.0.113.7'), true);
  assert.equal(await de('203.0.113.7', 'tv.example.org:443'), true);
  assert.equal(await de('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), true);
});
test('desde otra línea, o con un nombre que no lleva a ninguna parte: fuera', async () => {
  assert.equal(await de('198.51.100.9'), false);
  assert.equal(await de('2001:db8:9:9:3:4:5:6'), false);
  assert.equal(await de('203.0.113.7', 'otro.example.org'), false);
  assert.equal(await de('203.0.113.7', '203.0.113.7'), false);
});
