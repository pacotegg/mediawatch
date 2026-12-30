import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
// `config` hace falta para `config.python`: sin este import la deteccion
// reventaba con «config is not defined» en cuanto se lanzaba.
import { ROOT, config } from '../config.ts';
import { db } from '../db.ts';
import { apuntarAnalisis, sinAnalizar } from './analisis.ts';
import { esperarSiHayAlguienViendo, hayAlguienViendoOPlex } from './ocupado.ts';

const run = promisify(execFile);
const SCRIPT = join(ROOT, 'server', 'scripts', 'intros.py');

db.exec(`
CREATE TABLE IF NOT EXISTS skip_ranges (
  episode_id INTEGER NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  start_s    REAL NOT NULL,
  end_s      REAL NOT NULL,
  confidence INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (episode_id, kind)
);
`);

export type SkipRange = { kind: string; start_s: number; end_s: number; confidence: number };

/**
 * Los tramos de un episodio. `conResumen`: los clientes que saben qué es un resumen (`recap`) lo piden; a los que
 * no, no se les manda, para que no lo rotulen «Saltar cabecera» o «Saltar créditos».
 */
export const skipRangesFor = (episodeId: number, conResumen = false): SkipRange[] =>
  (db.prepare('SELECT kind, start_s, end_s, confidence FROM skip_ranges WHERE episode_id = ?').all(episodeId) as SkipRange[])
    .filter((r) => conResumen || r.kind !== 'recap');

export type DetectionJob = {
  running: boolean;
  showId: number | null;
  showTitle: string;
  season: number | null;
  kind: string;
  found: number;
  error: string | null;
  finishedAt: string | null;
  /** Series pendientes y hechas cuando se recorre la biblioteca entera. */
  total: number;
  hechas: number;
  parando: boolean;
  /** En pausa porque hay alguien viendo algo. */
  esperando: boolean;
};

export const job: DetectionJob = {
  running: false, showId: null, showTitle: '', season: null, kind: '', found: 0, error: null, finishedAt: null,
  total: 0, hechas: 0, parando: false, esperando: false,
};

/** Corta el recorrido en cuanto termine la temporada que este analizando. */
export function pararDeteccion() {
  if (!job.running) return false;
  job.parando = true;
  return true;
}

type Detected = { episodeId: number; tipo: string; startS: number; endS: number; confianza: number };

/** `soloFaltan`: guarda solo lo que no se sabía; un tramo que ya estaba (de IntroDB, puesto a mano) no se toca. */
async function detectSeason(showId: number, season: number, kind: 'cabecera' | 'creditos', soloFaltan = false): Promise<number> {
  const episodes = db
    .prepare(`SELECT e.id AS episodeId, f.path, f.size, f.duration
              FROM episodes e JOIN media_files f ON f.episode_id = e.id
              WHERE e.show_id = ? AND e.season = ? ORDER BY e.episode`)
    .all(showId, season) as { episodeId: number; path: string; size: number | null; duration: number | null }[];

  if (episodes.length < 2) return 0;

  const dir = mkdtempSync(join(tmpdir(), 'cineteca-intros-'));
  const listPath = join(dir, 'episodes.json');
  writeFileSync(listPath, JSON.stringify(episodes), 'utf8');

  try {
    let stdout: string;
    try {
      ({ stdout } = await run(config.python, [SCRIPT, '--ficheros', listPath, '--modo', kind], {
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
        timeout: 60 * 60_000,
      }));
    } catch (err) {
      /*
       * intros.py sale con codigo 1 en dos casos que no son lo mismo: una
       * averia, y «aqui no hay nada que medir» -temporadas de dos episodios de
       * siete minutos, dibujos cortos-. Y el motivo lo escribe en **stdout**,
       * no en stderr, asi que sin leerlo aqui en `server.err` quedaban 19
       * lineas de «Command failed» sin razon, que es justo el fichero al que
       * manda mirar el CLAUDE.md cuando algo falla de verdad. Reproducido el
       * 29/09/2026 con «Vaca y Pollo» temporada 0: {"error": "no se pudieron
       * sacar huellas suficientes"}.
       */
      const salida = String((err as { stdout?: string }).stdout ?? '').trim();
      const ultima = salida.split('\n').pop() ?? '';
      let motivo = '';
      try {
        motivo = String((JSON.parse(ultima) as { error?: string }).error ?? '');
      } catch {
        motivo = ultima;
      }
      // Sin motivo legible es una averia de verdad: que suba y se registre.
      if (!motivo) throw err;
      console.log(`[cabeceras] ${kind} sin resultado en temporada ${season}: ${motivo}`);
      apuntarAnalisis(kind, episodes);
      return 0;
    }

    const parsed = JSON.parse(stdout.trim().split('\n').pop() ?? '[]');
    if (!Array.isArray(parsed)) return 0;

    const insert = db.prepare(`INSERT INTO skip_ranges (episode_id, kind, start_s, end_s, confidence, created_at)
                               VALUES (?,?,?,?,?,?)
                               ON CONFLICT(episode_id, kind) ${soloFaltan ? 'DO NOTHING' : `DO UPDATE SET
                                 start_s = excluded.start_s, end_s = excluded.end_s,
                                 confidence = excluded.confidence, created_at = excluded.created_at`}`);
    const now = new Date().toISOString();
    let saved = 0;
    for (const r of parsed as Detected[]) {
      if (r.endS - r.startS < (kind === 'cabecera' ? 5 : 10)) continue;
      saved += Number(insert.run(r.episodeId, kind === 'cabecera' ? 'intro' : 'credits', r.startS, r.endS, r.confianza, now).changes);
    }
    apuntarAnalisis(kind, episodes);
    return saved;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * An intro is the only stretch of audio every episode of a season shares, so it
 * is found by fingerprinting each episode and looking for the longest run that
 * matches across pairs. Needs at least two episodes to compare.
 */
export function detectForShow(showId: number, kind: 'cabecera' | 'creditos') {
  if (job.running) throw new Error('Ya hay una detección en curso');

  const show = db.prepare('SELECT title FROM items WHERE id = ?').get(showId) as { title: string } | undefined;
  const seasons = db.prepare('SELECT DISTINCT season FROM episodes WHERE show_id = ? ORDER BY season').all(showId) as { season: number }[];

  Object.assign(job, {
    running: true, showId, showTitle: show?.title ?? '', season: null, kind, found: 0, error: null, finishedAt: null,
    total: 0, hechas: 0, parando: false,
  });

  queueMicrotask(async () => {
    try {
      for (const { season } of seasons) {
        // Sin esta comprobacion el boton de parar no hacia nada al analizar una
        // serie suelta: marcaba la bandera y este bucle seguia hasta el final.
        if (job.parando) break;
        job.season = season;
        job.found += await detectSeason(showId, season, kind);
      }
    } catch (err) {
      job.error = (err as Error).message;
    } finally {
      job.running = false;
      job.parando = false;
      job.finishedAt = new Date().toISOString();
    }
  });
}

type Pendiente = { id: number; title: string; temporadas: { season: number; tipos: ('cabecera' | 'creditos')[] }[] };

/**
 * Qué temporadas falta analizar, y de qué. Por episodio y no por serie: antes bastaba un solo tramo en una serie para no volver
 * a mirarla nunca, y las temporadas y episodios nuevos se quedaban sin cabecera para siempre (30/12/2026).
 */
export function temporadasPendientes(soloNuevas = true): Pendiente[] {
  const falta = (tipo: 'cabecera' | 'creditos', kind: string) =>
    `SUM(NOT EXISTS (SELECT 1 FROM skip_ranges r WHERE r.episode_id = e.id AND r.kind = '${kind}') AND ${sinAnalizar(tipo)})`;
  const filas = db
    .prepare(`SELECT s.id, s.title, e.season, ${falta('cabecera', 'intro')} AS cabecera, ${falta('creditos', 'credits')} AS creditos
                FROM items s JOIN episodes e ON e.show_id = s.id JOIN media_files f ON f.episode_id = e.id
               WHERE s.kind = 'show'
               GROUP BY s.id, e.season HAVING COUNT(DISTINCT e.id) >= 2
               ORDER BY s.title, s.id, e.season`)
    .all() as { id: number; title: string; season: number; cabecera: number; creditos: number }[];
  const series: Pendiente[] = [];
  for (const f of filas) {
    const tipos = (['cabecera', 'creditos'] as const).filter((t) => !soloNuevas || f[t] > 0);
    if (!tipos.length) continue;
    let serie = series[series.length - 1];
    if (!serie || serie.id !== f.id) series.push(serie = { id: f.id, title: f.title, temporadas: [] });
    serie.temporadas.push({ season: f.season, tipos });
  }
  return series;
}

/**
 * Recorre la biblioteca entera buscando cabecera y creditos.
 *
 * Es trabajo caro: hay que sacar la huella acustica de cada episodio con
 * ffmpeg, y son 3808. Por eso va serie a serie, en segundo plano, se puede
 * parar, y solo mira las temporadas con algo por saber: relanzarlo despues
 * de anadir una temporada nueva cuesta solo esa temporada.
 */
export function detectarTodas(soloNuevas = true) {
  if (job.running) throw new Error('Ya hay una detección en curso');

  const pendientes = temporadasPendientes(soloNuevas);

  Object.assign(job, {
    running: true, showId: null, showTitle: '', season: null, kind: 'todo',
    found: 0, error: null, finishedAt: null,
    total: pendientes.length, hechas: 0, parando: false,
  });

  queueMicrotask(async () => {
    try {
      for (const serie of pendientes) {
        if (job.parando) break;
        // Nadie analiza nada mientras se ve una película: comparten disco.
        job.esperando = hayAlguienViendoOPlex();
        if (!(await esperarSiHayAlguienViendo(() => !job.parando, hayAlguienViendoOPlex))) break;
        job.esperando = false;
        job.showId = serie.id;
        job.showTitle = serie.title;
        for (const { season, tipos } of serie.temporadas) {
          if (job.parando) break;
          job.season = season;
          for (const tipo of tipos) {
            job.kind = tipo;
            // También entre temporadas: una serie larga son horas de disco.
            job.esperando = hayAlguienViendoOPlex();
            if (!(await esperarSiHayAlguienViendo(() => !job.parando, hayAlguienViendoOPlex))) break;
            job.esperando = false;
            try {
              job.found += await detectSeason(serie.id, season, tipo, soloNuevas);
            } catch (err) {
              // Una serie que falla no puede llevarse por delante el recorrido.
              console.error('[cabeceras]', serie.title, season, tipo, (err as Error).message);
            }
          }
        }
        job.hechas++;
      }
    } catch (err) {
      job.error = (err as Error).message;
    } finally {
      job.running = false;
      job.parando = false;
      job.esperando = false;
      job.finishedAt = new Date().toISOString();
      console.log(`[cabeceras] terminado: ${job.hechas}/${job.total} series, ${job.found} tramos`);
    }
  });
}

/** Episodios de temporadas con dos o más (con uno solo no hay con qué comparar), y cuántos tienen cabecera o créditos. */
export function coberturaTramos(): { episodios: number; cabeceras: number; creditos: number } {
  const con = (kind: string) => `SUM(EXISTS (SELECT 1 FROM skip_ranges r WHERE r.episode_id = e.id AND r.kind = '${kind}'))`;
  return db
    .prepare(`SELECT COUNT(*) AS episodios, COALESCE(${con('intro')}, 0) AS cabeceras, COALESCE(${con('credits')}, 0) AS creditos
                FROM episodes e
               WHERE EXISTS (SELECT 1 FROM media_files f WHERE f.episode_id = e.id)
                 AND EXISTS (SELECT 1 FROM episodes o JOIN media_files f ON f.episode_id = o.id
                              WHERE o.show_id = e.show_id AND o.season = e.season AND o.id <> e.id)`)
    .get() as { episodios: number; cabeceras: number; creditos: number };
}

export function showsWithRanges() {
  return db
    .prepare(`SELECT s.id, s.title, COUNT(DISTINCT r.episode_id) AS episodes,
                SUM(r.kind = 'intro') AS intros, SUM(r.kind = 'credits') AS credits
              FROM skip_ranges r JOIN episodes e ON e.id = r.episode_id JOIN items s ON s.id = e.show_id
              GROUP BY s.id ORDER BY s.title`)
    .all();
}
