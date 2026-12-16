/*
 * La pista PGS se sirve tal cual (imagen, sin OCR) por ventanas de tiempo, con los tiempos de la película.
 * Necesita ffmpeg. Servidor real con datos temporales.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { leerSup, vigente } from '../../web/src/lib/pgs.ts';

const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..');
const FFMPEG = process.env.MEDIAWATCH_FFMPEG || 'ffmpeg';
const salta = spawnSync(FFMPEG, ['-version'], { stdio: 'ignore' }).status === 0 ? false : 'sin ffmpeg';
let proceso, datos, base, galleta, fileId;

const u16 = (n) => [(n >> 8) & 255, n & 255];
const seg = (t, tipo, d) => {
  const h = Buffer.alloc(13);
  h.write('PG');
  h.writeUInt32BE(t * 90000, 2);
  h[10] = tipo;
  h.writeUInt16BE(d.length, 11);
  return Buffer.concat([h, Buffer.from(d)]);
};
const pcs = (t, estado, y) => seg(t, 0x16, [...u16(1920), ...u16(1080), 0x10, 0, 0, estado, 0, 0, y === null ? 0 : 1, ...(y === null ? [] : [0, 0, 0, 0, ...u16(100), ...u16(y)])]);
/** Un cuadro de 4x1 en (100, y) puesto de `a` a `b`. */
const subtitulo = (a, b, y) => [
  pcs(a, 0x80, y), seg(a, 0x17, [1, 0, ...u16(100), ...u16(y), ...u16(4), ...u16(1)]), seg(a, 0x14, [0, 0, 1, 235, 128, 128, 255]),
  seg(a, 0x15, [0, 0, 0, 0xc0, 0, 0, 10, ...u16(4), ...u16(1), 0, 0x84, 1, 0, 0, 0].slice(0, 16)), seg(a, 0x80, []),
  pcs(b, 0, null), seg(b, 0x17, [1, 0, ...u16(100), ...u16(y), ...u16(4), ...u16(1)]), seg(b, 0x80, []),
];
const pedir = (ruta, conSesion = true) => fetch(base + ruta, { headers: conSesion ? { Cookie: galleta } : {}, signal: AbortSignal.timeout(60_000) });

before(async () => {
  if (salta) return;
  datos = mkdtempSync(join(tmpdir(), 'mediawatch-test-'));
  const sup = join(datos, 'a.sup');
  const video = join(datos, 'prueba.mkv');
  writeFileSync(sup, Buffer.concat([...subtitulo(0, 1, 1), ...subtitulo(5, 8, 10), ...subtitulo(118, 123, 20), ...subtitulo(130, 133, 30), ...subtitulo(390, 392, 40)]));
  const r = spawnSync(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=duration=400:size=64x36:rate=5', '-i', sup,
    '-map', '0:v', '-map', '1:s', '-c:v', 'libx264', '-g', '10', '-c:s', 'copy', video], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);

  const puerto = await new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });
  base = `http://127.0.0.1:${puerto}`;
  proceso = spawn(process.execPath, ['src/index.ts'], {
    cwd: SERVER, stdio: 'ignore',
    env: { ...process.env, MEDIAWATCH_DATA_DIR: datos, MEDIAWATCH_HOST: '127.0.0.1', MEDIAWATCH_PORT: String(puerto) },
  });
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(base + '/api/salud')).ok) break; } catch { /* arrancando */ }
    await new Promise((x) => setTimeout(x, 500));
  }
  const db = new DatabaseSync(join(datos, 'tvwatch.db'));
  db.exec('PRAGMA busy_timeout = 10000');
  db.prepare("INSERT OR IGNORE INTO libraries (id,name,path,kind) VALUES (1,'t','x','movie')").run();
  const it = db.prepare("INSERT INTO items (library_id, kind, folder, title, search_title, scanned_at) VALUES (1,'movie','p','t','t','x') RETURNING id").get();
  fileId = db.prepare('INSERT INTO media_files (item_id, path, duration, probed) VALUES (?,?,400,1) RETURNING id').get(it.id, video.replace(/\\/g, '/')).id;
  db.close();
  await fetch(base + '/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ name: 'Admin', pin: '654321' }) });
  galleta = (await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: 1, pin: '654321' }) })).headers.get('set-cookie').split(';')[0];
});
after(async () => {
  if (salta) return;
  proceso.kill();
  await new Promise((r) => setTimeout(r, 800));
  rmSync(datos, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
});

const ventana = async (v) => {
  const r = await pedir(`/api/play/${fileId}/subtitle/embedded-1.sup?v=${v}`);
  assert.equal(r.status, 200);
  return leerSup(await r.arrayBuffer());
};
const y = (c) => (c && c.partes[0] ? c.partes[0].y : null);

test('cada ventana trae sus subtítulos con el segundo de la película', { skip: salta }, async () => {
  const cero = await ventana(0);
  assert.equal(y(vigente(cero, 6)), 10);
  assert.equal(y(vigente(cero, 9)), null);
  const una = await ventana(1);
  assert.ok(Math.abs(una.find((c) => y(c) === 30).t - 130) < 0.01);
  assert.equal(y(vigente(una, 131)), 30);
  assert.ok(una.every((c) => c.t < 241), 'no se pasa de su tramo');
});

test('al saltar justo a un corte se ve el subtítulo que ya estaba puesto', { skip: salta }, async () => {
  assert.equal(y(vigente(await ventana(1), 121)), 20);
});

test('una ventana sin subtítulos sale vacía, no con error', { skip: salta }, async () => {
  assert.equal((await ventana(2)).filter((c) => c.partes.length).length, 0);
});

test('sin sesión, pista que no es PGS o ventana absurda: se rechaza', { skip: salta }, async () => {
  assert.equal((await pedir(`/api/play/${fileId}/subtitle/embedded-1.sup?v=0`, false)).status, 401);
  assert.equal((await pedir(`/api/play/${fileId}/subtitle/embedded-0.sup?v=0`)).status, 404);
  assert.equal((await pedir(`/api/play/${fileId}/subtitle/embedded-9.sup?v=0`)).status, 404);
  for (const v of ['-1', 'x', '1.5', '99999999']) assert.equal((await pedir(`/api/play/${fileId}/subtitle/embedded-1.sup?v=${v}`)).status, 400, v);
});
