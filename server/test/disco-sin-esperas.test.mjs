/*
 * 23/12/2026, 12:05: con C: al 100 % (una descarga), el `existsSync` de las fotos de actores paró el servidor ENTERO 2,7 s. Lo que
 * se pide por decenas al abrir una ficha no puede tocar el disco de forma síncrona. Servidor real con datos temporales: un
 * `--import` apunta cada llamada `*Sync` de `node:fs` que salga de server/src y se comprueba que esas rutas no hacen ninguna.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const datos = mkdtempSync(join(tmpdir(), 'mediawatch-disco-'));
const registro = join(datos, 'sincronas.log');
const PUERTO = 18787;
const B = `http://127.0.0.1:${PUERTO}`;
let servidor;
let cabeceras;

const ESPIA = `
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const apuntar = fs.writeSync.bind(fs, fs.openSync(process.env.REGISTRO_SYNC, 'a'));
for (const n of Object.keys(fs).filter((k) => k.endsWith('Sync') && typeof fs[k] === 'function')) {
  const original = fs[n];
  fs[n] = function (...a) {
    const l = new Error().stack.split('\\n').find((x) => /server[\\\\/]src/.test(x));
    if (l) apuntar(n + ' ' + l.trim() + '\\n');
    return original.apply(this, a);
  };
}
syncBuiltinESMExports();
`;

before(async () => {
  writeFileSync(join(datos, 'config.json'), JSON.stringify({ port: PUERTO, host: '127.0.0.1', libraries: [] }));
  writeFileSync(join(datos, 'espia.mjs'), ESPIA);
  writeFileSync(registro, '');
  // Un WebP de 1x1 vale de foto, de logo y de hoja: aquí no importa la imagen.
  const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
  const poner = (...p) => { mkdirSync(join(datos, ...p.slice(0, -1)), { recursive: true }); writeFileSync(join(datos, ...p), webp); };
  poner('artwork', 'personas', '7.webp');
  poner('artwork', 'studios', 'prueba.webp');
  poner('artwork', 'studios-recorte-v2', 'prueba.webp');
  servidor = spawn(process.execPath, ['--import', pathToFileURL(join(datos, 'espia.mjs')).href, 'src/index.ts'], {
    cwd: raiz, stdio: 'ignore',
    env: { ...process.env, MEDIAWATCH_DATA_DIR: datos, MEDIAWATCH_PORT: String(PUERTO), MEDIAWATCH_HOST: '127.0.0.1', REGISTRO_SYNC: registro },
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${B}/api/salud`)).ok) break; } catch { /* arrancando */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  const r = await fetch(`${B}/api/users`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Prueba', pin: '654321' }) });
  cabeceras = { cookie: (r.headers.get('set-cookie') ?? '').split(';')[0] };
  if (!cabeceras.cookie) {
    const u = await (await fetch(`${B}/api/users`)).json();
    const l = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: (u.users ?? u)[0].id, pin: '654321' }) });
    cabeceras.cookie = (l.headers.get('set-cookie') ?? '').split(';')[0];
  }
  assert.ok(cabeceras.cookie, 'sin sesión');
});
after(() => servidor?.kill());

for (const [nombre, ruta] of [
  ['foto de un actor', '/api/people/7/thumb'],
  ['foto de un actor, reducida', '/api/people/7/thumb?w=160'],
  ['logo de un estudio', '/api/studios/Prueba/logo'],
  ['miniaturas de la barra', '/api/play/1/trickplay'],
]) {
  test(`${nombre}: sin esperar al disco`, async () => {
    const antes = readFileSync(registro, 'utf8').length;
    const r = await fetch(B + ruta, { headers: cabeceras });
    await r.arrayBuffer();
    assert.notEqual(r.status, 401);
    if (!ruta.includes('trickplay')) assert.equal(r.status, 200);
    const hechas = readFileSync(registro, 'utf8').slice(antes).split('\n').filter((l) => /routes[\\/](library|play)\.ts|images\.ts|logos-estudio\.ts|trickplay\.ts/.test(l));
    assert.deepEqual(hechas, []);
  });
}
