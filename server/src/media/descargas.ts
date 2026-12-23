/**
 * Descargas para ver sin conexión.
 *
 * La queja repetida contra Plex es que sus descargas llevan años rotas. Aquí no
 * se intenta guardar el vídeo dentro del navegador —en Android eso se cae en
 * cuanto el fichero pasa de un par de gigas— sino algo más aburrido y más
 * fiable: el servidor prepara una copia ligera, la deja en disco, y el móvil se
 * la baja con su gestor de descargas de toda la vida. Una vez bajada es un
 * fichero suyo: se ve sin servidor, sin sesión y sin que caduque nada.
 *
 * Se prepara antes en vez de transcodificar al vuelo para que la descarga tenga
 * tamaño conocido y se pueda reanudar; una descarga que no se puede reanudar en
 * el móvil no sirve de nada.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config.ts';
import { db } from '../db.ts';
import { convertirPorPartes } from './conversion-por-partes.ts';
import { argumentosConOpciones, segundosHechos, sePuedeCopiar, type Opciones, type SubExterno } from './descarga-apple.ts';
import { mediaInfo, type MediaInfo } from './probe.ts';

const DIR = join(config.transcodeDir, 'descargas');
mkdirSync(DIR, { recursive: true });

export type Perfil = 'baja' | 'movil' | 'tablet' | 'fhd' | 'uhd' | 'apple' | 'original';
export type Codec = 'h265' | 'h264';

/*
 * Calidad constante con un techo, no bitrate fijo. Con bitrate fijo un corto de
 * dibujos de 1929 salía a 1331 kbps y ocupaba 77 MB, tanto como si fuera cine
 * moderno; con CRF ocupa lo que necesite y el techo solo actúa en las escenas
 * complicadas.
 */
export const PERFILES: Record<Exclude<Perfil, 'original'>, { alto: number; crf: number; techo: string; audio: string; nombre: string; estimacion: string; techoKbps: number }> = {
  baja: { alto: 360, crf: 28, techo: '500k', audio: '96k', nombre: '360p', estimacion: 'Muy ligera (~150 MB)', techoKbps: 500 },
  movil: { alto: 480, crf: 26, techo: '900k', audio: '128k', nombre: '480p', estimacion: 'Móvil (~300 MB)', techoKbps: 900 },
  tablet: { alto: 720, crf: 24, techo: '1800k', audio: '160k', nombre: '720p', estimacion: 'HD (~650 MB)', techoKbps: 1800 },
  fhd: { alto: 1080, crf: 22, techo: '3500k', audio: '192k', nombre: '1080p', estimacion: 'Full HD (~1.4 GB)', techoKbps: 3500 },
  uhd: { alto: 2160, crf: 27, techo: '7000k', audio: '256k', nombre: '4K', estimacion: '4K ligera (~4 GB)', techoKbps: 7000 },
  // Sin recodificar; estos números solo se usan si el vídeo no lo lee un aparato de Apple (AV1, VC-1…).
  apple: { alto: 2160, crf: 22, techo: '16000k', audio: '256k', nombre: 'Original', estimacion: 'Como el original', techoKbps: 16000 },
};

export type Descarga = {
  id: number;
  file_id: number;
  user_id: number;
  perfil: Perfil;
  codec: Codec;
  opciones: string | null;
  estado: 'preparando' | 'lista' | 'error';
  ruta: string | null;
  bytes: number | null;
  progreso: number;
  error: string | null;
  titulo: string;
  creado: string;
};

const enCurso = new Map<number, { proc: { kill(s?: NodeJS.Signals): unknown } | null; duracion: number }>();
/** Las que por partes no salieron: van por el camino de siempre. */
const sinPartes = new Set<number>();

function fila(id: number) {
  return db.prepare('SELECT * FROM descargas WHERE id = ?').get(id) as Descarga | undefined;
}

export function listar(userId: number) {
  // El título y por dónde va: lo necesita la copia guardada en el aparato para apuntar y recuperar el punto sin conexión.
  return db.prepare(`SELECT d.*, COALESCE(e.show_id, f.item_id) AS item_id, f.episode_id, f.duration, e.season AS temporada, e.episode AS episodio, e.title AS episodio_titulo,
                            p.position, p.watched, p.updated_at AS visto_en
                       FROM descargas d
                       LEFT JOIN media_files f ON f.id = d.file_id
                       LEFT JOIN episodes e ON e.id = f.episode_id
                       LEFT JOIN progress p ON p.user_id = d.user_id AND p.item_id = COALESCE(e.show_id, f.item_id) AND p.episode_id IS f.episode_id
                      WHERE d.user_id = ? ORDER BY d.id DESC`).all(userId) as Descarga[];
}

export function una(id: number) {
  return fila(id);
}

/**
 * Encola una copia. El perfil «original» no transcodifica: entrega el fichero
 * tal cual, que para una red local suele ser lo más rápido y lo de mejor
 * calidad; los otros dos existen para caber en el móvil y en los datos.
 */
function origenDe(fileId: number) {
  return db
    .prepare(
      `SELECT f.id, f.path, f.duration, f.hdr, f.width, f.height,
              COALESCE(i.title, s.title) AS titulo, e.season, e.episode
         FROM media_files f
         LEFT JOIN items i ON i.id = f.item_id
         LEFT JOIN episodes e ON e.id = f.episode_id
         LEFT JOIN items s ON s.id = e.show_id
        WHERE f.id = ?`,
    )
    .get(fileId) as { id: number; path: string; duration: number | null; hdr: string | null; width: number | null; height: number | null; titulo: string; season: number | null; episode: number | null } | undefined;
}

export function pedir(userId: number, fileId: number, perfil: Perfil, codec: Codec = 'h265', opciones: Opciones | null = null, info: MediaInfo | null = null): Descarga {
  const guardadas = opciones && perfil !== 'original' ? JSON.stringify(opciones) : null;
  const origen = origenDe(fileId);

  if (!origen) throw new Error('Fichero no encontrado');
  if (!existsSync(origen.path)) throw new Error('El fichero ya no está en disco');

  const titulo =
    origen.season != null ? `${origen.titulo} T${origen.season}E${String(origen.episode).padStart(2, '0')}` : origen.titulo;

  const previa = db
    .prepare("SELECT * FROM descargas WHERE file_id = ? AND perfil = ? AND codec = ? AND opciones IS ? AND estado = 'lista' LIMIT 1")
    .get(fileId, perfil, codec, guardadas) as Descarga | undefined;
  if (previa && previa.ruta && existsSync(previa.ruta)) {
    if (previa.user_id === userId) return previa;
    const res = db
      .prepare(
        `INSERT INTO descargas (file_id, user_id, perfil, codec, opciones, estado, ruta, bytes, progreso, titulo, creado)
         VALUES (?,?,?,?,?,'lista',?,?,100,?,?)`,
      )
      .run(fileId, userId, perfil, codec, guardadas, previa.ruta, previa.bytes, titulo, new Date().toISOString());
    return fila(Number(res.lastInsertRowid)) as Descarga;
  }

  if (perfil === 'original') {
    const bytes = statSync(origen.path).size;
    const res = db
      .prepare(
        `INSERT INTO descargas (file_id, user_id, perfil, codec, estado, ruta, bytes, progreso, titulo, creado)
         VALUES (?,?,?,?,'lista',?,?,100,?,?)`,
      )
      .run(fileId, userId, perfil, codec, origen.path, bytes, titulo, new Date().toISOString());
    return fila(Number(res.lastInsertRowid)) as Descarga;
  }

  const res = db
    .prepare(
      `INSERT INTO descargas (file_id, user_id, perfil, codec, opciones, estado, ruta, bytes, progreso, titulo, creado)
       VALUES (?,?,?,?,?,'preparando',NULL,NULL,0,?,?)`,
    )
    .run(fileId, userId, perfil, codec, guardadas, titulo, new Date().toISOString());

  const id = Number(res.lastInsertRowid);
  const w = origen.width ?? 0;
  const h = origen.height ?? 0;
  preparar(id, origen.path, origen.duration ?? 0, perfil, Boolean(origen.hdr), codec, w, h, info, opciones ? { fileId, opciones, externos: [] } : null);
  return fila(id) as Descarga;
}

/*
 * Una conversión a la vez: cada una es un ffmpeg con la GPU a tope, compitiendo con quien esté viendo algo.
 * Antes cada petición arrancaba la suya al momento, sin límite (y al reiniciar, todas las pendientes a la vez).
 * Las que esperan siguen en «preparando» con progreso 0.
 */
const MAX_SIMULTANEAS = 1;
type Trabajo = Parameters<typeof lanzar>;
const cola: Trabajo[] = [];

function siguiente() {
  while (enCurso.size < MAX_SIMULTANEAS && cola.length) lanzar(...cola.shift()!);
}

function preparar(...t: Trabajo) {
  cola.push(t);
  siguiente();
}

function lanzar(id: number, origen: string, duracion: number, perfil: Exclude<Perfil, 'original'>, esHdr: boolean, codec: Codec, origenW: number, origenH: number, info: MediaInfo | null = null, conOpciones: { fileId: number; opciones: Opciones; externos: SubExterno[]; listos?: boolean } | null = null) {
  // Los .srt de fuera hay que leerlos de E: antes de arrancar; el turno queda cogido mientras tanto.
  if (conOpciones && info && conOpciones.opciones.subs && !conOpciones.listos) {
    enCurso.set(id, { proc: null, duracion });
    void subtitulosDeFuera(id, conOpciones.fileId).catch(() => []).then((externos) => {
      // Se ha podido quitar mientras se leían.
      if (!enCurso.has(id)) { borrarTemporales(externos); siguiente(); return; }
      lanzar(id, origen, duracion, perfil, esHdr, codec, origenW, origenH, info, { ...conOpciones, externos, listos: true });
    });
    return;
  }
  const ajustes = PERFILES[perfil];
  const destino = join(DIR, `${id}-${perfil}-${codec}.mp4`);

  if (info?.video && config.hwaccel === 'qsv' && !sinPartes.has(id) && !(perfil === 'apple' && sePuedeCopiar(info))) {
    const procesos = new Set<ReturnType<typeof spawn>>();
    enCurso.set(id, { proc: { kill: () => procesos.forEach((x) => x.kill('SIGKILL')) }, duracion });
    let ultimo = -1;
    // Sin opciones (la app de Android): la pista marcada, sin subtítulos dentro y sin HDR, como siempre.
    const opciones = conOpciones?.opciones ?? { subs: false, hdr: false };
    void convertirPorPartes({ id, dir: DIR, origen, destino, info, opciones, perfil, ajustes, codec, externos: conOpciones?.externos ?? [], procesos,
      cancelada: () => !enCurso.has(id),
      alAvanzar: (parte) => {
        const progreso = Math.min(99, Math.round(parte * 100));
        if (progreso === ultimo) return;
        ultimo = progreso;
        db.prepare('UPDATE descargas SET progreso = ? WHERE id = ?').run(progreso, id);
      },
    }).then(() => {
      if (!enCurso.has(id)) throw new Error('quitada');
      db.prepare("UPDATE descargas SET estado = 'lista', ruta = ?, bytes = ?, progreso = 100 WHERE id = ?").run(destino, statSync(destino).size, id);
      enCurso.delete(id);
      borrarTemporales(conOpciones?.externos);
      setImmediate(siguiente);
    }).catch((e: Error) => {
      if (!enCurso.has(id)) {
        try { unlinkSync(destino); } catch { /* no llegó a escribirse */ }
        borrarTemporales(conOpciones?.externos);
        setImmediate(siguiente);
        return;
      }
      console.error(`[descargas] ${id}: por partes no salió, va del tirón: ${e.message.slice(0, 300)}`);
      sinPartes.add(id);
      lanzar(id, origen, duracion, perfil, esHdr, codec, origenW, origenH, info, conOpciones);
    });
    return;
  }

  const alto = origenH > 0 ? Math.min(ajustes.alto, origenH) : ajustes.alto;
  const ancho = origenW > 0 && origenH > 0
    ? Math.round((origenW * alto / origenH) / 2) * 2
    : -1;

  const vppParts = [
    ancho > 0 ? `w=${ancho}` : 'w=-1',
    `h=${alto}`,
    'format=nv12',
    ...(esHdr ? ['tonemap=1'] : []),
    'async_depth=8',
  ];

  const esH264 = codec === 'h264';
  const hw = config.hwaccel;

  // Entrada, filtro y codificador según el aparato. La rama qsv es la de siempre;
  // en las demás el tonemap de HDR no se aplica (igual que en hls.ts).
  let entrada: string[];
  let filtro: string;
  let codecArgs: string[];
  if (hw === 'qsv') {
    entrada = [
      '-init_hw_device', 'qsv=qsv:hw,child_device_type=d3d11va,child_device=0',
      '-hwaccel', 'qsv', '-hwaccel_output_format', 'qsv',
    ];
    filtro = `vpp_qsv=${vppParts.join(':')}`;
    codecArgs = [
      ...(esH264
        ? ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-profile:v', 'high']
        : ['-c:v', 'hevc_qsv', '-preset', 'veryfast', '-profile:v', 'main', '-tag:v', 'hvc1']),
      '-low_power', '1',
      '-async_depth', '8',
      '-global_quality', String(ajustes.crf),
      '-maxrate', ajustes.techo,
      '-bufsize', `${ajustes.techoKbps * 2}k`,
    ];
  } else {
    entrada = [];
    filtro = `scale=${ancho > 0 ? ancho : -2}:${alto},format=yuv420p`;
    const topes = ['-maxrate', ajustes.techo, '-bufsize', `${ajustes.techoKbps * 2}k`];
    if (hw === 'nvenc') {
      codecArgs = [
        '-c:v', esH264 ? 'h264_nvenc' : 'hevc_nvenc', '-preset', 'p4',
        '-b:v', ajustes.techo, ...topes,
        ...(esH264 ? [] : ['-tag:v', 'hvc1']),
      ];
    } else if (hw === 'amf') {
      codecArgs = [
        '-c:v', esH264 ? 'h264_amf' : 'hevc_amf', '-quality', 'speed',
        '-b:v', ajustes.techo, ...topes,
        ...(esH264 ? [] : ['-tag:v', 'hvc1']),
      ];
    } else {
      codecArgs = [
        '-c:v', esH264 ? 'libx264' : 'libx265', '-preset', 'veryfast',
        '-crf', String(ajustes.crf), ...topes,
        ...(esH264 ? ['-profile:v', 'high'] : ['-tag:v', 'hvc1']),
      ];
    }
  }

  // La pista marcada por defecto y no la primera: en 84 ficheros la primera no es la española.
  const marcada = info?.audio.find((a) => a.default)?.streamIndex;
  const args = conOpciones && info ? argumentosConOpciones({ origen, destino, info, opciones: conOpciones.opciones, perfil, ajustes, codec, externos: conOpciones.externos }) : [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    ...entrada,
    '-i', origen,
    '-map', '0:v:0', '-map', marcada !== undefined ? `0:${marcada}` : '0:a:0?',
    '-vf', filtro,
    ...codecArgs,
    '-c:a', 'aac', '-b:a', ajustes.audio, '-ac', '2',
    '-movflags', '+faststart',
    '-progress', 'pipe:1',
    destino,
  ];

  const proc = spawn(config.ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  enCurso.set(id, { proc, duracion });

  let errores = '';
  proc.stderr.on('data', (d) => {
    errores = (errores + d.toString()).slice(-2000);
  });
  proc.on('error', (e) => {
    enCurso.delete(id);
    borrarTemporales(conOpciones?.externos);
    db.prepare("UPDATE descargas SET estado = 'error', error = ? WHERE id = ?").run('No arrancó ffmpeg: ' + e.message, id);
    siguiente();
  });

  // `-progress` escribe pares clave=valor; el que interesa es el tiempo ya
  // codificado, que dividido por la duración da el porcentaje. Throttling de 1 s
  // para no saturar SQLite con escrituras en cada chunk de stdout.
  let ultimoProgreso = -1;
  let ultimoGuardado = 0;
  // Vigía: un ffmpeg que deja de avanzar (disco que no responde, fichero roto) atascaba la cola entera. Si el
  // tiempo codificado no se mueve en 5 min, se corta y la descarga queda en error con el motivo.
  let ultimoTiempo = '';
  let ultimoAvance = Date.now();
  const vigia = setInterval(() => {
    if (Date.now() - ultimoAvance < 5 * 60_000) return;
    errores = 'ffmpeg sin avanzar en 5 minutos: cortado. ' + errores;
    proc.kill();
  }, 30_000);
  proc.on('close', () => clearInterval(vigia));
  proc.stdout.on('data', (d) => {
    const texto = d.toString();
    const hecho = segundosHechos(texto, info?.video?.fps);
    const marca = hecho.toFixed(3);
    if (hecho > 0 && marca !== ultimoTiempo) { ultimoTiempo = marca; ultimoAvance = Date.now(); }
    if (hecho > 0 && duracion > 0) {
      const ahora = Date.now();
      const progreso = Math.min(99, Math.round((hecho / duracion) * 100));
      if (progreso !== ultimoProgreso && (ahora - ultimoGuardado >= 1000 || progreso === 99)) {
        ultimoProgreso = progreso;
        ultimoGuardado = ahora;
        db.prepare('UPDATE descargas SET progreso = ? WHERE id = ?').run(progreso, id);
      }
    }
  });

  proc.on('close', (code) => {
    // Un subtítulo que el MP4 no admite no puede dejar sin película: se repite sin ellos. Solo si no la han quitado.
    if (code && conOpciones?.opciones.subs && enCurso.has(id) && !errores.startsWith('ffmpeg sin avanzar')) {
      borrarTemporales(conOpciones.externos);
      console.error(`[descargas] ${id}: se repite sin subtítulos: ${errores.trim().slice(0, 300)}`);
      lanzar(id, origen, duracion, perfil, esHdr, codec, origenW, origenH, info, { ...conOpciones, opciones: { ...conOpciones.opciones, subs: false }, externos: [] });
      return;
    }
    enCurso.delete(id);
    borrarTemporales(conOpciones?.externos);
    setImmediate(siguiente);
    if (code === 0 && existsSync(destino)) {
      db.prepare("UPDATE descargas SET estado = 'lista', ruta = ?, bytes = ?, progreso = 100 WHERE id = ?").run(
        destino,
        statSync(destino).size,
        id,
      );
    } else {
      if (existsSync(destino)) unlinkSync(destino);
      db.prepare("UPDATE descargas SET estado = 'error', error = ? WHERE id = ?").run(
        errores.trim() || `ffmpeg terminó con código ${code}`,
        id,
      );
    }
  });
}

const borrarTemporales = (l: SubExterno[] | undefined) => {
  for (const x of l ?? []) try { unlinkSync(x.ruta); } catch { /* ya no está */ }
};

/** Los subtítulos de texto que hay junto al vídeo, copiados en UTF-8 para que ffmpeg no se atragante con uno en Windows-1252. */
async function subtitulosDeFuera(id: number, fileId: number): Promise<SubExterno[]> {
  const filas = db.prepare('SELECT id, language, forced, external FROM sub_tracks WHERE file_id = ? AND external IS NOT NULL ORDER BY id').all(fileId) as
    { id: number; language: string | null; forced: number; external: string }[];
  const salida: SubExterno[] = [];
  for (const f of filas) {
    const ext = /\.(srt|ass|ssa|vtt)$/i.exec(f.external)?.[0].toLowerCase();
    if (!ext) continue;
    try {
      const bruto = await readFile(f.external);
      let texto: string;
      try { texto = new TextDecoder('utf-8', { fatal: true }).decode(bruto); } catch { texto = new TextDecoder('windows-1252').decode(bruto); }
      if (!texto.trim()) continue;
      const ruta = join(DIR, `${id}-sub-${f.id}${ext}`);
      writeFileSync(ruta, texto, 'utf8');
      salida.push({ ruta, idioma: f.language, forzado: f.forced === 1 });
    } catch { /* un subtítulo que no se lee no impide la copia */ }
  }
  return salida;
}

/** Borra la copia. El perfil «original» apunta al fichero de la biblioteca: ese no se toca. */
export function borrar(userId: number, id: number) {
  const d = fila(id);
  if (!d || d.user_id !== userId) throw new Error('Descarga no encontrada');

  enCurso.get(id)?.proc?.kill('SIGKILL');
  enCurso.delete(id);
  // Si aún esperaba turno, fuera de la cola.
  const enCola = cola.findIndex((t) => t[0] === id);
  if (enCola >= 0) cola.splice(enCola, 1);

  const otros = db.prepare('SELECT COUNT(*) AS n FROM descargas WHERE ruta = ? AND id <> ?').get(d.ruta, id) as { n: number };
  if (d.perfil !== 'original' && d.ruta && existsSync(d.ruta) && otros.n === 0) unlinkSync(d.ruta);

  db.prepare('DELETE FROM descargas WHERE id = ?').run(id);
  return { borrado: true };
}

/** Nombre con el que se guardará en el móvil. */
export function nombreFichero(d: Descarga) {
  const limpio = d.titulo.replace(/[\\/:*?"<>|]/g, '-').trim();
  const extension = d.perfil === 'original' ? (d.ruta?.match(/\.[a-z0-9]+$/i)?.[0] ?? '.mkv') : '.mp4';
  if (d.perfil === 'apple') return `${limpio}.mp4`;
  const codecLabel = d.codec === 'h264' ? 'H.264' : 'HEVC';
  const sufijo = d.perfil === 'original' ? '' : ` - ${PERFILES[d.perfil as Exclude<Perfil, 'original'>]?.nombre ?? d.perfil} ${codecLabel}`;
  return `${limpio}${sufijo}${extension}`;
}

// Un reinicio deja descargas a medias. ffmpeg no puede seguir donde lo dejó:
// se rehacen desde cero sobre el mismo destino (-y pisa el parcial). Entran
// también las que la versión anterior ya había dado por perdidas. Va al FINAL
// del módulo: arriba, PERFILES y enCurso aún no estarían inicializados.
for (const d of db
  .prepare(
    "SELECT * FROM descargas WHERE perfil <> 'original' AND (estado = 'preparando' OR (estado = 'error' AND error = 'Interrumpida al reiniciar el servidor'))",
  )
  .all() as Descarga[]) {
  const o = origenDe(d.file_id);
  if (!o || !existsSync(o.path)) {
    db.prepare("UPDATE descargas SET estado = 'error', error = 'El fichero ya no está en disco' WHERE id = ?").run(d.id);
    continue;
  }
  db.prepare("UPDATE descargas SET estado = 'preparando', error = NULL, progreso = 0 WHERE id = ?").run(d.id);
  // Medir el fichero es asíncrono; si no se puede, la copia de siempre no lo necesita y la que lleva opciones, sí.
  void mediaInfo(d.file_id).catch(() => null).then((info) => {
    if (!fila(d.id)) return;
    if (d.opciones && !info) {
      db.prepare("UPDATE descargas SET estado = 'error', error = 'No se pudo leer el fichero' WHERE id = ?").run(d.id);
      return;
    }
    preparar(d.id, o.path, o.duration ?? 0, d.perfil as Exclude<Perfil, 'original'>, Boolean(o.hdr), d.codec ?? 'h265', o.width ?? 0, o.height ?? 0,
      info, d.opciones ? { fileId: d.file_id, opciones: JSON.parse(d.opciones) as Opciones, externos: [] } : null);
  });
}
