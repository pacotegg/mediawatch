/**
 * Pasa las carpetas con edicion al formato de Plex y corrige los anos que Plex no reconocia (18/12/2026).
 *
 *   node src/cli/nombres-plex.ts              ENSAYO: enseña que se renombraria, no toca nada
 *   node src/cli/nombres-plex.ts --aplicar    renombra en E: (carpeta y ficheros), actualiza la base y reescribe el .nfo
 *
 * Usa las mismas funciones que la pestaña «Al dia» (`ponerAlDiaUno`): conserva el id de cada fichero, deshace si falla la base y no borra nada.
 * Se niega a aplicar si alguien esta viendo algo. Los anos solo se corrigen en la lista ANIOS (comprobados contra TMDb y contra Plex).
 */
import { appendFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { db } from '../db.ts';
import { DATA_DIR } from '../config.ts';
import { edicionDeNombre } from '../scanner/ediciones.ts';
import { planDe, ponerAlDiaUno } from '../scanner/gestor.ts';
import { tmdbGet } from '../scanner/tmdb.ts';

const aplicar = process.argv.includes('--aplicar');
/** tmdb_id -> ano real. Solo los que Plex NO identificaba por el ano del nombre (anios-tmdb.ts lista todos los que difieren). */
const ANIOS: Record<string, number> = { '914': 1940, '16306': 1973, '11782': 1992, '13820': 1984 };
/** Ediciones que se corrigen de paso: id de TMDb -> edicion. */
const EDICIONES: Record<string, string> = { '299534': 'Encore' };

const log = join(DATA_DIR, 'nombres-plex.log');
const di = (s: string) => { console.log(s); if (aplicar) appendFileSync(log, `${new Date().toISOString()} ${s}\n`); };

if (aplicar) {
  const min = (Date.now() - statSync(join(DATA_DIR, 'actividad.timestamp')).mtimeMs) / 60000;
  if (min < 10 && !process.argv.includes('--forzar')) { console.error(`Alguien ha visto algo hace ${min.toFixed(1)} min: no se aplica.`); process.exit(2); }
}

type Fila = { id: number; title: string; year: number | null; folder: string; tmdb_id: string | null; edicion: string | null };
const filas = db.prepare("SELECT id, title, year, folder, tmdb_id, edicion FROM items WHERE kind = 'movie' AND folder NOT GLOB '*.[mM][kKpP][vV4]'").all() as Fila[];
const encargos: { f: Fila; anio?: number; edicion?: string }[] = [];
for (const f of filas) {
  const nom = basename(f.folder);
  const anio = f.tmdb_id && ANIOS[f.tmdb_id] && ANIOS[f.tmdb_id] !== f.year ? ANIOS[f.tmdb_id] : undefined;
  const edicion = f.tmdb_id && EDICIONES[f.tmdb_id] && /\{edition-|ultimate/i.test(nom) ? EDICIONES[f.tmdb_id] : undefined;
  const viejo = !/\{edition-/.test(nom) && edicionDeNombre(nom, f.title) !== null;
  if (anio || edicion || viejo) encargos.push({ f, anio, edicion });
}
di(`${aplicar ? 'APLICAR' : 'ENSAYO'}: ${encargos.length} peliculas (${encargos.filter((e) => e.anio).length} con ano corregido, ${encargos.filter((e) => e.edicion).length} con edicion corregida)`);

let ok = 0, mal = 0, sinCambio = 0;
for (const { f, anio, edicion } of encargos) {
  if (anio && aplicar) {
    const r = await tmdbGet<{ release_date?: string | null }>(`/movie/${f.tmdb_id}`);
    db.prepare('UPDATE items SET year = ?, premiered = COALESCE(?, premiered) WHERE id = ?').run(anio, r.release_date || null, f.id);
  }
  if (!aplicar) {
    // Ensayo sin escribir NADA en la base: el plan se calcula con el ano actual y, si cambia, se dice aparte.
    const p = await planDe({ id: f.id, ...(edicion ? { edicion } : {}) });
    const carpeta = p.pasos.find((s) => s.tipo === 'carpeta');
    if (!p.pasos.length) sinCambio++;
    if (p.avisos.length || !p.pasos.length || anio || edicion) di(`  ${f.title}${anio ? ` (ano ${f.year} -> ${anio})` : ''}${edicion ? ` (edicion -> ${edicion})` : ''}: ${carpeta ? `${basename(carpeta.desde)}  ->  ${basename(carpeta.final)}` : '(sin cambio de carpeta)'}${p.avisos.length ? `  AVISO: ${p.avisos.join(' · ')}` : ''}`);
    else ok++;
    continue;
  }
  const r = await ponerAlDiaUno({ id: f.id, ...(edicion ? { edicion } : {}) });
  if (r.ok) { ok++; di(`  OK  ${f.title}: ${r.movidos} movidos, ${r.nfo} nfo`); } else { mal++; di(`  FALLO ${f.title}: ${r.error}`); }
}
di(`${aplicar ? 'Hecho' : 'Ensayo'}: ${ok} bien, ${mal} con fallo, ${sinCambio} sin cambio`);
