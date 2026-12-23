/*
 * Vídeos guardados dentro del navegador, para verlos sin red desde la propia web (iPhone, iPad y navegadores modernos).
 *
 * Van en OPFS, en una carpeta por perfil: `<id>.mp4`, su ficha `<id>.json` y lo que pide el reproductor normal para funcionar
 * igual sin red: carátula, subtítulos en VTT y miniaturas de la barra. La ficha se escribe lo primero: así una descarga a medias se reconoce y se puede seguir.
 * El punto de lo visto se apunta en localStorage y se manda al servidor cuando vuelve a haber conexión.
 */
import { useSyncExternalStore } from 'react';
import { api, img, subtitleSync, subtitleUrl, trickplaySheet, type DescargaItem, type PlayInfo, type Trickplay } from './api.ts';
import { fileSize } from './format.ts';
import { pendientes, type Punto } from './puntos.ts';

export type Guardada = {
  id: number; fileId: number; titulo: string; perfil: string; bytes: number; duracion: number | null; itemId: number | null; episodeId: number | null;
  temporada: number | null; episodio: number | null; episodioTitulo: string | null;
  /** Lo que el reproductor pediría al servidor, con las pistas de la copia. En `subtitles`, solo los que ya están aquí. */
  info: PlayInfo;
  /** Quedan por traer subtítulos o miniaturas. */
  faltan: boolean;
  trickplay: Trickplay | null;
  caratula: boolean; subs: { id: string; nombre: string; desfaseMs: number }[]; hechos: number;
};
type Estado = {
  listo: boolean; guardadas: Guardada[]; activa: { id: number; hechos: number; esperando: boolean } | null;
  /** La que se está viendo. */
  viendo: Guardada | null;
  /** Se está preparando la ficha. */
  preparando: number | null; cola: number[]; error: string | null; libre: number | null;
};

const CLAVE_PERFIL = 'mw-ultimo-perfil';
const NO_ESCRIBE = 'No se pudo escribir en este dispositivo';
let estado: Estado = { listo: false, guardadas: [], activa: null, viendo: null, preparando: null, cola: [], error: null, libre: null };
export const ver = (g: Guardada | null) => poner({ viendo: g });
const oyentes = new Set<() => void>();
const poner = (p: Partial<Estado>) => { estado = { ...estado, ...p }; oyentes.forEach((f) => f()); };
const suscribir = (f: () => void) => { oyentes.add(f); return () => { oyentes.delete(f); }; };
export const useOffline = () => useSyncExternalStore(suscribir, () => estado);

/** Hace falta HTTPS (o localhost) y un navegador con almacén de ficheros. */
export const sePuedeGuardar = () => window.isSecureContext && typeof navigator.storage?.getDirectory === 'function' && typeof Worker === 'function';

const leer = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const escribir = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sin almacén */ } };
const perfilGuardado = () => leer(CLAVE_PERFIL);

/** Al entrar se recuerda el perfil; al cerrar la sesión se olvida, y sin red ya no se enseñan sus copias. */
export function recordarPerfil(id: number | null) {
  const nuevo = id === null ? null : String(id);
  if (nuevo === perfilGuardado() && estado.listo) return;
  if (nuevo !== perfilGuardado()) {
    parar();
    escribir(CLAVE_PERFIL, nuevo);
    poner({ guardadas: [], listo: false, error: null });
  }
  void cargar().then(async () => { for (const g of estado.guardadas) await traerExtras(g); });
}

async function carpeta(): Promise<FileSystemDirectoryHandle | null> {
  const u = perfilGuardado();
  if (!u || !sePuedeGuardar()) return null;
  try {
    return await (await (await navigator.storage.getDirectory()).getDirectoryHandle('offline')).getDirectoryHandle(u);
  } catch { return null; /* todavía no ha guardado nada */ }
}

async function fichero(nombre: string): Promise<File | null> {
  try { return (await (await (await carpeta())?.getFileHandle(nombre))?.getFile()) ?? null; } catch { return null; }
}

export async function cargar() {
  const deQuien = perfilGuardado();
  const dir = await carpeta();
  const lista: Guardada[] = [];
  if (dir) {
    for await (const nombre of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) {
      if (!nombre.endsWith('.json')) continue;
      try {
        const g = JSON.parse(await (await fichero(nombre))!.text()) as Guardada;
        lista.push({ ...g, hechos: (await fichero(`${g.id}.mp4`))?.size ?? 0 });
      } catch { /* ficha a medias: no se enseña */ }
    }
  }
  if (deQuien !== perfilGuardado()) return;
  poner({ guardadas: ordenar(lista), listo: true });
  if (lista.length) void medirSitio();
}

/** Lo último arriba, y los episodios de una serie seguidos y en su orden. */
function ordenar(l: Guardada[]) {
  const grupo = (g: Guardada) => Math.max(...l.filter((x) => x.itemId === g.itemId).map((x) => x.id));
  return l.sort((a, b) => grupo(b) - grupo(a) || (a.temporada ?? 0) - (b.temporada ?? 0) || (a.episodio ?? 0) - (b.episodio ?? 0) || b.id - a.id);
}

async function medirSitio() {
  const e = await navigator.storage?.estimate?.().catch(() => null);
  poner({ libre: e?.quota ? Math.max(0, e.quota - (e.usage ?? 0)) : null });
}

// --- worker ---
let worker: Worker | null = null;
let siguienteId = 1;
const esperas = new Map<number, (error?: string) => void>();
let alTerminar: ((error?: string) => void) | null = null;

function obrero(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./offline.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (ev: MessageEvent<{ tipo: string; id?: number; hechos?: number; esperando?: boolean; error?: string }>) => {
    const m = ev.data;
    if (m.tipo === 'guardado') {
      esperas.get(m.id!)?.(m.error);
      esperas.delete(m.id!);
    } else if (m.tipo === 'avance') {
      if (estado.activa) poner({ activa: { ...estado.activa, hechos: m.hechos!, esperando: m.esperando === true } });
    } else {
      alTerminar?.(m.error);
      alTerminar = null;
    }
  };
  worker.onerror = () => {
    worker?.terminate();
    worker = null;
    esperas.forEach((f) => f(NO_ESCRIBE));
    esperas.clear();
    alTerminar?.(NO_ESCRIBE);
    alTerminar = null;
  };
  return worker;
}

function guardarFichero(nombre: string, datos: ArrayBuffer): Promise<void> {
  const id = siguienteId++;
  return new Promise((bien, mal) => {
    esperas.set(id, (error) => (error ? mal(new Error(error)) : bien()));
    obrero().postMessage({ tipo: 'guardar', id, carpeta: perfilGuardado(), nombre, datos }, [datos]);
  });
}
const guardarFicha = (g: Guardada) => guardarFichero(`${g.id}.json`, new TextEncoder().encode(JSON.stringify(g)).buffer as ArrayBuffer);

async function traer(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url, { credentials: 'same-origin', signal: AbortSignal.timeout(90_000) });
  if (!r.ok) throw new Error(String(r.status));
  return r.arrayBuffer();
}

/** Guardar una copia que el servidor ya tiene lista. */
export async function guardar(d: DescargaItem) {
  if (!d.bytes || estado.preparando !== null || estado.guardadas.some((g) => g.id === d.id)) return;
  poner({ error: null, preparando: d.id });
  try {
    // Sin esto el sistema puede borrarlo cuando ande justo de espacio; el navegador decide si lo concede.
    await navigator.storage.persist?.().catch(() => false);
    await medirSitio();
    // Se avisa y no se prohíbe: Brave dice siempre 2 GB para no dar pistas, y deja usar mucho más.
    if (estado.libre !== null && estado.libre < d.bytes
      && !window.confirm(`Ocupa ${fileSize(d.bytes)} y el navegador dice que solo deja usar ${fileSize(estado.libre)}. Puede quedarse a medias. ¿Probar de todos modos?`)) { bajados.delete(d.id); return; }
    const [info, copia, tramos] = await Promise.all([
      api.playInfo(d.file_id), api.descargaPistas(d.id), d.episode_id ? api.skipRanges(d.episode_id).catch(() => null) : null,
    ]);
    const g: Guardada = {
      id: d.id, fileId: d.file_id, titulo: d.titulo, perfil: d.perfil, bytes: d.bytes, duracion: d.duration ?? null, itemId: d.item_id ?? null, episodeId: d.episode_id ?? null,
      temporada: d.temporada ?? null, episodio: d.episodio ?? null, episodioTitulo: d.episodio_titulo ?? null,
      info: {
        ...info, ...copia, title: d.titulo, calidades: undefined, subtitles: [], savedAudio: null, skip: tramos?.ranges ?? info.skip,
        plan: { mode: 'direct', videoAction: 'copy', audioAction: 'copy', reasons: [] },
        container: 'MP4', size: d.bytes, bitrate: copia.duration > 0 ? Math.round((d.bytes * 8) / copia.duration) : 0,
      },
      faltan: true, trickplay: null, caratula: false, subs: [], hechos: 0,
    };
    if (g.itemId) g.caratula = await traer(img.poster(g.itemId, 320)).then((b) => guardarFichero(`${g.id}.jpg`, b)).then(() => true, () => false);
    await guardarFicha(g);
    poner({ guardadas: ordenar([g, ...estado.guardadas]) });
    seguir(d.id);
    void traerExtras(g);
  } catch (e) {
    poner({ error: (e as Error).message });
  } finally {
    poner({ preparando: null });
  }
}

/** Ficheros bajados con el navegador que se están metiendo aquí. Si se corta a medias, el resto se baja del servidor. */
const bajados = new Map<number, File>();

/** Añadir uno que se bajó con «Bajar fichero», que sigue con la pantalla apagada. Se reconoce por el tamaño exacto. */
export async function anadirBajado(f: File, lista: DescargaItem[]) {
  const d = lista.find((x) => x.estado === 'lista' && x.perfil !== 'original' && x.bytes === f.size);
  if (!d) { poner({ error: 'Ese fichero no es ninguna de tus descargas, o no se bajó entero. La copia tiene que seguir en la lista del servidor.' }); return; }
  const g = estado.guardadas.find((x) => x.id === d.id);
  if (g && g.hechos >= g.bytes) { poner({ error: `${d.titulo} ya está en este dispositivo.` }); return; }
  if (estado.preparando !== null || estado.activa?.id === d.id || estado.cola.includes(d.id)) { poner({ error: `${d.titulo} ya se está guardando. Párala antes de añadir el fichero.` }); return; }
  bajados.set(d.id, f);
  if (g) seguir(d.id);
  else await guardar(d);
}

/** Aparte del vídeo: sacar los subtítulos de una película grande tarda lo suyo la primera vez, y no hay por qué esperar para empezar a bajar. */
const trayendo = new Set<number>();
async function traerExtras(g: Guardada) {
  if (!g.faltan || trayendo.has(g.id)) return;
  trayendo.add(g.id);
  const deQuien = perfilGuardado();
  const sigue = () => deQuien === perfilGuardado() && estado.guardadas.some((x) => x.id === g.id);
  const anotar = async (p: Partial<Guardada>) => {
    if (!sigue()) return;
    const nueva = { ...estado.guardadas.find((x) => x.id === g.id)!, ...p };
    await guardarFicha(nueva);
    poner({ guardadas: estado.guardadas.map((x) => (x.id === g.id ? { ...x, ...p } : x)) });
  };
  try {
    const todas = (await api.playInfo(g.fileId)).subtitles;
    const deTexto = todas.filter((s) => !/pgs|dvd|dvb/.test(s.codec));
    // Los de imagen llegan como texto leído (OCR), que tarda: solo si de ese idioma no hay otra cosa.
    const deImagen = todas.filter((s) => /pgs/.test(s.codec) && !deTexto.some((t) => t.language === s.language));
    const subtitles: PlayInfo['subtitles'] = [];
    const subs: Guardada['subs'] = [];
    for (const s of [...deTexto, ...deImagen].slice(0, 12)) {
      try {
        const datos = await traer(subtitleUrl(g.fileId, s.id));
        if (!sigue()) return;
        const desfaseMs = await subtitleSync.state(g.fileId, s.id).then((x) => x.offsetMs ?? 0, () => 0);
        const nombre = `${g.id}-s${subs.length}.vtt`;
        await guardarFichero(nombre, datos);
        subs.push({ id: s.id, nombre, desfaseMs });
        subtitles.push({ ...s, codec: 'webvtt' });
      } catch (e) {
        // El servidor dice que esa pista no sale: se sigue con las demás. Sin red, se deja para luego.
        if (!/^[45]\d\d$/.test((e as Error).message)) throw e;
      }
      await anotar({ subs: [...subs], info: { ...g.info, subtitles: [...subtitles] } });
    }
    const mini = await api.trickplay(g.fileId);
    if (mini) {
      for (let i = 0; i < mini.sheets; i++) {
        const datos = await traer(trickplaySheet(g.fileId, i));
        if (!sigue()) return;
        await guardarFichero(`${g.id}-t${i}.webp`, datos);
      }
    }
    await anotar({ trickplay: mini, faltan: false });
  } catch { /* sin red o sin sitio: se vuelve a intentar al entrar */ } finally { trayendo.delete(g.id); }
}

/** Poner a bajar, o seguir con una que se quedó a medias (la página se cerró o se paró). */
export function seguir(id: number) {
  if (estado.activa?.id === id || estado.cola.includes(id)) return;
  poner({ error: null, cola: [...estado.cola, id] });
  void trabajar();
}

let trabajando = false;
async function trabajar() {
  if (trabajando) return;
  trabajando = true;
  // Con la pantalla apagada el iPhone para la página, y con ella la descarga.
  const luces: { release(): Promise<void> }[] = [];
  const encender = async () => {
    if (document.visibilityState !== 'visible') return;
    const l = await navigator.wakeLock?.request('screen').catch(() => null);
    if (l) luces.push(l);
  };
  document.addEventListener('visibilitychange', encender);
  await encender();
  try {
    while (estado.cola.length) {
      const id = estado.cola[0]!;
      const g = estado.guardadas.find((x) => x.id === id);
      poner({ cola: estado.cola.slice(1), activa: g ? { id, hechos: g.hechos, esperando: false } : null });
      if (!g) continue;
      const error = await new Promise<string | undefined>((bien) => {
        alTerminar = bien;
        obrero().postMessage({ tipo: 'bajar', carpeta: perfilGuardado(), nombre: `${id}.mp4`, url: new URL(api.descargaUrl(id), location.origin).href, bytes: g.bytes, fichero: bajados.get(id) });
      });
      bajados.delete(id);
      const hechos = (await fichero(`${id}.mp4`))?.size ?? 0;
      poner({ activa: null, error: error ? `${g.titulo}: ${error}.` : estado.error, guardadas: estado.guardadas.map((x) => (x.id === id ? { ...x, hechos } : x)) });
    }
  } finally {
    trabajando = false;
    document.removeEventListener('visibilitychange', encender);
    luces.forEach((l) => void l.release().catch(() => undefined));
    void medirSitio();
  }
}

export function parar() {
  poner({ cola: [] });
  if (estado.activa) worker?.postMessage({ tipo: 'parar' });
}

export async function quitar(id: number) {
  poner({ cola: estado.cola.filter((x) => x !== id) });
  if (estado.activa?.id === id) {
    worker?.postMessage({ tipo: 'parar' });
    for (let i = 0; i < 50 && estado.activa?.id === id; i++) await new Promise((r) => setTimeout(r, 100));
  }
  const dir = await carpeta();
  const g = estado.guardadas.find((x) => x.id === id);
  if (!dir || !g) return;
  try {
    // La ficha, la última: si algo falla sigue en la lista y se puede volver a quitar.
    const suyos: string[] = [];
    for await (const n of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) if (/^\d+/.exec(n)?.[0] === String(id) && !n.endsWith('.json')) suyos.push(n);
    for (const n of [...suyos, `${id}.json`]) {
      await dir.removeEntry(n).catch((e: Error) => { if (e.name !== 'NotFoundError') throw e; });
    }
    poner({ guardadas: estado.guardadas.filter((x) => x.id !== id) });
  } catch {
    poner({ error: `No se pudo quitar ${g.titulo}. Ciérrala si la estás viendo y prueba otra vez.` });
  }
  void medirSitio();
}

/** Dirección temporal para el reproductor. Quien la pide la suelta con `URL.revokeObjectURL`. */
export async function direccion(nombre: string, tipo: string): Promise<string | null> {
  const f = await fichero(nombre);
  return f ? URL.createObjectURL(f.slice(0, f.size, tipo)) : null;
}
export const textoDe = async (nombre: string) => (await fichero(nombre))?.text() ?? '';

/** Con qué sonido y subtítulo abrirla: lo elegido en ella o, si es una serie, los idiomas del último episodio que se vio aquí. */
export function pistasDe(g: Guardada): { audio: number | null; subtitulo: string | null } | null {
  const p = puntos();
  const suyo = p[g.id];
  if (suyo?.audio !== undefined) return { audio: suyo.audio, subtitulo: suyo.subtitulo ?? null };
  const otra = estado.guardadas.filter((x) => g.episodeId && x.itemId === g.itemId && p[x.id]?.audio !== undefined).sort((a, b) => p[b.id]!.cuando - p[a.id]!.cuando)[0];
  if (!otra) return null;
  const a = otra.info.audio.find((x) => x.id === p[otra.id]!.audio);
  const s = otra.info.subtitles.find((x) => x.id === p[otra.id]!.subtitulo);
  return {
    audio: g.info.audio.find((x) => x.language === a?.language)?.id ?? null,
    subtitulo: (s && g.info.subtitles.find((x) => x.language === s.language && x.forced === s.forced)?.id) ?? null,
  };
}

/** El episodio de después, si también está guardado entero. */
export function siguienteDe(g: Guardada): Guardada | null {
  if (!g.itemId || g.temporada === null || g.episodio === null) return null;
  const orden = (x: Guardada) => x.temporada! * 10_000 + x.episodio!;
  return estado.guardadas.filter((x) => x.itemId === g.itemId && x.temporada !== null && x.episodio !== null && x.hechos >= x.bytes && orden(x) > orden(g))
    .sort((a, b) => orden(a) - orden(b))[0] ?? null;
}

// --- por dónde va cada una ---
const clavePuntos = () => `mw-puntos-${perfilGuardado()}`;
const puntos = (): Record<string, Punto> => { try { return JSON.parse(leer(clavePuntos()) ?? '{}') as Record<string, Punto>; } catch { return {}; } };
export const puntoDe = (id: number) => puntos()[id] ?? null;

export function apuntar(g: Guardada, position: number, duration: number, watched: boolean | undefined, audio: number | null, subtitulo: string | null) {
  const antes = puntoDe(g.id);
  // En pausa no se avanza: con la hora de ahora pisaría lo que mientras tanto se haya visto en otro aparato.
  const quieto = antes !== null && !watched && Math.abs(antes.position - position) < 1;
  const p: Punto = quieto ? { ...antes, audio, subtitulo }
    : { itemId: g.itemId, episodeId: g.episodeId, position, duration, watched, cuando: Date.now(), enviado: false, audio, subtitulo };
  escribir(clavePuntos(), JSON.stringify({ ...puntos(), [g.id]: p }));
  poner({});
}

/** Traer lo que se siguió viendo en otro aparato, si es más reciente. */
export function ponerAlDia(lista: DescargaItem[]) {
  const p = puntos();
  let cambia = false;
  for (const d of lista) {
    const cuando = d.visto_en ? Date.parse(d.visto_en) : NaN;
    if (d.position == null || !(cuando > (p[d.id]?.cuando ?? 0)) || !estado.guardadas.some((g) => g.id === d.id)) continue;
    p[d.id] = { ...p[d.id], itemId: d.item_id ?? null, episodeId: d.episode_id ?? null, position: d.position, duration: d.duration ?? 0, watched: d.watched === 1, cuando, enviado: true };
    cambia = true;
  }
  if (cambia) { escribir(clavePuntos(), JSON.stringify(p)); poner({}); }
}

let enviando = false;
/** Mandar al servidor lo visto sin red. Lleva la hora: si después se siguió en otro aparato, manda lo otro. */
export async function sincronizar() {
  if (enviando || !perfilGuardado()) return;
  enviando = true;
  const deQuien = clavePuntos();
  try {
    for (const [id, p] of pendientes(puntos())) {
      try {
        await api.saveProgress({ itemId: p.itemId!, episodeId: p.episodeId, position: p.position, duration: p.duration, watched: p.watched, cuando: p.cuando });
      } catch (e) {
        // Un 400 es que ese título ya no existe: insistir no lo arregla. Lo demás, otra vez será.
        if ((e as { status?: number }).status !== 400) return;
      }
      if (deQuien !== clavePuntos()) return;
      const ahora = puntos();
      if (ahora[id]?.cuando === p.cuando) escribir(deQuien, JSON.stringify({ ...ahora, [id]: { ...ahora[id], enviado: true } }));
    }
  } finally { enviando = false; }
}
window.addEventListener('online', () => void sincronizar());
