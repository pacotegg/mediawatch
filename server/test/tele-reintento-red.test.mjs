/*
 * Un corte de conexión no es un fichero que la tele no entiende: se reintenta en el mismo modo (directo) las dos primeras
 * veces. El 12/12/2026 la tele se pasó a «convertido» el resto de Intercambiados por un congelón de 20 s del servidor.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { pasarAConvertir } = await import('../../tv/src/reintento.ts');

test('un fallo de conexión se reintenta en directo las dos primeras veces', () => {
  const m = 'No se pudo preparar el vídeo: prepare: InvalidAccessError: PLAYER_ERROR_CONNECTION_FAILED';
  assert.equal(pasarAConvertir(m, 1), false);
  assert.equal(pasarAConvertir(m, 2), false);
  assert.equal(pasarAConvertir(m, 3), true);
});

test('un fallo del fichero pasa a convertido a la primera, como antes', () => {
  assert.equal(pasarAConvertir('AVPlay: PLAYER_ERROR_NOT_SUPPORTED_FILE', 1), true);
  assert.equal(pasarAConvertir('AVPlay: PLAYER_ERROR_INVALID_OPERATION', 1), true);
});
