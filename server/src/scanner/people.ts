import { config } from '../config.ts';
import { db } from '../db.ts';

const API = 'https://api.themoviedb.org/3';
const IMAGES = 'https://image.tmdb.org/t/p/w300';

export type DetallePersona = {
  tmdb_id: number | null;
  biography: string | null;
  birthday: string | null;
  deathday: string | null;
  birthplace: string | null;
  profile: string | null;
  fetched_at: string;
};

async function tmdb<T>(path: string, params: Record<string, string>): Promise<T | null> {
  if (!config.tmdbApiKey) return null;
  const url = new URL(API + path);
  url.searchParams.set('api_key', config.tmdbApiKey);
  url.searchParams.set('language', config.tmdbLanguage);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const res = await fetch(url, { signal: AbortSignal.timeout(6_000), headers: { accept: 'application/json' } });
  if (!res.ok) return null;
  return (await res.json()) as T;
}

/** Flash-Lite: 4 s por lote de diez. `gemini-flash-latest`, el de antes, tardaba 47 s o no contestaba (medido el 23/12/2026). */
export const MODELO_TRADUCTOR = 'gemini-3.5-flash-lite';

export async function traducirConGemini(texto: string): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !texto.trim()) return null;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELO_TRADUCTOR}:generateContent`, {
      signal: AbortSignal.timeout(30_000),
      method: 'POST',
      // La clave por cabecera y no en la URL: las URL acaban en registros de proxys y de errores.
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `Traduce al español de España de forma natural y profesional la siguiente biografía de cine/televisión. Devuelve ÚNICAMENTE el texto traducido limpio, sin encabezados, sin comillas envolventes y sin formato Markdown (sin asteriscos ni negritas):\n\n${texto}` }] }],
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const raw = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
    if (!raw) return null;
    return raw
      .replace(/^«\s*|\s*»$/g, '')
      .replace(/^"\s*|\s*"$/g, '')
      .replace(/\*+([^*]+)\*+/g, '$1')
      .replace(/^(Aquí está la traducción|Traducción al español|La traducción es):\s*/i, '')
      .trim();
  } catch {
    return null;
  }
}

/**
 * ¿Está en inglés? Gana el idioma con más palabras cortas propias. Antes bastaba una tilde para darlo por español, y se
 * escapaban 1.626 biografías con un nombre acentuado; y «actor» bastaba para darlo por inglés (medido el 23/12/2026).
 */
export function esTextoEnIngles(texto: string): boolean {
  if (!texto || texto.trim().length < 15) return false;
  const cuantas = (re: RegExp) => (texto.match(re) ?? []).length;
  const ingles = cuantas(/\b(the|and|of|was|is|an|his|her|with|for|born|known|who|he|she)\b/gi);
  const espanol = cuantas(/\b(el|la|los|las|de|del|una?|y|que|con|su|fue|es|en|por|como)\b/gi);
  return ingles > espanol;
}

const traduccionesEnMarcha = new Set<number>();

function traducirEnSegundoPlano(personId: number, textoIngles: string) {
  if (traduccionesEnMarcha.has(personId)) return;
  traduccionesEnMarcha.add(personId);
  void traducirConGemini(textoIngles)
    .then((traducida) => {
      if (traducida) {
        db.prepare('UPDATE people_details SET biography = ? WHERE person_id = ?').run(traducida, personId);
      }
    })
    .catch(() => undefined)
    .finally(() => {
      traduccionesEnMarcha.delete(personId);
    });
}

/**
 * Ficha de una persona. Se guarda en la base al traerla, así que solo se pide a
 * TMDb la primera vez que alguien la abre — abrir un reparto entero no dispara
 * diez peticiones cada vez.
 * La traducción con Gemini se ejecuta en segundo plano para no congelar la pantalla.
 */
export async function detallePersona(personId: number): Promise<DetallePersona | null> {
  const guardado = db
    .prepare('SELECT tmdb_id, biography, birthday, deathday, birthplace, profile, fetched_at FROM people_details WHERE person_id = ?')
    .get(personId) as DetallePersona | undefined;
  if (guardado) {
    if (guardado.biography && esTextoEnIngles(guardado.biography)) {
      traducirEnSegundoPlano(personId, guardado.biography);
    }
    if (guardado.biography !== null || guardado.birthday || !guardado.tmdb_id) return guardado;
  }

  const persona = db.prepare('SELECT name FROM people WHERE id = ?').get(personId) as { name: string } | undefined;
  if (!persona) return null;

  let encontrado: { id: number } | undefined = guardado?.tmdb_id ? { id: guardado.tmdb_id } : undefined;
  if (!encontrado) {
    const busqueda = await tmdb<{ results: { id: number }[] }>('/search/person', { query: persona.name });
    encontrado = busqueda?.results?.[0];
  }
  if (!encontrado) return guardado ?? null;

  const ficha = await tmdb<{
    id: number;
    biography: string;
    birthday: string | null;
    deathday: string | null;
    place_of_birth: string | null;
    profile_path: string | null;
  }>(`/person/${encontrado.id}`, {});
  if (!ficha) return null;

  let biografia = ficha.biography || null;
  let necesitaTraduccion = false;
  if (!biografia) {
    const enIngles = await tmdb<{ biography: string }>(`/person/${encontrado.id}`, { language: 'en-US' });
    if (enIngles?.biography) {
      biografia = enIngles.biography;
      necesitaTraduccion = true;
    }
  }

  const detalle: DetallePersona = {
    tmdb_id: ficha.id,
    biography: biografia,
    birthday: ficha.birthday,
    deathday: ficha.deathday,
    birthplace: ficha.place_of_birth,
    profile: ficha.profile_path ? IMAGES + ficha.profile_path : null,
    fetched_at: new Date().toISOString(),
  };

  db.prepare(`INSERT INTO people_details (person_id, tmdb_id, biography, birthday, deathday, birthplace, profile, fetched_at)
              VALUES (?,?,?,?,?,?,?,?)
              ON CONFLICT(person_id) DO UPDATE SET
                tmdb_id=excluded.tmdb_id, biography=excluded.biography, birthday=excluded.birthday,
                deathday=excluded.deathday, birthplace=excluded.birthplace, profile=excluded.profile,
                fetched_at=excluded.fetched_at`)
    .run(personId, detalle.tmdb_id, detalle.biography, detalle.birthday, detalle.deathday, detalle.birthplace, detalle.profile, detalle.fetched_at);

  if (necesitaTraduccion && biografia) {
    traducirEnSegundoPlano(personId, biografia);
  }

  return detalle;
}
