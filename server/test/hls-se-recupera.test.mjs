/*
 * Un ffmpeg que se cae solo no deja la sesion HLS rota para siempre, y los subtitulos incrustados salen todos de una lectura.
 * El «ffmpeg» de la primera prueba es uno falso (node) que se muere las veces que diga un fichero. La segunda necesita el de verdad.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = mkdtempSync(join(tmpdir(), 'mediawatch-hls-'));
process.env.MEDIAWATCH_DATA_DIR = base;
const falso = join(base, 'falso.cjs');
const veces = join(base, 'veces.txt');
writeFileSync(join(base, 'config.json'), JSON.stringify({ libraries: [], transcodeDir: join(base, 'tmp') }));
writeFileSync(falso, `const fs=require('fs');const n=fs.existsSync(${JSON.stringify(veces)})?Number(fs.readFileSync(${JSON.stringify(veces)},'utf8')):0;fs.writeFileSync(${JSON.stringify(veces)},String(n+1));
if(n<Number(process.env.CAIDAS))process.exit(1);
const a=process.argv.slice(2);const patron=a[a.indexOf('-hls_segment_filename')+1];const d=Number(a[a.indexOf('-start_number')+1]);fs.writeFileSync(patron.replace('%d',d),'trozo '+d);setTimeout(()=>{},Number(process.env.VIVE||0));`);
mkdirSync(join(base, 'tmp'), { recursive: true });
const { config } = await import('../src/config.ts');
config.hwaccel = 'none';
const cp = await import('node:child_process');
const { segmento, cerrarSesiones, CALIDADES, usarFfmpegDePrueba } = await import('../src/media/hls.ts');
usarFfmpegDePrueba((args, opciones) => cp.spawn(process.execPath, [falso, ...args], opciones));

const info = { duration: 600, video: { codec: 'h264', width: 1280, height: 720, fps: 24 }, audio: [{ streamIndex: 1, codec: 'aac', channels: 2 }], subs: [], chapters: [] };
const pedir = (n, fileId = 1) => segmento({ fileId, path: 'x.mkv', info, calidad: CALIDADES[2], segmento: n, audioStreamIndex: 1, audioOptions: { mode: 'normal', normalize: false }, dispositivo: 'a' }, 8_000);
const lanzados = () => (existsSync(veces) ? Number(readFileSync(veces, 'utf8')) : 0);
after(() => { cerrarSesiones(1, 'a'); cerrarSesiones(2, 'a'); rmSync(base, { recursive: true, force: true, maxRetries: 5 }); });

test('si ffmpeg se cae una vez, el mismo trozo sale al segundo intento', async () => {
  process.env.CAIDAS = '1';
  assert.equal((await pedir(5)).toString(), 'trozo 5');
  assert.equal(lanzados(), 2);
});

test('una sesion con ffmpeg terminado se sustituye en vez de contestar error siempre', async () => {
  writeFileSync(veces, '0');
  process.env.CAIDAS = '2';
  await assert.rejects(pedir(9, 2), /sin producir/);
  assert.equal((await pedir(9, 2)).toString(), 'trozo 9', 'la siguiente peticion arranca otro');
  // Ese ffmpeg ya acabo con normalidad: pedir el siguiente trozo arranca donde toca, no se rinde.
  await new Promise((r) => setTimeout(r, 400));
  assert.equal((await pedir(10, 2)).toString(), 'trozo 10');
});
