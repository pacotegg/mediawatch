/*
 * Cabeceras y créditos copiados de Plex: rellenan huecos, adelantan los detectados por texto y no tocan nada más. Con una base
 * de Plex falsa. Y la pausa de los lotes largos cuando alguien ve algo en Plex.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const datos = mkdtempSync(join(tmpdir(), 'mediawatch-test-'));
process.env.MEDIAWATCH_DATA_DIR = datos;
let estado = [];
const plexFalso = createServer((_, res) => res.end(JSON.stringify({ MediaContainer: { Metadata: estado.map((state) => ({ Player: { state } })) } })));
await new Promise((r) => plexFalso.listen(0, '127.0.0.1', r));
writeFileSync(join(datos, 'token.txt'), 'falso');
writeFileSync(join(datos, 'config.json'), JSON.stringify({ plexTokenFile: join(datos, 'token.txt'), plexBaseUrl: `http://127.0.0.1:${plexFalso.address().port}` }));

const { db } = await import('../src/db.ts');
await import('../src/scanner/dialogue.ts');
const { importarMarcasPlex } = await import('../src/media/marcas-plex.ts');
const ocupado = await import('../src/media/ocupado.ts');
const { mirarSiVenPlex } = await import('../src/media/plex.ts');

const rutaPlex = join(datos, 'plex.db');
const plex = new DatabaseSync(rutaPlex);
plex.exec(`CREATE TABLE tags (id INTEGER PRIMARY KEY, tag_type INTEGER); INSERT INTO tags VALUES (1, 12);
  CREATE TABLE taggings (metadata_item_id INTEGER, tag_id INTEGER, text TEXT, time_offset INTEGER, end_time_offset INTEGER);
  CREATE TABLE media_items (id INTEGER PRIMARY KEY, metadata_item_id INTEGER); CREATE TABLE media_parts (id INTEGER PRIMARY KEY, media_item_id INTEGER, file TEXT);`);
after(() => { plexFalso.close(); plex.close(); db.close(); try { rmSync(datos, { recursive: true, force: true }); } catch { /* temporal */ } });

db.exec("INSERT INTO libraries (id,name,path,kind) VALUES (1,'p','x','movie'),(2,'s','y','show')");
let n = 0;
const enPlex = (ruta, marcas) => {
  n++;
  plex.prepare('INSERT INTO media_items VALUES (?,?)').run(n, n);
  plex.prepare('INSERT INTO media_parts VALUES (?,?,?)').run(n, n, ruta);
  for (const [tipo, a, b] of marcas) plex.prepare('INSERT INTO taggings VALUES (?,1,?,?,?)').run(n, tipo, a * 1000, b * 1000);
};
const pelicula = (nombre, marcas, { rangos, metodo, frases = [] } = {}) => {
  const id = db.prepare("INSERT INTO items (library_id,kind,folder,title,search_title,scanned_at) VALUES (1,'movie',?,?,?,'x') RETURNING id").get(nombre, nombre, nombre).id;
  const f = db.prepare('INSERT INTO media_files (item_id,path,size,duration) VALUES (?,?,1,6000) RETURNING id').get(id, `E:\\P\\${nombre}.mkv`).id;
  if (rangos) db.prepare("INSERT INTO pelicula_creditos (item_id,rangos,escenas,metodo,created_at) VALUES (?,?,'[]',?,'x')").run(id, JSON.stringify(rangos), metodo);
  for (const s of frases) db.prepare('INSERT INTO dialogue (text, file_id, start_ms) VALUES (?,?,?)').run('hola', f, s * 1000);
  enPlex(`e:/p/${nombre}.mkv`, marcas);
  return () => ({ ...db.prepare('SELECT rangos, metodo, rangos_texto FROM pelicula_creditos WHERE item_id = ?').get(id) });
};
const C = (a, b = 6000) => ['credits', a, b];

const nueva = pelicula('nueva', [C(5500, 5700), C(5800)]);
const mirada = pelicula('mirada', [C(5500)], { rangos: [], metodo: 'texto-sube' });
const conDialogo = pelicula('dialogo', [C(5000)], { frases: [5100, 5200, 5300] });
const tarde = pelicula('tarde', [C(5500)], { rangos: [{ start_s: 5600, end_s: 6000 }], metodo: 'texto-sube', frases: [5400] });
const tardeSinComprobar = pelicula('sinsubs', [C(5500)], { rangos: [{ start_s: 5600, end_s: 6000 }], metodo: 'texto-sube' });
const capitulo = pelicula('capitulo', [C(5500)], { rangos: [{ start_s: 5600, end_s: 6000 }], metodo: 'capitulo', frases: [5400] });
const manual = pelicula('manual', [C(5500)], { rangos: [], metodo: 'manual' });
const serie = db.prepare("INSERT INTO items (library_id,kind,folder,title,search_title,scanned_at) VALUES (2,'show','s','S','s','x') RETURNING id").get().id;
const ep = [1, 2].map((e) => {
  const id = db.prepare("INSERT INTO episodes (show_id,season,episode,title) VALUES (?,1,?,'x') RETURNING id").get(serie, e).id;
  db.prepare('INSERT INTO media_files (episode_id,path,size,duration) VALUES (?,?,1,1500)').run(id, `E:\\S\\${e}.mkv`);
  enPlex(`E:\\S\\${e}.mkv`, [['intro', 10, 40], ['credits', 1400, 1500]]);
  return id;
});
db.prepare("INSERT INTO skip_ranges VALUES (?,'intro',12,50,3,'x')").run(ep[1]);

test('rellena lo que falta y no toca lo que ya estaba bien', () => {
  const r = importarMarcasPlex(rutaPlex);
  assert.deepEqual(r, { peliculasNuevas: 2, peliculasAdelantadas: 1, cabeceras: 1, creditos: 2, conDialogo: 1 });
  assert.deepEqual(JSON.parse(nueva().rangos), [{ start_s: 5500, end_s: 5700 }, { start_s: 5800, end_s: 6000 }]);
  assert.equal(mirada().metodo, 'plex');
  assert.equal(conDialogo().rangos, undefined, 'con diálogo detrás no son créditos');
  assert.equal(capitulo().metodo, 'capitulo');
  assert.equal(manual().metodo, 'manual');
  assert.equal(tardeSinComprobar().metodo, 'texto-sube');
  assert.equal(db.prepare("SELECT start_s FROM skip_ranges WHERE episode_id = ? AND kind = 'intro'").get(ep[1]).start_s, 12);
});

test('al adelantar el inicio se guarda el de antes', () => {
  assert.equal(JSON.parse(tarde().rangos)[0].start_s, 5500);
  assert.equal(JSON.parse(tarde().rangos_texto)[0].start_s, 5600);
});

test('repetirlo no cambia nada', () => {
  assert.deepEqual(importarMarcasPlex(rutaPlex), { peliculasNuevas: 0, peliculasAdelantadas: 0, cabeceras: 0, creditos: 0, conDialogo: 1 });
});

test('los lotes largos esperan con Plex reproduciendo, no con una pausa', async () => {
  estado = ['playing']; await mirarSiVenPlex();
  assert.equal(ocupado.hayAlguienViendoOPlex(), true);
  assert.equal(ocupado.hayAlguienViendo(), false, 'lo que pide una persona no se frena por Plex');
  estado = ['paused']; await mirarSiVenPlex();
  assert.equal(ocupado.hayAlguienViendoOPlex(), false);
});
