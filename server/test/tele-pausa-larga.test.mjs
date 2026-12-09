/*
 * Tras una pausa larga el servidor ya ha cerrado el flujo (20 min sin leer, `routes/play.ts`) y AVPlay, al agotar su
 * búfer, volvía a pedir el fichero desde el principio y sin sonido (visto en la tele el 07/12/2026). Reanudar tiene que
 * reabrir en la posición en la que estaba, no darle al play sobre la conexión muerta.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

let plays = 0;
let estado = 'PLAYING';
globalThis.window = { webapis: { avplay: {
  play() { plays++; estado = 'PLAYING'; },
  pause() { estado = 'PAUSED'; },
  stop() {}, close() { estado = 'NONE'; },
  getState: () => estado,
  getCurrentTime: () => 361_000,
} } };
const { Reproductor } = await import('../../tv/src/player.ts');

function preparar(t) {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  plays = 0; estado = 'PLAYING';
  const r = new Reproductor({});
  const reaperturas = [];
  r.alReanudarTarde = (s) => reaperturas.push(s);
  return { r, reaperturas };
}

test('tras 24 minutos en pausa, reanudar reabre donde iba', (t) => {
  const { r, reaperturas } = preparar(t);
  r.alternarPausa();
  t.mock.timers.tick(24 * 60_000);
  r.alternarPausa();
  assert.deepEqual(reaperturas, [361]);
  assert.equal(plays, 0);
});

test('una pausa corta reanuda sin reabrir', (t) => {
  const { r, reaperturas } = preparar(t);
  r.pausar();
  t.mock.timers.tick(5 * 60_000);
  r.reproducir();
  assert.deepEqual(reaperturas, []);
  assert.equal(plays, 1);
});

test('pulsar pausa otra vez no reinicia la cuenta, y cerrar la borra', (t) => {
  const { r, reaperturas } = preparar(t);
  r.pausar();
  t.mock.timers.tick(10 * 60_000);
  r.pausar();
  t.mock.timers.tick(10 * 60_000);
  r.reproducir();
  assert.deepEqual(reaperturas, [361]);
  r.pausar();
  t.mock.timers.tick(30 * 60_000);
  r.cerrar();
  r.reproducir();
  assert.equal(reaperturas.length, 1);
});
