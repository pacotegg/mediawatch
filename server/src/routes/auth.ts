import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { toString } from 'qrcode';
import { config, DATA_DIR, MODO_PORTABLE } from '../config.ts';
import { db } from '../db.ts';
import { formatoDeImagen } from '../scanner/tmdb.ts';

export type User = {
  id: number;
  name: string;
  color: string | null;
  is_admin: number;
  has_pin?: number;
  has_avatar?: number;
  kid_ratings?: string[] | null;
};

const COOKIE = 'cineteca_session';
const PAIRING_TTL_MS = 10 * 60_000;

/** Codes live in memory only: they are useless after ten minutes anyway. */
const pending = new Map<string, { token: string; createdAt: number; userId: number | null; secreto?: string }>();
const AVATAR_COLORS = ['#e8b64c', '#5ac8fa', '#ff6b6b', '#8e7cff', '#3ddc97', '#ff9f43', '#f368e0', '#54a0ff'];

function hashPin(pin: string): string {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(pin, salt, 32).toString('hex')}`;
}

function verifyPin(pin: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(pin, Buffer.from(saltHex, 'hex'), 32);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/*
 * Dentro de casa y desde internet no son lo mismo.
 *
 * En la red de casa, un perfil sin PIN es una comodidad razonable: quien esta
 * en el salon ya esta en el salon. Desde fuera es una puerta abierta, y este
 * servidor puede borrar peliculas con su carpeta.
 *
 * Se distingue por las cabeceras que pone el proxy inverso: solo llegan si la
 * peticion ha entrado por el, o sea desde fuera. Alguien de casa podria
 * falsificarlas, pero eso solo le haria pasar por «de fuera», que es el lado
 * estricto: no hay nada que ganar.
 */
function esIpLocalOTailscale(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/, '');
  if (clean === '127.0.0.1' || clean === '::1' || clean === 'localhost') return true;
  if (/^10\./.test(clean)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(clean)) return true;
  if (/^192\.168\./.test(clean)) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(clean)) return true;
  return false;
}

export function deFuera(req: FastifyRequest): boolean {
  if (req.headers['x-forwarded-for'] || req.headers['x-forwarded-proto']) return true;
  return !esIpLocalOTailscale(req.ip);
}

/**
 * Freno a la fuerza bruta.
 *
 * Un PIN de cuatro cifras son diez mil combinaciones: sin freno, un script las
 * prueba todas en un par de minutos, y no habia ninguno. Cinco fallos y la
 * direccion se queda fuera un cuarto de hora. Vive en memoria porque reiniciar
 * el servidor ya es castigo bastante para quien lo este intentando, y porque no
 * merece la pena escribir en disco en cada intento fallido.
 */
const MAX_FALLOS = 5;
const CASTIGO_MS = 15 * 60_000;
const fallos = new Map<string, { veces: number; hasta: number }>();

function frenado(ip: string): number {
  const f = fallos.get(ip);
  if (!f) return 0;
  if (Date.now() > f.hasta) {
    fallos.delete(ip);
    return 0;
  }
  return f.veces >= MAX_FALLOS ? Math.ceil((f.hasta - Date.now()) / 1000) : 0;
}

function apuntarFallo(ip: string) {
  const f = fallos.get(ip) ?? { veces: 0, hasta: 0 };
  f.veces++;
  f.hasta = Date.now() + CASTIGO_MS;
  fallos.set(ip, f);
}

function olvidarFallos(ip: string) {
  fallos.delete(ip);
}

// Las direcciones que fallaron y no volvieron nunca salían del mapa solo si alguien las consultaba de nuevo:
// con muchas direcciones distintas crecía sin límite. Barrido cada cuarto de hora.
setInterval(() => {
  const ahora = Date.now();
  for (const [ip, f] of fallos) if (ahora > f.hasta) fallos.delete(ip);
}, CASTIGO_MS).unref();

/**
 * Accepts a cookie or a bearer token. Television and mobile clients cannot
 * rely on cookies — they run from their own origin, not the server's — so the
 * same session table is reachable through an Authorization header.
 */
/**
 * Una sesion sin usar durante medio ano se considera abandonada.
 *
 * Antes no caducaban nunca: el token que se emparejo una vez con la tele valia
 * para siempre y no habia forma de retirar un dispositivo perdido. Mientras se
 * use, se renueva sola; el unico que pierde acceso es el que ya no entra.
 */
const CADUCIDAD_DIAS = 180;

export function limpiarSesiones() {
  const borradas = db
    // `strftime` en el mismo formato ISO que las fechas guardadas: `datetime('now')` lleva un espacio donde
    // ellas llevan «T» y, como texto, nunca borraba lo del propio día del corte (misma trampa que en currentUser).
    .prepare(`DELETE FROM sessions WHERE COALESCE(last_seen, created_at) < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`)
    .run(`-${CADUCIDAD_DIAS} days`);
  return borradas.changes;
}

// Escribir en cada peticion serian miles de escrituras por pelicula; con una
// vez por hora basta para saber si una sesion sigue viva.
const MARCA_CADA_MS = 60 * 60_000;
const vistas = new Map<string, number>();

/*
 * En la base solo se guarda la huella SHA-256 del token, nunca el token: quien copie un .db (o una de
 * las copias diarias de data/copias) no se lleva sesiones utilizables. El cliente sigue teniendo el
 * token de siempre; el servidor lo cifra al comprobarlo.
 */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

// Migración de una sola vez: las sesiones de antes de cifrar siguen valiendo, nadie vuelve a entrar.
{
  const sinCifrar = db.prepare('SELECT token FROM sessions WHERE cifrado IS NULL').all() as { token: string }[];
  if (sinCifrar.length) {
    const cambiar = db.prepare('UPDATE sessions SET token = ?, cifrado = 1 WHERE token = ? AND cifrado IS NULL');
    db.exec('BEGIN');
    try {
      for (const s of sinCifrar) cambiar.run(hashToken(s.token), s.token);
      db.exec('COMMIT');
      console.log(`[sesiones] cifradas ${sinCifrar.length} sesiones guardadas en claro`);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

/** `huella` es el valor guardado en la columna token (hashToken del token del cliente). */
function marcarUso(huella: string, req: FastifyRequest) {
  const ahora = Date.now();
  if ((vistas.get(huella) ?? 0) + MARCA_CADA_MS > ahora) return;
  vistas.set(huella, ahora);

  const agente = String(req.headers['user-agent'] ?? '');
  const dispositivo = /tizen|smart-?tv/i.test(agente)
    ? 'Televisión'
    : /android|okhttp/i.test(agente)
      ? 'Android'
      : /iphone|ipad/i.test(agente)
        ? 'iOS'
        : 'Navegador';
  db.prepare('UPDATE sessions SET last_seen = ?, device = COALESCE(device, ?) WHERE token = ?')
    .run(new Date().toISOString(), dispositivo, huella);
}

function tokenDe(req: FastifyRequest): string | null {
  const header = req.headers.authorization;
  const bearer = header?.startsWith('Bearer ') ? header.slice(7).trim() : null;

  // The television's AVPlay opens a plain URL and offers no way to attach an
  // Authorization header, so the video endpoints also accept ?token=.
  const query = (req.query as { token?: string } | undefined)?.token;

  return bearer ?? query ?? req.cookies[COOKIE] ?? null;
}

/**
 * El aparato que hace la petición: los ocho primeros caracteres de su token.
 * Es lo que ya se enseña en «Dispositivos» y lo que usa la pestaña de
 * actividad para mandar un aviso a este aparato y no a otro del mismo perfil.
 */
export function sesionDe(req: FastifyRequest): string | null {
  // De la huella y no del token: así coincide con el id que enseñan «Dispositivos» y la actividad,
  // que salen de la columna token (ya cifrada).
  return huellaDe(req)?.slice(0, 8) ?? null;
}

/*
 * Pase de vídeo para AirPlay. Al enviar a una tele es ELLA quien pide la lista y los trozos, sin la cookie del iPad: daría 401.
 * El pase va en esas direcciones, vale solo para los trozos de UN fichero, caduca, y deja de valer si se cierra la sesión que
 * lo pidió. Vive en memoria: con cookie no hace falta, así que perderlo al reiniciar solo corta un AirPlay en marcha.
 */
const PASE_MS = 12 * 60 * 60_000;
const pases = new Map<string, { huella: string; fileId: number; hasta: number }>();
setInterval(() => {
  for (const [p, d] of pases) if (Date.now() > d.hasta) pases.delete(p);
}, 15 * 60_000).unref();

export function paseDeVideo(req: FastifyRequest, fileId: number): string | null {
  const huella = huellaDe(req);
  if (!huella) return null;
  for (const [p, d] of pases) {
    if (d.huella !== huella || d.fileId !== fileId || Date.now() > d.hasta) continue;
    d.hasta = Date.now() + PASE_MS;
    return p;
  }
  const pase = randomBytes(24).toString('hex');
  pases.set(pase, { huella, fileId, hasta: Date.now() + PASE_MS });
  return pase;
}

function huellaDe(req: FastifyRequest): string | null {
  const token = tokenDe(req);
  if (token) return hashToken(token);
  const pase = (req.query as { pase?: string } | undefined)?.pase;
  const fichero = req.method === 'GET' ? /^\/api\/play\/(-?\d+)\/apple\//.exec(req.url) : null;
  const d = typeof pase === 'string' && fichero ? pases.get(pase) : undefined;
  return d && d.fileId === Number(fichero![1]) && Date.now() <= d.hasta ? d.huella : null;
}

export function currentUser(req: FastifyRequest): User | null {
  const huella = huellaDe(req);
  if (!huella) return null;

  /*
   * Las fechas se guardan en ISO con «T»; `datetime('now')` de SQLite da un
   * espacio, y como texto la «T» siempre es mayor, así que la caducidad no
   * caducaba nunca. `strftime` con el mismo formato sí compara bien.
   */
  const row = db
    .prepare(`SELECT u.id, u.name, u.color, u.is_admin, (u.pin IS NOT NULL) AS has_pin, u.kid_ratings FROM sessions s JOIN users u ON u.id = s.user_id
               WHERE s.token = ? AND COALESCE(s.last_seen, s.created_at) >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`)
    .get(huella, `-${CADUCIDAD_DIAS} days`) as any;

  if (row) {
    if (typeof row.kid_ratings === 'string') {
      try { row.kid_ratings = JSON.parse(row.kid_ratings); } catch { row.kid_ratings = null; }
    }
    marcarUso(huella, req);
  }
  return row ?? null;
}

export function requireUser(req: FastifyRequest): User {
  const user = currentUser(req);
  if (!user) {
    const err = new Error('No autenticado') as Error & { statusCode: number };
    err.statusCode = 401;
    throw err;
  }
  return user;
}

export function userCount(): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
}

/**
 * Quita los códigos caducados. Si uno se aprobó y la tele no llegó a recogerlo, la sesión ya estaba creada en la base
 * con un token que nadie tiene: se retira también, en vez de dejarla huérfana 180 días.
 */
function barrerEmparejados() {
  for (const [key, value] of pending) {
    if (Date.now() - value.createdAt <= PAIRING_TTL_MS) continue;
    if (value.userId) db.prepare('DELETE FROM sessions WHERE token = ?').run(hashToken(value.token));
    pending.delete(key);
  }
}
setInterval(barrerEmparejados, 5 * 60_000).unref();

/**
 * El PIN que confirma una operacion delicada desde fuera de casa (`pin` en el cuerpo). Devuelve por que no vale, o null.
 * Comparte el freno a la fuerza bruta con el inicio de sesion; no mandarlo no cuenta como fallo.
 */
export function pinDeConfirmacion(req: FastifyRequest): { codigo: number; error: string } | null {
  const user = currentUser(req);
  if (!user) return { codigo: 401, error: 'No autenticado' };
  const espera = frenado(req.ip);
  if (espera > 0) return { codigo: 429, error: `Demasiados intentos. Prueba dentro de ${Math.ceil(espera / 60)} min.` };
  const pin = (req.body as { pin?: unknown } | null)?.pin;
  if (typeof pin !== 'string' || pin === '') return { codigo: 403, error: 'Fuera de casa hace falta tu PIN para tocar los discos' };
  const fila = db.prepare('SELECT pin FROM users WHERE id = ?').get(user.id) as { pin: string | null } | undefined;
  if (!fila?.pin || !verifyPin(pin, fila.pin)) {
    apuntarFallo(req.ip);
    return { codigo: 403, error: 'PIN incorrecto' };
  }
  olvidarFallos(req.ip);
  return null;
}

export default async function authRoutes(app: FastifyInstance) {
  app.get('/api/auth/dispositivos', async (req) => {
    const user = requireUser(req);
    return db
      .prepare(`SELECT substr(token, 1, 8) AS id, COALESCE(device, 'Desconocido') AS dispositivo,
                       created_at AS desde, COALESCE(last_seen, created_at) AS ultimoUso
                  FROM sessions WHERE user_id = ? ORDER BY ultimoUso DESC`)
      .all(user.id);
  });

  app.delete('/api/auth/dispositivos/:id', async (req, reply) => {
    const user = requireUser(req);
    const id = (req.params as { id: string }).id;
    const r = db.prepare('DELETE FROM sessions WHERE user_id = ? AND substr(token, 1, 8) = ?').run(user.id, id);
    if (r.changes === 0) return reply.code(404).send({ error: 'Ese dispositivo ya no está' });
    return { retirados: r.changes };
  });

  /**
   * Quien es este servidor y por donde se le llega.
   *
   * La abre cualquiera a proposito: es lo primero que pregunta un cliente que
   * todavia no tiene sesion, y no dice nada que no sepa ya quien ha llegado
   * hasta aqui. La direccion de fuera solo se entrega **dentro de casa**: a
   * quien ya viene de internet no hay que contarle nada, y a quien esta en el
   * salon le sirve para guardarsela y usarla cuando salga.
   */
  app.get('/api/servidor', async (req) => ({
    nombre: 'Media Watch',
    publica: deFuera(req) ? '' : config.publicUrl,
  }));

  app.get('/api/users', async (req) => {
    const users = db
      .prepare('SELECT id, name, color, is_admin, pin IS NOT NULL AS has_pin, pin_len, avatar IS NOT NULL AS has_avatar, kid_ratings, limite_diario_min FROM users ORDER BY id')
      .all() as any[];
    const fuera = deFuera(req);
    for (const u of users) {
      // La longitud del PIN solo dentro de casa: desde fuera facilitaría probarlo.
      if (fuera || !u.has_pin) delete u.pin_len;
      if (typeof u.kid_ratings === 'string') {
        try { u.kid_ratings = JSON.parse(u.kid_ratings); } catch { u.kid_ratings = null; }
      }
    }
    /*
     * Desde internet solo se ensenan los perfiles que piden PIN. Ensenar uno
     * que no lo pide seria ensenar la llave puesta: cualquiera que de con la
     * direccion entra con un clic.
     */
    const visibles = fuera ? users.filter((u) => u.has_pin === 1) : users;
    return { users: visibles, setupNeeded: users.length === 0 };
  });

  app.post('/api/users', async (req, reply) => {
    const { name, pin, isAdmin, kidRatings } = req.body as { name?: string; pin?: string; isAdmin?: boolean; kidRatings?: string[] };
    if (!name?.trim()) return reply.code(400).send({ error: 'Falta el nombre' });
    // Seis cifras: un millón de combinaciones, que con el freno de cinco
    // intentos por cuarto de hora no se sacan ni en una vida.
    if (pin && !/^\d{6,}$/.test(String(pin))) return reply.code(400).send({ error: 'El PIN tiene que ser de seis cifras o más, solo números' });

    const first = userCount() === 0;
    // MediaWatch Server: mientras no hay administrador el servidor escucha en la red local;
    // el primer perfil solo puede crearse desde este mismo equipo. La IP sola no basta: el navegador
    // del propio usuario también sale de localhost, así que una web ajena podría pedirlo (CORS
    // refleja cualquier origen) o un dominio reasignado a 127.0.0.1 (DNS rebinding). Se exige
    // además que el Host sea localhost y que el Origin, si viene, sea el propio servidor.
    if (first && MODO_PORTABLE) {
      const host = String(req.headers.host ?? '').toLowerCase();
      const origen = req.headers.origin;
      let origenPropio = true;
      if (origen) {
        try { origenPropio = new URL(origen).host.toLowerCase() === host; } catch { origenPropio = false; }
      }
      const ipLocal = esIpLocalOTailscale(req.ip);
      if (!ipLocal || deFuera(req) || !origenPropio) {
        return reply.code(403).send({ error: 'El primer administrador solo puede crearse desde la red local' });
      }
    }
    // MediaWatch Server: el primer perfil es el administrador y quien llegue antes se queda
    // con el servidor, asi que no puede ser un perfil sin PIN.
    if (first && MODO_PORTABLE && !pin) return reply.code(400).send({ error: 'El administrador necesita un PIN de seis cifras o más' });
    const esInfantil = Array.isArray(kidRatings) && kidRatings.length > 0;
    if (!first) {
      const me = requireUser(req);
      if (!me.is_admin && (!esInfantil || me.kid_ratings)) {
        return reply.code(403).send({ error: 'Solo un administrador puede crear perfiles estándar' });
      }
    }

    const color = AVATAR_COLORS[userCount() % AVATAR_COLORS.length];
    const finalAdmin = esInfantil ? 0 : (first || isAdmin ? 1 : 0);
    const kidRatingsJson = esInfantil ? JSON.stringify(kidRatings) : null;
    try {
      const row = db
        .prepare('INSERT INTO users (name, color, pin, pin_len, is_admin, kid_ratings, created_at) VALUES (?,?,?,?,?,?,?) RETURNING id')
        .get(name.trim(), color, pin ? hashPin(pin) : null, pin ? String(pin).length : null, finalAdmin, kidRatingsJson, new Date().toISOString()) as { id: number };

      if (first) {
        const token = randomBytes(32).toString('hex');
        db.prepare('INSERT INTO sessions (token, user_id, created_at, cifrado) VALUES (?,?,?,1)').run(hashToken(token), row.id, new Date().toISOString());
        const cifrada = req.headers['x-forwarded-proto'] === 'https' || req.protocol === 'https';
        reply.setCookie(COOKIE, token, {
          path: '/',
          httpOnly: true,
          sameSite: 'lax',
          secure: cifrada,
          maxAge: 60 * 60 * 24 * 365,
        });
        return { id: row.id, token };
      }

      return { id: row.id };
    } catch {
      return reply.code(409).send({ error: 'Ya existe un perfil con ese nombre' });
    }
  });

  app.post('/api/auth/login', async (req, reply) => {
    const espera = frenado(req.ip);
    if (espera > 0) {
      const minutos = Math.ceil(espera / 60);
      return reply.code(429).send({ error: 'Demasiados intentos. Prueba dentro de ' + minutos + ' min.' });
    }

    const { userId, pin } = req.body as { userId?: number; pin?: string };
    const user = db.prepare('SELECT id, name, color, is_admin, pin FROM users WHERE id = ?').get(userId ?? -1) as
      | (User & { pin: string | null })
      | undefined;
    if (!user) {
      apuntarFallo(req.ip);
      return reply.code(404).send({ error: 'Perfil no encontrado' });
    }

    // Desde fuera, sin PIN no se entra. Ni aunque el perfil no tenga ninguno:
    // entonces es que ese perfil no esta pensado para salir de casa.
    if (deFuera(req) && !user.pin) {
      return reply.code(403).send({
        error: 'Este perfil no tiene PIN y por eso no vale fuera de casa. Ponle uno desde la red de casa.',
      });
    }

    if (user.pin && !(pin && verifyPin(pin, user.pin))) {
      apuntarFallo(req.ip);
      return reply.code(401).send({ error: 'PIN incorrecto' });
    }
    olvidarFallos(req.ip);
    if (user.pin && pin) db.prepare('UPDATE users SET pin_len = ? WHERE id = ?').run(String(pin).length, user.id);

    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions (token, user_id, created_at, cifrado) VALUES (?,?,?,1)').run(hashToken(token), user.id, new Date().toISOString());
    /*
     * `secure` solo cuando la conexion ha venido cifrada. Ponerlo siempre haria
     * que la cookie no viajase por HTTP y la web dejaria de funcionar dentro de
     * casa, que es donde mas se usa.
     */
    const cifrada = req.headers['x-forwarded-proto'] === 'https' || req.protocol === 'https';
    reply.setCookie(COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: cifrada,
      maxAge: 60 * 60 * 24 * 365,
    });
    return { id: user.id, name: user.name, color: user.color, is_admin: user.is_admin };
  });

  /**
   * Poner, cambiar o quitar el PIN de un perfil.
   *
   * No existia: los PIN solo se podian poner al crear el perfil, asi que el
   * perfil de casa se quedo sin ninguno y no habia forma de arreglarlo sin
   * borrarlo y perder lo visto. Hace falta saber el PIN actual —salvo que no
   * haya— para que tener la sesion abierta en un movil encima de la mesa no
   * sirva para cambiarlo.
   */
  app.post('/api/users/:id/pin', async (req, reply) => {
    const yo = requireUser(req);
    const id = Number((req.params as { id: string }).id);
    if (yo.id !== id && !yo.is_admin) return reply.code(403).send({ error: 'Ese perfil no es tuyo' });

    const { pin, actual } = req.body as { pin?: string; actual?: string };
    const fila = db.prepare('SELECT pin FROM users WHERE id = ?').get(id) as { pin: string | null } | undefined;
    if (!fila) return reply.code(404).send({ error: 'Perfil no encontrado' });

    if (deFuera(req)) {
      if (!fila.pin) return reply.code(403).send({ error: 'El primer PIN se configura desde la red de casa' });
      if (!pin || String(pin).trim().length === 0) return reply.code(403).send({ error: 'No se puede quitar el PIN desde fuera de casa' });
    }

    if (fila.pin && !(actual && verifyPin(actual, fila.pin))) {
      return reply.code(401).send({ error: 'El PIN actual no es correcto' });
    }
    const nuevoTexto = pin === undefined || pin === null ? '' : String(pin);
    if (nuevoTexto.length > 0 && !/^\d{6,}$/.test(nuevoTexto)) {
      return reply.code(400).send({ error: 'El PIN tiene que ser de seis cifras o más, solo números' });
    }

    const nuevo = nuevoTexto ? hashPin(nuevoTexto) : null;
    db.prepare('UPDATE users SET pin = ?, pin_len = ? WHERE id = ?').run(nuevo, nuevoTexto ? nuevoTexto.length : null, id);

    /*
     * Cambiar el PIN cierra las demas sesiones de ese perfil. Es lo que se
     * espera de un cambio de contrasena: si se cambia porque alguien se lo
     * sabia, dejarle la sesion abierta no arregla nada. La de quien lo cambia
     * se queda, para no echarse uno mismo.
     */
    const miToken = (req.headers.authorization ?? '').replace(/^Bearer /i, '') || req.cookies[COOKIE] || '';
    const cerradas = db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(id, hashToken(miToken));
    return { ok: true, tienePin: Boolean(nuevo), sesionesCerradas: cerradas.changes };
  });

  app.put('/api/users/:id', async (req, reply) => {
    const yo = requireUser(req);
    const id = Number((req.params as { id: string }).id);
    if (yo.id !== id && !yo.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede editar otros perfiles' });

    const user = db.prepare('SELECT id, name, color, is_admin, pin FROM users WHERE id = ?').get(id) as
      | (User & { pin: string | null })
      | undefined;
    if (!user) return reply.code(404).send({ error: 'Perfil no encontrado' });

    const body = req.body as { name?: string; color?: string; isAdmin?: boolean; pin?: string | null; kidRatings?: string[] | null; limiteDiario?: number | null };

    if (body.name !== undefined) {
      const nuevoNombre = body.name.trim();
      if (!nuevoNombre) return reply.code(400).send({ error: 'El nombre no puede estar vacío' });
      if (nuevoNombre.length > 40) return reply.code(400).send({ error: 'El nombre es demasiado largo (40 caracteres como máximo)' });
      try {
        db.prepare('UPDATE users SET name = ? WHERE id = ?').run(nuevoNombre, id);
      } catch {
        return reply.code(409).send({ error: 'Ya existe otro perfil con ese nombre' });
      }
    }

    if (body.color !== undefined) {
      // Se pinta tal cual como valor de estilo en los clientes: solo un color hexadecimal.
      if (typeof body.color !== 'string' || !/^#[0-9a-fA-F]{3,8}$/.test(body.color)) {
        return reply.code(400).send({ error: 'El color tiene que ser hexadecimal, como #5ac8fa' });
      }
      db.prepare('UPDATE users SET color = ? WHERE id = ?').run(body.color, id);
    }

    if (body.isAdmin !== undefined && yo.is_admin) {
      if (id === yo.id && !body.isAdmin) {
        const otrosAdmins = (db.prepare('SELECT COUNT(*) as n FROM users WHERE is_admin = 1 AND id != ?').get(id) as { n: number }).n;
        if (otrosAdmins === 0) return reply.code(400).send({ error: 'No puedes quitarte el rol de admin si eres el único' });
      }
      db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(body.isAdmin ? 1 : 0, id);
    }

    if (body.kidRatings !== undefined) {
      if (!yo.is_admin && yo.id === id) return reply.code(403).send({ error: 'No puedes modificar tu propio control parental' });
      if (!yo.is_admin && yo.kid_ratings) return reply.code(403).send({ error: 'Solo un adulto puede configurar perfiles infantiles' });
      const kr = Array.isArray(body.kidRatings) && body.kidRatings.length > 0 ? JSON.stringify(body.kidRatings) : null;
      db.prepare('UPDATE users SET kid_ratings = ? WHERE id = ?').run(kr, id);
      if (kr) {
        db.prepare('UPDATE users SET is_admin = 0 WHERE id = ?').run(id);
      }
    }

    if (body.limiteDiario !== undefined) {
      // Las mismas reglas que el control parental: nadie se pone (ni se quita) su propio límite, y un
      // perfil infantil no se lo cambia a otros.
      if (!yo.is_admin && yo.id === id) return reply.code(403).send({ error: 'No puedes cambiar tu propio límite de tiempo' });
      if (!yo.is_admin && yo.kid_ratings) return reply.code(403).send({ error: 'Solo un adulto puede poner límites de tiempo' });
      const l = body.limiteDiario;
      if (l !== null && (typeof l !== 'number' || !Number.isInteger(l) || l < 1 || l > 1440)) {
        return reply.code(400).send({ error: 'El límite tiene que ser de 1 a 1440 minutos, o ninguno' });
      }
      db.prepare('UPDATE users SET limite_diario_min = ? WHERE id = ?').run(l, id);
    }

    if (body.pin !== undefined) {
      if (yo.id !== id && !yo.is_admin) return reply.code(403).send({ error: 'No puedes cambiar el PIN de otro usuario' });
      // Por esta puerta solo cambia PIN un administrador (el formulario de Usuarios, para restablecer el de otro).
      // El resto lo hace por /pin, que exige el PIN actual: sin eso, una sesión abierta en un móvil encima de la
      // mesa servía para cambiarlo, justo lo que /pin evita.
      if (!yo.is_admin) return reply.code(403).send({ error: 'Para cambiar tu PIN usa «Cambiar PIN», que pide el actual' });
      const pinStr = body.pin === null || body.pin === '' ? '' : String(body.pin);
      // Las mismas reglas que /pin desde fuera de casa: ni quitarlo ni poner el primero.
      if (deFuera(req)) {
        if (!user.pin) return reply.code(403).send({ error: 'El primer PIN se configura desde la red de casa' });
        if (pinStr.length === 0) return reply.code(403).send({ error: 'No se puede quitar el PIN desde fuera de casa' });
      }
      if (pinStr.length > 0 && !/^\d{6,}$/.test(pinStr)) {
        return reply.code(400).send({ error: 'El PIN tiene que ser de seis cifras o más, solo números' });
      }
      const nuevoHash = pinStr.length > 0 ? hashPin(pinStr) : null;
      db.prepare('UPDATE users SET pin = ?, pin_len = ? WHERE id = ?').run(nuevoHash, pinStr.length > 0 ? pinStr.length : null, id);
      const miToken = (req.headers.authorization ?? '').replace(/^Bearer /i, '') || req.cookies[COOKIE] || '';
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(id, hashToken(miToken));
    }

    return { ok: true };
  });

  app.delete('/api/users/:id', async (req, reply) => {
    const yo = requireUser(req);
    const id = Number((req.params as { id: string }).id);
    if (!yo.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede borrar perfiles' });
    if (id === yo.id) return reply.code(400).send({ error: 'No puedes borrar tu propio perfil' });

    const total = (db.prepare('SELECT COUNT(*) as n FROM users').get() as { n: number }).n;
    if (total <= 1) return reply.code(400).send({ error: 'No se puede borrar el único usuario del sistema' });

    const user = db.prepare('SELECT avatar FROM users WHERE id = ?').get(id) as { avatar: string | null } | undefined;
    if (user?.avatar && existsSync(user.avatar)) {
      try { unlinkSync(user.avatar); } catch {}
    }

    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return { ok: true };
  });

  app.get('/api/users/:id/avatar', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const row = db.prepare('SELECT avatar FROM users WHERE id = ?').get(id) as { avatar: string | null } | undefined;
    if (!row?.avatar || !existsSync(row.avatar)) return reply.code(404).send({ error: 'Sin avatar' });
    const ext = extname(row.avatar).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return reply.header('Content-Type', mime).header('Cache-Control', 'public, max-age=86400').send(createReadStream(row.avatar));
  });

  app.post('/api/users/:id/avatar', { bodyLimit: 10 * 1024 * 1024 }, async (req, reply) => {
    const yo = requireUser(req);
    const id = Number((req.params as { id: string }).id);
    if (yo.id !== id && !yo.is_admin) return reply.code(403).send({ error: 'No autorizado' });

    const user = db.prepare('SELECT id, avatar FROM users WHERE id = ?').get(id) as { id: number; avatar: string | null } | undefined;
    if (!user) return reply.code(404).send({ error: 'Usuario no encontrado' });

    const datos = req.body as Buffer | undefined;
    if (!Buffer.isBuffer(datos) || datos.length === 0) return reply.code(400).send({ error: 'No llegó ninguna imagen' });
    const ext = formatoDeImagen(datos);
    if (!ext) return reply.code(400).send({ error: 'Eso no es una imagen JPEG, PNG ni WebP' });

    const dir = join(DATA_DIR, 'avatars');
    mkdirSync(dir, { recursive: true });
    const dest = join(dir, `${id}.${ext}`);
    if (user.avatar && user.avatar !== dest && existsSync(user.avatar)) {
      try { unlinkSync(user.avatar); } catch {}
    }
    writeFileSync(dest, datos);
    db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(dest, id);
    return { ok: true };
  });

  app.delete('/api/users/:id/avatar', async (req, reply) => {
    const yo = requireUser(req);
    const id = Number((req.params as { id: string }).id);
    if (yo.id !== id && !yo.is_admin) return reply.code(403).send({ error: 'No autorizado' });

    const user = db.prepare('SELECT avatar FROM users WHERE id = ?').get(id) as { avatar: string | null } | undefined;
    if (user?.avatar && existsSync(user.avatar)) {
      try { unlinkSync(user.avatar); } catch {}
    }
    db.prepare('UPDATE users SET avatar = NULL WHERE id = ?').run(id);
    return { ok: true };
  });

  /**
   * Pairing for devices with no keyboard. The television shows the code, and
   * whoever is already signed in on a phone or laptop approves it — nobody has
   * to type a PIN with a remote control.
   */
  app.post('/api/auth/device/start', async (req, reply) => {
    // Emparejar un aparato es algo que se hace en el salon, con la tele
    // delante. Desde internet no hace falta y solo seria superficie regalada.
    if (deFuera(req)) return reply.code(403).send({ error: 'El emparejado se hace desde la red de casa' });
    /*
     * El secreto lo inventa la tele y solo ella lo conoce (el código sí se ve en pantalla). Sin él, quien adivinara
     * un código —800.000 combinaciones— y consultara `device/poll` más deprisa que la tele (cada 2 s) se llevaba el
     * token en cuanto alguien lo aprobaba. Opcional para que la tele con la app vieja siga emparejándose; con él, el
     * token solo se entrega a quien lo presente.
     */
    const { secreto } = ((req.body ?? {}) as { secreto?: unknown });
    if (secreto !== undefined && (typeof secreto !== 'string' || !/^[0-9a-f]{32,128}$/i.test(secreto))) {
      return reply.code(400).send({ error: 'El secreto del emparejado no es válido' });
    }
    // Sin repetir un código que siga vivo: dos teles a la vez se pisarían.
    let code = '';
    do { code = String(randomInt(100000, 1000000)); } while (pending.has(code));
    const token = randomBytes(32).toString('hex');
    pending.set(code, { token, createdAt: Date.now(), userId: null, secreto: typeof secreto === 'string' ? hashToken(secreto) : undefined });

    barrerEmparejados();

    // La tele enseña este enlace como QR: se escanea con el móvil y el
    // emparejado se resuelve solo, sin salir de la app ni teclear nada.
    const host = req.headers.host ?? `${config.host}:${config.port}`;
    return { code, expiresInSeconds: PAIRING_TTL_MS / 1000, url: `http://${host}/emparejar?c=${code}` };
  });

  app.get('/api/qr.svg', async (req, reply) => {
    const { d } = req.query as { d?: string };
    if (!d) return reply.code(400).send('falta el contenido');
    /*
     * Solo el enlace de emparejamiento. Antes convertía cualquier texto en QR
     * sin pedir sesión: un código malicioso servido desde tu propio dominio,
     * que es justo lo que hace creíble a un QR. Es lo único para lo que se usa
     * (`/emparejar?c=NNNNNN`), así que se acota a eso.
     */
    if (!/^https?:\/\/[^/]+\/emparejar\?c=\d{6}$/.test(d)) {
      return reply.code(400).send('contenido no permitido');
    }
    const svg = await toString(d, { type: 'svg', margin: 1, width: 420, color: { dark: '#07070a', light: '#ffffff' } });
    return reply.header('Content-Type', 'image/svg+xml').header('Cache-Control', 'no-store').send(svg);
  });

  app.post('/api/auth/device/claim', async (req, reply) => {
    const user = requireUser(req);
    const { code } = req.body as { code?: string };
    const entry = code ? pending.get(code) : undefined;
    if (!entry) return reply.code(404).send({ error: 'Ese código no existe o ha caducado' });
    if (Date.now() - entry.createdAt > PAIRING_TTL_MS) {
      pending.delete(code!);
      return reply.code(410).send({ error: 'El código ha caducado' });
    }

    // Un código se aprueba una vez: la segunda insertaba la misma sesión otra vez y daba un 500.
    if (entry.userId) return reply.code(409).send({ error: 'Ese código ya está aprobado' });
    entry.userId = user.id;
    db.prepare('INSERT INTO sessions (token, user_id, created_at, cifrado) VALUES (?,?,?,1)').run(hashToken(entry.token), user.id, new Date().toISOString());
    return { ok: true, user: user.name };
  });

  app.post('/api/auth/device/pin', async (req, reply) => {
    if (deFuera(req)) return reply.code(403).send({ error: 'El emparejado se hace desde la red de casa' });
    const espera = frenado(req.ip);
    if (espera > 0) {
      return reply.code(429).send({ error: 'Demasiados intentos. Prueba dentro de ' + Math.ceil(espera / 60) + ' min.' });
    }

    const { code, userId, pin } = req.body as { code?: string; userId?: number; pin?: string };
    const entry = code ? pending.get(code) : undefined;
    if (!entry || Date.now() - entry.createdAt > PAIRING_TTL_MS) {
      return reply.code(404).send({ error: 'Ese código no existe o ha caducado' });
    }
    const user = db.prepare('SELECT id, name, pin FROM users WHERE id = ?').get(userId ?? -1) as
      | { id: number; name: string; pin: string | null }
      | undefined;
    if (!user) return reply.code(404).send({ error: 'Perfil no encontrado' });

    if (user.pin && !(pin && verifyPin(pin, user.pin))) {
      apuntarFallo(req.ip);
      return reply.code(401).send({ error: 'PIN incorrecto' });
    }
    olvidarFallos(req.ip);
    if (user.pin && pin) db.prepare('UPDATE users SET pin_len = ? WHERE id = ?').run(String(pin).length, user.id);

    if (entry.userId) return reply.code(409).send({ error: 'Ese código ya está aprobado' });
    entry.userId = user.id;
    db.prepare('INSERT INTO sessions (token, user_id, created_at, cifrado) VALUES (?,?,?,1)').run(hashToken(entry.token), user.id, new Date().toISOString());
    return { ok: true, user: user.name };
  });

  app.get('/api/auth/device/poll', async (req, reply) => {
    /*
     * Esta ruta entrega un token de sesión entero al que acierte el código, y
     * está abierta sin autenticar porque la tele todavía no tiene ninguno.
     * Son seis cifras: 800.000 combinaciones, ventana de diez minutos y, hasta
     * ahora, ni freno ni límite de origen. La tele sondea cada dos segundos y
     * suele llevarse el token primero, así que la carrera era estrecha —pero
     * la superficie estaba ahí y desde internet no hace ninguna falta, igual
     * que `device/start`.
     *
     * Se cierra desde internet y ya está: nada de freno por intentos fallidos,
     * porque la tele sigue sondeando cada dos segundos aunque el código haya
     * caducado, y esos 404 legítimos agotarían el contador en diez segundos
     * dejando a la casa entera sin poder iniciar sesión.
     */
    if (deFuera(req)) return reply.code(403).send({ error: 'El emparejado se hace desde la red de casa' });

    const { code } = req.query as { code?: string };
    const entry = code ? pending.get(code) : undefined;
    if (!entry) return reply.code(404).send({ error: 'Código desconocido' });
    // Con secreto, solo quien lo presenta (cabecera, para que no quede en los registros de la URL) puede ni siquiera
    // saber si el código existe: a los demás, la misma respuesta que a un código inventado.
    if (entry.secreto) {
      const presentado = req.headers['x-emparejado'];
      const huella = typeof presentado === 'string' && presentado ? Buffer.from(hashToken(presentado), 'hex') : null;
      const esperado = Buffer.from(entry.secreto, 'hex');
      if (!huella || huella.length !== esperado.length || !timingSafeEqual(huella, esperado)) {
        return reply.code(404).send({ error: 'Código desconocido' });
      }
    }
    if (!entry.userId) return { paired: false };

    pending.delete(code!);
    const user = db.prepare('SELECT id, name, color, is_admin FROM users WHERE id = ?').get(entry.userId) as User;
    return { paired: true, token: entry.token, user };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    // Cookie o token de cabecera: la tele y Android van con token, y cerrar sesión no invalidaba nada en el servidor.
    const token = tokenDe(req);
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(hashToken(token));
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/me', async (req, reply) => {
    const user = currentUser(req);
    if (!user) return reply.code(401).send({ error: 'No autenticado' });
    return user;
  });
}
