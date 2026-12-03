import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Modo portable con datos propios: historialUsuario/resumenUsuario leen `playbacks` de verdad,
// y sin esto dependerían de la BD real de este equipo.
process.env.MEDIAWATCH_DATA_DIR = mkdtempSync(join(tmpdir(), 'mediawatch-test-'));
const { db } = await import('../src/db.ts');
const { historialUsuario, resumenUsuario } = await import('../src/media/historial-visionado.ts');

db.prepare("INSERT INTO libraries (id, name, path, kind) VALUES (1, 'Peliculas', 'E:\\Peliculas', 'movie')").run();
db.prepare("INSERT INTO libraries (id, name, path, kind) VALUES (2, 'Series', 'E:\\Series', 'show')").run();
db.prepare("INSERT INTO users (id, name, is_admin, created_at) VALUES (1, 'Paco', 0, '2026-01-01')").run();

db.prepare(
  "INSERT INTO items (id, library_id, kind, folder, title, search_title, scanned_at) VALUES (1, 1, 'movie', 'E:\\Peliculas\\Logan', 'Logan', 'logan', '2026-01-01')",
).run();
db.prepare("INSERT INTO genres (id, name) VALUES (1, 'Acción'), (2, 'Comedia')").run();
db.prepare('INSERT INTO item_genres (item_id, genre_id) VALUES (1, 1)').run();

db.prepare(
  "INSERT INTO items (id, library_id, kind, folder, title, search_title, scanned_at) VALUES (2, 2, 'show', 'E:\\Series\\Serie', 'Una Serie', 'una serie', '2026-01-01')",
).run();
db.prepare('INSERT INTO item_genres (item_id, genre_id) VALUES (2, 2)').run();
db.prepare("INSERT INTO episodes (id, show_id, season, episode, title) VALUES (1, 2, 1, 1, 'Piloto')").run();
db.prepare("INSERT INTO episodes (id, show_id, season, episode, title) VALUES (2, 2, 1, 2, 'Segundo')").run();

const pb = db.prepare(
  `INSERT INTO playbacks (user_id, item_id, episode_id, started_at, updated_at, position, seconds, duration, finished)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
);
// Película terminada, de tarde.
pb.run(1, 1, null, '2026-01-10T16:00:00.000Z', '2026-01-10T16:00:00.000Z', 6300, 6300, 6300, 1);
// Dos episodios de la misma serie el mismo día (maratón) y terminados.
pb.run(1, 2, 1, '2026-01-11T21:00:00.000Z', '2026-01-11T21:00:00.000Z', 1500, 1500, 1500, 1);
pb.run(1, 2, 2, '2026-01-11T22:00:00.000Z', '2026-01-11T22:00:00.000Z', 1500, 1500, 1500, 1);

test('historialUsuario: devuelve filas ordenadas por fecha descendente con datos del ítem', () => {
  const filas = historialUsuario(1, 50, 0);
  assert.equal(filas.length, 3);
  assert.equal(filas[0].titulo, 'Una Serie');
  assert.equal(filas[0].tituloEpisodio, 'Segundo');
  assert.equal(filas[2].titulo, 'Logan');
});

test('historialUsuario: solo trae lo del usuario pedido', () => {
  assert.equal(historialUsuario(999, 50, 0).length, 0);
});

test('resumenUsuario: cuenta películas/series/episodios y detecta el maratón', () => {
  const r = resumenUsuario(1);
  assert.equal(r.peliculas, 1);
  assert.equal(r.series, 1);
  assert.equal(r.episodios, 2);
  assert.equal(r.horasVistas, Math.round(((6300 + 1500 + 1500) / 3600) * 10) / 10);
  assert.ok(r.curiosidades.maraton);
  assert.equal(r.curiosidades.maraton.episodios, 2);
  assert.equal(r.curiosidades.maraton.titulo, 'Una Serie');
});

test('resumenUsuario: sin reproducciones no revienta y da ceros', () => {
  const r = resumenUsuario(999);
  assert.equal(r.peliculas, 0);
  assert.equal(r.curiosidades.maraton, null);
  assert.equal(r.curiosidades.generoFavorito, null);
});

// Va la última: añade reproducciones y cambiaría las cifras de las anteriores.
test('resumenUsuario: «lo más visto» cuenta las veces terminadas, por título', () => {
  pb.run(1, 1, null, '2026-01-12T16:00:00.000Z', '2026-01-12T16:00:00.000Z', 6300, 6300, 6300, 1);
  // Una sesión a medias no cuenta como otra vez, aunque venga marcada como terminada (volver a abrir algo ya visto la marca).
  pb.run(1, 1, null, '2026-01-13T16:00:00.000Z', '2026-01-13T16:00:00.000Z', 600, 600, 6300, 0);
  pb.run(1, 1, null, '2026-01-14T16:00:00.000Z', '2026-01-14T16:00:00.000Z', 1900, 1900, 6300, 1);
  // Ni una reanudación de 0 s ya al final.
  pb.run(1, 1, null, '2026-01-15T16:00:00.000Z', '2026-01-15T16:00:00.000Z', 6290, 0, 6300, 1);
  const m = resumenUsuario(1).masVistos;
  assert.equal(m.length, 2);
  assert.deepEqual(
    m.map((x) => [x.titulo, x.veces, x.episodios]),
    [['Logan', 2, null], ['Una Serie', 2, 2]],
  );
  assert.equal(m[0].itemId, 1);
  assert.equal(m[0].ultima, '2026-01-12T16:00:00.000Z');
});
