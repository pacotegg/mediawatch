/*
 * Copias para descargar con idioma, subtítulos y HDR elegidos, y el «Original para Apple» que no recodifica.
 * Necesita ffmpeg. Servidor real con datos temporales.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..');
const hayFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
let proceso, datos, base, galletaA, fileId;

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

before(async () => {
  if (!hayFfmpeg) return;
  datos = mkdtempSync(join(tmpdir(), 'mediawatch-test-'));
  const video = join(datos, 'prueba.mkv');
  writeFileSync(join(datos, 'dentro.srt'), '1\n00:00:01,000 --> 00:00:03,000\nHello\n');
  // Un subtítulo de fuera en Windows-1252, como muchos de la biblioteca.
  writeFileSync(join(datos, 'prueba.es.srt'), Buffer.from('1\r\n00:00:01,000 --> 00:00:03,000\r\n\xa1Ma\xf1ana!\r\n', 'latin1'));
  // La primera pista es inglesa; la española va segunda, marcada por defecto y en FLAC, que un MP4 de Apple no admite.
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=duration=20:size=640x360:rate=25',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=20', '-f', 'lavfi', '-i', 'anullsrc=channel_layout=5.1:sample_rate=48000:duration=20', '-i', join(datos, 'dentro.srt'),
    '-map', '0', '-map', '1', '-map', '2', '-map', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a:0', 'ac3', '-c:a:1', 'flac', '-c:s', 'srt',
    '-metadata:s:a:0', 'language=eng', '-metadata:s:a:1', 'language=spa', '-disposition:a:0', '0', '-disposition:a:1', 'default', '-metadata:s:s:0', 'language=eng', video], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);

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
  db.prepare("INSERT INTO sub_tracks (file_id, codec, language, forced, external) VALUES (?, 'srt', 'es', 0, ?)").run(fileId, join(datos, 'prueba.es.srt'));
  db.close();

  const host = new URL(base).host;
  await fetch(base + '/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Host: host, Origin: base }, body: JSON.stringify({ name: 'Admin', pin: '654321' }) });
  galletaA = await login();
});

after(async () => {
  if (proceso && proceso.exitCode === null) { proceso.kill(); await esperar(1500); }
  try { if (datos) rmSync(datos, { recursive: true, force: true }); } catch { /* temporal */ }
});

const listar = async () => (await (await pedir('GET', '/api/descargas', galletaA)).json()).descargas;
const encargar = async (cuerpo) => {
  const r = await pedir('POST', '/api/descargas', galletaA, { fileId, ...cuerpo });
  const d = await r.json();
  assert.equal(r.status, 200, JSON.stringify(d));
  for (let i = 0; i < 300; i++) {
    const x = (await listar()).find((y) => y.id === d.id);
    if (x.estado === 'lista') return x;
    assert.notEqual(x.estado, 'error', x.error);
    await esperar(200);
  }
  throw new Error('no terminó');
};
const pistas = (d) => JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', d.ruta], { encoding: 'utf8' }).stdout).streams;
const temporales = () => readdirSync(join(datos, 'transcode', 'descargas')).filter((f) => f.includes('-sub-'));

test('«Original para Apple»: vídeo sin tocar, todos los audios con la elegida primero y los subtítulos de dentro y de fuera', { skip: !hayFfmpeg && 'sin ffmpeg' }, async () => {
  const d = await encargar({ perfil: 'apple', opciones: { subs: true, hdr: true } });
  const p = pistas(d);
  assert.deepEqual(p.filter((x) => x.codec_type === 'audio').map((x) => [x.codec_name, x.tags.language, x.channels, x.disposition.default]), [['eac3', 'spa', 6, 1], ['ac3', 'eng', 1, 0]]);
  assert.deepEqual(p.filter((x) => x.codec_type === 'subtitle').map((x) => [x.codec_name, x.tags.language]), [['mov_text', 'eng'], ['mov_text', 'spa']]);
  const huella = (f) => spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:v:0', '-c', 'copy', '-bsf:v', 'h264_mp4toannexb', '-f', 'md5', '-'], { encoding: 'utf8' }).stdout;
  assert.equal(huella(d.ruta), huella(join(datos, 'prueba.mkv')), 'los mismos fotogramas');
  const texto = spawnSync('ffmpeg', ['-v', 'error', '-i', d.ruta, '-map', '0:s:1', '-f', 'srt', '-'], { encoding: 'utf8' }).stdout;
  assert.match(texto, /¡Mañana!/);
  assert.deepEqual(temporales(), [], 'no quedan subtítulos temporales');
  assert.equal(d.bytes, statSync(d.ruta).size);
});

test('la pista que se pide es la que se guarda, y otra elección es otra copia', { skip: !hayFfmpeg && 'sin ffmpeg' }, async () => {
  const a = await encargar({ perfil: 'baja', codec: 'h264', opciones: { audio: 1, subs: false } });
  assert.deepEqual(pistas(a).filter((x) => x.codec_type !== 'video').map((x) => x.tags.language), ['eng', 'spa'], 'la elegida primero y la otra detrás, para poder cambiar');
  const b = await encargar({ perfil: 'baja', codec: 'h264', opciones: { audio: 2, subs: false } });
  assert.deepEqual(pistas(b).filter((x) => x.codec_type !== 'video').map((x) => x.tags.language), ['spa', 'eng']);
  assert.notEqual(a.id, b.id);
  assert.equal((await encargar({ perfil: 'baja', codec: 'h264', opciones: { subs: false, audio: 2 } })).id, b.id, 'la misma, aunque lleguen en otro orden');
});

test('la petición de siempre (app de Android) sigue valiendo y coge la pista marcada, no la primera', { skip: !hayFfmpeg && 'sin ffmpeg' }, async () => {
  const d = await encargar({ perfil: 'baja', codec: 'h264' });
  assert.equal(d.opciones, null);
  assert.deepEqual(pistas(d).filter((x) => x.codec_type === 'audio').map((x) => [x.codec_name, x.tags.language, x.channels]), [['aac', 'spa', 2]]);
});

test('un perfil inventado no vale', { skip: !hayFfmpeg && 'sin ffmpeg' }, async () => {
  for (const perfil of ['constructor', 'toString', '', null, ['apple'], '8k']) {
    assert.equal((await pedir('POST', '/api/descargas', galletaA, { fileId, perfil })).status, 400, String(perfil));
  }
});

test('lo visto sin conexión se apunta al volver, pero no pisa lo que se vio después', { skip: !hayFfmpeg && 'sin ffmpeg' }, async () => {
  const d = (await listar())[0];
  assert.ok(d.item_id > 0, 'la lista dice de qué título es');
  const apuntar = async (c) => (await pedir('POST', '/api/progress', galletaA, { itemId: d.item_id, episodeId: d.episode_id, duration: 20, ...c })).json();
  await apuntar({ position: 10 });
  assert.equal((await apuntar({ position: 4, cuando: Date.now() - 60_000 })).omitido, true);
  assert.equal((await listar())[0].position, 10);
  assert.equal((await apuntar({ position: 12, cuando: Date.now() + 5 })).omitido, undefined);
  assert.equal((await listar())[0].position, 12);
});

test('el avance sale de los fotogramas cuando los subtítulos dejan el tiempo parado', async () => {
  const { segundosHechos } = await import('../src/media/descarga-apple.ts');
  assert.equal(segundosHechos('frame=2400\nfps=90\nout_time_ms=N/A\nout_time=N/A\n', 24), 100);
  assert.equal(segundosHechos('frame=  2400\nout_time_ms=41000000\n', 24), 100);
  assert.equal(segundosHechos('out_time_ms=41000000\n', null), 41);
  assert.equal(segundosHechos('', 24), 0);
});

test('los cortes caen en fotogramas clave y solo si la película da para ello', async () => {
  const { cortes } = await import('../src/media/conversion-por-partes.ts');
  const claves = Array.from({ length: 1000 }, (_, i) => ({ t: i * 7 }));
  assert.deepEqual(cortes(claves, 6993, 3), [2331, 4662]);
  assert.deepEqual(cortes(claves, 200, 3), [], 'corta: del tirón');
  assert.deepEqual(cortes([{ t: 0 }, { t: 1 }, { t: 2 }, { t: 3 }, { t: 4 }, { t: 5 }], 6000, 3), [], 'sin claves donde hacen falta');
});
