/*
 * Cada escaneo borraba los subtítulos externos y los volvía a crear con otro id. El desfase guardado (`sub_offsets`) y la
 * elección del perfil (`progress.subtitle_track`) van por `external-<id>`, así que se perdían: el 23/12/2026 las 4
 * elecciones y el único desfase guardados apuntaban a filas que ya no existían.
 * Hacen falta dos películas: con una sola SQLite reutiliza el mismo id al volver a crear la fila y el fallo no se ve.
 * Biblioteca falsa en una carpeta temporal; datos temporales.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const datos = mkdtempSync(join(tmpdir(), 'mediawatch-externos-'));
process.env.MEDIAWATCH_DATA_DIR = datos;
const { scanLibrary } = await import('../src/scanner/scan.ts');
const { db } = await import('../src/db.ts');

const raiz = join(datos, 'peliculas');
const lib = { name: 'Pelis', path: raiz, kind: 'movie' };
const carpeta = join(raiz, 'Pelicula (2000)');
const SRT = '1\n00:00:01,000 --> 00:00:02,000\nhola\n';
const poner = (nombre) => writeFileSync(join(carpeta, nombre), SRT);
const externos = () => db.prepare("SELECT id, language, forced, external FROM sub_tracks WHERE external LIKE '%Pelicula (2000)%' ORDER BY external").all();
const idDe = (final) => externos().find((s) => s.external.endsWith(final))?.id;

before(async () => {
  for (const n of ['Pelicula (2000)', 'Vecina (2001)']) {
    mkdirSync(join(raiz, n), { recursive: true });
    const fd = openSync(join(raiz, n, `${n}.mkv`), 'w');
    ftruncateSync(fd, 6 * 1024 * 1024);
    closeSync(fd);
  }
  writeFileSync(join(raiz, 'Vecina (2001)', 'Vecina (2001).es.srt'), SRT);
  poner('Pelicula (2000).en.srt');
  poner('Pelicula (2000).es.srt');
  await scanLibrary(lib);
});
after(() => { try { db.close(); } catch { /* ya cerrada */ } rmSync(datos, { recursive: true, force: true }); });

for (const medido of [0, 1]) {
  test(`el subtítulo externo conserva su id entre escaneos (medido = ${medido})`, async () => {
    db.prepare('UPDATE media_files SET probed = ?').run(medido);
    const antes = externos();
    assert.equal(antes.length, 2);
    await scanLibrary(lib);
    await scanLibrary(lib);
    assert.deepEqual(externos(), antes);
  });
}

test('uno nuevo, uno renombrado y uno retirado no mueven a los demás', async () => {
  const es = idDe('.es.srt');
  poner('Pelicula (2000).fr.srt');
  await scanLibrary(lib);
  assert.equal(externos().length, 3);
  assert.equal(idDe('.es.srt'), es);
  renameSync(join(carpeta, 'Pelicula (2000).en.srt'), join(carpeta, 'Pelicula (2000).en.forced.srt'));
  rmSync(join(carpeta, 'Pelicula (2000).fr.srt'));
  await scanLibrary(lib);
  assert.deepEqual(externos().map((s) => [s.language, s.forced]), [['eng', 1], ['spa', 0]]);
  assert.equal(idDe('.es.srt'), es);
});

test('una fila repetida de la misma ruta se queda en una sola', async () => {
  const [uno] = externos();
  const fileId = db.prepare("SELECT id FROM media_files WHERE path LIKE '%Pelicula (2000).mkv'").get().id;
  db.prepare('INSERT INTO sub_tracks (file_id, language, forced, external) VALUES (?,?,?,?)').run(fileId, uno.language, uno.forced, uno.external);
  await scanLibrary(lib);
  assert.equal(externos().length, 2);
  assert.equal(externos()[0].id, uno.id);
});
