/**
 * Peliculas cuyo ano (el de la carpeta y el .nfo) no es el de su ficha de TMDb. SOLO LECTURA: no toca la base, ni el disco, ni Plex.
 *
 * Por que: el .nfo de tMM llevaba la fecha de un reestreno («El gran dictador (1976)», es de 1940) y la carpeta se nombro con ese ano;
 * Plex busca con el ano del nombre y dejaba la pelicula sin identificar (18/12/2026). El ano que vale es `release_date` de TMDb.
 *
 *   node src/cli/anios-tmdb.ts          informe en pantalla y en data/anios-tmdb.json
 */
import { DatabaseSync } from 'node:sqlite';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmdbGet } from '../scanner/tmdb.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const db = new DatabaseSync(join(ROOT, 'data', 'tvwatch.db'), { readOnly: true });
db.exec('PRAGMA busy_timeout = 10000');

const filas = db.prepare("SELECT id, title, year, folder, tmdb_id FROM items WHERE kind = 'movie' AND tmdb_id GLOB '[0-9]*' ORDER BY id").all() as { id: number; title: string; year: number | null; folder: string; tmdb_id: string }[];
const distintos: { id: number; titulo: string; anioActual: number | null; anioTmdb: number; tmdb: string; carpeta: string }[] = [];
let sinFecha = 0;
let fallos = 0;
for (const f of filas) {
  try {
    const r = await tmdbGet<{ release_date?: string | null }>(`/movie/${f.tmdb_id}`);
    const a = Number(r.release_date?.slice(0, 4));
    if (!a) { sinFecha++; continue; }
    if (a !== f.year) distintos.push({ id: f.id, titulo: f.title, anioActual: f.year, anioTmdb: a, tmdb: f.tmdb_id, carpeta: f.folder });
  } catch {
    fallos++;
  }
}
const salida = join(ROOT, 'data', 'anios-tmdb.json');
writeFileSync(salida, JSON.stringify(distintos, null, 1));
console.log(`Peliculas con id de TMDb: ${filas.length} · con otro ano: ${distintos.length} · sin fecha en TMDb: ${sinFecha} · fallos de red: ${fallos}`);
for (const d of distintos) console.log(`  ${d.anioActual} -> ${d.anioTmdb}  ${d.titulo}  [${d.tmdb}]`);
console.log(`Guardado en ${salida}`);
