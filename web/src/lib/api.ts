export type ItemSummary = {
  id: number;
  kind: 'movie' | 'show';
  title: string;
  year: number | null;
  rating: number | null;
  runtime: number | null;
  mpaa: string | null;
  tagline: string | null;
  has_poster: number;
  has_fanart: number;
  has_logo: number;
  has_landscape: number;
  /** Cuándo cambió la última imagen; se usa solo para forzar que el navegador la vuelva a pedir. */
  arte_actualizado: string | null;
  library_id: number;
  library_name: string;
  position?: number;
  progressDuration?: number;
  watched?: number;
  episode_id?: number | null;
  plot?: string;
  character?: string;
  role?: string;
};

export type MediaFile = {
  id: number;
  size: number;
  container: string;
  duration: number | null;
  video_codec: string | null;
  width: number | null;
  height: number | null;
  hdr: string | null;
  episode_id: number | null;
  name: string;
  audio: { codec: string; language: string | null; channels: number | null }[];
  subtitles: { language: string | null; forced: number; is_external: number }[];
};

export type Episode = {
  id: number;
  season: number;
  episode: number;
  title: string | null;
  plot: string | null;
  aired: string | null;
  runtime: number | null;
  rating: number | null;
  has_thumb: number;
  file_id: number | null;
  duration: number | null;
  height: number | null;
  video_codec: string | null;
};

export type Extra = {
  id: number;
  titulo: string;
  tipo: string;
  duration: number | null;
  size: number | null;
  /** «Temporada 3» cuando los extras vienen repartidos por temporada. */
  grupo: string | null;
  /** Por dónde lo dejó este perfil, y si ya lo acabó. */
  position: number;
  watched: number;
};

export type ExtraTmdb = {
  key: string;
  name: string;
  type: string;
  site: string;
  size: number;
  official: boolean;
};

export type MovieVersion = {
  itemId: number;
  fileId: number;
  name: string;
  label: string;
  width: number | null;
  height: number | null;
  hdr: string | null;
  video_codec: string | null;
  duration: number | null;
  size: number | null;
  audio: { codec: string; language: string | null; channels: number | null }[];
  subtitles: { language: string | null; forced: number; is_external: number }[];
  isCurrent: boolean;
};

/** Lo que se puede editar a mano de un título; `null` quita el dato. */
export type CambiosMetadatos = Partial<{
  title: string; original_title: string | null; sort_title: string | null; year: number | null; tagline: string | null;
  plot: string | null; studio: string | null; mpaa: string | null; collection: string | null; genres: string[];
}>;

export type ItemDetail = ItemSummary & {
  /** El disco redondo del Blu-ray, si lo hay: gira en la pausa del reproductor. */
  has_discart?: number;
  /** Si tiene sintonía o tema musical oficial local. */
  has_theme?: number;
  plot: string | null;
  original_title: string | null;
  /** Cómo se ordena en las listas; vacío = el título. */
  sort_title?: string | null;
  premiered: string | null;
  studio: string | null;
  country: string | null;
  collection: string | null;
  imdb_id: string | null;
  tmdb_id: string | null;
  votes: number | null;
  genres: string[];
  cast: { id: number; name: string; character: string | null; role: string; has_thumb: number }[];
  files: MediaFile[];
  episodes?: Episode[];
  versions?: MovieVersion[];
  similar?: ItemSummary[];
  collectionItems?: ItemSummary[];
  progress: { episode_id: number | null; position: number; duration: number | null; watched: number }[];
  /** Premios como los da OMDb (en inglés); '' o null = nada que enseñar. */
  premios?: string | null;
  /** 1 si el perfil actual lo tiene en favoritos. */
  favorite: number;
  /** 1 si el perfil actual lo tiene en ver más tarde. */
  watchlist?: number;
  /** Nota de cada sitio con su escala: IMDb y TMDb sobre 10, los tomatómetros sobre 100. */
  ratings?: { fuente: string; etiqueta: string; valor: number; maximo: number; votos: number }[];
  nextUp?: { id: number; season: number; episode: number; title: string | null; position?: number };
  /** 1 = la ficha enseña los episodios ya, sin pedir primero la temporada (series muy largas como Los Simpson). */
  sin_temporadas?: number;
};

/** Una calidad del HLS de Apple (`media/hls-apple.ts`); `nombre` es «original» o la altura. */
export type CalidadApple = { nombre: string; legible: string; ancho: number; alto: number; rango: 'SDR' | 'PQ' | 'HLG'; tasa: number };

export type PlayInfo = {
  calidades?: CalidadApple[];
  /** El aparato está en la misma línea que el servidor, aunque haya entrado por la dirección de fuera. */
  enCasa?: boolean;
  fileId: number;
  title: string;
  duration: number;
  video: { codec: string; width: number; height: number; hdr?: string; profile?: string } | null;
  plan: { mode: 'direct' | 'remux' | 'transcode'; videoAction: string; audioAction: string; reasons: string[] };
  savedAudio?: string | null;
  savedSubtitle?: string | null;
  audio: { id: number; codec: string; language: string | null; channels: number | null; title: string | null; default: boolean }[];
  subtitles: { id: string; language: string | null; title: string | null; forced: boolean; codec: string; source: 'embedded' | 'external' }[];
  /** Cabecera y créditos; en una película salen de los capítulos del fichero. */
  skip?: SkipRange[];
  chapters?: { title: string; start: number; end: number }[];
  container?: string;
  bitrate?: number;
  size?: number;
};

export type PapelArte = 'poster' | 'fanart' | 'clearlogo' | 'landscape' | 'discart';

export type ImagenDisponible = {
  url: string;
  vista: string;
  ancho: number;
  alto: number;
  idioma: string;
  voto: number;
};

export type User = {
  id: number;
  name: string;
  color: string | null;
  is_admin: number;
  has_pin?: number;
  has_avatar?: number;
  kid_ratings?: string[] | null;
  /** Minutos al día que puede ver (null: sin límite). */
  limite_diario_min?: number | null;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  /*
   * Si hay cuerpo, hay cabecera. Sin `Content-Type` Fastify no parsea el JSON,
   * la ruta ve los campos vacios y contesta 400 sin decir gran cosa: dos
   * llamadas nuevas se escribieron asi y fallaban en silencio.
   *
   * Se mira la cabecera, no si vienen cabeceras: antes bastaba con que la
   * llamada pasara cualquier cabecera propia para que el `Content-Type` ya no
   * se anadiera, y volvia el mismo 400 mudo por otra puerta.
   */
  const cabeceras = new Headers(init?.headers ?? {});
  if (init?.body && !cabeceras.has('Content-Type')) cabeceras.set('Content-Type', 'application/json');
  const res = await fetch(path, { credentials: 'same-origin', ...init, headers: cabeceras });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    // Fuera de casa, lo que toca los discos pide el PIN: se pregunta y se repite la misma petición con él.
    if (res.status === 403 && body.pin === true && typeof init?.body === 'string') return conPin<T>(path, init, body.error);
    throw Object.assign(new Error(body.error ?? 'Error de red'), { status: res.status });
  }
  const datos = (await res.json()) as T;
  // La app del móvil se queda pendiente de lo que se acaba de lanzar, para avisar aunque se cierre.
  if ((datos as { started?: boolean } | null)?.started === true && path.includes('/api/')) enApp()?.trabajo();
  return datos;
}

/** Puente de la app MWScraper (Android); fuera de ella no existe. */
export const enApp = () => (window as unknown as { MWApp?: { trabajo(): void; opciones(): void; sesion(): void } }).MWApp;

/** Quien pregunta el PIN (`PedirPin`). Recibe el motivo y devuelve lo escrito, o null si se cancela. */
let preguntarPin: ((motivo: string) => Promise<string | null>) | null = null;
export const alPedirPin = (f: typeof preguntarPin) => { preguntarPin = f; };
/** Se recuerda unos minutos, solo en memoria: enviar una película son varias operaciones seguidas. */
let pinReciente: { pin: string; hasta: number } | null = null;

async function conPin<T>(path: string, init: RequestInit, motivo: string): Promise<T> {
  const cuerpo = JSON.parse(init.body as string) as { pin?: string };
  let pin = cuerpo.pin === undefined && pinReciente && Date.now() < pinReciente.hasta ? pinReciente.pin : null;
  if (pin === null) {
    pinReciente = null;
    pin = preguntarPin ? await preguntarPin(motivo) : null;
    if (!pin) throw Object.assign(new Error('Cancelado: fuera de casa hace falta el PIN'), { status: 403 });
  }
  const r = await request<T>(path, { ...init, body: JSON.stringify({ ...cuerpo, pin }) });
  pinReciente = { pin: pinReciente?.pin ?? pin, hasta: Date.now() + 10 * 60_000 };
  return r;
}

const post = <T,>(path: string, body?: unknown) =>
  request<T>(path, {
    method: 'POST',
    // Sin cuerpo, sin cabecera: igual que en request(), anunciar JSON vacío
    // hace que Fastify lo rechace con 400 antes de llegar a la ruta. Rompía
    // logout(), scan(), applyCapabilities() y stopTranscribe(), que llaman a
    // post() sin segundo argumento.
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });

export type PropuestaAnime = {
  id: string;
  fuente: 'kitsu' | 'mal' | 'anilist';
  titulo: string;
  tituloOriginal: string | null;
  anio: number | null;
  formato: string | null;
  episodios: number | null;
  sinopsis: string | null;
  nota: number | null;
  portadaUrl: string | null;
  fondoUrl: string | null;
  generos: string[];
  sinonimos: string[];
};

export type AspiranteAnime = { propuesta: PropuestaAnime; confianza: 'exact' | 'strong' | 'weak'; porque: string };

export type CandidatoAnime = {
  itemId: number;
  titulo: string;
  anio: number | null;
  episodiosEnDisco: number;
  confianza: 'exact' | 'strong' | 'weak';
  coincidePor: string;
  propuesta: PropuestaAnime | null;
  alternativas: AspiranteAnime[];
};

export type PerfilDescarga = 'baja' | 'movil' | 'tablet' | 'fhd' | 'uhd' | 'apple' | 'original';
export type CodecDescarga = 'h265' | 'h264';

export type DescargaItem = {
  id: number;
  file_id: number;
  perfil: PerfilDescarga;
  codec: CodecDescarga;
  estado: 'preparando' | 'lista' | 'error';
  bytes: number | null;
  progreso: number;
  error: string | null;
  titulo: string;
  creado: string;
  opciones?: string | null;
  /** De qué título es y por dónde va este perfil: solo en la lista. */
  item_id?: number | null;
  episode_id?: number | null;
  duration?: number | null;
  temporada?: number | null;
  episodio?: number | null;
  episodio_titulo?: string | null;
  position?: number | null;
  watched?: number | null;
  visto_en?: string | null;
};

export type Estadisticas = {
  biblioteca: {
    titulos: number; peliculas: number; series: number; episodios: number;
    ficheros: number; bytes: number; segundos: number;
    porBiblioteca: { nombre: string; titulos: number; bytes: number }[];
    resolucion: { etiqueta: string; n: number; bytes: number }[];
    codec: { etiqueta: string; n: number; bytes: number }[];
    hdr: { etiqueta: string; n: number }[];
    audio: { etiqueta: string; n: number }[];
    idiomasAudio: { etiqueta: string; n: number }[];
    subtitulos: { con: number; sin: number };
  };
  actividad: {
    dias: number; sesiones: number; segundos: number; titulos: number;
    porDia: { dia: string; segundos: number; sesiones: number }[];
    porUsuario: { nombre: string; segundos: number; sesiones: number }[];
    porCliente: { nombre: string; segundos: number; sesiones: number }[];
    porModo: { nombre: string; sesiones: number }[];
    masVistos: { itemId: number; titulo: string; segundos: number; sesiones: number }[];
    reciente: { itemId: number; titulo: string; usuario: string; cuando: string; segundos: number; episodio: string | null }[];
  };
  salud: {
    sinMetadatos: number; sinAnalizar: number; sinSubtitulos: number; episodiosSinFichero: number;
    sinFichero: { id: number; titulo: string; tipo: string }[];
    duplicados: { titulo: string; anio: number | null; n: number }[];
  };
};

export type EstadoNumeracion = {
  showId: number;
  titulo: string;
  tmdbId: string | null;
  total: number;
  temporadas: { temporada: number; episodios: number; primero: number; ultimo: number }[];
  tipo: 'absoluta' | 'hueco' | null;
  sospechoso: boolean;
  motivo: string | null;
  renumerado: boolean;
};

export type PlanNumeracion = {
  showId: number;
  origen: string;
  reparto: { temporada: number; episodios: number }[];
  cambios: { episodeId: number; titulo: string | null; antes: string; despues: string; cambia: boolean }[];
  mueve: number;
  sobran: number;
  aviso: string | null;
};

export const api = {
  me: () => request<User>('/api/me', { signal: AbortSignal.timeout?.(15_000) }),
  /** Poner, cambiar o quitar el PIN. Cadena vacia lo quita. */
  cambiarPin: (userId: number, pin: string, actual: string) =>
    post<{ ok: true; tienePin: boolean; sesionesCerradas: number }>(`/api/users/${userId}/pin`, { pin, actual }),
  users: () => request<{ users: User[]; setupNeeded: boolean }>('/api/users'),
  createUser: (name: string, pin?: string, kidRatings?: string[] | null) =>
    post<{ id: number }>('/api/users', { name, pin: pin || undefined, kidRatings: kidRatings || undefined }),
  updateUser: (userId: number, data: { name?: string; color?: string; isAdmin?: boolean; pin?: string | null; kidRatings?: string[] | null; limiteDiario?: number | null }) =>
    request<{ ok: true }>(`/api/users/${userId}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteUser: (userId: number) =>
    request<{ ok: true }>(`/api/users/${userId}`, { method: 'DELETE' }),
  userAvatarUrl: (userId: number) => `/api/users/${userId}/avatar`,
  uploadAvatar: async (userId: number, file: Blob) => {
    const res = await fetch(`/api/users/${userId}/avatar`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error ?? 'Error subiendo avatar');
    }
    return res.json() as Promise<{ ok: true }>;
  },
  deleteAvatar: (userId: number) =>
    request<{ ok: true }>(`/api/users/${userId}/avatar`, { method: 'DELETE' }),
  login: (userId: number, pin?: string) => post<User>('/api/auth/login', { userId, pin }),
  logout: () => post<{ ok: true }>('/api/auth/logout'),

  home: () => request<{ hero: ItemSummary[]; rows: { key: string; title: string; kind: string; items: ItemSummary[] }[] }>('/api/home'),
  libraries: () => request<{ id: number; name: string; kind: string; count: number }[]>('/api/libraries'),
  genres: (library?: number) => request<{ id: number; name: string; count: number }[]>(`/api/genres${library ? `?library=${library}` : ''}`),
  /** Los estudios de un título con logo, sin repetir y en su orden. */
  studioLogos: (id: number) => request<{ estudios: string[] }>(`/api/items/${id}/studio-logos`),
  studios: (library?: number) => request<{ name: string; count: number }[]>(`/api/studios${library ? `?library=${library}` : ''}`),
  actors: (library?: number) => request<{ id: number; name: string; thumb: string | null; count: number }[]>(`/api/actors${library ? `?library=${library}` : ''}`),
  items: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [string, string][],
    );
    return request<{ total: number; items: ItemSummary[] }>(`/api/items?${qs}`);
  },
  item: (id: number) => request<ItemDetail>(`/api/items/${id}`),
  /** Lo mismo para la pestaña Datos del Scraper: el servidor solo lo sirve así (y a un administrador) si el título es de una carpeta de entrada. */
  itemScraper: (id: number) => request<ItemDetail>(`/api/items/${id}?entrada=1`),
  deleteItem: (id: number, confirmar: string) =>
    request<{ borrado: true; titulo: string; ficheros: number }>(`/api/items/${id}`, {
      method: 'DELETE',
      body: JSON.stringify({ confirmar }),
    }),
  person: (id: number) =>
    request<{
      id: number;
      name: string;
      has_thumb: number;
      detalle?: {
        biography?: string | null;
        birthday?: string | null;
        deathday?: string | null;
        place_of_birth?: string | null;
        known_for_department?: string | null;
      } | null;
      credits: ItemSummary[];
    }>(`/api/people/${id}`),
  search: (q: string) =>
    request<{ items: ItemSummary[]; people: { id: number; name: string; has_thumb: number; count: number }[] }>(
      `/api/search?q=${encodeURIComponent(q)}`,
    ),
  /** Manda el texto a la televisión, que lo recoge en su pantalla de buscar. */
  buscarEnLaTele: (texto: string) =>
    request<{ enviado: string }>('/api/mando/buscar', { method: 'POST', body: JSON.stringify({ texto }) }),
  stats: () => request<{ movies: number; shows: number; episodes: number; users: number; bytes: number }>('/api/stats'),
  sessions: () => request<{ id: string; title: string; mode: string; reasons: string[]; startedAt: string }[]>('/api/sessions'),

  playInfo: (fileId: number) => request<PlayInfo>(`/api/play/${fileId}/info?${esApple() || leeHevc() ? `apple=1&${capsApple()}&` : ''}${capsQuery()}`),
  saveProgress: (body: { itemId: number; episodeId?: number | null; position: number; duration?: number; watched?: boolean; audio?: number | string | null; subtitle?: string | null; cuando?: number }) =>
    post<{ ok: true }>('/api/progress', body),
  /** El punto de un extra va aparte: en `/api/progress` movería el de su película. */
  saveProgressExtra: (id: number, body: { position: number; duration?: number; watched?: boolean; audio?: number | string | null; subtitle?: string | null }) =>
    post<{ ok: true }>(`/api/extras/${id}/progress`, body),
  setWatched: (itemId: number, watched: boolean, episodeId?: number | null) =>
    post<{ ok: true }>(`/api/items/${itemId}/watched`, { watched, episodeId }),
  favorite: (itemId: number, favorite: boolean) => post<{ ok: true }>(`/api/items/${itemId}/favorite`, { favorite }),
  favorites: () => request<ItemSummary[]>('/api/favorites'),
  watchlistToggle: (itemId: number, watchlist: boolean) => post<{ ok: true; watchlist: boolean }>(`/api/items/${itemId}/watchlist`, { watchlist }),
  watchlist: () => request<ItemSummary[]>('/api/watchlist'),
  scan: (ruta?: string) => (ruta ? post<{ started: boolean }>('/api/scan', { ruta }) : post<{ started: boolean }>('/api/scan')),
  /** Cómo va el escaneo y cómo acabó el último; `cambios` desde el 29/10/2026 (lo que entró y salió). */
  scanEstado: () => request<{
    scanning: boolean;
    ultimo: {
      ok: boolean;
      error: string | null;
      cambios?: { titulosAnadidos: number; titulosRetirados: number; ficherosAnadidos: number; ficherosRetirados: number; nuevos: string[]; retirados: string[] } | null;
    } | null;
  }>('/api/scan/estado'),
  scraperDestinos: () => request<{ name: string; path: string; kind: 'movie' | 'show' }[]>('/api/scraper/destinos'),
  scraperFuentes: () => request<{ name: string; path: string; kind: 'movie' | 'show'; titulos: number }[]>('/api/scraper/fuentes'),
  scraperGuardarFuentes: (fuentes: { name: string; path: string; kind: 'movie' | 'show' }[]) =>
    request<{ ok: true; fuentes: { name: string; path: string; kind: 'movie' | 'show' }[] }>('/api/scraper/fuentes', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fuentes }) }),
  pairDevice: (code: string) => post<{ ok: true; user: string }>('/api/auth/device/claim', { code }),

  serverSettings: () => request<ServerSettings>('/api/server-settings'),
  saveServerSettings: (patch: Partial<ServerSettings> & { tmdbApiKey?: string }) =>
    request<{ ok: true; hasTmdbKey: boolean }>('/api/server-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  systemBrowse: (dir?: string) =>
    request<{ current: string; parent: string | null; dirs: { name: string; path: string }[] }>(
      `/api/system/browse${dir ? `?dir=${encodeURIComponent(dir)}` : ''}`,
    ),
  saveSystemLibraries: (libraries: { name: string; path: string; kind: 'movie' | 'show'; activa?: boolean }[]) =>
    request<{ ok: true; libraries: { name: string; path: string; kind: 'movie' | 'show' }[] }>('/api/system/libraries', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ libraries }),
    }),
  licencia: () =>
    request<{ valid: boolean; tier: 'free' | 'pro'; issuedTo?: string; expiresAt?: number; features: string[]; error?: string }>('/api/licencia'),
  saveLicencia: (licenseKey: string) =>
    request<{ ok: true; licencia: { valid: boolean; tier: 'free' | 'pro'; issuedTo?: string; expiresAt?: number; features: string[] } }>('/api/licencia', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey }),
    }),
  deleteLicencia: () =>
    request<{ ok: true; licencia: { valid: boolean; tier: 'free' | 'pro'; issuedTo?: string; expiresAt?: number; features: string[] } }>('/api/licencia', {
      method: 'DELETE',
    }),

  identificarEstado: () => request<IdentificarEstado>('/api/identificar/estado'),
  identificarEjecutar: () => post<{ arrancado: boolean; motivo?: string }>('/api/identificar/ejecutar', {}),
  identificarClasificacion: (itemId: number, categoria: string) =>
    post<{ ok: true }>('/api/identificar/clasificacion', { itemId, categoria }),

  enrichStatus: () => request<EnrichStatus>('/api/enrich/status'),
  enrichScan: (limit: number) => post<{ started: boolean }>('/api/enrich/scan', { limit }),
  enrichCandidates: () => request<{ running: boolean; done: number; total: number; error: string | null; candidates: Candidate[] }>('/api/enrich/candidates'),
  enrichSearch: (query: string, kind: 'movie' | 'show', year?: number | null) =>
    post<{ results: Proposal[] }>('/api/enrich/search', { query, kind, year }),
  enrichApply: (body: { itemId: number; tmdbId: number; kind: 'movie' | 'show'; fields: string[]; overwrite?: boolean; identidad?: boolean }) =>
    post<{ applied: string[]; title: string }>('/api/enrich/apply', body),
  enrichDismiss: (itemId: number) => post<{ ok: true }>('/api/enrich/dismiss', { itemId }),

  // Scraper (solo administrador)
  scraperTitulos: (p: { filtro: string; q: string; kind: string; offset: number }) =>
    request<ScraperLista>('/api/scraper/titulos?' + new URLSearchParams({ filtro: p.filtro, q: p.q, kind: p.kind, offset: String(p.offset) })),
  scraperArteCarpeta: (id: number) =>
    request<{ carpeta: string | null; pasos: { papel: string; hacia: string; retira: string | null }[] }>('/api/scraper/arte-carpeta/' + id),
  scraperArteCarpetaAplicar: (id: number) =>
    post<{ escritos: string[]; retirados: number }>('/api/scraper/arte-carpeta/' + id, { confirmar: true }),
  scraperOrganizar: (id: number, edicion: string) =>
    request<{ pasos: { tipo: 'fichero' | 'carpeta'; desde: string; final: string }[] }>('/api/scraper/organizar/' + id + '?' + new URLSearchParams({ edicion })),
  scraperOrganizarAplicar: (id: number, edicion: string) => post<{ movidos: number }>('/api/scraper/organizar/' + id, { confirmar: true, edicion }),
  scraperNuevos: () => request<ScraperNuevos>('/api/scraper/nuevos'),
  scraperNuevosLimpiar: () => post<{ ok: boolean }>('/api/scraper/nuevos/limpiar', {}),
  scraperIgnorar: (ids: number[]) => post<{ ok: boolean }>('/api/scraper/ignorar', { ids }),
  scraperCambiarTipo: (itemId: number, kind: 'movie' | 'show') =>
    post<{ ok: boolean; itemId: number; kind: 'movie' | 'show' }>('/api/scraper/cambiar-tipo', { itemId, kind }),
  scraperNuevosLista: (p: { biblioteca: string; q: string; todos: boolean }) =>
    request<{ items: Candidato[]; sinRegistrar: { carpeta: string; ruta: string; tipo: 'carpeta' | 'video'; biblioteca: string }[]; fuentes: { name: string; ruta: string; kind: 'movie' | 'show'; pendientes: number; entrada: boolean }[] }>('/api/scraper/nuevos/lista?' + new URLSearchParams({ biblioteca: p.biblioteca, q: p.q, todos: p.todos ? '1' : '0' })),
  scraperNuevosBuscar: (ids: number[], rutas: string[]) => post<{ started: boolean }>('/api/scraper/nuevos/buscar', { ids, rutas }),
  scraperNuevosAplicar: (items: { itemId: number; tmdbId: number }[]) => post<{ started: boolean }>('/api/scraper/nuevos/aplicar', { items }),
  scraperLotePlan: (ids: number[]) => request<{ planes: { itemId: number; titulo: string; error: string | null; pasos: { tipo: 'fichero' | 'carpeta'; desde: string; final: string }[] }[] }>('/api/scraper/lote/plan?ids=' + ids.join(',')),
  scraperLoteAplicar: (ids: number[], copiarArte: boolean, escribirNfo: boolean) => post<{ started: boolean }>('/api/scraper/lote/aplicar', { ids, copiarArte, escribirNfo, confirmar: true }),
  gestor: () => request<GestorEstado>('/api/gestor'),
  gestorLista: (p: { motivo: string; q: string; offset: number }) =>
    request<GestorLista>('/api/gestor/lista?' + new URLSearchParams({ motivo: p.motivo, q: p.q, offset: String(p.offset) })),
  gestorRevisar: () => post<{ started: boolean }>('/api/gestor/revisar', {}),
  gestorGestionar: (activo: boolean) => post<{ ok: boolean }>('/api/gestor/gestionar', { activo }),
  gestorPlan: (items: GestorEncargo[]) => post<{ planes: GestorPlan[] }>('/api/gestor/plan', { items }),
  gestorAplicar: (items: GestorEncargo[]) => post<{ started: boolean; total: number }>('/api/gestor/aplicar', { items, confirmar: true }),
  gestorDescartar: (id: number) => post<{ ok: boolean }>('/api/gestor/descartar/' + id, {}),
  gestorSustituirPlan: (id: number, tmdb: number | null, comparar: boolean) =>
    request<{ existe: string | null; plan: PlanSustitucion | null }>(`/api/gestor/sustituir/${id}?tmdb=${tmdb ?? ''}&plan=${comparar ? 1 : 0}`),
  gestorSustituir: (id: number, tmdb: number | null) => post<{ started: boolean }>('/api/gestor/sustituir/' + id, { confirmar: true, tmdb }),
  scraperNfo: (id: number) => request<{ pasos: { tipo: string; hacia: string; retira: string | null }[] }>('/api/scraper/nfo/' + id),
  scraperNfoAplicar: (id: number) => post<{ escritos: string[]; retirados: number }>('/api/scraper/nfo/' + id, { confirmar: true }),
  scraperEnvioPlan: (ids: number[], destino: string) =>
    request<{ planes: { itemId: number; titulo: string; error: string | null; destino: string | null; bytes: number; libre: number | null; mismoDisco: boolean }[] }>('/api/scraper/enviar/plan?' + new URLSearchParams({ ids: ids.join(','), destino })),
  scraperEnviar: (ids: number[], destino: string, quitarOriginal: boolean, verificacion: 'rapida' | 'completa') => post<{ started: boolean }>('/api/scraper/enviar', { ids, destino, quitarOriginal, verificacion, confirmar: true }),
  scraperEnvio: () => request<EstadoEnvio>('/api/scraper/envio'),
  scraperHistorial: (id: number) => request<{ ultima: { id: number; fecha: string; etiqueta: string } | null }>('/api/scraper/historial/' + id),
  scraperDeshacer: (id: number) => post<{ fecha: string; etiqueta: string }>('/api/scraper/deshacer/' + id),
  scraperTitulo: (id: number) => request<ScraperTitulo>('/api/scraper/titulo/' + id),
  scraperResolver: (entrada: string, kind: 'movie' | 'show', year?: number | null) =>
    post<{ propuestas: Proposal[]; aviso?: string }>('/api/scraper/resolver', { entrada, kind, year }),
  /** Lo mismo con OMDb (título o id de IMDb). Su sinopsis y su título vienen en inglés; no tiene fondo ni logo. */
  /** `enlazarTmdb`: el Asistente aplica con TMDb, así que el servidor cruza lo hallado por IMDb y descarta lo que TMDb no conoce. */
  scraperResolverOmdb: (entrada: string, kind: 'movie' | 'show', year?: number | null, enlazarTmdb?: boolean) =>
    post<{ propuestas: Proposal[]; aviso?: string }>('/api/scraper/resolver-omdb', { entrada, kind, year, enlazarTmdb }),
  scraperResolverTvdb: (entrada: string, kind: 'movie' | 'show', year?: number | null, enlazarTmdb?: boolean) =>
    post<{ propuestas: Proposal[]; aviso?: string }>('/api/scraper/resolver-tvdb', { entrada, kind, year, enlazarTmdb }),

  /** Todas las fuentes de un título a la vez, enlazadas por sus ids (TMDb o IMDb). */
  fuentesFicha: (kind: 'movie' | 'show', ids: { tmdbId?: number; imdbId?: string }) =>
    post<{ ids: { tmdbId: number | null; imdbId: string | null; tvdbId: number | null }; fichas: FichaFuente[]; avisos: string[] }>('/api/scraper/fuentes-ficha', { kind, ...ids }),
  /** Aplicar eligiendo de qué fuente sale cada dato (`{ plot: 'tvdb', rating: 'omdb' }`). */
  aplicarMezcla: (b: { itemId: number; kind: 'movie' | 'show'; tmdbId?: number; imdbId?: string; elecciones: Record<string, FuenteDatos> }) =>
    post<{ ok: true; aplicado: { campo: string; fuente: FuenteDatos }[] }>('/api/scraper/aplicar-mezcla', b),
  scraperAplicarOmdb: (b: { itemId: number; imdbId: string; kind: 'movie' | 'show'; fields: ('poster' | 'plot' | 'rating' | 'genres')[]; overwrite?: boolean; identidad?: boolean }) =>
    post<{ applied: string[]; title: string }>('/api/scraper/aplicar-omdb', b),

  // Actividad (solo administrador): quién ve qué, mensajes y parar.
  actividad: () => request<Aparato[]>('/api/actividad'),
  actividadMensaje: (sesion: string, texto: string) => post<{ enviado: true }>(`/api/actividad/${sesion}/mensaje`, { texto }),
  actividadParar: (sesion: string) => post<{ parado: true }>(`/api/actividad/${sesion}/parar`, {}),
  actividadCerrar: (sesion: string) => request<{ cerradas: number }>(`/api/actividad/${sesion}`, { method: 'DELETE' }),
  // Lo que el servidor tiene para este aparato: avisos del administrador.
  mando: () => request<{ mensaje: string | null; parar: boolean }>('/api/mando'),

  // Historial de visionado por persona (propio, o el de quien sea si eres administrador).
  historial: (userId: number, limit = 50, offset = 0) =>
    request<HistorialRespuesta>(`/api/historial/${userId}?limit=${limit}&offset=${offset}`),

  // `resumen=1`: esta web sabe qué es un resumen («Anteriormente en…»); a los clientes viejos no se les manda.
  skipRanges: (episodeId: number) => request<{ ranges: SkipRange[] }>(`/api/episodes/${episodeId}/skip?resumen=1`),
  skipStatus: () => request<{ job: SkipJob; shows: SkipShow[] }>('/api/skip/status'),
  detectSkips: (showId: number, kind: 'cabecera' | 'creditos') => post<{ started: boolean }>('/api/skip/detect', { showId, kind }),
  plataformas: () => request<{ plataformas: Plataforma[]; total: number; consultados: number; conPlataforma: number; porPlataforma: (Plataforma & { titulos: number })[]; job: { running: boolean; total: number; hechos: number; conPlataforma: number; error: string | null } }>('/api/plataformas'),
  dondeVer: (itemId: number) => request<DondeVer>(`/api/items/${itemId}/plataformas`),
  trailer: (itemId: number, temporada?: number) =>
    request<{ trailer: { youtube: string; idioma: string; calidad: number; de?: 'temporada' | 'titulo' } | null }>(
      `/api/items/${itemId}/trailer${temporada !== undefined ? `?temporada=${temporada}` : ''}`,
    ),
  catalogoPlataforma: (clave: string, kind: 'movie' | 'show', orden: string, pagina: number) =>
    request<{ total: number; paginas: number; items: FichaPlataforma[] }>(
      `/api/plataformas/${clave}/catalogo?kind=${kind}&orden=${orden}&pagina=${pagina}`,
    ),
  refrescarPlataformas: () => post<{ started: boolean; total: number }>('/api/plataformas/refrescar', {}),
  creditosPeliculas: () => request<CreditosPeliculas>('/api/skip/peliculas'),
  detectarCreditosPeliculas: () => post<{ started: boolean; total: number }>('/api/skip/peliculas/detectar', {}),
  pararCreditosPeliculas: () => post<{ parando: boolean }>('/api/skip/peliculas/parar', {}),
  afinarCreditosPeliculas: () => post<{ started: boolean; total: number }>('/api/skip/peliculas/afinar', {}),
  pararAfinadoCreditos: () => post<{ parando: boolean }>('/api/skip/peliculas/afinar/parar', {}),
  deshacerAfinadoCreditos: () => post<{ vueltas: number }>('/api/skip/peliculas/afinar/deshacer', {}),
  introdbStatus: () => request<{ job: IntroDBJob }>('/api/skip/introdb'),
  sincronizarIntroDB: (todas = false) => post<{ started: boolean; total: number }>('/api/skip/introdb/sincronizar', { todas }),
  pararIntroDB: () => post<{ parando: boolean }>('/api/skip/introdb/parar', {}),

  searchDialogue: (q: string) =>
    request<{ hits: DialogueHit[]; stats: DialogueStats; error?: string }>(`/api/search/dialogue?q=${encodeURIComponent(q)}`),
  dialogueStatus: (language = 'spa') => request<DialogueStats>(`/api/dialogue/status?language=${encodeURIComponent(language)}`),
  indexDialogue: (language: string, reset = false) => post<{ started: boolean }>('/api/dialogue/index', { language, reset }),

  /** Featurettes, tomas falsas y «como se hizo» de un titulo. */
  extras: (itemId: number) => request<{ extras: Extra[] }>(`/api/items/${itemId}/extras`),
  extrasTmdb: (itemId: number) => request<{ videos: ExtraTmdb[] }>(`/api/items/${itemId}/extras/tmdb`),
  descargarExtra: (itemId: number, data: { youtubeKey: string; titulo: string; tipo: string }) =>
    post<{ ok: boolean; path?: string; error?: string }>(`/api/items/${itemId}/extras/download`, data),
  actualizarTipoExtra: (id: number, tipo: string) =>
    request<{ ok: boolean }>(`/api/extras/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tipo }),
    }),
  actualizarExtra: (id: number, data: { tipo?: string; titulo?: string }) =>
    request<{ ok: boolean }>(`/api/extras/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  identificarExtras: (itemId: number) =>
    post<{ identificados: number; total: number; detalles: any[] }>(`/api/items/${itemId}/extras/identificar`, {}),
  identificarExtrasBiblioteca: () =>
    post<{ totalGenericos: number; identificados: number; itemsProcesados: number; detalles: any[] }>(
      '/api/mantenimiento/extras/identificar',
      {},
    ),

  collections: () => request<CollectionSummary[]>('/api/collections'),
  /** Editar a mano los datos de un título (solo administrador). Solo cambia la base de datos; se deshace con `scraperDeshacer`. */
  editarMetadatos: (itemId: number, cambios: CambiosMetadatos) =>
    request<{ ok: true; campos: string[] }>(`/api/items/${itemId}/metadatos`, { method: 'POST', body: JSON.stringify(cambios) }),
  /** El mismo dato (estudio, edad o saga) para varios títulos a la vez; solo administrador. Cada uno se deshace desde su ficha. */
  editarLote: (ids: number[], cambios: { studio?: string | null; mpaa?: string | null; collection?: string | null }) =>
    request<{ ok: true; hechos: number; fallos: { id: number; error: string }[] }>('/api/scraper/lote-datos', { method: 'POST', body: JSON.stringify({ ids, cambios }) }),
  /** Cambiar o quitar (`null`) la saga de un título; solo administrador. No toca el NFO de la carpeta. */
  ponerColeccion: (itemId: number, coleccion: string | null) =>
    request<{ ok: true; anterior: string | null; coleccion: string | null }>(`/api/items/${itemId}/coleccion`, { method: 'POST', body: JSON.stringify({ coleccion }) }),
  /** La imagen propia de una saga; solo sirve si `imagen_propia` viene a 1. */
  imagenSaga: (nombre: string, w: number) => `/api/collections/${encodeURIComponent(nombre)}/imagen?w=${w}`,
  /** El fondo propio (fanart) de una saga; solo sirve si `fondo_propio` viene a 1. */
  fondoSaga: (nombre: string, w: number) => `/api/collections/${encodeURIComponent(nombre)}/fondo?w=${w}`,
  collection: (name: string) =>
    request<{
      name: string;
      items: ItemSummary[];
      arteItemId: number | null;
      arteImagen: boolean;
      arteFondo: boolean;
      actualizado?: string | null;
      poster_id: number | null;
      fanart_id: number | null;
    }>(`/api/collections/${encodeURIComponent(name)}`),
  collectionImagenes: (name: string, q?: string) =>
    request<{ posters: ImagenDisponible[]; fanarts: ImagenDisponible[] }>(
      `/api/collections/${encodeURIComponent(name)}/imagenes${q ? `?q=${encodeURIComponent(q)}` : ''}`,
    ),
  ponerArteSaga: (
    name: string,
    body: { itemId?: number | null; buzon?: string; url?: string; papel?: 'poster' | 'fanart' },
  ) => post<{ ok: boolean }>(`/api/collections/${encodeURIComponent(name)}/arte`, body),
  subirArteSaga: (name: string, papel: 'poster' | 'fanart', fichero: File) =>
    request<{ ok: boolean }>(`/api/collections/${encodeURIComponent(name)}/arte/subir?papel=${papel}`, {
      method: 'POST',
      body: fichero,
    }),

  trickplay: async (fileId: number): Promise<Trickplay | null> => {
    const res = await fetch(`/api/play/${fileId}/trickplay`, { credentials: 'same-origin' });
    if (res.status === 200) return res.json();
    return null;
  },

  enrichItem: (itemId: number) => request<Candidate>(`/api/enrich/item/${itemId}`),
  /** Todas las imagenes que TMDb tiene de ese titulo, por papeles. */
  enrichImagenes: (kind: 'movie' | 'show', tmdbId: number) =>
    request<Record<PapelArte, ImagenDisponible[]>>(`/api/enrich/imagenes/${kind}/${tmdbId}`),
  /** Poner una imagen concreta; con url null se suelta y vuelve la de la carpeta. */
  ponerArte: (itemId: number, papel: PapelArte, url: string | null) =>
    post<{ papel: PapelArte }>('/api/enrich/arte', { itemId, papel, url }),
  /**
   * Subir una imagen del propio ordenador. Va el fichero crudo, sin formulario:
   * el servidor lo recibe como un Buffer y decide el formato por los primeros
   * bytes, no por lo que diga aquí el navegador.
   */
  // Se lee antes de mandarla: dentro de la app de Android el fichero elegido no se puede enviar directamente («Failed to fetch»).
  subirArte: async (itemId: number, papel: PapelArte, fichero: File) =>
    request<{ papel: PapelArte; ruta: string }>(
      `/api/enrich/arte/subir?itemId=${itemId}&papel=${papel}`,
      { method: 'POST', headers: { 'Content-Type': fichero.type || 'image/jpeg' }, body: await fichero.arrayBuffer() },
    ),
  /** Las imágenes que hay en data/arte-entrada, para elegir sin subir nada. */
  buzonArte: () => request<{ carpeta: string; imagenes: { nombre: string; bytes: number }[] }>('/api/enrich/arte/buzon'),
  ponerArteDelBuzon: (itemId: number, papel: PapelArte, nombre: string) =>
    post<{ papel: PapelArte }>('/api/enrich/arte/buzon', { itemId, papel, nombre }),

  animeItem: (itemId: number) => request<CandidatoAnime>(`/api/anime/item/${itemId}`),
  animeSearch: (query: string, year?: number | null) =>
    post<{ results: PropuestaAnime[] }>('/api/anime/search', { query, year }),
  animeApply: (body: { itemId: number; animeId: string; campos: string[]; overwrite?: boolean }) =>
    post<{ aplicado: string[]; titulo: string; fuente: string }>('/api/anime/apply', body),

  descargas: () => request<{ perfiles: Record<string, { nombre: string; estimacion?: string; techoKbps?: number }>; descargas: DescargaItem[] }>('/api/descargas'),
  descargaPedir: (fileId: number, perfil: PerfilDescarga, codec: CodecDescarga = 'h265', opciones?: { audio?: number; subs: boolean; hdr: boolean }) =>
    post<DescargaItem>('/api/descargas', { fileId, perfil, codec, opciones }),
  descargaBorrar: (id: number) => request<{ borrado: true }>(`/api/descargas/${id}`, { method: 'DELETE' }),
  descargaPistas: (id: number) => request<Pick<PlayInfo, 'duration' | 'video' | 'audio'>>(`/api/descargas/${id}/pistas`),
  descargaUrl: (id: number) => `/api/descargas/${id}/fichero`,

  estadisticas: (dias = 30) => request<Estadisticas>(`/api/estadisticas?dias=${dias}`),

  numeracion: (showId: number) => request<EstadoNumeracion>(`/api/numeracion/${showId}`),
  numeracionSospechosas: () => request<{ series: EstadoNumeracion[] }>('/api/numeracion/sospechosas'),
  numeracionPlan: (showId: number, body: { modo?: string; reparto?: number[]; temporada?: number; desde?: number; delta?: number }) =>
    post<PlanNumeracion>(`/api/numeracion/${showId}/plan`, body),
  numeracionAplicar: (showId: number, plan: PlanNumeracion) =>
    post<{ movidos: number; estado: EstadoNumeracion }>(`/api/numeracion/${showId}/aplicar`, plan),

  capabilities: (force = false) => request<Capabilities>(`/api/capabilities${force ? '?force=1' : ''}`),
  applyCapabilities: () => post<{ applied: Capabilities['best'] }>('/api/capabilities/apply'),

  mantenimientoEstado: () =>
    request<{
      baseDeDatos: { bytes: number };
      cacheImagenes: { bytes: number; ficheros: number };
      trickplay: { bytes: number; ficheros: number };
      copias: { total: number; ultima: string | null };
    }>('/api/mantenimiento/estado'),
  novedades: () => request<{ desde: string | null; total: number; items: { id: number; title: string; kind: string; year: number | null }[] }>('/api/novedades'),
  novedadesVistas: () => post<{ ok: boolean }>('/api/novedades/vistas', {}),
  mantenimientoAvisos: () => request<{ avisos: { nivel: 'error' | 'aviso'; texto: string }[] }>('/api/mantenimiento/avisos'),
  mantenimientoLimpiar: () => post<{ cacheImagenes: number; trickplayHuerfano: number }>('/api/mantenimiento/limpiar', {}),
  mantenimientoOptimizar: () => post<{ antes: number; despues: number }>('/api/mantenimiento/optimizar', {}),
  mantenimientoCopia: () => post<{ ruta: string }>('/api/mantenimiento/copia', {}),
  trickplayEstado: () =>
    request<{
      lote: { running: boolean; total: number; hechas: number; fallos: number; actual: string; parando: boolean; esperando: boolean; finishedAt: string | null };
      cobertura: { hechas: number; total: number };
    }>('/api/trickplay/estado'),
  trickplayLote: (todo: boolean) => post<{ started: boolean; total: number }>('/api/trickplay/lote', { todo }),
  trickplayParar: () => post<{ parando: boolean }>('/api/trickplay/parar', {}),
  capitulosEstado: () =>
    request<{ enCurso: boolean; inicio: number | null; fin: number | null; codigo: number | null; revisadas: number; guardadas: number; conCapitulos: number; ultima: string }>(
      '/api/mantenimiento/capitulos',
    ),
  capitulosLanzar: () => post<{ lanzado: boolean }>('/api/mantenimiento/capitulos', {}),
  capitulosParar: () => post<{ parando: boolean }>('/api/mantenimiento/capitulos/parar', {}),

  subtitlesAvailable: () => request<{ available: boolean; script: string }>('/api/subtitles/available'),
  subtitlesJob: () => request<SubtitleJob>('/api/subtitles/job'),
  subtitlesFetch: (body: { fileId: number; languages?: string; forced?: boolean; mux?: boolean; localOnly?: boolean; dryRun?: boolean }) =>
    post<{ started: boolean; title: string }>('/api/subtitles/fetch', body),
  subtitlesSearch: <T,>(body: { fileId: number; languages?: string }) => post<T>('/api/subtitles/search', body),
  subtitlesDownload: <T,>(body: Record<string, unknown>) => post<T>('/api/subtitles/download', body),
  transcribeJob: () => request<TranscribeJob>('/api/subtitles/transcribe'),
  transcribe: (body: { fileId?: number; fileIds?: number[]; model?: string; language?: string; force?: boolean }) =>
    post<{ started: boolean; title: string }>('/api/subtitles/transcribe', body),
  stopTranscribe: () => post<{ ok: true }>('/api/subtitles/transcribe/stop'),
  missingSubtitles: (limit = 60) =>
    request<{ stats: { ficheros: number; horas: number }; files: MissingSubtitleFile[] }>(`/api/subtitles/missing?limit=${limit}`),
};

export type MissingSubtitleFile = {
  id: number;
  duration: number | null;
  title: string;
  season: number | null;
  episode: number | null;
  library: string;
};

export type TranscribeJob = {
  running: boolean;
  fileId: number | null;
  title: string;
  log: string[];
  result: { frases: number; idioma: string; segundos: number } | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  queue: number[];
  done: number;
  failed: number;
};

export type SkipRange = { kind: 'intro' | 'credits' | 'recap'; start_s: number; end_s: number; confidence: number };

export type SkipJob = {
  running: boolean;
  showId: number | null;
  showTitle: string;
  season: number | null;
  kind: string;
  found: number;
  error: string | null;
  finishedAt: string | null;
};

export type IntroDBJob = {
  running: boolean;
  total: number;
  hechos: number;
  encontrados: number;
  descartados: number;
  actual: string;
  parando: boolean;
  esperando: boolean;
  error: string | null;
  finishedAt: string | null;
};

export type SkipShow = { id: number; title: string; episodes: number; intros: number; credits: number };

export type Plataforma = { clave: string; id: number; nombre: string };

/** Dónde ver un título fuera de la biblioteca. `enlace` es la página de TMDb. */
export type DondeVer = {
  suscripcion: { clave: string; nombre: string }[];
  alquiler: { clave: string; nombre: string }[];
  enlace: string;
};

export type FichaPlataforma = {
  tmdbId: number;
  kind: 'movie' | 'show';
  title: string;
  year: number | null;
  rating: number | null;
  overview: string;
  poster: string | null;
  backdrop: string | null;
  /** Id del título en la biblioteca, si ya se tiene: entonces se abre aquí. */
  enBiblioteca: number | null;
};

export type CreditosPeliculas = {
  job: {
    running: boolean;
    total: number;
    hechas: number;
    actual: string;
    conCreditos: number;
    conEscenas: number;
    parando: boolean;
    esperando: boolean;
    error: string | null;
    finishedAt: string | null;
  };
  analizadas: number;
  conCreditos: number;
  conEscenas: number;
  /** Afinado del inicio con el primer negro (creditos-afinado.ts). */
  afinado?: {
    job: { running: boolean; total: number; hechas: number; afinadas: number; actual: string; parando: boolean; esperando: boolean; error: string | null; finishedAt: string | null };
    conRango: number;
    afinadas: number;
    vistas: number;
  };
};

export type DialogueHit = {
  itemId: number;
  title: string;
  year: number | null;
  kind: string;
  fileId: number;
  episodeId: number | null;
  season: number | null;
  episode: number | null;
  startMs: number;
  snippet: string;
};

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

export type ResumenHistorial = {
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
};

export type HistorialRespuesta = { items: FilaHistorial[]; resumen: ResumenHistorial };

export type Aparato = {
  sesion: string;
  dispositivo: string | null;
  ultimaVez: string;
  userId: number;
  usuario: string;
  color: string | null;
  esAdmin: number;
  viendo: {
    itemId: number;
    fileId: number | null;
    titulo: string;
    episodio: string | null;
    posicion: number;
    duracion: number | null;
    modo: string | null;
    cliente: string | null;
    desde: string;
  } | null;
};

export type EstadoIndexado = {
  enCurso: boolean;
  idioma: string;
  hechos: number;
  total: number;
  frases: number;
  empezadoEn: string | null;
  terminadoEn: string | null;
  error: string | null;
};
export type DialogueStats = {
  ficheros: number;
  frases: number;
  disponibles: number;
  pendientes: number;
  indexado: EstadoIndexado;
};

export type CollectionSummary = {
  name: string;
  count: number;
  first_year: number | null;
  last_year: number | null;
  poster_id: number | null;
  /** 1 si la saga tiene una imagen propia, elegida a mano. */
  imagen_propia?: number;
  /** 1 si la saga tiene un fondo propio, elegido a mano. */
  fondo_propio?: number;
  /** Cuándo se cambió su arte a mano: va en la URL para saltarse la caché. */
  arte_actualizado?: string | null;
  fanart_id: number | null;
  seen?: number;
};

export type Trickplay = {
  /** Las hojas de una copia guardada en el aparato; sin esto, se piden al servidor. */
  hojas?: string[];
  fileId: number;
  tileWidth: number;
  tileHeight: number;
  columns: number;
  rows: number;
  sheets: number;
  times: number[];
};

export const trickplaySheet = (fileId: number, index: number) => `/api/play/${fileId}/trickplay/${index}.jpg`;

export type HwAccel = 'qsv' | 'nvenc' | 'amf' | 'none';
export type TranscodeCodec = 'h264' | 'hevc';

export type Capabilities = {
  detectedAt: string;
  cpu: { model: string; cores: number; memoryGb: number };
  gpus: { name: string; driver: string; memoryMb: number | null }[];
  hwaccels: string[];
  encoders: { name: string; label: string; compiled: boolean; working: boolean; realtimeFactor: number | null; note?: string }[];
  tonemap: { supported: boolean; note: string };
  best: { hwaccel: HwAccel; encoder: string; transcodeQuality: number; tonemap: boolean; concurrentStreams: number };
  notes: string[];
};

export type SubtitleJob = {
  running: boolean;
  fileId: number | null;
  title: string;
  log: string[];
  exitCode: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  outcome: string | null;
};

export type ServerSettings = {
  readOnly: boolean;
  hwaccel: HwAccel;
  transcodeCodec?: TranscodeCodec;
  transcodeQuality: number;
  tonemap: boolean;
  tmdbLanguage: string;
  hasTmdbKey: boolean;
  port: number;
  transcodeDir: string;
  libraries: { name: string; path: string; kind: string }[];
};

export type Proposal = {
  /** De dónde sale: TMDb si falta. Las de OMDb llevan `tmdbId: 0` y se identifican por `imdbId`. */
  fuente?: 'tmdb' | 'omdb' | 'tvdb';
  imdbId?: string | null;
  tmdbId: number;
  kind: 'movie' | 'show';
  title: string;
  originalTitle?: string;
  year: number | null;
  overview: string | null;
  rating: number | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  logoUrl: string | null;
  genres: string[];
  reparto?: { nombre: string; personaje: string }[];
  directores?: string[];
  guionistas?: string[];
  estudios?: string[];
  paises?: string[];
};

/** Una fuente de datos de un título (TMDb, TVDB, OMDb, TVmaze), con el idioma en que vienen su título, sinopsis y géneros. */
export type FuenteDatos = 'tmdb' | 'tvdb' | 'omdb' | 'tvmaze';
export type FichaFuente = {
  fuente: FuenteDatos; id: string; enlace: string | null; idioma: 'es' | 'en';
  title: string | null; year: number | null; overview: string | null; rating: number | null; votos: number | null;
  genres: string[]; certificacion: string | null; runtime: number | null;
  posterUrl: string | null; backdropUrl: string | null; logoUrl: string | null;
};

export type Candidate = {
  itemId: number;
  title: string;
  year: number | null;
  kind: 'movie' | 'show';
  libraryName: string;
  missing: string[];
  confidence: 'exact' | 'strong' | 'weak';
  matchedBy: string;
  proposal: Proposal | null;
  alternatives: Proposal[];
};

export type Candidato = { id: number; titulo: string; anio: number | null; kind: 'movie' | 'show'; carpeta: string; biblioteca: string; ruta: string; alta: string | null; escrapeado: boolean };
export type EstadoTrabajo<T> = { fase?: string; corriendo: boolean; hechos: number; total: number; error: string | null; resultados: T[]; terminado: string | null };
export type FilaNueva = {
  itemId: number; titulo: string; anio: number | null; kind: 'movie' | 'show'; biblioteca: string;
  propuesta: Proposal | null; alternativas: Proposal[]; confianza: 'segura' | 'probable' | 'dudosa' | 'ninguna';
};
export type ResultadoNuevo = { itemId: number; titulo: string; ok: boolean; error?: string; movidos?: number; detalle?: string };
export type ScraperNuevos = { pendientes: number; busqueda: EstadoTrabajo<FilaNueva>; aplicacion: EstadoTrabajo<ResultadoNuevo>; renombrado: EstadoTrabajo<ResultadoNuevo> };
export type EstadoEnvio = {
  corriendo: boolean; hechos: number; total: number; actual: string; fase: string; bytesHechos: number; bytesTotal: number; archivo: string; despacio?: boolean;
  resultados: { itemId: number; titulo: string; ok: boolean; error?: string; destino?: string; copiado?: boolean }[]; terminado: string | null;
};
export type ScraperFila = { id: number; title: string; year: number | null; kind: 'movie' | 'show'; biblioteca: string; tmdb_id: string | null; imdb_id: string | null; origen: string | null; arte_actualizado: string | null; poster: number; fanart: number; logo: number; sinopsis: number; edad: number };
export type ScraperLista = { total: number; offset: number; pagina: number; items: ScraperFila[]; cuenta: Record<string, number> };
export type ScraperTitulo = {
  id: number; title: string; original_title: string | null; year: number | null; kind: 'movie' | 'show'; biblioteca: string;
  tmdb_id: string | null; imdb_id: string | null; plot: string | null; tagline: string | null; rating: number | null; mpaa: string | null;
  runtime: number | null; collection: string | null; studio: string | null; country: string | null; premiered: string | null;
  origen: string | null; arte_fijado: string | null; arte_actualizado: string | null; poster: number; fanart: number; logo: number;
  reparto: number;
};

/** Identificación automática por nombre (MediaWatch Server). */
export type IdentificarEstado = {
  portable: boolean;
  configurada: boolean;
  enCurso: boolean;
  pendientes: number;
  dudosos: number;
  identificados: number;
  sinClasificar: { id: number; title: string; year: number | null; kind: string }[];
};

export type EnrichStatus = {
  configured: boolean;
  missing: { total: number; sin_poster: number; sin_fondo: number; sin_logo: number; sin_sinopsis: number; sin_valoracion: number };
  job: { running: boolean; done: number; total: number; error: string | null; finishedAt: string | null; found: number };
};

/*
 * `v`: el fichero de cada imagen se llama siempre igual en disco
 * (`poster.jpg`…), así que la URL no cambia sola cuando se elige otra
 * carátula. Sin este parámetro, el navegador seguía enseñando la que tenía en
 * su propia caché aunque el servidor ya sirviera otra — «elijo una imagen y
 * no cambia nada». `arte_actualizado` del título hace de versión.
 */
const v = (stamp?: string | null) => (stamp ? `&v=${encodeURIComponent(stamp)}` : '');

export const img = {
  poster: (id: number, w = 320, stamp?: string | null) => `/api/items/${id}/poster?w=${w}${v(stamp)}`,
  fanart: (id: number, w = 1600, stamp?: string | null) => `/api/items/${id}/fanart?w=${w}${v(stamp)}`,
  logo: (id: number, w = 500, stamp?: string | null) => `/api/items/${id}/logo?w=${w}${v(stamp)}`,
  landscape: (id: number, w = 640, stamp?: string | null) => `/api/items/${id}/landscape?w=${w}${v(stamp)}`,
  discart: (id: number, w = 600, stamp?: string | null) => `/api/items/${id}/discart?w=${w}${v(stamp)}`,
  episode: (id: number, w = 420) => `/api/episodes/${id}/thumb?w=${w}`,
  // `v` sube cuando se rehacen las fotos (26/10/2026: de 300 a 632 px): el servidor deja guardarlas 30 días en el aparato.
  person: (id: number, w = 160) => `/api/people/${id}/thumb?w=${w}&v=3`,
  studio: (id: number, w = 360) => `/api/items/${id}/studio-logo?w=${w}`,
  /** El logo de un estudio por nombre, ya aclarado o dorado por el servidor. `v` sube con cada cambio de estilo (caché de 30 días). */
  estudio: (nombre: string, w = 400) => `/api/studios/${encodeURIComponent(nombre)}/logo?claro=1&v=10&w=${w}`,
};

function supports(type: string): boolean {
  if (typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(type)) return true;
  const probe = document.createElement('video');
  return probe.canPlayType(type) === 'probably';
}

/** Navegador que no es de Apple pero lee HEVC por trozos: puede con la misma lista que el iPad, con el 4K original incluido. */
export function leeHevc(): boolean {
  return typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('video/mp4; codecs="hvc1.2.4.L153.B0"');
}

/** Velocidad de bajada en b/s, midiendo 1,2 s como mucho. Si no se puede medir, una prudente. */
export async function medirLinea(): Promise<number> {
  const corte = new AbortController();
  const tope = window.setTimeout(() => corte.abort(), 1200);
  let primero = 0, ultimo = 0, bytes = 0;
  try {
    const lector = (await fetch('/api/linea', { signal: corte.signal, cache: 'no-store' })).body!.getReader();
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      ultimo = performance.now();
      // El primer bloque marca la salida: lo de antes es lo que tarda en contestar, no la línea.
      if (primero) bytes += value.length; else primero = ultimo;
    }
  } catch { /* se acabó el tiempo: vale lo medido hasta aquí */ } finally { window.clearTimeout(tope); }
  return bytes > 50_000 && ultimo > primero ? Math.min(500_000_000, (bytes * 8000) / (ultimo - primero)) : 5_000_000;
}

let cachedCaps: string | null = null;

/** The server needs to know what this browser can decode before choosing copy vs encode. */
export function capsQuery(): string {
  if (cachedCaps) return cachedCaps;
  const params = new URLSearchParams();
  if (supports('video/mp4; codecs="hvc1.1.6.L93.B0"')) params.set('hevc', '1');
  // AV1 Main de 10 bits a 4K (09/12/2026): antes el servidor lo daba por bueno sin preguntar al navegador.
  if (supports('video/mp4; codecs="av01.0.13M.10"')) params.set('av1', '1');
  if (supports('audio/mp4; codecs="ac-3"')) params.set('ac3', '1');
  if (supports('audio/mp4; codecs="ec-3"')) params.set('eac3', '1');
  cachedCaps = params.toString();
  return cachedCaps;
}

/**
 * ¿Estamos en casa?
 *
 * Dentro de la red local la tubería directa es mejor: una sola conexión, sin
 * trocear y sin recodificar. Fuera —por Tailscale o con datos— conviene HLS,
 * que baja la calidad solo si la línea no da y reintenta trozo a trozo en vez
 * de cortar la película.
 */
export function enRedLocal(): boolean {
  const h = location.hostname;
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
  if (/^10\./.test(h) || /^192\.168\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  // `.local` es Bonjour; el resto de nombres son de fuera.
  return h.endsWith('.local');
}

/**
 * Safari de iPhone, iPad y Mac (y cualquier navegador de iOS, que por dentro es el mismo). Reproduce HLS de fábrica con 4K, HDR,
 * Dolby y AirPlay; lo que NO admite es la tubería de siempre, porque exige poder pedir el vídeo por partes.
 */
export function esApple(): boolean {
  return /Apple/.test(navigator.vendor ?? '') && document.createElement('video').canPlayType('application/vnd.apple.mpegurl') !== '';
}

function capsApple(): string {
  const p = new URLSearchParams();
  // Los demás navegadores adaptan ellos el HDR a la pantalla, como ya hacen con el original en casa.
  if (!esApple()) {
    p.set('hdr10', '1');
    if (MediaSource.isTypeSupported('video/mp4; codecs="hvc1.2.4.L180.B0"')) p.set('nivel6', '1');
  }
  // `video-dynamic-range` es la del vídeo; las versiones anteriores solo conocen la general.
  if (matchMedia('(video-dynamic-range: high)').matches || matchMedia('(dynamic-range: high)').matches) p.set('hdr10', '1');
  const v = document.createElement('video');
  if (v.canPlayType('audio/mp4; codecs="ac-3"')) p.set('ac3', '1');
  if (v.canPlayType('audio/mp4; codecs="ec-3"')) p.set('eac3', '1');
  if (supports('video/mp4; codecs="av01.0.13M.10"')) p.set('av1', '1');
  return p.toString();
}

export function appleUrl(
  fileId: number,
  opts: { audio?: number; normalize?: boolean; audioMode?: string; audioDelayMs?: number; calidad?: string } = {},
): string {
  const params = new URLSearchParams(capsApple());
  if (opts.audio !== undefined) params.set('audio', String(opts.audio));
  if (opts.normalize) params.set('normalize', '1');
  if (opts.audioMode && opts.audioMode !== 'normal') params.set('audiomode', opts.audioMode);
  if (opts.audioDelayMs) params.set('audiodelay', String(Math.round(opts.audioDelayMs)));
  if (opts.calidad) params.set('calidad', opts.calidad);
  if (!esApple()) params.set('nav', '1');
  return `/api/play/${fileId}/apple/master.m3u8?${params}`;
}

export function hlsUrl(
  fileId: number,
  opts: { audio?: number; maxHeight?: number; downmix?: boolean; normalize?: boolean; audioMode?: string; audioDelayMs?: number } = {},
): string {
  const params = new URLSearchParams();
  if (opts.maxHeight) params.set('max', String(opts.maxHeight));
  if (opts.audio !== undefined) params.set('audio', String(opts.audio));
  if (opts.downmix === false) params.set('downmix', '0');
  if (opts.normalize) params.set('normalize', '1');
  if (opts.audioMode && opts.audioMode !== 'normal') params.set('audiomode', opts.audioMode);
  if (opts.audioDelayMs) params.set('audiodelay', String(Math.round(opts.audioDelayMs)));
  const q = params.toString();
  return `/api/play/${fileId}/hls/master.m3u8${q ? `?${q}` : ''}`;
}

export function streamUrl(
  fileId: number,
  opts: { t?: number; audio?: number; maxHeight?: number; downmix?: boolean; normalize?: boolean; audioMode?: string; audioDelayMs?: number } = {},
): string {
  const params = new URLSearchParams(capsQuery());
  // Con decimales, como la tele: quitárselos adelantaba los subtítulos hasta 1 s después de cada salto.
  if (opts.t) params.set('t', String(Math.round(opts.t * 1000) / 1000));
  if (opts.audio !== undefined) params.set('audio', String(opts.audio));
  if (opts.maxHeight) params.set('maxHeight', String(opts.maxHeight));
  if (opts.downmix === false) params.set('downmix', '0');
  if (opts.normalize) params.set('normalize', '1');
  if (opts.audioMode && opts.audioMode !== 'normal') params.set('audiomode', opts.audioMode);
  if (opts.audioDelayMs) params.set('audiodelay', String(Math.round(opts.audioDelayMs)));
  return `/api/play/${fileId}/stream?${params}`;
}

export type ResyncState = { measuring: boolean; offsetMs: number | null; sigma: number | null; method: string | null };

export const subtitleSync = {
  state: (fileId: number, trackId: string) =>
    fetch(`/api/play/${fileId}/resync/${trackId}`, { credentials: 'same-origin' }).then((r) => r.json() as Promise<ResyncState>),
  start: (fileId: number, trackId: string, audio: number) =>
    fetch(`/api/play/${fileId}/resync/${trackId}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio }),
    }).then((r) => r.json()),
  setOffset: (fileId: number, trackId: string, offsetMs: number) =>
    fetch(`/api/play/${fileId}/offsets/${trackId}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offsetMs }),
    }).then((r) => r.json()),
};

export const subtitleUrl = (fileId: number, trackId: string) => `/api/play/${fileId}/subtitle/${trackId}.vtt`;
/** Una ventana de la pista PGS original (imagen, sin OCR); la pinta `PintorPgs`. */
export const subtitlePgsUrl = (fileId: number, trackId: string, ventana: number) => `/api/play/${fileId}/subtitle/${trackId}.sup?v=${ventana}`;

export const extraThumb = (id: number) => `/api/extras/${id}/thumb`;

/** Scraper → Al día. `edicion`: sin decirla se conserva; '' la quita. */
export type GestorEncargo = { id: number; edicion?: string };
type GestorProgreso = { corriendo: boolean; hechos: number; total: number; actual: string; terminado: string | null; error: string | null };
export type GestorEstado = {
  gestionarNfo: boolean; gestionados: number; total: number; sinIdentificar: number;
  revision: GestorProgreso & { ultima: string | null };
  puesta: GestorProgreso & { resultados: { id: number; titulo: string; ok: boolean; movidos: number; nfo: number; error: string | null }[] };
  sustitucion: { corriendo: boolean; titulo: string; fase: string; bytesHechos: number; bytesTotal: number; resultado: { ok: boolean; texto: string; itemId: number | null } | null };
};
export type GestorFila = {
  id: number; titulo: string; anio: number | null; kind: 'movie' | 'show'; biblioteca: string; edicion: string | null; arte_actualizado: string | null;
  motivos: string[]; actual: string | null; nuevo: string | null; nfo: string[]; error: string | null;
  sugerencia: { edicion: string | null; confianza: 'alta' | 'probable' | 'dudosa'; diferencia: number; oficial: number; motivo: string } | null;
};
export type GestorLista = { total: number; ids: number[]; cuenta: Record<string, number>; items: GestorFila[] };
export type GestorPlan = { id: number; titulo: string; pasos: { tipo: string; desde: string; final: string }[]; nfo: { fichero: string; cambios: string[] }[]; avisos: string[] };
type VersionVideo = { titulo: string; ruta: string; bytes: number; ancho: number | null; alto: number | null; codec: string | null; hdr: string | null; minutos: number | null; audios: { codec: string | null; idioma: string | null; canales?: number | null }[]; subs: { codec: string | null; idioma: string | null }[] };
export type PlanSustitucion = { vieja: VersionVideo; nueva: VersionVideo; avisos: string[]; apartado: string; libre: number | null };
