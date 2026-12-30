/**
 * Cabeceras y créditos que Plex ya tiene detectados (30/12/2026). Se leen de su base, en solo lectura, y se copian a la nuestra.
 *
 * Medido ese día: contra 186 películas con capítulo «End Credits», Plex se queda a 4 s de mediana (nuestro detector de texto, a 95).
 * Cuando falla es por adelantarse, y se nota en que sigue habiendo diálogo: Taxi Driver, 34 frases después; Bowling for Columbine, 44.
 * Por eso no se aceptan unos créditos con más de MAX_FRASES frases detrás.
 *
 * Solo rellena huecos y adelanta el inicio de los detectados por texto. Lo marcado a mano, los capítulos e IntroDB no se tocan.
 */
import { DatabaseSync } from 'node:sqlite';
import { db } from '../db.ts';
import './creditos-afinado.ts'; // crea pelicula_creditos con `rangos_texto`
import './intros.ts'; // crea skip_ranges
import { adelantarPrimerRango, type Tramo } from './creditos-afinado-puro.ts';

export const CONFIANZA_PLEX = 80;
const MAX_FRASES = 2;
/** Un adelanto mayor no se ha visto acertar: mismo límite que el del afinado por el primer negro. */
const MAX_ADELANTO_S = 300;

type Marca = { ruta: string; tipo: string; a: number; b: number };
const clave = (ruta: string) => ruta.replace(/\\/g, '/').toLowerCase();
const redondo = (s: number) => Math.round(s * 10) / 10;

export type ResultadoMarcas = { peliculasNuevas: number; peliculasAdelantadas: number; cabeceras: number; creditos: number; conDialogo: number };

export function importarMarcasPlex(rutaPlexDb: string): ResultadoMarcas {
  const r: ResultadoMarcas = { peliculasNuevas: 0, peliculasAdelantadas: 0, cabeceras: 0, creditos: 0, conDialogo: 0 };
  const plex = new DatabaseSync(rutaPlexDb, { readOnly: true });
  const marcas = new Map<string, Marca[]>();
  try {
    plex.exec('PRAGMA busy_timeout = 5000;');
    // Una ficha con varias versiones no dice de cuál son las marcas: se salta.
    const filas = plex.prepare(`
      SELECT mp.file AS ruta, g.text AS tipo, g.time_offset / 1000.0 AS a, g.end_time_offset / 1000.0 AS b
        FROM taggings g JOIN tags t ON t.id = g.tag_id AND t.tag_type = 12
        JOIN media_items mi ON mi.metadata_item_id = g.metadata_item_id
        JOIN media_parts mp ON mp.media_item_id = mi.id
       WHERE g.text IN ('intro', 'credits')
         AND (SELECT COUNT(*) FROM media_items x JOIN media_parts y ON y.media_item_id = x.id WHERE x.metadata_item_id = g.metadata_item_id) = 1
       ORDER BY g.time_offset`).all() as Marca[];
    for (const m of filas) {
      const lista = marcas.get(clave(m.ruta));
      if (lista) lista.push(m); else marcas.set(clave(m.ruta), [m]);
    }
  } finally {
    plex.close();
  }

  // De una vez: `dialogue` es un índice de texto, y buscar en él fichero a fichero lo recorre entero cada vez.
  const frases = new Map<number, number[]>();
  const hayDialogos = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'dialogue'").get();
  for (const f of (hayDialogos ? db.prepare('SELECT file_id AS f, start_ms / 1000.0 AS s FROM dialogue').all() : []) as { f: number; s: number }[]) {
    const lista = frases.get(f.f);
    if (lista) lista.push(f.s); else frases.set(f.f, [f.s]);
  }
  const frasesTras = (file: number, s: number) => frases.get(file)?.filter((x) => x > s + 15).length ?? null;

  const ficheros = db.prepare(`
    SELECT f.id, f.path, f.duration AS dur, f.item_id AS item, f.episode_id AS ep, c.rangos, c.metodo,
           EXISTS (SELECT 1 FROM skip_ranges s WHERE s.episode_id = f.episode_id AND s.kind = 'intro') AS conIntro,
           EXISTS (SELECT 1 FROM skip_ranges s WHERE s.episode_id = f.episode_id AND s.kind = 'credits') AS conCreditos
      FROM media_files f LEFT JOIN items i ON i.id = f.item_id LEFT JOIN pelicula_creditos c ON c.item_id = f.item_id
     WHERE f.duration > 0 AND (f.episode_id IS NOT NULL OR (i.kind = 'movie' AND f.duration >= 1200))`)
    .all() as { id: number; path: string; dur: number; item: number | null; ep: number | null; rangos: string | null; metodo: string | null; conIntro: number; conCreditos: number }[];

  const tramo = db.prepare('INSERT INTO skip_ranges (episode_id, kind, start_s, end_s, confidence, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING');
  const nueva = db.prepare(`INSERT INTO pelicula_creditos (item_id, rangos, escenas, metodo, created_at) VALUES (?,?,'[]','plex',?)
                            ON CONFLICT(item_id) DO UPDATE SET rangos = excluded.rangos, metodo = 'plex', created_at = excluded.created_at
                            WHERE pelicula_creditos.rangos IN ('[]', '') AND pelicula_creditos.metodo != 'manual'`);
  // El rango de antes queda en `rangos_texto`: es lo que permite deshacerlo.
  const adelantar = db.prepare("UPDATE pelicula_creditos SET rangos_texto = COALESCE(rangos_texto, rangos), rangos = ?, metodo = 'plex' WHERE item_id = ?");
  const ahora = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const f of ficheros) {
      const suyas = marcas.get(clave(f.path));
      if (!suyas) continue;
      const intro = suyas.find((m) => m.tipo === 'intro');
      if (f.ep && intro && !f.conIntro && intro.b - intro.a >= 5 && intro.b <= f.dur * 0.5) {
        r.cabeceras += Number(tramo.run(f.ep, 'intro', redondo(intro.a), redondo(intro.b), CONFIANZA_PLEX, ahora).changes);
      }

      const creditos = suyas.filter((m) => m.tipo === 'credits' && m.b - m.a >= 5 && m.a > f.dur * 0.5)
        .map((m) => ({ start_s: redondo(m.a), end_s: redondo(Math.min(m.b, f.dur)) }));
      if (!creditos.length || (f.ep && f.conCreditos)) continue;
      const guardados = f.rangos ? (JSON.parse(f.rangos) as Tramo[]) : [];
      const inicio = guardados.length ? Math.min(...guardados.map((x) => x.start_s)) : null;
      const adelanto = inicio === null ? 0 : inicio - creditos[0].start_s;
      if (inicio !== null && !(f.metodo?.startsWith('texto-sube') && adelanto > 10 && adelanto <= MAX_ADELANTO_S)) continue;

      const detras = frasesTras(f.id, creditos[0].start_s);
      if (detras !== null && detras > MAX_FRASES) { r.conDialogo++; continue; }
      if (f.ep) r.creditos += Number(tramo.run(f.ep, 'credits', creditos[0].start_s, creditos.at(-1)!.end_s, CONFIANZA_PLEX, ahora).changes);
      else if (inicio === null) r.peliculasNuevas += Number(nueva.run(f.item, JSON.stringify(creditos), ahora).changes);
      // Sin subtítulos no hay con qué comprobarlo: lo que ya había se queda como estaba.
      else if (detras !== null) r.peliculasAdelantadas += Number(adelantar.run(JSON.stringify(adelantarPrimerRango(guardados, creditos[0].start_s)), f.item).changes);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return r;
}
