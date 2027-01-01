/*
 * Los subtitulos sacados del video se guardan en disco. Si luego se sustituye la pelicula por otra version, los guardados no valen:
 * el 01/01/2027 habia 60 de 1.117 mas viejos que su video, y salian los de la version anterior.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..');
const datos = mkdtempSync(join(tmpdir(), 'mediawatch-test-'));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
let proceso, base, admin, db, fileId, video;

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
const fabricar = (texto) => {
  const srt = join(datos, 's.srt');
  writeFileSync(srt, `1\n00:00:01,000 --> 00:00:03,000\n${texto}\n`);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:d=5', '-i', srt, '-i', srt, '-map', '0', '-map', '1', '-map', '2', '-c:v', 'libx264', '-c:s', 'srt', '-y', video]);
};
const subtitulo = async (i) => (await pedir('GET', `/api/play/${fileId}/subtitle/embedded-${i}.vtt`, { galleta: admin })).text();
const guardados = () => readdirSync(join(datos, 'subtitles')).filter((f) => f.endsWith('.vtt'));

before(async () => {
  video = join(datos, 'peli.mkv');
  fabricar('La primera');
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
  db = new DatabaseSync(join(datos, 'tvwatch.db'));
  db.exec('PRAGMA busy_timeout = 10000');
  const lib = db.prepare("INSERT INTO libraries (name, path, kind) VALUES ('Pelis', '/tmp/pelis', 'movies') RETURNING id").get();
  const item = db.prepare("INSERT INTO items (library_id, kind, folder, title, search_title, added_at, scanned_at) VALUES (?, 'movie', 'peli', 'Peli', 'peli', '2026-01-01', '2026-01-01') RETURNING id").get(lib.id);
  fileId = db.prepare('INSERT INTO media_files (item_id, duration, size, path) VALUES (?, 5, 1000, ?) RETURNING id').get(item.id, video).id;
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

test('al sustituir la pelicula salen los subtitulos de la nueva, en todas sus pistas', async () => {
  assert.match(await subtitulo(1), /La primera/);
  assert.equal(guardados().length, 2);
  await esperar(50);
  fabricar('La segunda');
  assert.match(await subtitulo(1), /La segunda/);
  assert.match(await subtitulo(2), /La segunda/);
});

test('mientras el video no cambie, se sirven los guardados', async () => {
  const f = join(datos, 'subtitles', `${fileId}-1.vtt`);
  writeFileSync(f, readFileSync(f, 'utf8').replace('La segunda', 'Guardada'));
  assert.match(await subtitulo(1), /Guardada/);
  // Una fecha en el futuro (reloj mal puesto) no puede obligar a leer la pelicula cada vez.
  const futuro = Date.now() / 1000 + 86400 * 400;
  utimesSync(video, futuro, futuro);
  assert.match(await subtitulo(1), /Guardada/);
});

test('si la nueva version no se puede leer, no se ensenan los de la anterior', async () => {
  await esperar(50);
  writeFileSync(video, 'esto no es un video');
  assert.doesNotMatch(await subtitulo(1), /Guardada/);
});
