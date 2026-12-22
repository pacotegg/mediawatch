// Una película panorámica en 4K (3840x1600) salía a 2592x1080 y H.264 nivel 5.0, anunciada como 4.1: el Chromecast
// se quedaba en 720p (22/12/2026, «Espías con disfraz»). El peldaño de 1080p tiene que caber en 1920x1080.
import test from 'node:test';
import assert from 'node:assert/strict';
import { listaMaestra, argumentos, CALIDADES } from '../src/media/hls.ts';

const info = (width, height) => ({ video: { width, height, codec: 'hevc', fps: 24, hdr: null }, audio: [], duration: 100 });
const resoluciones = (txt) => [...txt.matchAll(/RESOLUTION=(\d+x\d+)/g)].map((m) => m[1]);
const alta = CALIDADES.find((c) => c.nombre === 'alta');
const filtro = (i) => {
  const a = argumentos({ fileId: 1, path: 'x.mkv', info: i, calidad: alta, audioStreamIndex: 1, audioOptions: { mode: 'normal' } }, 0, '.');
  return a[a.indexOf('-vf') + 1];
};

for (const [w, h, esperado] of [[3840, 1600, '1920x800'], [3840, 2080, '1920x1040'], [3840, 2160, '1920x1080'], [1920, 1080, '1920x1080'], [1920, 1036, '1920x1036'], [1440, 1080, '1440x1080']]) {
  test(`${w}x${h}: el 1080p se anuncia y se recodifica a ${esperado}`, () => {
    assert.equal(resoluciones(listaMaestra(1, info(w, h), ''))[0], esperado);
    const [ancho, alto] = esperado.split('x');
    assert.match(filtro(info(w, h)), new RegExp(`(w=${ancho}:h=${alto}|scale=${ancho}:${alto})(:|$)`));
  });
}
test('con sonido envolvente, todas las variantes caben', () => {
  for (const r of resoluciones(listaMaestra(1, info(3840, 1600), '?surround=1', { codec: 'eac3' }))) assert.ok(Number(r.split('x')[0]) <= 1920, r);
});
test('el 720p de una panorámica se queda como estaba', () => {
  assert.equal(resoluciones(listaMaestra(1, info(3840, 1600), ''))[1], '1728x720');
});
