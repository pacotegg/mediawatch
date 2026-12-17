/*
 * Fuera de casa (lo que entra por el proxy), tocar los discos desde el Scraper exige otra vez el PIN; en casa no, y leer tampoco.
 * Servidor real con datos temporales.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..');
let proceso, datos, base, galleta;
const puertoLibre = () => new Promise((res, rej) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
  s.on('error', rej);
});
const pedir = async (metodo, ruta, cuerpo, { fuera = false, ip = '203.0.113.7', sinSesion = false } = {}) => {
  const r = await fetch(base + ruta, {
    method: metodo,
    headers: {
      ...(cuerpo === undefined ? {} : { 'content-type': 'application/json' }), ...(sinSesion ? {} : { cookie: galleta }),
      ...(fuera ? { 'x-forwarded-for': ip, 'x-forwarded-proto': 'https' } : {}),
    },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo), signal: AbortSignal.timeout(8000),
  });
  return { estado: r.status, cuerpo: await r.json().catch(() => ({})) };
};

before(async () => {
  datos = mkdtempSync(join(tmpdir(), 'mediawatch-pinfuera-'));
  mkdirSync(join(datos, 'pelis'));
  mkdirSync(join(datos, 'entrada', 'Recien Copiada (2024)'), { recursive: true });
  const fd = openSync(join(datos, 'entrada', 'Recien Copiada (2024)', 'Recien Copiada (2024).mkv'), 'w');
  ftruncateSync(fd, 6 * 1024 * 1024);
  closeSync(fd);
  for (const r of ['Recien Copiada (2024)/Recien Copiada (2024).mkv', 'Recien Copiada (2024)']) utimesSync(join(datos, 'entrada', r), 1e9, 1e9);
  const puerto = await puertoLibre();
  base = `http://127.0.0.1:${puerto}`;
  writeFileSync(join(datos, 'config.json'), JSON.stringify({ host: '127.0.0.1', port: puerto, libraries: [{ name: 'Pelis', path: join(datos, 'pelis'), kind: 'movie' }], fuentesScraper: [{ name: 'Entrada', path: join(datos, 'entrada'), kind: 'movie' }] }));
  proceso = spawn(process.execPath, ['src/index.ts'], { cwd: SERVER, env: { ...process.env, MEDIAWATCH_DATA_DIR: datos, MEDIAWATCH_PORT: String(puerto), MEDIAWATCH_HOST: '127.0.0.1' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { await fetch(base + '/api/users'); break; } catch { await new Promise((r) => setTimeout(r, 300)); } }
  const r = await fetch(base + '/api/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Admin', pin: '482193' }) });
  galleta = `cineteca_session=${(await r.json()).token}`;
});
after(async () => {
  const fin = new Promise((r) => proceso.once('exit', r));
  proceso.kill();
  await fin;
  rmSync(datos, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const ESCRIBEN = [
  ['POST', '/api/scraper/lote/aplicar'], ['POST', '/api/scraper/organizar/1'], ['POST', '/api/scraper/nfo/1'], ['POST', '/api/scraper/arte-carpeta/1'],
  ['POST', '/api/scraper/enviar'], ['PUT', '/api/scraper/fuentes'], ['POST', '/api/gestor/aplicar'], ['POST', '/api/gestor/sustituir/1'],
];

test('todo lo que toca los discos pide el PIN desde fuera, y en casa no', async () => {
  for (const [m, r] of ESCRIBEN) {
    const fuera = await pedir(m, r, {}, { fuera: true });
    assert.deepEqual([fuera.estado, fuera.cuerpo.pin], [403, true], `${m} ${r}`);
    assert.notEqual((await pedir(m, r, {})).cuerpo.pin, true, `en casa ${m} ${r}`);
    assert.equal((await pedir(m, r, { pin: '482193' }, { fuera: true })).cuerpo.pin, undefined, `con su PIN ${m} ${r}`);
  }
});

test('leer desde fuera no pide PIN, y sin sesión no se entra', async () => {
  assert.equal((await pedir('GET', '/api/gestor', undefined, { fuera: true })).estado, 200);
  assert.equal((await pedir('POST', '/api/gestor/aplicar', { pin: '482193' }, { fuera: true, sinSesion: true })).estado, 401);
});

test('cinco PIN fallados frenan también al bueno; no mandarlo no cuenta como fallo', async () => {
  const o = { fuera: true, ip: '203.0.113.99' };
  for (let i = 0; i < 8; i++) assert.equal((await pedir('POST', '/api/gestor/aplicar', {}, o)).estado, 403);
  for (let i = 0; i < 5; i++) assert.equal((await pedir('POST', '/api/gestor/aplicar', { pin: '000000' }, o)).cuerpo.error, 'PIN incorrecto');
  assert.equal((await pedir('POST', '/api/gestor/aplicar', { pin: '482193' }, o)).estado, 429);
});

test('los trabajos se ven en un solo sitio y la versión de la app es la suya', async () => {
  const t = await pedir('GET', '/api/scraper/trabajos');
  assert.deepEqual(t.cuerpo.trabajos.map((x) => x.clave), ['busqueda', 'aplicacion', 'renombrado', 'envio', 'puesta', 'sustitucion']);
  assert.ok(t.cuerpo.trabajos.every((x) => x.corriendo === false));
  const v = await pedir('GET', '/api/app/version?app=mwscraper');
  assert.equal(v.estado, 200);
  assert.ok('version' in v.cuerpo && Array.isArray(v.cuerpo.novedades));
});

test('lo que espera en la entrada: solo con sesión, y no mientras se está copiando aunque el fichero traiga fecha antigua', async () => {
  assert.equal((await pedir('GET', '/api/scraper/entrada', undefined, { sinSesion: true })).estado, 401);
  const r = await pedir('GET', '/api/scraper/entrada', undefined, { fuera: true });
  assert.deepEqual([r.estado, r.cuerpo.esperando], [200, []]);
});
