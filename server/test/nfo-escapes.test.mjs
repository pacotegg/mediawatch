/* 23/12/2026: 23 sinopsis enseñaban «&#13;» en la tele: el .nfo trae el escape puesto dos veces. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNfoTexto } from '../src/scanner/nfo.ts';

const leer = (t) => parseNfoTexto(`<movie><title>Tom &amp; Jerry</title><plot>${t}</plot></movie>`);

test('el escape doble no llega a la pantalla', () => {
  assert.equal(leer('Una.&amp;#13;&amp;#13;\nDos').plot, 'Una.\nDos');
  assert.equal(leer('Una &amp;#8211; dos, &amp;amp; tres').plot, 'Una – dos, & tres');
});
test('lo normal se queda igual', () => {
  assert.equal(leer('R&amp;B #1; 5 &lt; 6').plot, 'R&B #1; 5 < 6');
  assert.equal(leer('x').title, 'Tom & Jerry');
});
