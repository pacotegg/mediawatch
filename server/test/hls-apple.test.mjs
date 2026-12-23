/*
 * HLS para aparatos de Apple: el original troceado por sus fotogramas clave, cada trozo con su hora y una sola cabecera.
 * Servidor real con datos temporales y un vídeo de 20 s con los claves a distancias desiguales.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { clavesDeMkv } from '../src/media/indice-mkv.ts';
import { maestra, peldanyos, trozosDeClaves } from '../src/media/hls-apple.ts';

const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..');
const hayFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
let proceso, datos, base, galletaA, galletaB, fileId, tardioId;

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const puertoLibre = () => new Promise((res, rej) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
  s.on('error', rej);
});
const pedir = (metodo, ruta, galleta, cuerpo) => fetch(base + ruta, {
  method: metodo,
  headers: { ...(cuerpo ? { 'Content-Type': 'application/json' } : {}), Cookie: galleta },
  body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  signal: AbortSignal.timeout(60_000),
});
const login = async () => (await fetch(base + '/api/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: 1, pin: '654321' }),
})).headers.get('set-cookie').split(';')[0];
const carpetas = () => { try { return readdirSync(join(datos, 'transcode', 'hls-apple')); } catch { return []; } };

before(async () => {
  if (!hayFfmpeg) return;
  datos = mkdtempSync(join(tmpdir(), 'mediawatch-test-'));
  const video = join(datos, 'prueba.mkv');
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=duration=20:size=320x180:rate=10',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=20', '-c:v', 'libx264', '-g', '500', '-sc_threshold', '0', '-force_key_frames', '0,3,5,12,18',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', video]);
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', video, '-itsoffset', '3', '-i', video, '-map', '0:v', '-map', '1:a', '-c', 'copy', join(datos, 'tardio.mkv')]);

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
  const db = new DatabaseSync(join(datos, 'tvwatch.db'));
  db.exec('PRAGMA busy_timeout = 10000');
  db.prepare("INSERT OR IGNORE INTO libraries (id,name,path,kind) VALUES (1,'t','x','movie')").run();
  const it = db.prepare("INSERT INTO items (library_id, kind, folder, title, search_title, scanned_at) VALUES (1,'movie','p','t','t','x') RETURNING id").get();
  fileId = db.prepare('INSERT INTO media_files (item_id, path, duration, probed) VALUES (?,?,20,1) RETURNING id').get(it.id, video.replace(/\\/g, '/')).id;
  tardioId = db.prepare('INSERT INTO media_files (item_id, path, duration, probed) VALUES (?,?,20,1) RETURNING id').get(it.id, join(datos, 'tardio.mkv').replace(/\\/g, '/')).id;
  db.close();

  const host = new URL(base).host;
  await fetch(base + '/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Host: host, Origin: base }, body: JSON.stringify({ name: 'Admin', pin: '654321' }) });
  galletaA = await login(); // dos entradas = dos aparatos
  galletaB = await login();
});

after(async () => {
  if (proceso && proceso.exitCode === null) { proceso.kill(); await esperar(1500); }
  try { if (datos) rmSync(datos, { recursive: true, force: true }); } catch { /* temporal */ }
});

const Q = '?hdr10=1&ac3=1&eac3=1';
const texto = async (ruta, galleta = galletaA) => (await pedir('GET', ruta, galleta)).text();
const binario = async (ruta, galleta = galletaA) => {
  const r = await pedir('GET', ruta, galleta);
  assert.equal(r.status, 200, ruta);
  return Buffer.from(await r.arrayBuffer());
};
const urlsDe = (lista) => lista.split('\n').filter((l) => l.includes('.m4s'));
const duraciones = (lista) => [...lista.matchAll(/#EXTINF:([\d.]+)/g)].map((m) => Number(m[1]));
/** Primer y último segundo de cada pista de un trozo, leído con su cabecera. */
function tiempos(...partes) {
  const f = join(datos, 'x.mp4');
  writeFileSync(f, Buffer.concat(partes));
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'packet=stream_index,pts_time', '-of', 'csv=p=0', f], { encoding: 'utf8' });
  assert.equal(r.stderr, '');
  const t = [[], []];
  for (const l of r.stdout.trim().split(/\r?\n/)) { const [i, p] = l.split(','); t[i].push(Number(p)); }
  return t.map((x) => ({ n: x.length, desde: Math.min(...x), hasta: Math.max(...x) }));
}

test('las claves del índice del MKV son las que ve ffprobe', { skip: !hayFfmpeg }, async () => {
  const claves = await clavesDeMkv(join(datos, 'prueba.mkv'));
  assert.deepEqual(claves.map((c) => Math.round(c.t)), [0, 3, 5, 12, 18]);
  assert.ok(claves.every((c, i) => i === 0 || c.byte > claves[i - 1].byte));
  assert.equal(await clavesDeMkv(join(datos, 'tvwatch.db')), null, 'lo que no es MKV');
});

test('los trozos del original van de clave en clave y con su hora, también al saltar', { skip: !hayFfmpeg }, async () => {
  const lista = await texto(`/api/play/${fileId}/apple/original.m3u8${Q}`);
  const segs = urlsDe(lista);
  assert.deepEqual(duraciones(lista).map(Math.round), [5, 7, 6, 2]);
  const init = await binario(/URI="([^"]+)"/.exec(lista)[1]);
  let fotogramas = 0;
  const inicios = [0, 5, 12, 18];
  // El último primero: obliga a arrancar a mitad y luego a volver atrás.
  for (const n of [3, 0, 1, 2]) {
    const [v, a] = tiempos(init, await binario(segs[n]));
    assert.ok(Math.abs(v.desde - 0.2 - inicios[n]) < 0.06, `trozo ${n}: ${v.desde}`);
    assert.ok(Math.abs(a.desde - v.desde) < 0.3, `sonido del trozo ${n}: ${a.desde}`);
    fotogramas += v.n;
  }
  assert.equal(fotogramas, 200, 'ni un fotograma de más ni de menos');
});

test('las calidades recodificadas también caen en su hora y su cabecera vale para cualquier salto', { skip: !hayFfmpeg }, async () => {
  const lista = await texto(`/api/play/${fileId}/apple/480.m3u8${Q}`);
  const init = await binario(/URI="([^"]+)"/.exec(lista)[1]);
  const segs = urlsDe(lista);
  for (const n of [3, 1]) {
    const [v, a] = tiempos(init, await binario(segs[n]));
    assert.equal(v.n, 40);
    assert.ok(Math.abs(v.desde - 0.2 - n * 4) < 0.06, `${v.desde}`);
    assert.ok(Math.abs(a.desde - v.desde) < 0.2, `sonido repetido o perdido: ${a.desde}`);
  }
});

test('si el sonido empieza tarde se rellena, y los trozos no se descolocan', { skip: !hayFfmpeg }, async () => {
  const lista = await texto(`/api/play/${tardioId}/apple/original.m3u8${Q}`);
  const init = await binario(/URI="([^"]+)"/.exec(lista)[1]);
  const [v, a] = tiempos(init, await binario(urlsDe(lista)[0]));
  assert.equal(v.n, 50);
  assert.ok(a.desde < 0.3, `el sonido empieza en ${a.desde}`);
});

test('cada aparato tiene su conversión y cerrar solo corta la suya', { skip: !hayFfmpeg }, async () => {
  const seg = urlsDe(await texto(`/api/play/${fileId}/apple/original.m3u8${Q}`))[0];
  await binario(seg, galletaA);
  await binario(seg, galletaB);
  const antes = carpetas().length;
  assert.ok(antes >= 2);
  await pedir('POST', `/api/play/${fileId}/hls/cerrar`, galletaA);
  for (let i = 0; i < 20 && carpetas().length >= antes; i++) await esperar(200);
  assert.ok(carpetas().length >= 1 && carpetas().length < antes);
  await binario(seg, galletaB);
});

test('peticiones raras: sin sesión, calidad o trozo que no existen, pista no válida', { skip: !hayFfmpeg }, async () => {
  const estado = async (r, g = galletaA) => (await pedir('GET', `/api/play/${fileId}/apple/${r}`, g)).status;
  assert.equal(await estado('master.m3u8', ''), 401);
  assert.equal(await estado('original/0.m4s', ''), 401);
  assert.equal(await estado('9999.m3u8'), 404);
  assert.equal(await estado('original/99999.m4s'), 400);
  assert.equal(await estado('original/..%2f0.m4s'), 400);
  assert.equal(await estado('master.m3u8?audio=abc'), 400);
});

const info = (video, audio = []) => ({ duration: 100, audio, subs: [], chapters: [], container: 'matroska', video: { width: 3840, height: 1600, fps: 24, codec: 'hevc', profile: 'Main 10', nivel: 150, pixFmt: 'yuv420p10le', ...video } });
const todo = { hdr10: true, ac3: true, eac3: true };

test('un HDR en pantalla HDR solo ofrece HDR; en una normal, solo SDR y sin original', async () => {
  const hdr = info({ hdr: 'HDR10' });
  assert.deepEqual([...new Set((await peldanyos('no-existe', 1e9, hdr, todo)).map((p) => p.rango))], ['PQ']);
  const sdr = await peldanyos('no-existe', 1e9, hdr, { ...todo, hdr10: false });
  assert.deepEqual([...new Set(sdr.map((p) => p.rango))], ['SDR']);
  assert.ok(sdr.every((p) => !p.original));
});

test('la lista anuncia Dolby Vision 8.1 como suplemento y el HEVC como hvc1', { skip: !hayFfmpeg }, async () => {
  const ruta = join(datos, 'prueba.mkv');
  const i = { ...info({ hdr: 'HDR10', dolby: { perfil: 8, nivel: 6, compatible: 1 } }), duration: 20 };
  const m = maestra(1, i, await peldanyos(ruta, 1e8, i, todo), null, '');
  assert.match(m, /CODECS="hvc1\.2\.4\.L150\.B0",SUPPLEMENTAL-CODECS="dvh1\.08\.06\/db1p",RESOLUTION=3840x1600,.*VIDEO-RANGE=PQ/);
  // El perfil 5 no lleva HDR10 debajo: sin Dolby Vision se ve verde, así que no se copia.
  const cinco = { ...i, video: { ...i.video, dolby: { perfil: 5, nivel: 6, compatible: 0 } } };
  assert.ok((await peldanyos(ruta, 1e8, cinco, todo)).every((p) => !p.original));
});

test('un 4K de nivel 6 va original, con su etiqueta, solo a quien lee ese nivel', { skip: !hayFfmpeg }, async () => {
  const ruta = join(datos, 'prueba.mkv');
  const i = { ...info({ nivel: 180 }), duration: 20 };
  const [p] = await peldanyos(ruta, 1e8, i, { ...todo, nivel6: true });
  assert.ok(p.original);
  assert.equal(p.codecs, 'hvc1.2.4.L180.B0');
  const sin = await peldanyos(ruta, 1e8, i, todo);
  assert.ok(sin.every((x) => !x.original));
  assert.equal(sin[0].ancho, 3840, 'el iPad lo recibe convertido, pero en 4K');
});

test('al navegador se le anuncia el original por su media, no por su peor trozo', { skip: !hayFfmpeg }, async () => {
  const i = { ...info({ hdr: 'HDR10' }), duration: 20 };
  const ps = await peldanyos(join(datos, 'prueba.mkv'), 3e7, i, todo);
  ps[0].tasa = 63e6;
  const ancho = (m) => Number(/BANDWIDTH=(\d+)/.exec(m)[1]);
  assert.equal(ancho(maestra(1, i, ps, null, '')), 63e6);
  assert.equal(ancho(maestra(1, i, ps, null, '', 0, true)), 18e6);
});

test('un 4K pesado ofrece también un 4K más ligero antes del 1080p; uno que ya es ligero, no', { skip: !hayFfmpeg }, async () => {
  const ruta = join(datos, 'prueba.mkv');
  const i = { ...info({ hdr: 'HDR10' }), duration: 20 };
  const con = async (mbps) => (await peldanyos(ruta, (mbps * 1e6 * 20) / 8, i, todo)).map((p) => [p.nombre, p.ancho, p.tasa]);
  const pesado = await con(12);
  assert.deepEqual(pesado.map((x) => x[0]), ['original', '2160', '1080', '720', '480']);
  assert.deepEqual(pesado[1].slice(1), [3840, 8_400_000]);
  assert.ok(pesado.slice(1).every((x, n, l) => n === 0 || x[2] < l[n - 1][2]), 'cada una pesa menos que la anterior');
  assert.deepEqual((await con(7)).map((x) => x[0]), ['original', '1080', '720', '480']);
});

test('el AV1 va original solo al aparato que dice que lo lee', { skip: !hayFfmpeg }, async () => {
  const ruta = join(datos, 'prueba.mkv');
  const i = { ...info({ codec: 'av1', profile: 'Main', nivel: 12, hdr: 'HDR10' }), duration: 20 };
  const [p] = await peldanyos(ruta, 1e8, i, { ...todo, av1: true });
  assert.ok(p.original);
  assert.equal(p.codecs, 'av01.0.12M.10');
  assert.equal(p.rango, 'PQ');
  assert.ok((await peldanyos(ruta, 1e8, i, todo)).every((x) => !x.original));
});

test('el sonido que sigue tras la última imagen no descarta el original', () => {
  const claves = [0, 10, 20, 30].map((t) => ({ t, byte: t * 1000 }));
  const trozos = trozosDeClaves(claves, 400);
  assert.equal(trozos.at(-1).t + trozos.at(-1).dura, 42.5);
  assert.equal(trozosDeClaves([0, 10, 40, 50].map((t) => ({ t, byte: t })), 60), null, 'un hueco de 30 s a mitad, sí');
});

test('el pase de AirPlay vale sin cookie, solo para ese fichero y solo para el vídeo', { skip: !hayFfmpeg }, async () => {
  const lista = await texto(`/api/play/${fileId}/apple/master.m3u8${Q}`);
  const pase = /pase=([0-9a-f]+)/.exec(lista)[1];
  const estado = async (ruta) => (await fetch(base + ruta)).status;
  assert.equal(await estado(`/api/play/${fileId}/apple/original.m3u8${Q}&pase=${pase}`), 200);
  assert.equal(await estado(`/api/play/${fileId}/apple/original/0.m4s${Q}&pase=${pase}`), 200);
  assert.equal(await estado(`/api/play/${tardioId}/apple/original.m3u8${Q}&pase=${pase}`), 401, 'otro fichero');
  for (const r of ['/api/users/1', `/api/play/${fileId}/stream`, `/api/play/${fileId}/info`, '/api/auth/dispositivos', '/api/play/1/apple/..%2f..%2finfo']) {
    assert.ok([401, 404].includes(await estado(`${r}?pase=${pase}`)), r);
  }
  assert.equal(await estado(`/api/play/${fileId}/apple/original.m3u8${Q}&pase=${'0'.repeat(48)}`), 401);
  assert.equal(await texto(`/api/play/${fileId}/apple/master.m3u8${Q}`), lista, 'el mismo pase, para no cambiar las direcciones');
});
