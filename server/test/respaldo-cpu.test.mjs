/*
 * La gráfica deja de leer vídeo (17/12/2026: «device failed (-17)», con ffmpeg vivo y sacando solo el sonido): la conversión se
 * corta y se repite con el procesador. El «ffmpeg» es uno falso: con la gráfica escupe el error y no saca nada; sin ella, funciona.
 */
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as cp from 'node:child_process';

const base = mkdtempSync(join(tmpdir(), 'mediawatch-respaldo-'));
process.env.MEDIAWATCH_DATA_DIR = base;
const falso = join(base, 'falso.cjs');
const orden = join(base, 'orden.txt');
writeFileSync(join(base, 'config.json'), JSON.stringify({ libraries: [], transcodeDir: join(base, 'tmp') }));
mkdirSync(join(base, 'tmp'), { recursive: true });
writeFileSync(falso, `const fs=require('fs');const a=process.argv.slice(2);const g=a.some(x=>x.includes('qsv'));fs.appendFileSync(${JSON.stringify(orden)},g?'G':'C');
const modo=process.env.GRAFICA;
if(g&&modo==='rota'){setInterval(()=>process.stderr.write('[hevc_qsv @ 0] Error during QSV decoding.: device failed (-17)\\n'),20)}
else if(g&&modo==='muere'){process.exit(1)}
else{if(g&&modo==='un-aviso')process.stderr.write('[hevc_qsv @ 0] Error during QSV decoding.: device failed (-17)\\n');
const i=a.indexOf('-hls_segment_filename');if(i>=0){const d=Number(a[a.indexOf('-start_number')+1]);fs.writeFileSync(a[i+1].replace('%d',d),(g?'G':'C')+d)}else process.stdout.write(g?'G':'C');setInterval(()=>{},1000)}`);

const { config } = await import('../src/config.ts');
const { segmento, cerrarSesiones, CALIDADES, usarFfmpegDePrueba } = await import('../src/media/hls.ts');
const { startStream, stopSession, usarFfmpegDeTuberia } = await import('../src/media/transcode.ts');
const { olvidarAveria } = await import('../src/media/respaldo-cpu.ts');
const falsoFfmpeg = (args, o) => cp.spawn(process.execPath, [falso, ...args], o);
usarFfmpegDePrueba(falsoFfmpeg);
usarFfmpegDeTuberia(falsoFfmpeg);

const info = { duration: 600, container: 'mkv', video: { codec: 'hevc', width: 1920, height: 1036, fps: 24 }, audio: [{ streamIndex: 1, codec: 'ac3', channels: 2 }], subs: [], chapters: [] };
const audioOptions = { mode: 'normal', normalize: false, downmixStereo: true, sourceChannels: 2 };
const pedir = (n, aparato = 'a') => segmento({ fileId: 1, path: 'x.mkv', info, calidad: CALIDADES[2], segmento: n, audioStreamIndex: 1, audioOptions, dispositivo: aparato }, 6_000).then(String);
const usados = () => (existsSync(orden) ? readFileSync(orden, 'utf8') : '');
const cerrar = () => { for (const x of ['a', 'b']) cerrarSesiones(1, x); };
beforeEach(() => { config.hwaccel = 'qsv'; cerrar(); olvidarAveria(); writeFileSync(orden, ''); });
after(() => { cerrar(); rmSync(base, { recursive: true, force: true, maxRetries: 5 }); });

test('HLS: con la gráfica rota, el mismo trozo sale por el procesador en segundos', async () => {
  process.env.GRAFICA = 'rota';
  const t = Date.now();
  assert.equal(await pedir(3), 'C3');
  assert.ok(Date.now() - t < 4_000);
  assert.equal(await pedir(50), 'C50');
  assert.equal(usados(), 'GCC', 'el salto siguiente ya no pierde tiempo con la gráfica');
});

test('HLS: si con la gráfica se muere, también', async () => {
  process.env.GRAFICA = 'muere';
  assert.equal(await pedir(3), 'C3');
});

test('HLS: un error suelto no basta para dejar la gráfica', async () => {
  process.env.GRAFICA = 'un-aviso';
  assert.equal(await pedir(3), 'G3');
  assert.equal(usados(), 'G');
});

test('por el procesador, solo un aparato a la vez', async () => {
  process.env.GRAFICA = 'rota';
  assert.equal(await pedir(3), 'C3');
  await assert.rejects(pedir(3, 'b'), /ocupado/);
  cerrarSesiones(1, 'a');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await pedir(3, 'b'), 'C3');
});

test('sin gráfica de Intel configurada, todo sigue como estaba', async () => {
  config.hwaccel = 'none';
  assert.equal(await pedir(3), 'C3');
  assert.equal(await pedir(3, 'b'), 'C3');
});

const tuberia = (sesion = 'a') => {
  const plan = { mode: 'transcode', videoAction: 'encode', audioAction: 'encode', reasons: [], targetHeight: 1036, maxKbps: 0, outputCodec: 'hevc' };
  const s = startStream({ path: 'x.mkv', info, plan, startSeconds: 0, audioStreamIndex: 1, audioOptions, fileId: 1, userId: 1, title: 'x', sesion });
  return { s, primero: new Promise((ok, mal) => { s.salida.once('data', (d) => ok(String(d))); s.salida.once('error', mal); s.salida.once('end', () => mal(new Error('fin sin datos'))); }) };
};

test('tubería (tele y Android): cambia al procesador sin cortar la respuesta', async () => {
  process.env.GRAFICA = 'rota';
  const { s, primero } = tuberia();
  assert.equal(await primero, 'C');
  assert.equal(usados(), 'GC');
  stopSession(s.id);
  await new Promise((r) => setTimeout(r, 300));
  assert.notEqual(s.proc.exitCode ?? s.proc.signalCode, null, 'al parar se mata el proceso nuevo, no el viejo');
});

test('tubería: con la gráfica bien no cambia nada', async () => {
  process.env.GRAFICA = 'bien';
  const { s, primero } = tuberia();
  assert.equal(await primero, 'G');
  stopSession(s.id);
});

test('tubería: por el procesador no se encoge una panorámica de 1080p ni se agranda un 720p; un 4K baja a 1080p', async () => {
  const { videoArgs } = await import('../src/media/transcode.ts');
  const filtro = (width, height, targetHeight, hdr = null) => {
    const a = videoArgs({ videoAction: 'encode', targetHeight, maxKbps: 0, outputCodec: 'hevc' }, { video: { codec: 'hevc', width, height, hdr } }, false, true);
    return a[a.indexOf('-vf') + 1];
  };
  assert.match(filtro(1920, 1036, 1036), /^scale=1920:1036:/);
  assert.match(filtro(1280, 720, 720), /^scale=1280:720:/);
  assert.match(filtro(3840, 1600, 1600), /^scale=1920:800:/);
  assert.match(filtro(1920, 1080, 720), /^scale=1280:720:/);
  assert.match(filtro(3840, 2160, 2160, 'HDR10'), /^scale=1920:1080:.*tonemap=/);
});
