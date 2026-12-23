import { DatabaseSync } from 'node:sqlite';
import { createReadStream, createWriteStream, mkdirSync, readdirSync, renameSync, rmSync, statSync, unlinkSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { DATA_DIR, MODO_PORTABLE } from './config.ts';
import { copiasAConservar } from './rotacion-copias.ts';

mkdirSync(DATA_DIR, { recursive: true });

// `timeout`: cuánto espera si otro proceso —el servidor escaneando, el
// script de imágenes— tiene la base bloqueada, en vez de fallar al instante
// con «database is locked». Son escrituras cortas: diez segundos sobran.
export const db = new DatabaseSync(join(DATA_DIR, 'tvwatch.db'), { timeout: 10_000 });

export function parseRatingCategoria(mpaa: string | null, libraryId: number): string {
  // Bibliotecas 3 y 9 = «Peques» y «Series Peques» del servidor original. En una instalacion
  // nueva esos ids son bibliotecas cualquiera.
  if (!MODO_PORTABLE && (libraryId === 3 || libraryId === 9)) return 'TP';
  if (!mpaa) return '18';
  const m = mpaa.toUpperCase();
  if (m.includes('18') || m.includes('NC-17') || m.includes('R ') || m.endsWith(' R') || m.includes('TV-MA')) return '18';
  if (m.includes('16')) return '16';
  if (m.includes('12') || m.includes('13') || m.includes('PG-13') || m.includes('TV-14')) return '12';
  if (m.includes('7') || m.includes('PG') || m.includes('TV-Y7') || m.includes('TV-PG')) return '7';
  if (m.includes('APTA') || m.includes(':A') || m.includes('TP') || m.includes(' G') || m.startsWith('G') || m.includes(':G') || m.includes('TV-Y') || m.includes('TV-G')) return 'TP';
  return '18';
}

db.function('rating_categoria', parseRatingCategoria as (...args: any[]) => string);

function claveOrden(titulo: string | null): string {
  if (!titulo) return '';
  let t = titulo.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  t = t.replace(/^(el|la|los|las|un|una|unos|unas|the|a|an)\s+/i, '');
  t = t.replace(/^[^a-z0-9]+/, '');
  return t;
}
db.function('clave_orden', claveOrden as (...args: any[]) => string);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 10000;
PRAGMA cache_size = -64000;
PRAGMA mmap_size = 268435456;
PRAGMA temp_store = MEMORY;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS libraries (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  path        TEXT NOT NULL UNIQUE,
  kind        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  id             INTEGER PRIMARY KEY,
  library_id     INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL,
  folder         TEXT NOT NULL UNIQUE,
  title          TEXT NOT NULL,
  search_title   TEXT NOT NULL,
  sort_title     TEXT,
  original_title TEXT,
  year           INTEGER,
  plot           TEXT,
  tagline        TEXT,
  runtime        INTEGER,
  rating         REAL,
  votes          INTEGER,
  mpaa           TEXT,
  premiered      TEXT,
  studio         TEXT,
  country        TEXT,
  collection     TEXT,
  trailer        TEXT,
  imdb_id        TEXT,
  tmdb_id        TEXT,
  poster         TEXT,
  fanart         TEXT,
  clearlogo      TEXT,
  landscape      TEXT,
  added_at       TEXT,
  scanned_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_library ON items(library_id);
-- La pantalla de sagas agrupa por coleccion y ademas busca, por cada grupo, el
-- titulo con caratula y el que tiene mejor fondo: sin indice eran dos recorridos
-- completos de la tabla por cada una de las 117 sagas, 311 ms de consulta.
-- Indice normal y no parcial: con la condicion de no vacio en la definicion,
-- SQLite no puede demostrar que la subconsulta la cumple y entonces no lo usa.
CREATE INDEX IF NOT EXISTS idx_items_coleccion ON items(collection);
-- Filtro de duplicados de peliculas (/api/home, /api/items): sin indice, la
-- subconsulta correlacionada recorria la tabla por cada fila. Medido: 1,95 s
-- de CPU sincrona por cada /api/home, 2,5 ms con el indice. Aqui el parcial si
-- se usa: la subconsulta repite literalmente las dos condiciones.
CREATE INDEX IF NOT EXISTS idx_items_tmdb ON items(tmdb_id) WHERE kind = 'movie' AND tmdb_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_items_added ON items(added_at DESC) WHERE added_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_items_premiered ON items(premiered DESC) WHERE premiered IS NOT NULL;

-- Valoraciones de cada sitio, cada una con su escala. IMDb y TheMovieDb van
-- sobre 10 y los tomatometros y Metacritic sobre 100: guardar el maximo evita
-- tener que adivinarlo luego. Salen de los propios ficheros .nfo de la biblioteca.
CREATE TABLE IF NOT EXISTS item_ratings (
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  fuente  TEXT    NOT NULL,
  valor   REAL    NOT NULL,
  maximo  INTEGER NOT NULL DEFAULT 10,
  votos   INTEGER NOT NULL DEFAULT 0,
  -- De donde salio: 'nfo' del fichero de la pelicula, 'omdb' traida de fuera.
  -- El escaner solo borra las suyas, asi que un reescaneo no se lleva por
  -- delante lo que se ha rellenado por API.
  origen  TEXT    NOT NULL DEFAULT 'nfo',
  PRIMARY KEY (item_id, fuente)
);

-- Fecha y tamano de cada imagen de la BIBLIOTECA (E:), tal como estaban en el ultimo escaneo. La clave de la miniatura en C: sale
-- de aqui y no de un stat en E: por peticion, que despertaba el disco. Lo refresca el escaner; ver media/images.ts.
CREATE TABLE IF NOT EXISTS imagen_sello (
  ruta     TEXT PRIMARY KEY,
  mtime_ms REAL    NOT NULL,
  size     INTEGER NOT NULL
);

-- Instantaneas del Scraper para deshacer (las 5 ultimas por titulo): ver scanner/historial.ts.
CREATE TABLE IF NOT EXISTS scrape_historial (
  id       INTEGER PRIMARY KEY,
  item_id  INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  fecha    TEXT    NOT NULL,
  etiqueta TEXT    NOT NULL,
  datos    TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scrape_historial_item ON scrape_historial(item_id, id);

-- Generos de IMDb (via OMDb), ya traducidos al vocabulario de la biblioteca.
-- Si una pelicula tiene fila aqui, el escaner usa ESTOS en vez de los del
-- .nfo: decision del usuario el 26/09/2026. TMDb reparte generos de mas
-- (Carrie o Arrastrame al infierno salian tambien en Thriller) e IMDb da solo
-- los que definen la pelicula. Indexado por el id de IMDb y NO por item_id:
-- los ids de la base se renumeran, los de IMDb no.
CREATE TABLE IF NOT EXISTS imdb_generos (
  imdb_id     TEXT PRIMARY KEY,
  generos     TEXT NOT NULL,
  crudos      TEXT,
  actualizado TEXT NOT NULL
);

-- Que pelicula presta su caratula y su fondo a una saga.
--
-- Sin fila, la saga usa lo automatico: el poster de la mas antigua y el fondo
-- de la mejor valorada, que muchas veces no es la imagen por la que reconoces
-- la saga. Se guarda por NOMBRE de coleccion, que es lo que agrupa a las
-- peliculas, y con el item_id como valor: al reescanear los ids se renumeran,
-- asi que se comprueba que la pelicula siga en la coleccion antes de usarla.
CREATE TABLE IF NOT EXISTS coleccion_arte (
  coleccion   TEXT PRIMARY KEY,
  item_id     INTEGER NOT NULL,
  actualizado TEXT NOT NULL
);

-- Una imagen PROPIA para la saga, puesta por el usuario desde el buzon.
--
-- Aparte de coleccion_arte a proposito: ahi se guarda QUE PELICULA presta su
-- arte, aqui QUE FICHERO se usa, y son dos cosas distintas. Si hay fila aqui,
-- manda sobre la pelicula elegida. La ruta apunta a data/artwork/sagas/, nunca
-- al fichero original que dejo el usuario: ese es suyo y no se mueve.
CREATE TABLE IF NOT EXISTS coleccion_imagen (
  coleccion   TEXT PRIMARY KEY,
  ruta        TEXT NOT NULL,
  fondo       TEXT,
  actualizado TEXT NOT NULL
);

-- Las pistas no tenian indice por fichero: contar los ficheros sin subtitulos
-- recorria las 16.370 filas de sub_tracks una vez por cada uno de los 5.566
-- ficheros. Medido: 1.487 ms de los 2.280 que tardaba la pagina de
-- estadisticas; con el indice, 0,7 ms. Ademas el sondeo borra las pistas por
-- fichero antes de reescribirlas, asi que un escaneo completo hacia ese
-- recorrido 5.566 veces.
CREATE INDEX IF NOT EXISTS idx_items_search ON items(search_title);

CREATE TABLE IF NOT EXISTS episodes (
  id        INTEGER PRIMARY KEY,
  show_id   INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  season    INTEGER NOT NULL,
  episode   INTEGER NOT NULL,
  title     TEXT,
  plot      TEXT,
  aired     TEXT,
  runtime   INTEGER,
  rating    REAL,
  thumb     TEXT,
  UNIQUE(show_id, season, episode)
);
CREATE INDEX IF NOT EXISTS idx_episodes_show ON episodes(show_id);

CREATE TABLE IF NOT EXISTS media_files (
  id          INTEGER PRIMARY KEY,
  item_id     INTEGER REFERENCES items(id) ON DELETE CASCADE,
  episode_id  INTEGER REFERENCES episodes(id) ON DELETE CASCADE,
  path        TEXT NOT NULL UNIQUE,
  size        INTEGER,
  container   TEXT,
  duration    REAL,
  video_codec TEXT,
  width       INTEGER,
  height      INTEGER,
  hdr         TEXT,
  probed      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_files_item ON media_files(item_id);
CREATE INDEX IF NOT EXISTS idx_files_episode ON media_files(episode_id);

CREATE TABLE IF NOT EXISTS audio_tracks (
  id       INTEGER PRIMARY KEY,
  file_id  INTEGER NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
  idx      INTEGER NOT NULL,
  codec    TEXT,
  language TEXT,
  channels INTEGER,
  title    TEXT
);

CREATE TABLE IF NOT EXISTS sub_tracks (
  id       INTEGER PRIMARY KEY,
  file_id  INTEGER NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
  idx      INTEGER,
  codec    TEXT,
  language TEXT,
  title    TEXT,
  forced   INTEGER NOT NULL DEFAULT 0,
  external TEXT
);

-- Van aqui, despues de crear las tablas: antes de sub_tracks fallaba una BD nueva.
CREATE INDEX IF NOT EXISTS idx_sub_tracks_file ON sub_tracks(file_id);
CREATE INDEX IF NOT EXISTS idx_audio_tracks_file ON audio_tracks(file_id);

CREATE TABLE IF NOT EXISTS genres (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS item_genres (
  item_id  INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  genre_id INTEGER NOT NULL REFERENCES genres(id) ON DELETE CASCADE,
  PRIMARY KEY (item_id, genre_id)
);
CREATE INDEX IF NOT EXISTS idx_item_genres_genre ON item_genres(genre_id);

CREATE TABLE IF NOT EXISTS people (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE,
  thumb TEXT
);

-- Datos que solo TMDb tiene (biografía, fechas) y la foto actual, que suele
-- ser más reciente que la que quedó guardada al scrapear la película.
CREATE TABLE IF NOT EXISTS people_details (
  person_id  INTEGER PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
  tmdb_id    INTEGER,
  biography  TEXT,
  birthday   TEXT,
  deathday   TEXT,
  birthplace TEXT,
  profile    TEXT,
  fetched_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS item_people (
  item_id   INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  role      TEXT NOT NULL,
  character TEXT,
  ord       INTEGER,
  PRIMARY KEY (item_id, person_id, role)
);
CREATE INDEX IF NOT EXISTS idx_item_people_person ON item_people(person_id);

CREATE TABLE IF NOT EXISTS users (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  color      TEXT,
  pin        TEXT,
  is_admin   INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);


CREATE TABLE IF NOT EXISTS progress (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id    INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  episode_id INTEGER REFERENCES episodes(id) ON DELETE CASCADE,
  position   REAL NOT NULL DEFAULT 0,
  duration   REAL,
  watched    INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  audio_track TEXT,
  subtitle_track TEXT,
  PRIMARY KEY (user_id, item_id, episode_id)
);
CREATE INDEX IF NOT EXISTS idx_progress_user ON progress(user_id, updated_at DESC);

-- Desfases de subtítulo por pista. Son una propiedad del emparejamiento
-- fichero/subtítulo, no del espectador, así que no llevan usuario.
CREATE TABLE IF NOT EXISTS sub_offsets (
  file_id    INTEGER NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
  track_id   TEXT NOT NULL,
  offset_ms  INTEGER NOT NULL,
  sigma      REAL,
  method     TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (file_id, track_id)
);

-- Extras de un titulo: los «Featurettes», «Behind the scenes» y «Other» que
-- el escaner venia ignorando. 1.111 ficheros en 126 titulos, contados el
-- 29/09/2026.
--
-- Tabla propia, y NO filas de media_files con item_id NULL: hay 58 consultas
-- sobre media_files, y una docena cuenta sin unir con items -estadisticas,
-- trickplay, transcripcion-, asi que meterlos ahi inflaba los recuentos y
-- ponia a generar miniaturas de cada trailer.
CREATE TABLE IF NOT EXISTS extras (
  id          INTEGER PRIMARY KEY,
  item_id     INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  path        TEXT NOT NULL UNIQUE,
  titulo      TEXT NOT NULL,
  tipo        TEXT NOT NULL,
  size        INTEGER,
  duration    REAL,
  -- Subcarpeta dentro de la de extras, cuando la hay: «Season 3». Breaking Bad
  -- tiene 143 extras y Fringe 75; sin agrupar no hay ventana que los muestre.
  grupo       TEXT,
  scanned_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_extras_item ON extras(item_id);

-- Por dónde va cada perfil en cada extra, y con qué pistas. Aparte de progress a propósito: ahí un extra cambiaría
-- el punto de su película o la marcaría como vista.
CREATE TABLE IF NOT EXISTS extras_progreso (
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  extra_id       INTEGER NOT NULL REFERENCES extras(id) ON DELETE CASCADE,
  position       REAL NOT NULL DEFAULT 0,
  duration       REAL,
  watched        INTEGER NOT NULL DEFAULT 0,
  audio_track    TEXT,
  subtitle_track TEXT,
  updated_at     TEXT NOT NULL,
  PRIMARY KEY (user_id, extra_id)
);

CREATE TABLE IF NOT EXISTS preferences (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS favorites (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id  INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);

CREATE TABLE IF NOT EXISTS watchlist (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id  INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);
`);

/*
 * Nombre de cada persona sin tildes, para poder buscarla escribiendo como se
 * escribe de verdad.
 *
 * Los titulos ya tenian su `search_title`; los nombres no, asi que buscar
 * «adrian colon» no encontraba a «Adrián Colón» y «Alvarez» sí encontraba a
 * «Álvarez» solo por casualidad —porque esos estaban guardados sin tilde—. Se
 * rellena aqui al arrancar y lo mantiene el escaner.
 */
function prepararColumnasDeProgreso() {
  const columnas = db.prepare('PRAGMA table_info(progress)').all() as { name: string }[];
  if (!columnas.some((c) => c.name === 'audio_track')) {
    db.exec('ALTER TABLE progress ADD COLUMN audio_track TEXT');
  }
  if (!columnas.some((c) => c.name === 'subtitle_track')) {
    db.exec('ALTER TABLE progress ADD COLUMN subtitle_track TEXT');
  }
}
prepararColumnasDeProgreso();

function prepararBusquedaDePersonas() {
  const columnas = db.prepare('PRAGMA table_info(people)').all() as { name: string }[];
  if (!columnas.some((c) => c.name === 'search_name')) {
    db.exec('ALTER TABLE people ADD COLUMN search_name TEXT');
  }
  const pendientes = db.prepare('SELECT id, name FROM people WHERE search_name IS NULL').all() as { id: number; name: string }[];
  if (pendientes.length) {
    const poner = db.prepare('UPDATE people SET search_name = ? WHERE id = ?');
    for (const p of pendientes) poner.run(normalize(p.name), p.id);
    console.log(`[base] nombres preparados para buscar: ${pendientes.length}`);
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_people_search ON people(search_name)');
}

export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

db.exec(`
CREATE TABLE IF NOT EXISTS playbacks (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id    INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  episode_id INTEGER REFERENCES episodes(id) ON DELETE CASCADE,
  file_id    INTEGER,
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  position   REAL NOT NULL DEFAULT 0,
  seconds    REAL NOT NULL DEFAULT 0,
  duration   REAL,
  modo       TEXT,
  cliente    TEXT,
  finished   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_playbacks_fecha ON playbacks(started_at);
CREATE INDEX IF NOT EXISTS idx_playbacks_usuario ON playbacks(user_id, item_id, episode_id);
CREATE INDEX IF NOT EXISTS idx_playbacks_item ON playbacks(item_id);

CREATE TABLE IF NOT EXISTS descargas (
  id       INTEGER PRIMARY KEY,
  file_id  INTEGER NOT NULL,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  perfil   TEXT NOT NULL,
  estado   TEXT NOT NULL,
  ruta     TEXT,
  bytes    INTEGER,
  progreso INTEGER NOT NULL DEFAULT 0,
  error    TEXT,
  titulo   TEXT NOT NULL,
  creado   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS item_chapters (
  item_id    INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  idx        INTEGER NOT NULL,
  start_s    REAL NOT NULL,
  end_s      REAL NOT NULL,
  title      TEXT NOT NULL,
  source     TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (item_id, idx)
);
CREATE INDEX IF NOT EXISTS idx_item_chapters_item ON item_chapters(item_id);
`);

/*
 * Migraciones sueltas. Las tablas se crean con CREATE TABLE IF NOT EXISTS, así
 * que las columnas que llegan después hay que añadirlas a mano; SQLite no tiene
 * ADD COLUMN IF NOT EXISTS, de ahí la comprobación previa.
 */
function anadirColumna(tabla: string, columna: string, definicion: string) {
  const existe = (db.prepare(`PRAGMA table_info(${tabla})`).all() as { name: string }[]).some((c) => c.name === columna);
  if (!existe) db.exec(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${definicion}`);
}

anadirColumna('items', 'anime_id', 'TEXT');
// El id de TheTVDB, que es el que entiende fanart.tv para las series.
anadirColumna('items', 'tvdb_id', 'INTEGER');
// El disco (carátula del Blu-ray, redonda): se enseña girando en la pausa.
anadirColumna('items', 'discart', 'TEXT');
// Cuándo se revisaron sus imágenes en fanart.tv/TVDB, para no repetir la
// comparación de idiomas (que baja previsualizaciones) en cada pasada.
anadirColumna('items', 'arte_revisado', 'TEXT');
// Premios tal como los da OMDb («Won 1 Oscar. 19 wins & 22 nominations total»). '' = comprobado y sin premios; NULL = sin comprobar.
anadirColumna('items', 'premios', 'TEXT');
// Cuántas cifras tiene el PIN (no el PIN): con eso la tele entra sola al
// teclear la última, con un único intento. Se apunta al fijarlo y, en los
// PIN de antes, la primera vez que se aciertan.
anadirColumna('users', 'pin_len', 'INTEGER');
// Cuándo se casó el reparto de este título con TMDb (fotos e ids de personas).
anadirColumna('items', 'personas_revisadas', 'TEXT');
// Segunda pasada de personas: el IMDb que da TMDb (para confirmar en TVDB) y el
// id de TVDB encontrado (0 = buscado y no está), ver scanner/detalles-personas.ts.
anadirColumna('people_details', 'imdb_id', 'TEXT');
anadirColumna('people_details', 'tvdb_id', 'INTEGER');
// Si el título del extra se identificó por DVDCompare o se editó a mano, para
// que el escaneo general no lo sobreescriba con el nombre del fichero (p. ej. 00579).
anadirColumna('extras', 'titulo_manual', 'INTEGER DEFAULT 0');

// Cuando y desde donde se uso cada sesion, para poder caducarlas y para que se
// vea que dispositivos tienen acceso.
anadirColumna('sessions', 'last_seen', 'TEXT');
// Qué aparato (ocho caracteres del token) hizo cada visionado: para la
// pestaña de actividad, que enseña quién ve qué y desde dónde.
anadirColumna('playbacks', 'sesion', 'TEXT');
// El visionado es de un extra del título, no del título: cuenta para el límite diario pero no para el historial.
anadirColumna('playbacks', 'extra_id', 'INTEGER');
anadirColumna('sessions', 'device', 'TEXT');
// 1 = la columna token guarda la huella SHA-256 del token, no el token (ver hashToken en auth.ts).
anadirColumna('sessions', 'cifrado', 'INTEGER');
// Subcarpeta del extra dentro de la carpeta de extras, para agruparlos en la ficha.
anadirColumna('extras', 'grupo', 'TEXT');
// Fondo propio de una saga (además de la carátula).
anadirColumna('coleccion_imagen', 'fondo', 'TEXT');
// Imagen de perfil / avatar del usuario.
anadirColumna('users', 'avatar', 'TEXT');
// Franjas de edad permitidas para perfiles infantiles (JSON array ["TP", "7", ...]). Null = adulto.
anadirColumna('users', 'kid_ratings', 'TEXT');
// Minutos al día que puede ver el perfil (NULL: sin límite). Ver media/limite-diario.ts.
anadirColumna('users', 'limite_diario_min', 'INTEGER');
// Hasta cuándo ha visto el perfil las novedades (hora local, como items.added_at). Ver routes/novedades.ts.
anadirColumna('users', 'novedades_vistas', 'TEXT');
anadirColumna('descargas', 'codec', "TEXT NOT NULL DEFAULT 'h265'");
// Idioma, subtítulos y HDR elegidos (JSON); NULL en las copias de siempre.
anadirColumna('descargas', 'opciones', 'TEXT');
// Series muy largas (Los Simpson) donde no interesa elegir temporada antes de
// ver los episodios: la ficha los enseña ya, todos seguidos. Ver EpisodeList.
anadirColumna('items', 'sin_temporadas', 'INTEGER NOT NULL DEFAULT 0');
db.exec("UPDATE sessions SET last_seen = created_at WHERE last_seen IS NULL");

/*
 * Duplicados en `progress`.
 *
 * La clave primaria incluye `episode_id`, que en las películas va a NULL, y en
 * SQLite dos NULL no son iguales: el `ON CONFLICT` no saltaba nunca y cada
 * guardado insertaba otra fila. Se encontraron 20 filas para una sola película
 * (una por cada informe de posición durante la reproducción) y ninguna en
 * episodios, que sí traen número.
 *
 * Consecuencias: marcar visto parecía no funcionar —se leía la primera fila, no
 * la última— y reanudar una película volvía a una posición vieja.
 *
 * Se conserva la fila más reciente de cada grupo y se añade un índice parcial
 * que sí trata el NULL como un valor, para que no vuelva a pasar.
 */
db.exec(`
DELETE FROM progress WHERE rowid NOT IN (
  SELECT MAX(rowid) FROM progress GROUP BY user_id, item_id, COALESCE(episode_id, -1)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_progress_pelicula
  ON progress(user_id, item_id) WHERE episode_id IS NULL;
`);
// Guarda el número de episodio tal y como venía del disco, para poder deshacer
// una renumeración y para seguir emparejando ficheros después de moverlos.
anadirColumna('episodes', 'absolute', 'INTEGER');

/*
 * Que imagenes se han elegido a mano.
 *
 * El escaner reescribe `poster`, `fanart`, `clearlogo` y `landscape` en cada
 * pasada con lo que encuentra en la carpeta de la pelicula. Eso esta bien —es
 * de donde salen— pero significaba que elegir una caratula distinta desde la
 * ficha duraba hasta el siguiente escaneo, que es cada 24 h y ademas al
 * arrancar. Paso de verdad con «Magnolia»: la caratula elegida el 14 de
 * septiembre seguia guardada en disco y la base ya apuntaba otra vez al
 * fichero de la carpeta.
 *
 * Aqui se apunta cual de los cuatro papeles ha tocado una persona, y el escaner
 * respeta esos y sigue actualizando el resto.
 */
anadirColumna('items', 'arte_fijado', 'TEXT');
// Cuándo cambió por última vez alguna imagen (a mano o por TMDb). El fichero
// en disco tiene siempre el mismo nombre (`poster.jpg`…), así que la URL con
// la que el cliente pide la imagen nunca cambia; sin esta marca, el navegador
// seguía enseñando la carátula vieja de su propia caché aunque el servidor ya
// tuviera otra: elegir una imagen distinta «no cambiaba nada» en pantalla.
anadirColumna('items', 'arte_actualizado', 'TEXT');
// 'tmdb' = metadatos puestos desde TMDb (no vienen de un .nfo): el escaneo no los pisa.
anadirColumna('items', 'meta_origen', 'TEXT');
// La edicion («Extended Edition», «IMAX»...) que va en el nombre y en el .nfo. NULL = sin mirar todavia; '' = mirado y sin edicion.
anadirColumna('items', 'edicion', 'TEXT');
// Minutos que dice TMDb y de que id son (si se reempareja, se vuelve a pedir). `runtime` no vale: tMM lo media del propio fichero.
anadirColumna('items', 'duracion_oficial', 'INTEGER');
anadirColumna('items', 'duracion_oficial_de', 'TEXT');
// Titulo interno del contenedor, con el tamano del fichero delante («123456|Titulo»): si el fichero cambia, se relee.
anadirColumna('media_files', 'titulo_interno', 'TEXT');
// Que le falta a cada titulo para estar al dia en disco (nombre, .nfo, edicion). Lo rellena scanner/gestor.ts.
db.exec(`CREATE TABLE IF NOT EXISTS gestor_estado (
  item_id    INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  motivos    TEXT NOT NULL,
  actual     TEXT,
  nuevo      TEXT,
  nfo        TEXT,
  sugerencia TEXT,
  error      TEXT,
  revisado   TEXT NOT NULL
)`);
// 1 = carpeta de ENTRADA del scraper (no es una biblioteca): sus titulos solo los ve el scraper, nunca los clientes.
anadirColumna('libraries', 'entrada', 'INTEGER NOT NULL DEFAULT 0');
// Lo que SI es biblioteca (sin las carpetas de entrada del scraper): para estadisticas y recuentos.
db.exec(`
CREATE VIEW IF NOT EXISTS items_biblioteca AS SELECT * FROM items WHERE library_id NOT IN (SELECT id FROM libraries WHERE entrada = 1);
CREATE VIEW IF NOT EXISTS episodes_biblioteca AS SELECT * FROM episodes WHERE show_id IN (SELECT id FROM items_biblioteca);
CREATE VIEW IF NOT EXISTS media_files_biblioteca AS SELECT * FROM media_files
  WHERE item_id IN (SELECT id FROM items_biblioteca) OR episode_id IN (SELECT id FROM episodes_biblioteca);
`);
// Fecha del ultimo intento de identificar el titulo por su nombre (para no repetirlo cada dia).
anadirColumna('items', 'ident_intento', 'TEXT');
// 1 = la saga la puso una persona desde el editor: el escáner no la pisa desde el .nfo (tampoco si se quitó).
// Sustituida por `campos_fijados` (más general); la columna se deja y se migra una sola vez, ver abajo.
anadirColumna('items', 'coleccion_fijada', 'INTEGER NOT NULL DEFAULT 0');
// Lista «,plot,genres,»: los datos que una persona editó a mano y que el escáner no pisa desde el .nfo.
anadirColumna('items', 'campos_fijados', 'TEXT');
db.exec("UPDATE items SET campos_fijados = ',collection,' WHERE coleccion_fijada = 1 AND campos_fijados IS NULL");
anadirColumna('episodes', 'meta_origen', 'TEXT');

prepararBusquedaDePersonas();

const COPIAS_DIR = join(DATA_DIR, 'copias');

/**
 * Copia de seguridad consistente con `VACUUM INTO`.
 *
 * No es un simple `copyFile`: la base va en modo WAL, así que el fichero
 * `.db` solo, sin el `-wal`, puede no tener los últimos cambios. `VACUUM INTO`
 * escribe una copia completa y coherente en un solo paso. Conserva la más
 * reciente de cada uno de los últimos 7 días y las 3 últimas (ver
 * `rotacion-copias.ts`: se copia en cada arranque, y «las N últimas» dejaba
 * todas las copias en el mismo día).
 *
 * La copia se guarda comprimida (`.db.gz`): medido el 15/10 sobre 185 MB, gzip da el 48 % (88 MB), así que
 * las ~10 copias que se conservan bajan de 1,8 GB a unos 0,9 GB. Para restaurar, descomprimir el `.gz`
 * (`gzip -d`) y poner el `.db` en `data/` con el servidor parado. Las `.db` de antes siguen valiendo y
 * rotan igual.
 *
 * `VACUUM INTO` bloquea ~466 ms y comprimir unos segundos de CPU: quien la llama en el servidor real usa
 * `backupBaseDeDatosEnWorker()`, más abajo, para no congelar el proceso mientras corre.
 */
export async function backupBaseDeDatos(): Promise<string> {
  mkdirSync(COPIAS_DIR, { recursive: true });
  // Restos de copias que se quedaron a medias (el servidor se cerró o reinició a mitad): .tmp, .tmp-journal y .parcial de hace más de una hora.
  // Medido el 21/10/2026: tres `.db.tmp` huérfanos ocupaban 0,6 GB y la rotación no los veía.
  for (const f of readdirSync(COPIAS_DIR)) {
    if (!/\.(db\.tmp|db\.tmp-journal|db\.gz\.parcial)$/.test(f)) continue;
    try { if (Date.now() - statSync(join(COPIAS_DIR, f)).mtimeMs > 3_600_000) rmSync(join(COPIAS_DIR, f), { force: true }); } catch { /* otro proceso lo está usando */ }
  }
  const base = `tvwatch-${new Date().toISOString().replace(/T/, '-').replace(/:/g, '-').replace(/\..+/, '')}`;
  const sinComprimir = join(COPIAS_DIR, `${base}.db.tmp`);
  const parcial = join(COPIAS_DIR, `${base}.db.gz.parcial`);
  const destino = join(COPIAS_DIR, `${base}.db.gz`);
  try {
    db.exec(`VACUUM INTO '${sinComprimir.replace(/'/g, "''")}'`);
    await pipeline(createReadStream(sinComprimir), createGzip({ level: 3 }), createWriteStream(parcial));
    // Hasta que está entera no tiene el nombre de una copia: una a medias nunca cuenta ni rota a las buenas.
    renameSync(parcial, destino);
  } finally {
    rmSync(sinComprimir, { force: true });
    rmSync(parcial, { force: true });
  }

  const copias = readdirSync(COPIAS_DIR).filter((f) => f.startsWith('tvwatch-') && (f.endsWith('.db') || f.endsWith('.db.gz')));
  const quedan = copiasAConservar(copias);
  for (const f of copias) if (!quedan.has(f)) unlinkSync(join(COPIAS_DIR, f));

  return destino;
}

/**
 * `VACUUM` de verdad: reescribe el fichero entero para recuperar el espacio
 * de filas borradas (p. ej. los duplicados de `progress` de antes) y
 * desfragmentar. Medido sobre 168 MB: ~1,3 s bloqueado, de un tirón —el
 * mismo tipo de fallo que el escaneo completo (ver [[gotchas-tvwatch]] o
 * `MEDIAWATCH-PROYECTO.md`), solo que más corto. Se llama a mano desde
 * Ajustes, nunca en un temporizador, pero eso no evita el bloqueo: usar
 * `optimizarBaseDeDatosEnWorker()` desde el servidor real.
 */
export function optimizarBaseDeDatos(): void {
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.exec('ANALYZE');
  db.exec('VACUUM');
}

/*
 * Las dos de arriba, en su propio hilo (`db-worker.ts`) — mismo patrón que
 * `scanner/scan.ts` → `scanAllEnWorker`, y por el mismo motivo: pase lo que
 * pase dentro, el hilo del servidor HTTP no se entera.
 */
function enWorkerDeBaseDeDatos(accion: 'optimizar' | 'backup'): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./db-worker.ts', import.meta.url), { workerData: { accion } });
    let asentado = false;
    worker.on('message', (msg: { ok: boolean; destino?: string; error?: string }) => {
      asentado = true;
      if (msg.ok) resolve(msg.destino);
      else reject(new Error(msg.error));
    });
    worker.on('error', (err) => { if (!asentado) reject(err); });
    worker.on('exit', (code) => {
      if (!asentado) reject(new Error(`El worker de base de datos terminó sin avisar (código ${code})`));
    });
  });
}

export function optimizarBaseDeDatosEnWorker(): Promise<void> {
  return enWorkerDeBaseDeDatos('optimizar').then(() => undefined);
}

export function backupBaseDeDatosEnWorker(): Promise<string> {
  return enWorkerDeBaseDeDatos('backup').then((destino) => destino!);
}

export function tamanoBaseDeDatos(): number {
  try {
    return statSync(join(DATA_DIR, 'tvwatch.db')).size;
  } catch {
    return 0;
  }
}
