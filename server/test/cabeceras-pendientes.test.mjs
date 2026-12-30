/*
 * Qué temporadas analiza la detección de cabeceras: las que tienen algo por saber, aunque la serie ya tuviera tramos, y sin
 * repetir lo que ya se miró sin resultado. Y la regla de las cabeceras cortas de intros.py.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const datos = mkdtempSync(join(tmpdir(), 'mediawatch-test-'));
process.env.MEDIAWATCH_DATA_DIR = datos;
process.env.MEDIAWATCH_PYTHON = join(datos, 'no-hay-python.exe');
const { db } = await import('../src/db.ts');
const intros = await import('../src/media/intros.ts');
after(() => { db.close(); try { rmSync(datos, { recursive: true, force: true }); } catch { /* temporal */ } });

db.exec("INSERT INTO libraries (id,name,path,kind) VALUES (1,'t','x','show')");
const serie = db.prepare("INSERT INTO items (library_id, kind, folder, title, search_title, scanned_at) VALUES (1,'show','s','Serie','serie','x') RETURNING id").get().id;
const episodio = (t, e) => {
  const id = db.prepare('INSERT INTO episodes (show_id, season, episode, title) VALUES (?,?,?,?) RETURNING id').get(serie, t, e, 'x').id;
  db.prepare('INSERT INTO media_files (episode_id, path, size, duration, probed) VALUES (?,?,?,?,1)').run(id, `X:/T${t}E${e}.mkv`, 1000, 1500);
  return id;
};
const tramo = (id, kind) => db.prepare("INSERT INTO skip_ranges VALUES (?,?,10,40,85,'x')").run(id, kind);
for (const e of [1, 2]) { const id = episodio(1, e); tramo(id, 'intro'); tramo(id, 'credits'); }

const terminar = async () => { for (let i = 0; i < 100 && intros.job.running; i++) await new Promise((r) => setTimeout(r, 50)); };

test('con todo sabido no hay nada que mirar', async () => {
  intros.detectarTodas();
  assert.equal(intros.job.total, 0);
  await terminar();
});

test('una temporada nueva de una serie que ya tenía tramos se analiza', async () => {
  episodio(2, 1); episodio(2, 2);
  intros.detectarTodas();
  assert.equal(intros.job.total, 1);
  await terminar();
  assert.deepEqual(intros.temporadasPendientes()[0].temporadas, [{ season: 2, tipos: ['cabecera', 'creditos'] }]);
  assert.deepEqual({ ...intros.coberturaTramos() }, { episodios: 4, cabeceras: 2, creditos: 2 });
});

test('lo que ya se miró sin resultado no se repite, salvo que cambie el fichero', async () => {
  const { apuntarAnalisis } = await import('../src/media/analisis.ts');
  const ficheros = db.prepare("SELECT path, size FROM media_files WHERE path LIKE 'X:/T2%'").all();
  apuntarAnalisis('cabecera', ficheros);
  apuntarAnalisis('creditos', ficheros);
  assert.equal(intros.temporadasPendientes().length, 0);
  db.exec("UPDATE media_files SET size = 2000 WHERE path = 'X:/T2E1.mkv'");
  assert.equal(intros.temporadasPendientes().length, 1);
});

const guiones = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts');
const python = ['python', 'python3'].find((p) => spawnSync(p, ['-c', 'import numpy'], { stdio: 'ignore' }).status === 0);
test('una cabecera corta vale solo si dos pares coinciden en el sitio', { skip: !python && 'no hay python con numpy' }, () => {
  const casos = { corta: [[124, 10], [122.5, 9.8], [400, 6]], unSoloPar: [[124, 10]], azar: [[60, 6], [300, 6.5]], logotipo: [[0, 7], [0, 7]], larga: [[113, 18]] };
  const r = spawnSync(python, ['-c',
    `import sys,json;sys.path.insert(0,${JSON.stringify(guiones)});import intros;print(json.dumps({k:intros.elegir(v,12.0,True) for k,v in json.loads(sys.argv[1]).items()}))`,
    JSON.stringify(casos)], { encoding: 'utf8' });
  const s = JSON.parse(r.stdout);
  assert.equal(Math.round(s.corta[0]), 123);
  assert.equal(s.corta[2], 2);
  assert.equal(s.unSoloPar, null);
  assert.equal(s.azar, null);
  assert.equal(s.logotipo, null);
  assert.deepEqual(s.larga, [113, 18, 1]);
});
