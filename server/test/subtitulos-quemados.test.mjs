/*
 * Subtítulos dibujados sobre la imagen y calidades elegidas a mano (HLS). Con un MKV sintético y el ffmpeg de verdad, sin gráfica.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = mkdtempSync(join(tmpdir(), 'mediawatch-quemar-'));
process.env.MEDIAWATCH_DATA_DIR = base;
writeFileSync(join(base, 'config.json'), JSON.stringify({ libraries: [], transcodeDir: join(base, 'tmp') }));
mkdirSync(join(base, 'tmp'), { recursive: true });
const { config } = await import('../src/config.ts');
config.hwaccel = 'none';
const { frasesDeMkv, aSrt, deTexto } = await import('../src/media/subtitulo-rapido.ts');
const { subtituloParaQuemar } = await import('../src/media/subtitulo-quemado.ts');
const { calidadDeNombre, cerrarSesiones, escalera, listaMaestra, segmento, usarFfmpegDePrueba } = await import('../src/media/hls.ts');

const srt = join(base, 's.srt');
const ruta = join(base, 'v.mkv');
writeFileSync(srt, '1\n00:00:01,000 --> 00:00:03,000\nHola, señor Núñez\n\n2\n00:00:09,500 --> 00:00:11,500\n<i>Segunda</i>\ncon dos líneas\n\n3\n00:00:17,000 --> 00:00:19,000\nLa tercera\n');
execFileSync(config.ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=640x360:r=25:d=24', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-i', srt, '-i', srt,
  '-map', '0', '-map', '1', '-map', '2', '-map', '3', '-t', '24', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '50', '-c:a', 'aac', '-c:s:0', 'srt', '-c:s:1', 'ass', ruta]);
after(() => { cerrarSesiones(7, 'a'); rmSync(base, { recursive: true, force: true, maxRetries: 5 }); });

const info = { duration: 24, video: { codec: 'h264', width: 640, height: 360, fps: 25 }, audio: [{ streamIndex: 1, codec: 'aac', channels: 2 }], subs: [], chapters: [] };
const peticion = (mas = {}) => ({ ruta, id: 'embedded-2', indice: 2, codec: 'subrip', desfase: 0, cache: join(base, 'c.json'), desde: 0, paso: 4, deVerdad: async () => '', ...mas });

test('lee del índice las mismas frases que saca ffmpeg, en SRT y en ASS', async () => {
  const a = await frasesDeMkv(ruta, 2);
  assert.deepEqual(a.map((x) => [x.ini, x.fin, x.texto]), [[1, 3, 'Hola, señor Núñez'], [9.5, 11.5, '<i>Segunda</i>\ncon dos líneas'], [17, 19, 'La tercera']]);
  assert.deepEqual((await frasesDeMkv(ruta, 3)).map((x) => [x.ini, x.texto]), [[1, 'Hola, señor Núñez'], [9.5, 'Segunda\ncon dos líneas'], [17, 'La tercera']]);
  assert.deepEqual((await frasesDeMkv(ruta, 2, [8, 12])).map((x) => x.ini), [9.5]);
  assert.equal(await frasesDeMkv(ruta, 1), null, 'una pista de audio no es un subtítulo');
  assert.equal(await frasesDeMkv(srt, 0), null, 'ni esto un MKV');
});

test('al empezar a mitad, los tiempos se cuentan desde ahí y lo ya pasado no sale', () => {
  const s = aSrt(deTexto('WEBVTT\n\n00:01.000 --> 00:03.000\nuno\n\n01:00:10.500 --> 01:00:12.000\ndos\n'), -3600);
  assert.match(s, /^1\n00:00:10,500 --> 00:00:12,000\ndos\n$/);
});

test('si se sustituye la película, no se usan los subtítulos de la anterior', async () => {
  let leidas = 0;
  const pide = () => subtituloParaQuemar(peticion({ indice: 1, id: 'embedded-1', cache: join(base, 'x.json'), deVerdad: async () => { leidas++; return `WEBVTT\n\n00:01.000 --> 00:02.000\nlectura ${leidas}\n`; } }));
  assert.equal((await pide()).frases[0].texto.trim(), 'lectura 1');
  assert.equal((await pide()).frases[0].texto.trim(), 'lectura 1', 'la segunda vez, lo guardado');
  utimesSync(ruta, new Date(), new Date(Date.now() - 86_400_000));
  assert.equal((await pide()).frases[0].texto.trim(), 'lectura 2');
});

const claro = (trozo) => {
  const f = join(base, 'trozo.ts');
  writeFileSync(f, trozo);
  const b = execFileSync(config.ffmpeg, ['-v', 'error', '-i', f, '-vf', 'fps=2', '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1'], { maxBuffer: 1e9 });
  let n = 0;
  for (const x of b) if (x > 180) n++;
  return n;
};

test('se dibuja donde toca, y al acabar una parte sigue otra sin pasar por el plan B', async () => {
  const lanzadas = [];
  usarFfmpegDePrueba((args, opciones) => { lanzadas.push(args); return spawn(config.ffmpeg, args, opciones); });
  const frases = await frasesDeMkv(ruta, 2);
  const pide = (n, quemado) => segmento({ fileId: 7, path: ruta, info, calidad: calidadDeNombre('480p1500'), segmento: n, audioStreamIndex: 1, audioOptions: { mode: 'normal', normalize: false }, dispositivo: 'a', quemado }, 20_000);
  const parte = { id: 'embedded-2', desfase: 0, frases: frases.slice(0, 1), hasta: 8 };
  const todas = { id: 'embedded-2', desfase: 0, frases, hasta: null };
  assert.ok(claro(await pide(0, parte)) > 100, 'la primera frase, en el primer trozo');
  assert.equal(claro(await pide(1, parte)), 0, 'en el segundo no hay ninguna');
  assert.ok(claro(await pide(2, todas)) > 100, 'la segunda frase, en la conversión siguiente');
  assert.equal(lanzadas.length, 2);
  assert.equal(lanzadas[0][lanzadas[0].indexOf('-t') + 1], '8.000000');
  assert.ok(!lanzadas[1].includes('-t'));
  assert.equal(claro(await pide(0, undefined)), 0, 'sin pedirlos no se dibuja nada');
});

test('la calidad elegida a mano es una sola, y nunca mayor que el original', () => {
  const con = (w, h) => ({ ...info, video: { ...info.video, width: w, height: h } });
  const una = (v, max, kbps) => escalera(v, max, kbps).map((c) => c.nombre).join();
  assert.equal(una(con(3840, 2160), 1080, 5000), '1080p5000');
  assert.equal(una(con(1920, 800), 1080, 8000), '1080p8000', 'una panorámica es un 1080p');
  assert.equal(una(con(1280, 720), 1080, 12000), '720p4000');
  assert.equal(una(con(640, 360), 1080, 12000), '480p1500');
  assert.equal(listaMaestra(7, con(1920, 1080), '', null, 720, 2500).match(/\.m3u8/g).length, 1);
  assert.equal(una(con(1920, 1080), Infinity, 0), 'alta,media,baja', 'sin elegir, la escalera de siempre');
});
