/**
 * Historial de visionado por persona: lo mismo que «Historial de reproducción» de Plex, pero con
 * datos propios. Todo sale de `playbacks`, que ya guarda cada reproducción real (sin inventar nada
 * nuevo): quién, qué, cuándo empezó y cuántos segundos se vieron de verdad.
 *
 * Las curiosidades se calculan en JS sobre las filas del usuario (como mucho unos pocos cientos),
 * no con funciones de fecha de SQLite: evita depender de que `strftime` entienda el formato ISO
 * que guarda cada cliente.
 */
import { db } from '../db.ts';

export type FilaHistorial = {
  id: number;
  itemId: number;
  episodeId: number | null;
  cuando: string;
  terminado: boolean;
  posicion: number;
  duracion: number | null;
  titulo: string;
  kind: string;
  poster: string | null;
  temporada: number | null;
  episodio: number | null;
  tituloEpisodio: string | null;
};

type FilaCruda = {
  id: number;
  item_id: number;
  episode_id: number | null;
  updated_at: string;
  finished: number;
  position: number;
  seconds: number;
  duration: number | null;
  kind: string;
  titulo: string;
  poster: string | null;
  season: number | null;
  episode: number | null;
  tituloEpisodio: string | null;
};

const BASE = `
  SELECT p.id, p.item_id, p.episode_id, p.updated_at, p.finished, p.position, p.seconds, p.duration,
         i.kind, i.title AS titulo, i.poster,
         e.season, e.episode, e.title AS tituloEpisodio
  FROM playbacks p
  JOIN items i ON i.id = p.item_id
  LEFT JOIN episodes e ON e.id = p.episode_id
  WHERE p.user_id = ? AND p.seconds > 0 AND p.extra_id IS NULL
`;

function filas(userId: number): FilaCruda[] {
  return db.prepare(BASE + ' ORDER BY p.updated_at DESC').all(userId) as FilaCruda[];
}

export function historialUsuario(userId: number, limit: number, offset: number): FilaHistorial[] {
  const rows = db.prepare(BASE + ' ORDER BY p.updated_at DESC LIMIT ? OFFSET ?').all(userId, limit, offset) as FilaCruda[];
  return rows.map((r) => ({
    id: r.id,
    itemId: r.item_id,
    episodeId: r.episode_id,
    cuando: r.updated_at,
    terminado: r.finished === 1,
    posicion: r.position,
    duracion: r.duration,
    titulo: r.titulo,
    kind: r.kind,
    poster: r.poster,
    temporada: r.season,
    episodio: r.episode,
    tituloEpisodio: r.tituloEpisodio,
  }));
}

const FRANJA = (hora: number): 'madrugada' | 'mañana' | 'tarde' | 'noche' =>
  hora < 6 ? 'madrugada' : hora < 12 ? 'mañana' : hora < 20 ? 'tarde' : 'noche';

const fechaLocal = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export type ResumenUsuario = {
  peliculas: number;
  series: number;
  episodios: number;
  horasVistas: number;
  diasVistos: number;
  curiosidades: {
    generoFavorito: { nombre: string; horas: number } | null;
    maraton: { titulo: string; fecha: string; episodios: number } | null;
    franjaFavorita: { franja: string; horas: number } | null;
    rachaDias: number;
  };
  /**
   * «Lo más visto», como Tautulli: cuántas veces se llegó al final de cada título (una sesión a medias no cuenta). En una serie,
   * `veces` son los episodios terminados en total y `episodios` los distintos. Primero lo más repetido; a igualdad, lo
   * último visto. Hasta 50.
   */
  masVistos: { itemId: number; titulo: string; kind: string; veces: number; episodios: number | null; ultima: string }[];
};

export function resumenUsuario(userId: number): ResumenUsuario {
  const rows = filas(userId);

  const peliculas = new Set(rows.filter((r) => r.kind === 'movie' && r.finished === 1).map((r) => r.item_id)).size;
  const episodiosVistos = rows.filter((r) => r.episode_id !== null && r.finished === 1);
  const episodios = new Set(episodiosVistos.map((r) => r.episode_id)).size;
  const series = new Set(episodiosVistos.map((r) => r.item_id)).size;
  const segundosTotales = rows.reduce((s, r) => s + r.seconds, 0);

  // Género favorito: minutos vistos por género, cruzando con item_genres (vale igual para
  // películas y episodios, porque `playbacks.item_id` en un episodio ya es la serie).
  const itemIds = [...new Set(rows.map((r) => r.item_id))];
  let generoFavorito: ResumenUsuario['curiosidades']['generoFavorito'] = null;
  if (itemIds.length > 0) {
    const generosPorItem = new Map<number, string[]>();
    const placeholders = itemIds.map(() => '?').join(',');
    const filasGenero = db
      .prepare(`SELECT ig.item_id, g.name FROM item_genres ig JOIN genres g ON g.id = ig.genre_id WHERE ig.item_id IN (${placeholders})`)
      .all(...itemIds) as { item_id: number; name: string }[];
    for (const f of filasGenero) {
      if (!generosPorItem.has(f.item_id)) generosPorItem.set(f.item_id, []);
      generosPorItem.get(f.item_id)!.push(f.name);
    }
    const segundosPorGenero = new Map<string, number>();
    for (const r of rows) {
      for (const g of generosPorItem.get(r.item_id) ?? []) {
        segundosPorGenero.set(g, (segundosPorGenero.get(g) ?? 0) + r.seconds);
      }
    }
    const mejor = [...segundosPorGenero.entries()].sort((a, b) => b[1] - a[1])[0];
    if (mejor) generoFavorito = { nombre: mejor[0], horas: Math.round((mejor[1] / 3600) * 10) / 10 };
  }

  // Maratón: más episodios de una misma serie vistos en el mismo día de calendario (hora local).
  const porDiaSerie = new Map<string, { titulo: string; fecha: string; episodios: number }>();
  for (const r of episodiosVistos) {
    const fecha = fechaLocal(r.updated_at);
    const clave = `${r.item_id}|${fecha}`;
    const actual = porDiaSerie.get(clave);
    if (actual) actual.episodios++;
    else porDiaSerie.set(clave, { titulo: r.titulo, fecha, episodios: 1 });
  }
  const maraton = [...porDiaSerie.values()].sort((a, b) => b.episodios - a.episodios)[0];

  // Franja horaria favorita: dónde cae más tiempo visto, de madrugada a noche.
  const segundosPorFranja = new Map<string, number>();
  for (const r of rows) {
    const f = FRANJA(new Date(r.updated_at).getHours());
    segundosPorFranja.set(f, (segundosPorFranja.get(f) ?? 0) + r.seconds);
  }
  const mejorFranja = [...segundosPorFranja.entries()].sort((a, b) => b[1] - a[1])[0];

  // Racha: días de calendario seguidos con alguna reproducción.
  const dias = [...new Set(rows.map((r) => fechaLocal(r.updated_at)))].sort();
  let racha = dias.length > 0 ? 1 : 0;
  let mejorRacha = racha;
  for (let i = 1; i < dias.length; i++) {
    const ant = new Date(dias[i - 1]);
    const act = new Date(dias[i]);
    const diff = Math.round((act.getTime() - ant.getTime()) / 86_400_000);
    racha = diff === 1 ? racha + 1 : 1;
    if (racha > mejorRacha) mejorRacha = racha;
  }

  const porTitulo = new Map<number, { itemId: number; titulo: string; kind: string; veces: number; eps: Set<number>; ultima: string }>();
  for (const r of rows) {
    /*
     * `finished` no basta: se pone también al volver a abrir algo ya visto (los primeros 60 s conservan el «vista»), y
     * esa sesión puede cortarse a la media hora. Medido el 03/12/2026: Super Mario Bros salía 12 veces y 6 de ellas
     * acababan a 24-48 de 92 min. Cuenta si se llegó al 85 % (los créditos largos empiezan antes del 90 %) y se vio más
     * de un minuto en esa sesión (las de 0 min son reanudaciones ya al final).
     */
    if (r.finished !== 1 || r.seconds < 60 || (r.duration && r.position < r.duration * 0.85)) continue;
    let t = porTitulo.get(r.item_id);
    if (!t) {
      t = { itemId: r.item_id, titulo: r.titulo, kind: r.kind, veces: 0, eps: new Set(), ultima: r.updated_at };
      porTitulo.set(r.item_id, t);
    }
    t.veces++;
    if (r.episode_id !== null) t.eps.add(r.episode_id);
    if (r.updated_at > t.ultima) t.ultima = r.updated_at;
  }
  const masVistos = [...porTitulo.values()]
    .sort((a, b) => b.veces - a.veces || (a.ultima < b.ultima ? 1 : a.ultima > b.ultima ? -1 : 0))
    .slice(0, 50)
    .map((t) => ({ itemId: t.itemId, titulo: t.titulo, kind: t.kind, veces: t.veces, episodios: t.kind === 'show' ? t.eps.size : null, ultima: t.ultima }));

  return {
    peliculas,
    series,
    episodios,
    horasVistas: Math.round((segundosTotales / 3600) * 10) / 10,
    diasVistos: Math.round((segundosTotales / 86_400) * 10) / 10,
    curiosidades: {
      generoFavorito,
      maraton: maraton && maraton.episodios >= 2 ? maraton : null,
      franjaFavorita: mejorFranja ? { franja: mejorFranja[0], horas: Math.round((mejorFranja[1] / 3600) * 10) / 10 } : null,
      rachaDias: mejorRacha,
    },
    masVistos,
  };
}
