/*
 * Los extras se ven con el reproductor de las películas (16/12/2026): su número de fichero es el del extra en negativo.
 * Pistas, subtítulos, permisos y punto donde se dejó. Lo más delicado: ver un extra NO puede mover el progreso de su película.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..');
const datos = mkdtempSync(join(tmpdir(), 'mediawatch-test-'));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
let proceso, base, admin, nino, itemId, extraId, db;

const puertoLibre = () => new Promise((res, rej) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
  s.on('error', rej);
});
const pedir = (metodo, ruta, { cuerpo, galleta, cabeceras = {} } = {}) => fetch(base + ruta, {
  method: metodo,
  headers: { ...(cuerpo ? { 'Content-Type': 'application/json' } : {}), ...(galleta ? { Cookie: galleta } : {}), ...cabeceras },
  body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  signal: AbortSignal.timeout(20000),
});
const galletaDe = (res) => (res.headers.get('set-cookie') ?? '').split(';')[0];
const elExtra = async (galleta = admin) => (await (await pedir('GET', `/api/items/${itemId}/extras`, { galleta })).json()).extras[0];
const guardar = (cuerpo, galleta = admin) => pedir('POST', `/api/extras/${extraId}/progress`, { galleta, cuerpo });

before(async () => {
  const srt = join(datos, 's.srt');
  writeFileSync(srt, '1\n00:00:01,000 --> 00:00:03,000\nHola extra\n');
  const video = join(datos, 'extra.mkv');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:d=20', '-f', 'lavfi', '-i', 'sine=d=20', '-f', 'lavfi', '-i', 'sine=f=800:d=20', '-i', srt,
    '-map', '0', '-map', '1', '-map', '2', '-map', '3', '-c:v', 'libx264', '-c:a', 'aac', '-c:s', 'srt',
    '-metadata:s:a:0', 'language=eng', '-metadata:s:a:1', 'language=spa', '-metadata:s:s:0', 'language=spa', '-y', video]);

  const puerto = await puertoLibre();
  base = `http://127.0.0.1:${puerto}`;
  proceso = spawn(process.execPath, ['src/index.ts'], {
    cwd: SERVER, stdio: 'ignore',
    env: { ...process.env, MEDIAWATCH_DATA_DIR: datos, MEDIAWATCH_HOST: '127.0.0.1', MEDIAWATCH_PORT: String(puerto) },
  });
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(base + '/api/salud')).ok) break; } catch { /* arrancando */ }
    await esperar(500);
  }
  await pedir('POST', '/api/users', { cuerpo: { name: 'Admin', pin: '654321' }, cabeceras: { Host: new URL(base).host, Origin: base } });
  admin = galletaDe(await pedir('POST', '/api/auth/login', { cuerpo: { userId: 1, pin: '654321' } }));
  const r = await pedir('POST', '/api/users', { galleta: admin, cuerpo: { name: 'Nino', pin: '111111' } });
  const idNino = (await r.json()).id ?? 2;

  db = new DatabaseSync(join(datos, 'tvwatch.db'));
  db.exec('PRAGMA busy_timeout = 10000');
  db.prepare("UPDATE users SET kid_ratings = '[\"TP\"]' WHERE id = ?").run(idNino);
  nino = galletaDe(await pedir('POST', '/api/auth/login', { cuerpo: { userId: idNino, pin: '111111' } }));
  const lib = db.prepare("INSERT INTO libraries (name, path, kind) VALUES ('Pelis', '/tmp/pelis', 'movies') RETURNING id").get();
  itemId = db.prepare("INSERT INTO items (library_id, kind, folder, title, search_title, mpaa, added_at, scanned_at) VALUES (?, 'movie', 'peli', 'Peli', 'peli', '18', '2026-01-01', '2026-01-01') RETURNING id").get(lib.id).id;
  db.prepare("INSERT INTO media_files (item_id, duration, size, path) VALUES (?, 6840, 1000000, 'test.mkv')").run(itemId);
  extraId = db.prepare("INSERT INTO extras (item_id, path, titulo, tipo, scanned_at) VALUES (?, ?, 'Cómo se rodó', 'Extra', '2026-01-01') RETURNING id").get(itemId, video).id;
});

after(async () => {
  db?.close();
  if (proceso && proceso.exitCode === null) {
    proceso.kill();
    await new Promise((r) => proceso.once('exit', r));
  }
  await esperar(200);
  rmSync(datos, { recursive: true, force: true });
});

test('la información del extra trae su título, sus pistas y nada que saltar', async () => {
  const r = await pedir('GET', `/api/play/-${extraId}/info`, { galleta: admin });
  assert.equal(r.status, 200);
  const info = await r.json();
  assert.equal(info.title, 'Cómo se rodó');
  assert.deepEqual(info.audio.map((a) => a.language), ['eng', 'spa']);
  assert.equal(info.subtitles.length, 1);
  assert.deepEqual(info.skip, []);
  assert.ok(Math.abs(info.duration - 20) < 1);
  // La duración medida se queda guardada; las tablas de películas, intactas.
  assert.ok(Math.abs((await elExtra()).duration - 20) < 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM audio_tracks').get().n, 0);
});

test('se sirve entero, cortado con otra pista, por HLS y con sus subtítulos', async () => {
  const entero = await pedir('GET', `/api/play/-${extraId}/stream?raw=1`, { galleta: admin });
  assert.equal(entero.status, 200);
  assert.ok((await entero.arrayBuffer()).byteLength > 1000);
  const pista = await pedir('GET', `/api/play/-${extraId}/stream?raw=1&audio=2&t=5`, { galleta: admin });
  assert.equal(pista.headers.get('x-tvwatch-mode'), 'copia-pista');
  assert.ok((await pista.arrayBuffer()).byteLength > 1000);
  const hls = await pedir('GET', `/api/play/-${extraId}/hls/master.m3u8`, { galleta: admin });
  assert.equal(hls.status, 200);
  assert.match(await hls.text(), /#EXTM3U/);
  const sub = await pedir('GET', `/api/play/-${extraId}/subtitle/embedded-3.vtt`, { galleta: admin });
  assert.match(await sub.text(), /Hola extra/);
});

test('el punto y las pistas se guardan por perfil, sin tocar la película', async () => {
  await pedir('POST', '/api/progress', { galleta: admin, cuerpo: { itemId, position: 3000, duration: 6840 } });
  const antes = db.prepare('SELECT * FROM progress').all();

  assert.equal((await guardar({ position: 8, duration: 20, audio: 2, subtitle: 'embedded-3' })).status, 200);
  const e = await elExtra();
  assert.equal(e.position, 8);
  assert.equal(e.watched, 0);
  const info = await (await pedir('GET', `/api/play/-${extraId}/info`, { galleta: admin })).json();
  assert.equal(info.savedAudio, '2');
  assert.equal(info.savedSubtitle, 'embedded-3');

  await guardar({ position: 20, duration: 20, watched: true });
  assert.equal((await elExtra()).watched, 1);
  assert.deepEqual(db.prepare('SELECT * FROM progress').all(), antes);
});

test('no sale en el historial de la película pero sí cuenta para el límite diario', async () => {
  const filas = db.prepare('SELECT extra_id FROM playbacks WHERE item_id = ? ORDER BY id').all(itemId).map((f) => f.extra_id);
  assert.ok(filas.includes(extraId) && filas.includes(null));
  db.prepare('UPDATE playbacks SET seconds = 10').run();
  const h = await (await pedir('GET', '/api/historial/1', { galleta: admin })).json();
  assert.equal(h.items.length, 1);
});

test('un perfil infantil no llega a los extras de una película para adultos', async () => {
  for (const ruta of ['info', 'stream?raw=1', 'hls/master.m3u8', 'subtitle/embedded-3.vtt']) {
    assert.equal((await pedir('GET', `/api/play/-${extraId}/${ruta}`, { galleta: nino })).status, 403, ruta);
  }
  assert.equal((await guardar({ position: 8 }, nino)).status, 404);
});

test('datos imposibles: 400, 404 y el desfase de subtítulos no se guarda', async () => {
  assert.equal((await guardar({ position: -1 })).status, 400);
  assert.equal((await guardar({})).status, 400);
  assert.equal((await pedir('POST', '/api/extras/99999/progress', { galleta: admin, cuerpo: { position: 5 } })).status, 404);
  assert.equal((await pedir('GET', '/api/play/-99999/info', { galleta: admin })).status, 404);
  assert.equal((await pedir('POST', `/api/play/-${extraId}/offsets/embedded-3`, { galleta: admin, cuerpo: { offsetMs: 500 } })).status, 400);
});
