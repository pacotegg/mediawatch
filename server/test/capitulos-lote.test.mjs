/*
 * Búsqueda de capítulos de internet desde Ajustes (14/12/2026): POST /api/mantenimiento/capitulos lanza
 * `cli/capitulos.ts enriquecer --todos` en un proceso aparte y GET dice cómo va. Servidor real en modo portable con
 * datos temporales (biblioteca vacía: la herramienta arranca, no encuentra nada que buscar y termina). Sin sesión,
 * 401 (lo vigila autenticacion.test.mjs); sin ser administrador, nada.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..');
let proceso, datos, base, token;

const puertoLibre = () => new Promise((resolve, reject) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  s.on('error', reject);
});

async function pedir(metodo, ruta, cuerpo, cabeceras = {}) {
  const res = await fetch(base + ruta, {
    method: metodo,
    headers: { ...(cuerpo ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Cookie: token } : {}), ...cabeceras },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  const texto = await res.text();
  let json = null;
  try { json = JSON.parse(texto); } catch { /* no es JSON */ }
  return { codigo: res.status, json, texto, cookie: res.headers.get('set-cookie') };
}

before(async () => {
  const puerto = await puertoLibre();
  base = `http://127.0.0.1:${puerto}`;
  datos = mkdtempSync(join(tmpdir(), 'mw-capitulos-lote-'));
  proceso = spawn(process.execPath, ['src/index.ts'], {
    cwd: SERVER,
    env: { ...process.env, MEDIAWATCH_DATA_DIR: datos, MEDIAWATCH_HOST: '127.0.0.1', MEDIAWATCH_PORT: String(puerto) },
    stdio: 'ignore',
  });
  for (let i = 0; i < 80; i++) {
    try { if ((await pedir('GET', '/api/salud')).codigo === 200) break; } catch { /* arrancando */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  const host = new URL(base).host;
  const alta = await pedir('POST', '/api/users', { name: 'Admin', pin: '654321' }, { Host: host, Origin: base });
  assert.equal(alta.codigo, 200, alta.texto);
  const yo = await pedir('POST', '/api/auth/login', { userId: 1, pin: '654321' });
  assert.equal(yo.codigo, 200, yo.texto);
  // La sesión va en la cookie que pone el login (no en el cuerpo).
  token = (yo.cookie || '').split(';')[0];
  assert.ok(token.includes('='), 'el login no pone la cookie de sesión');
});

after(async () => {
  if (proceso && proceso.exitCode === null) { proceso.kill(); await new Promise((r) => setTimeout(r, 500)); }
  if (datos) rmSync(datos, { recursive: true, force: true });
});

test('el administrador la lanza, termina sin error y queda en el registro', async () => {
  const antes = await pedir('GET', '/api/mantenimiento/capitulos');
  assert.equal(antes.codigo, 200, antes.texto);
  assert.equal(antes.json.enCurso, false);

  const lanzada = await pedir('POST', '/api/mantenimiento/capitulos', {});
  assert.equal(lanzada.codigo, 200, lanzada.texto);

  let estado;
  for (let i = 0; i < 120; i++) {
    estado = (await pedir('GET', '/api/mantenimiento/capitulos')).json;
    if (!estado.enCurso) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.equal(estado.enCurso, false, 'no terminó en 60 s');
  assert.equal(estado.codigo, 0, 'la herramienta salió con error:\n' + readFileSync(join(datos, 'capitulos-lote.log'), 'utf8'));
  assert.match(readFileSync(join(datos, 'capitulos-lote.log'), 'utf8'), /Finalizado: 0 películas/);
  assert.equal(estado.conCapitulos, 0);
});

test('actores: se lanza, termina sin error y se puede parar', async () => {
  assert.equal((await pedir('GET', '/api/mantenimiento/actores')).json.enCurso, false);
  assert.equal((await pedir('POST', '/api/mantenimiento/actores/parar', {})).json.parando, false);
  assert.equal((await pedir('POST', '/api/mantenimiento/actores', {})).codigo, 200);
  let estado;
  for (let i = 0; i < 120; i++) {
    estado = (await pedir('GET', '/api/mantenimiento/actores')).json;
    if (!estado.enCurso) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.equal(estado.codigo, 0, readFileSync(join(datos, 'personas-lote.log'), 'utf8'));
  assert.equal(estado.avance.fase, 'traducir');

  assert.equal((await pedir('POST', '/api/mantenimiento/actores', {})).codigo, 200);
  assert.equal((await pedir('POST', '/api/mantenimiento/actores/parar', {})).json.parando, true);
  for (let i = 0; i < 40 && (estado = (await pedir('GET', '/api/mantenimiento/actores')).json).enCurso; i++) await new Promise((r) => setTimeout(r, 250));
  assert.equal(estado.enCurso, false);
  assert.equal(estado.parada, true);
});
