/*
 * Cupo de conversiones a la vez: 4K a 4K gasta 4 puntos, 4K a 1080p 2 y 1080p medio. Si no cabe en 4K se da en 1080p, y si
 * tampoco, 503 con el motivo. Saltar no choca con la conversión del propio aparato, y al cerrar una se libera su sitio.
 * Necesita ffmpeg (en los ejecutores del CI no hay: se salta). Servidor real con datos temporales, sin gráfica.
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

const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..');
const hayFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
let proceso, datos, base, fileId;
const abiertas = [];

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const puertoLibre = () => new Promise((res, rej) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
  s.on('error', rej);
});
const login = async () => (await fetch(base + '/api/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: 1, pin: '654321' }),
})).headers.get('set-cookie').split(';')[0];
/** Abre un vídeo y no lo lee: ffmpeg se queda esperando, como con un reproductor con el búfer lleno. */
async function ver(galleta, consulta = '') {
  const c = new AbortController();
  const r = await fetch(`${base}/api/play/${fileId}/stream?ac3=1${consulta}`, { headers: { Cookie: galleta }, signal: c.signal });
  const v = { r, estado: r.status, cerrar: () => c.abort() };
  if (r.status === 200) abiertas.push(v);
  return v;
}
/** La altura del vídeo que llega de verdad: el primer trozo, mirado con ffprobe. */
async function altura(v) {
  const lector = v.r.body.getReader();
  const partes = [];
  for (let n = 0; n < 2_000_000;) { const { value, done } = await lector.read(); if (done) break; partes.push(value); n += value.length; }
  const f = join(datos, 'trozo.mp4');
  writeFileSync(f, Buffer.concat(partes));
  const p = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=height', '-of', 'csv=p=0', f]);
  return Number(p.stdout.toString().match(/\d+/)?.[0] ?? assert.fail(`sin altura en ${partes.length} partes: ${p.stderr}`));
}

before(async () => {
  if (!hayFfmpeg) return;
  datos = mkdtempSync(join(tmpdir(), 'mediawatch-test-'));
  const video = join(datos, 'prueba.mkv');
  // Con ruido, para que lo convertido pese y no quepa entero en los búferes. MPEG-4: ningún cliente lo lee sin convertir.
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=duration=20:size=3840x2160:rate=24,noise=alls=40:allf=t',
    '-c:v', 'mpeg4', '-q:v', '12', '-g', '24', video]);
  const puerto = await puertoLibre();
  base = `http://127.0.0.1:${puerto}`;
  writeFileSync(join(datos, 'config.json'), JSON.stringify({ port: puerto, host: '127.0.0.1', libraries: [], hwaccel: 'none', transcodeDir: join(datos, 'transcode'), cupoConversion: 8 }));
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
  db.close();
  await fetch(base + '/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Host: new URL(base).host, Origin: base }, body: JSON.stringify({ name: 'Admin', pin: '654321' }) });
});

after(async () => {
  for (const v of abiertas) v.cerrar();
  await esperar(500);
  if (proceso && proceso.exitCode === null) { proceso.kill(); await esperar(1500); }
  try { if (datos) rmSync(datos, { recursive: true, force: true }); } catch { /* temporal */ }
});

test('lo que cuesta cada conversion', async () => {
  const { puntosDe } = await import('../src/media/cupo.ts');
  assert.equal(puntosDe({ width: 3840, height: 1600 }, 1600), 4, 'una panoramica 4K es 4K');
  assert.equal(puntosDe({ width: 3840, height: 2160 }, 1440), 3);
  assert.equal(puntosDe({ width: 3840, height: 2160 }, 1080), 2);
  assert.equal(puntosDe({ width: 1920, height: 1080 }, 1080), 0.5);
});

test('baja a 1080p, rechaza con motivo, deja saltar y libera al cerrar', { skip: !hayFfmpeg && 'sin ffmpeg', timeout: 120_000 }, async () => {
  const [a, b, c, d] = [await login(), await login(), await login(), await login()];
  const va = await ver(a);
  const vb = await ver(b, '&maxHeight=1080');
  const vc = await ver(c);
  assert.deepEqual([va.estado, vb.estado, vc.estado], [200, 200, 200]);
  assert.equal(await altura(va), 2160, 'la primera va en 4K');
  assert.equal(await altura(vc), 1080, 'la tercera debia bajar a 1080p');

  const vd = await ver(d);
  assert.equal(vd.estado, 503, 'con el cupo lleno no se convierte otra');
  assert.match((await vd.r.json()).error, /ocupado/);
  const hls = await fetch(`${base}/api/play/${fileId}/hls/master.m3u8`, { headers: { Cookie: d } });
  assert.equal(hls.status, 503, 'HLS tampoco empieza');
  await hls.text();
  const info = async (g, q = '') => (await fetch(`${base}/api/play/${fileId}/info?ac3=1${q}`, { headers: { Cookie: g } })).json();
  assert.match((await info(d)).ocupado, /ocupado/, 'la app lo sabe antes de abrir');
  assert.equal((await info(a)).ocupado, undefined, 'a quien ya lo está viendo no se le dice');

  const salto = await ver(a, '&t=5');
  assert.equal(salto.estado, 200, 'saltar con el cupo lleno tiene que funcionar');
  va.cerrar(); vb.cerrar();
  await esperar(1500);
  const otra = await ver(d);
  assert.equal(otra.estado, 200, 'al cerrar una se libera su sitio');
});
