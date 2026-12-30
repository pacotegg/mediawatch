import { appendFile, appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { DATA_DIR, MODO_PORTABLE, ROOT, config } from './config.ts';
import { backupBaseDeDatosEnWorker, db } from './db.ts';
import { limpiarCache as limpiarCacheImagenes } from './media/images.ts';
import { probarPlacebo } from './media/tono.ts';
import { hayAlguienViendo } from './media/ocupado.ts';
import { comprimirImagenesDeLaBiblioteca } from './media/imagenes-webp.ts';
import { generarLote, limpiarHuerfanas as limpiarTrickplayHuerfano, lote as loteMiniaturas, reanudarLoteSiPendiente } from './media/trickplay.ts';
import { detectarTodas, job as jobCabeceras, temporadasPendientes } from './media/intros.ts';
import { jobAfinado, reanudarAfinadoSiPendiente, revisarAfinadas } from './media/creditos-afinado.ts';
import animeRoutes from './routes/anime.ts';
import actividadRoutes from './routes/actividad.ts';
import historialRoutes from './routes/historial.ts';
import authRoutes, { currentUser, deFuera, limpiarSesiones } from './routes/auth.ts';
import descargaRoutes from './routes/descargas.ts';
import enrichRoutes from './routes/enrich.ts';
import identificarRoutes from './routes/identificar.ts';
import scraperRoutes from './routes/scraper.ts';
import gestorRoutes from './routes/gestor.ts';
import movilRoutes, { exigirPinFuera } from './routes/movil.ts';
import { revisarEnWorker } from './scanner/gestor.ts';
import servicioRoutes from './routes/servicio.ts';
import { identificarPendientes } from './scanner/identificar.ts';
import libraryRoutes from './routes/library.ts';
import mandoRoutes from './routes/mando.ts';
import mantenimientoRoutes from './routes/mantenimiento.ts';
import plataformaRoutes from './routes/plataformas.ts';
import playRoutes from './routes/play.ts';
import preferenceRoutes from './routes/preferences.ts';
import registroClienteRoutes from './routes/registro-cliente.ts';
import subtitleRoutes from './routes/subtitles.ts';
import novedadesRoutes from './routes/novedades.ts';
import systemRoutes from './routes/system.ts';
import licenciaRoutes from './routes/licencia.ts';
import { scanAllEnWorker, type ScanProgress } from './scanner/scan.ts';
import { ultimaVersionApp } from './media/version-app.ts';
import { compararFotos, escaneoAvanza, escaneoFallido, escaneoIniciado, escaneoTerminado, estadoEscaneo, type CambiosEscaneo, type FotoBiblioteca } from './media/estado-escaneo.ts';
import { medirPendientes } from './media/medir-pendientes.ts';
import { marcarCambioBiblioteca } from './media/version-biblioteca.ts';
import { arrancarVigilante } from './scanner/vigilante.ts';
import { mirarSiVenPlex, procesarWebhookPlex } from './media/plex.ts';
import { jobPeliculas } from './media/creditos-detector.ts';

/*
 * `server.log` y `server.err` se abren en modo añadir y no llevaban hora: un
 * error de hace días era indistinguible de uno de este arranque (08/10/2026 se
 * dio por roto un reinicio sano por leer un SyntaxError viejo). Con la hora en
 * cada línea, y el vigilante rotando los ficheros al arrancar, lo que se ve en
 * ellos es del arranque actual o está fechado.
 */
for (const nivel of ['log', 'error'] as const) {
  const original = console[nivel].bind(console);
  console[nivel] = (...args: unknown[]) => original(new Date().toISOString(), ...args);
}

/*
 * Un error no capturado mataba el proceso y dejaba la casa sin servidor, en
 * silencio. Se registra y se sigue: un fallo sirviendo un fichero raro no puede
 * tirar abajo la reproducción de los demás. Un solo manejador de cada tipo:
 * había un segundo par más abajo que registraba lo mismo por duplicado.
 */
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
  try {
    appendFileSync(join(DATA_DIR, 'server.err'), `\n[${new Date().toISOString()}] [uncaughtException] ${err?.stack || err}\n`);
  } catch {}
});

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
  try {
    appendFileSync(join(DATA_DIR, 'server.err'), `\n[${new Date().toISOString()}] [unhandledRejection] ${reason instanceof Error ? reason.stack : reason}\n`);
  } catch {}
});

/*
 * El proxy inverso es de fiar; nadie mas.
 *
 * Sin esto, todo lo que entra por Caddy llega con la IP 127.0.0.1, y el freno
 * de intentos fallidos del login contaria a todo internet como una sola
 * direccion: un solo atacante dejaria fuera a la familia entera. Con la lista
 * acotada al propio equipo, la IP real solo se acepta de quien puede saberla
 * —Caddy— y un cliente de casa no puede inventarse la suya.
 */
const app = Fastify({
  logger: false,
  bodyLimit: 2 * 1024 * 1024,
  trustProxy: ['127.0.0.1', '::1'],
});

await app.register(cookie);

/*
 * A Tizen or Android client runs from its own origin, so every request it makes
 * is cross-origin. Credentials are never reflected here: those clients carry a
 * bearer token instead of a cookie, which keeps this from widening the browser
 * session's exposure.
 */
app.addHook('onRequest', async (req, reply) => {
  if (process.env.CINETECA_LOG === '1') {
    console.log(`${new Date().toISOString().slice(11, 19)} ${req.ip} ${req.method} ${sinToken(req.url).slice(0, 90)} origin=${req.headers.origin ?? '-'}`);
  }
  const origin = req.headers.origin;
  if (!origin) return;
  anotarOrigenAjeno(origin, String(req.headers.host ?? ''), req.method, req.url);

  reply.header('Access-Control-Allow-Origin', origin);
  reply.header('Vary', 'Origin');
  reply.header('Access-Control-Allow-Headers', 'Authorization, Content-Type, Range, X-Emparejado');
  reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  reply.header('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length, X-TvWatch-Mode');

  // El `return` no es adorno: sin él el gancho siguiente se ejecuta igual e
  // intenta responder a una petición ya contestada. Fastify lanza, el error se
  // traga, y el preflight de la tele se queda colgado para siempre.
  if (req.method === 'OPTIONS') return reply.code(204).send();
});

/*
 * CORS refleja cualquier origen (la tele y otros clientes llaman desde su propio origen). Antes de
 * cerrarlo a una lista hay que saber qué orígenes usan de verdad, así que de momento solo se apunta
 * en data/cors-origenes.log, una vez por origen y arranque, cada origen que no sea el propio
 * servidor. Con unas semanas de datos se podrá pasar a una lista blanca sin romper ningún cliente.
 */
const origenesVistos = new Set<string>();
function anotarOrigenAjeno(origen: string, host: string, metodo: string, url: string) {
  let propio = false;
  try {
    propio = new URL(origen).host.toLowerCase() === host.toLowerCase();
  } catch {
    // «null» (ficheros locales, apps empaquetadas) no es una URL: se apunta.
  }
  if (propio || origenesVistos.has(origen)) return;
  origenesVistos.add(origen);
  try {
    appendFileSync(join(DATA_DIR, 'cors-origenes.log'), `${new Date().toISOString()} ${origen} ${metodo} ${sinToken(url).slice(0, 80)}\n`);
  } catch {
    // Sin registro no pasa nada: es solo para mirar.
  }
}

/*
 * Guardián único para toda la API.
 *
 * Antes cada ruta decidía por su cuenta y 31 se habían quedado sin comprobar
 * nada: `/api/play/:fileId/stream` entregaba el MKV entero a cualquiera que
 * llegase al puerto, y bastaba con probar números de fichero. En la red de casa
 * daba igual; en cuanto esto sea accesible desde fuera, no.
 *
 * Va aquí y no ruta por ruta a propósito: así una ruta nueva nace protegida y
 * hay que apuntarla explícitamente en la lista de abajo para abrirla.
 */
/*
 * Método y ruta, no solo la ruta. Comparando solo la ruta, abrir el `GET` de
 * `/api/users` abría de paso su `POST` —el que crea perfiles—, que se salvaba
 * únicamente porque el propio handler vuelve a comprobar que quien pide sea
 * administrador. Funcionaba, pero la siguiente ruta que naciera con dos
 * métodos no tendría por qué tener esa suerte.
 */
const ABIERTAS = new Set([
  'GET /api/servidor', // quien es y por donde se le llega: lo primero que se pregunta
  'GET /api/users', // la pantalla de «¿quién está viendo?» va antes de tener sesión
  'POST /api/users', // crear el primer perfil, cuando todavía no hay ninguno
  'POST /api/auth/login',
  'POST /api/auth/logout',
  'POST /api/auth/device/start', // la tele pide el código sin tener aún token
  'GET /api/auth/device/poll',
  'POST /api/auth/device/pin', // la tele manda el PIN del perfil antes de tener token; el handler exige red de casa y frena intentos
  'GET /api/qr.svg', // el QR de emparejamiento se pinta en esa misma pantalla
  'GET /api/app/version', // la app avisa de versión nueva también antes de entrar
  'GET /api/salud', // el vigilante comprueba que el servidor CONTESTA, no solo que el proceso existe
  'POST /api/plex/webhook', // webhook de Plex (solo red local)
  'POST /api/servicio/torrdwn/procesar', // servicio para TorrentDWN: el handler exige la clave de servicio y red local
  'GET /api/servicio/torrdwn/estado',
]);

app.addHook('onRequest', async (req, reply) => {
  if (req.method === 'OPTIONS') return;

  const ruta = req.url.split('?')[0];
  /*
   * El enrutador descodifica «%61pi» a «api» antes de elegir la ruta, así que mirar solo el
   * texto crudo dejaba pasar /%61pi/... sin comprobar sesión (verificado el 13/10/2026: bibliotecas
   * y vídeo sin iniciar sesión). Se mira también la ruta descodificada y el patrón ya enrutado.
   * Las rutas ABIERTAS siguen comparándose con el texto crudo: codificar solo puede cerrarlas más.
   */
  let descodificada: string;
  try {
    descodificada = decodeURIComponent(ruta);
  } catch {
    return reply.code(400).send({ error: 'Ruta no válida' });
  }
  const patron = req.routeOptions?.url ?? '';
  const esApi = ruta.startsWith('/api/') || descodificada.toLowerCase().startsWith('/api/') || patron.startsWith('/api/');
  if (!esApi) return; // la web y la app de la tele son ficheros
  if (ABIERTAS.has(`${req.method} ${ruta}`)) return;
  // Los avatares de los usuarios se ven en la pantalla de entrada antes de tener sesión
  if (req.method === 'GET' && /^\/api\/users\/\d+\/avatar$/.test(ruta)) return;

  if (!currentUser(req)) {
    return reply.code(401).send({ error: 'No autenticado' });
  }
});

/*
 * Lo único que dice es «contesto y la base abre»: sin versión ni hora de
 * arranque, porque la ruta es pública y también se alcanza desde fuera. Si el
 * hilo está bloqueado, no contesta; si la base está rota, lanza y da 500. Las
 * dos cosas las ve el vigilante como fallo.
 */
app.get('/api/salud', async () => {
  db.prepare('SELECT 1').get();
  return { ok: true };
});

/*
 * Cabecera barata contra el «olfateo» de tipos MIME. A propósito NO se añaden X-Frame-Options,
 * frame-ancestors ni Referrer-Policy: la tele incrusta la página /trailer en un iframe desde otro
 * origen (marcoVideo en tv/src/main.ts) y esa página fija su propio referrer; se romperían.
 */
app.addHook('onSend', async (req, reply, payload) => {
  reply.header('X-Content-Type-Options', 'nosniff');
  // Un 410 («el fichero ya no está») se cachea por defecto en los navegadores, y una pista que luego vuelva a estar
  // seguiría dando 410 desde la caché del cliente (visto con un 410 de un servidor de pruebas en el mismo puerto).
  if (reply.statusCode >= 400 && req.url.startsWith('/api/') && !reply.getHeader('cache-control')) reply.header('Cache-Control', 'no-store');
  if (String(reply.getHeader('content-type') ?? '').startsWith('text/html') && !req.url.startsWith('/trailer') && !req.url.startsWith('/tv/')) {
    reply.header('Content-Security-Policy', CSP_WEB);
  }
  return payload;
});

/*
 * Política de seguridad de contenido de la web: un script inyectado (como el del buscador por diálogo,
 * 14/10/2026) no se ejecuta. Estuvo solo informando del 14/10 al 22/12/2026, sin una sola infracción; desde
 * entonces bloquea. Lo que la incumpla queda en data/csp.log. hls.js necesita blob: para su worker y para MSE; el único
 * iframe externo es el tráiler de youtube-nocookie.
 */
const CSP_WEB = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  'frame-src https://www.youtube-nocookie.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  'report-uri /api/csp',
].join('; ');

// Los navegadores mandan el informe con estos tipos; sin analizador Fastify respondería 415.
app.addContentTypeParser(['application/csp-report', 'application/reports+json'], { parseAs: 'string' }, (_req, cuerpo, hecho) => {
  try { hecho(null, JSON.parse(String(cuerpo))); } catch (err) { hecho(err as Error, undefined); }
});

app.post('/api/plex/webhook', {
  config: { rawBody: true },
  onRequest: async (req, reply) => {
    // Registrar el parser multipart solo para esta ruta: Plex manda form-data.
    // No se puede hacer addContentTypeParser dentro de onRequest porque Fastify
    // ya lo ha resuelto, así que se usa preParsing para capturar el cuerpo crudo.
  },
  preParsing: async (req, _reply, payload) => {
    const ct = req.headers['content-type'] || '';
    if (!ct.startsWith('multipart/form-data')) return payload;
    const partes: Buffer[] = [];
    for await (const trozo of payload) partes.push(typeof trozo === 'string' ? Buffer.from(trozo) : trozo);
    const crudo = Buffer.concat(partes).toString('utf8');
    const m = /name="payload"[^\{]*(\{[\s\S]*?\})\r?\n--/i.exec(crudo);
    if (m) {
      req.headers['content-type'] = 'application/json';
      // El cuerpo nuevo es solo el JSON: con el Content-Length del multipart original Fastify respondía 400
      // («Request body size did not match Content-Length») a TODAS las entregas de Plex.
      delete req.headers['content-length'];
      const { Readable } = await import('node:stream');
      return Readable.from([m[1]]);
    }
    return payload;
  },
}, async (req, reply) => {
  if (deFuera(req)) return reply.code(403).send({ error: 'Solo accesible desde la red local' });
  let payload: any = null;
  if (req.body && typeof req.body === 'object') {
    payload = req.body;
  } else {
    try { payload = JSON.parse(String(req.body ?? '')); } catch {}
  }
  if (!payload) return reply.code(400).send({ error: 'Falta campo payload JSON' });
  const resultado = procesarWebhookPlex(payload);
  /*
   * Una línea por aviso (01/11/2026): el motivo solo volvía a Plex y Plex no lo anota, así que un aviso descartado no
   * dejaba rastro (pausas en Plex que no llegaban a MW con 200 en todas). Sin token: solo lo que decide el resultado.
   */
  try {
    const m = payload.Metadata ?? {};
    appendFileSync(join(DATA_DIR, 'plex-webhook.log'), `${new Date().toISOString()} ${payload.event ?? '?'} cuenta=${payload.Account?.id ?? '?'}` +
      ` ratingKey=${m.ratingKey ?? '?'} viewOffset=${m.viewOffset ?? 'no'} duration=${m.duration ?? 'no'} -> ${resultado.motivo ?? (resultado.ok ? 'ok' : 'fallo')}\n`);
  } catch { /* solo para mirar */ }
  return reply.code(200).send(resultado);
});
const cspVistos = new Set<string>();
app.post('/api/csp', async (req, reply) => {
  const r = ((req.body as any)?.['csp-report'] ?? {}) as Record<string, unknown>;
  const linea = `${r['violated-directive'] ?? r['effective-directive'] ?? '?'} ${sinToken(String(r['blocked-uri'] ?? '?')).slice(0, 120)} en ${sinToken(String(r['document-uri'] ?? '?')).slice(0, 80)}`;
  if (cspVistos.size < 200 && !cspVistos.has(linea)) {
    cspVistos.add(linea);
    try { appendFileSync(join(DATA_DIR, 'csp.log'), `${new Date().toISOString()} ${linea}\n`); } catch { /* solo para mirar */ }
  }
  return reply.code(204).send();
});

/*
 * Un error dentro de un gancho deja la petición sin respuesta y el cliente
 * esperando. Registrarlo aquí es lo que permitió ver que el preflight de la
 * tele se estaba quedando colgado.
 */
app.addHook('onError', async (req, _reply, err) => {
  console.error(`[error] ${req.method} ${sinToken(req.url).slice(0, 80)} -> ${err.message}`);
});

/*
 * Una petición sin cuerpo llega a las rutas con `req.body` indefinido, y las que hacen `const { x } = req.body`
 * reventaban con un 500 en vez de contestar 400 (el inicio de sesión, abierto a todos, incluido). Con un objeto vacío
 * cada ruta aplica su propia validación.
 */
app.addHook('preHandler', async (req) => {
  if (req.body === undefined && (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH')) req.body = {};
});
exigirPinFuera(app);

/*
 * Un fallo interno no cuenta su mensaje a quien lo provoca: salía «ENOENT: no such file or directory, open 'E:\...'»
 * y rutas del servidor a cualquier perfil. El detalle sigue en server.err (gancho onError, arriba). Los errores de la
 * petición (4xx) se contestan como siempre.
 */
app.setErrorHandler((err, _req, reply) => {
  const codigo = (err as { statusCode?: number }).statusCode;
  const estado = codigo && codigo >= 400 ? codigo : 500;
  if (estado >= 500) return reply.code(estado).send({ statusCode: estado, error: 'Internal Server Error', message: 'Error interno del servidor' });
  return reply.send(err);
});

/*
 * Vigilancia del propio servidor, para cazar los cuelgues.
 *
 * Pasa esto: el proceso sigue vivo y el puerto escuchando, pero deja de
 * contestar a todo —hasta a la raíz—, se acumulan conexiones en `CloseWait` y
 * al rato vuelve solo. Se han descartado ya, con medición: no es el log sin
 * recortar, no es un bucle de CPU (11 s en 4 minutos), y no son los
 * `statSync`/`existsSync` sobre `E:` del camino de petición (0,2 ms en el peor
 * caso con el disco leyendo seis películas a la vez).
 *
 * Como no se sabe qué es, se mide en vez de seguir adivinando. Tres cosas, a
 * `data/latido.log` para no ensuciar el registro de errores:
 *
 * 1. Cuánto se retrasa el bucle de eventos. Un `setInterval` de un segundo que
 *    llega tarde solo puede ser porque algo bloqueó el hilo: con la hora y los
 *    milisegundos del retraso se sabrá cuándo y cuánto.
 * 2. Qué peticiones estaban en vuelo en ese momento y desde cuándo, que es lo
 *    que dirá cuál es la que ata el hilo.
 * 3. Cuántas peticiones se han atendido, para distinguir «bloqueado» de
 *    «nadie le está pidiendo nada».
 */
const enVuelo = new Map<string, { url: string; desde: number }>();
let atendidas = 0;
let siguientePeticion = 0;

/*
 * El token de sesión va en la URL de los vídeos y de cada imagen porque ni
 * AVPlay ni una etiqueta `<img>` pueden mandar cabeceras. Eso está asumido,
 * pero no puede acabar escrito en un fichero: `latido.log` crece solo y lleva
 * meses guardado. Misma regla que las claves de API, que ya no se registran.
 */
export function sinToken(url: string): string {
  return url.replace(/([?&](?:token|pase)=)[^&]*/gi, '$1oculto');
}

app.addHook('onRequest', async (req) => {
  const id = String(++siguientePeticion);
  (req as unknown as { idLatido?: string }).idLatido = id;
  enVuelo.set(id, { url: `${req.method} ${sinToken(req.url).slice(0, 90)}`, desde: Date.now() });
  // Un flujo que el cliente corta a medias no llega a `onResponse` (Fastify
  // solo lo lanza en 'finish'/'error'): sin esto quedaba «en vuelo» para
  // siempre, y latido.log enseñaba películas «abiertas» horas después.
  req.raw.on('close', () => enVuelo.delete(id));
});
app.addHook('onResponse', async (req) => {
  const id = (req as unknown as { idLatido?: string }).idLatido;
  if (id) enVuelo.delete(id);
  atendidas++;
});

{
  const registro = join(DATA_DIR, 'latido.log');
  // Sin esperar al disco: apuntar un parón con C: saturado causaba otro. Si falla, no se tumba el servidor por ello.
  const apuntar = (texto: string) => { appendFile(registro, `${new Date().toISOString()}  ${texto}\n`, () => {}); };

  const PERIODO = 1000;
  // A partir de medio segundo de retraso ya no es ruido del planificador.
  const AVISAR_DESDE = 500;
  // Reloj monótono: cuando Windows corrige la hora (3-7 s casi a diario), Date.now() salta y parecía un parón.
  let ultimo = performance.now();
  let atendidasAntes = 0;

  apuntar(`[arranque] vigilancia en marcha, avisa desde ${AVISAR_DESDE} ms de retraso`);
  setInterval(() => {
    const ahora = Date.now();
    const pulso = performance.now();
    const retraso = Math.round(pulso - ultimo - PERIODO);
    ultimo = pulso;
    if (retraso >= AVISAR_DESDE) {
      const enCurso = [...enVuelo.values()]
        .sort((a, b) => a.desde - b.desde)
        .slice(0, 5)
        .map((p) => `${p.url} (${ahora - p.desde} ms)`);
      apuntar(
        `[bloqueo] el bucle llegó ${retraso} ms tarde | en vuelo: ${enVuelo.size}` +
          ` | atendidas desde el último aviso: ${atendidas - atendidasAntes}` +
          (enCurso.length ? ` | las más viejas: ${enCurso.join(' ; ')}` : ''),
      );
      atendidasAntes = atendidas;
    }
  }, PERIODO).unref();
}

/*
 * La base, como mucho 3 s de espera en el hilo principal (db.ts pone 10 s para los scripts y los hilos de fondo).
 * `node:sqlite` espera bloqueando: el 11/12/2026 un script aparte con la base cogida dejó el servidor parado 10 s por
 * consulta, `/api/salud` no contestaba en 5 s y el vigilante lo mató 17 veces en tres horas. Con 3 s, una escritura que
 * no consigue la base falla (y queda en server.err) en vez de congelar a todos los que están viendo algo.
 */
db.exec('PRAGMA busy_timeout = 3000;');

// Hilo vigia: si el principal se queda mas de 1,5 s sin latir, apunta su pila en latido.log (ver vigia-bucle.ts).
{
  const compartido = new SharedArrayBuffer(8);
  const marca = new Float64Array(compartido);
  // hrtime y no performance.now(): este último cuenta desde el arranque de cada hilo y no se puede comparar.
  const latir = () => { marca[0] = Number(process.hrtime.bigint() / 1_000_000n); };
  latir();
  setInterval(latir, 250).unref();
  try {
    new Worker(new URL('./vigia-bucle.ts', import.meta.url), { workerData: { compartido, dir: DATA_DIR } }).unref();
  } catch (e) {
    console.error('[vigia-bucle]', (e as Error).message);
  }
}

// Las sesiones abandonadas se retiran al arrancar y una vez al dia.
limpiarSesiones();
setInterval(limpiarSesiones, 24 * 60 * 60_000).unref();

/*
 * Escaneo automatico. El pipeline anade y recodifica ficheros a diario, y hasta
 * ahora TvWatch solo se enteraba si alguien pulsaba «escanear»: a los cinco dias
 * habia 62 ficheros en la base de datos que ya no existian, y sus fichas decian
 * «No se pudieron leer las pistas». Un escaneo completo tarda ~30 s.
 */
/*
 * Tras cada escaneo, de fondo: medir lo nuevo o sustituido (01/11/2026). Un fichero sustituido se quedaba con lo del
 * .nfo viejo hasta reproducirlo, y sin duracion no hay barra ni «Seguir viendo». Ver media/medir-pendientes.ts.
 */
function medirTrasEscanear(carpetas?: string[]) {
  void medirPendientes({ soloBiblioteca: true }).catch((e) => console.error('[medir]', (e as Error).message))
    // Ya medido, se ve que nombres y .nfo se han quedado viejos (Scraper -> Al dia). Solo lee la biblioteca, en su hilo; tras un parcial, solo esas carpetas.
    .then(() => (config.gestionarNfo ? revisarEnWorker(carpetas) : undefined)).catch((e) => console.error('[gestor]', (e as Error).message));
}

/**
 * Lo que un vídeo nuevo necesita para verse bien: dónde están la cabecera y los créditos, y las miniaturas de la barra. Antes solo
 * se hacía a mano desde Ajustes. Primero lo corto y luego lo largo, de uno en uno; los dos esperan si alguien ve algo.
 */
let preparando = false;
// Los lotes largos también esperan si alguien ve algo en Plex, que lee el mismo disco. Cada 15 s y solo con uno en marcha.
setInterval(() => {
  if (jobCabeceras.running || loteMiniaturas.running || jobPeliculas.running || jobAfinado.running) void mirarSiVenPlex();
}, 15_000).unref();
async function prepararLoNuevo(): Promise<void> {
  if (preparando || jobCabeceras.running || loteMiniaturas.running) return;
  preparando = true;
  try {
    await mirarSiVenPlex();
    // Lo que Plex ya sabe, antes que nada: son segundos y ahorra analizar esos episodios. Si falla, se sigue sin ello.
    if (config.plexDb) {
      await promisify(execFile)(process.execPath, [join(ROOT, 'server', 'src', 'cli', 'marcas-plex.ts')], { windowsHide: true, timeout: 5 * 60_000 })
        .then(({ stdout }) => console.log(`[marcas-plex] ${stdout.trim()}`), (e) => console.error('[marcas-plex]', (e as Error).message));
    }
    if (temporadasPendientes().length) {
      detectarTodas();
      while (jobCabeceras.running) await new Promise((r) => setTimeout(r, 5000));
    }
    if (loteMiniaturas.running) return;
    const n = await generarLote(true, true);
    if (n) console.log(`[miniaturas] tanda automática: ${n} por hacer`);
  } finally {
    preparando = false;
  }
}

let escaneando = false;
/**
 * `carpetas`: escaneo PARCIAL, solo esas carpetas de esa biblioteca (lo que pide el vigilante).
 *
 * Un parcial **no toca el sello de la pasada completa**: `tocaEscanear()` mira esa fecha, y escribirla aquí dejaría
 * la biblioteca sin su repaso de madrugada —el único que retira lo que ya no está— cada vez que entrara una película.
 */
async function escanearSiToca(motivo: string, solo?: string[], carpetas?: string[]) {
  if (escaneando) return;
  escaneando = true;
  const parcial = Boolean(carpetas?.length);
  try {
    const t0 = Date.now();
    const antes = fotoBiblioteca();
    const r = await scanAllEnWorker(undefined, solo, carpetas);
    const cambios = marcarSiCambio(compararFotos(antes, fotoBiblioteca()));
    if (!parcial) {
      try {
        writeFileSync(SELLO_ESCANEO, new Date().toISOString());
      } catch {
        /* sin sello se reintentará dentro de una hora; no vale tumbar nada por esto */
      }
    }
    console.log(`[escaneo ${motivo}] ${r.map((x) => `${x.name}: ${x.count}`).join(', ')} en ${((Date.now() - t0) / 1000).toFixed(0)} s` +
      ` · títulos +${cambios.titulosAnadidos}/−${cambios.titulosRetirados}, ficheros +${cambios.ficherosAnadidos}/−${cambios.ficherosRetirados}`);
    // Imagenes JPG/PNG nuevas -> WebP (solo si imagenesAWebp esta en config.json; se para si alguien ve algo).
    void comprimirImagenesDeLaBiblioteca()
      .then((res) => { if (res && (res.convertidas || res.errores)) console.log(`[imagenes-webp] ${res.convertidas} convertidas (${(res.ahorroBytes / 1e6).toFixed(1)} MB menos), ${res.errores} con error${res.interrumpido ? ' (parado: ' + res.interrumpido + ')' : ''}`); })
      .catch((e) => console.error('[imagenes-webp]', (e as Error).message));
    // Identificación automática de títulos nuevos sin .nfo (por TMDb o por ID en carpeta)
    void identificarPendientes().catch((e) => console.error('[identificar]', (e as Error).message));
    medirTrasEscanear(parcial ? carpetas : undefined);
    void prepararLoNuevo().catch((e) => console.error('[preparar]', (e as Error).message));
  } catch (err) {
    console.error('[escaneo] fallo:', (err as Error).message);
  } finally {
    escaneando = false;
  }
}

/*
 * Cuándo escanear, después de descubrir por qué el servidor «no conectaba».
 *
 * `scanAll()` recorría los 5.566 ficheros de `E:` en una única transacción
 * síncrona de SQLite: mientras duraba, el único hilo de Node estaba ocupado y
 * el servidor no contestaba a nadie, ni a la raíz. Medido con el latido del
 * bucle de eventos: **235 segundos clavados**, y el propio log del escaneo
 * decía «en 235 s» esa misma vez. Ha llegado a tardar 12, 17, 63 y 235
 * segundos según lo ocupado que estuviera el disco mecánico.
 *
 * Lo peor era que saltaba 20 segundos después de **cada arranque**: reiniciar
 * el servidor significaba dejarlo muerto unos minutos justo después, y eso es
 * lo que se veía desde el móvil como «no se llega al servidor».
 *
 * Ahora hay dos arreglos, uno encima del otro:
 * - `scanLibrary` (scanner/scan.ts) trocea en lotes de 25 carpetas, cada lote
 *   en su propia transacción, cediendo el hilo entre lotes — nunca a mitad de
 *   una transacción abierta, que es donde `node:sqlite` sí podría entrelazarse
 *   mal con otra petición. El escaneo ya no bloquea ni cuando le toca correr.
 * - Y ni falta que hace la mayoría de las veces: nada al arrancar, una pasada
 *   de madrugada y el botón «Actualizar biblioteca ahora» para cuando acabas
 *   de dejar algo y lo quieres ver ya. La fecha va en un fichero y no en un
 *   contador en memoria, que con un servidor que se reinicia a diario no
 *   llegaría a escanear nunca.
 *
 * Había además un vigilante de `fs.watch` sobre `E:` que reescaneaba la
 * carpeta de cada aviso del sistema de ficheros. Se quitó el 24/09: el log
 * tenía **20.072 líneas de «indexado» para 1.838 títulos distintos** —la
 * biblioteca entera reindexada unas once veces—, porque `scanFolder()` releía
 * la carpeta y abría una transacción sin comprobar siquiera si algo había
 * cambiado. Y lo hacía **síncrono, en el hilo principal y sin mirar si había
 * alguien viendo**, así que competía por el plato mecánico a mitad de
 * película y una ráfaga de avisos bloqueaba el bucle de eventos (lo más
 * probable detrás del parón de 90 s del 24/09 a las 07:11). El escaneo
 * completo es además estrictamente más completo: también retira de la base
 * los ficheros que han desaparecido, cosa que `scanFolder()` no hacía.
 */
const SELLO_ESCANEO = join(DATA_DIR, 'ultimo-escaneo.txt');
const HORA_ESCANEO = 2; // de madrugada, con la casa dormida y el disco libre

/*
 * Dos condiciones, no una. La de las 02:00 es la normal; la de las 48 h es la
 * red de seguridad para cuando el HTPC estuvo apagado o el servidor caído a
 * esa hora, que si no se saltaría el escaneo ese día sin que nadie se entere.
 */
function tocaEscanear(): boolean {
  let cuando: number;
  try {
    cuando = Date.parse(readFileSync(SELLO_ESCANEO, 'utf8').trim());
    if (!Number.isFinite(cuando)) return true;
  } catch {
    return true; // sin sello: nunca se ha escaneado desde que existe esto
  }
  const horas = (Date.now() - cuando) / 3_600_000;
  return (new Date().getHours() === HORA_ESCANEO && horas >= 20) || horas >= 48;
}
setInterval(() => {
  if (!tocaEscanear()) return;
  if (hayAlguienViendo()) return; // ya volverá dentro de una hora
  void escanearSiToca('periodico');
}, 60 * 60_000).unref();

/*
 * Mantenimiento al estilo Plex, en silencio y sin esperar a que alguien pulse
 * un boton. Huerfanos de trickplay: carpetas que dejo atras un fichero
 * retirado del escaneo. Cache de imagenes: miniaturas cuya carpeta de origen
 * ya cambio de caratula y que nadie ha vuelto a pedir en 45 dias.
 */
async function limpiarSiToca() {
  try {
    const trickplay = await limpiarTrickplayHuerfano();
    const cache = await limpiarCacheImagenes();
    if (trickplay || cache) console.log(`[limpieza] trickplay huerfano: ${trickplay}, cache de imagenes: ${cache}`);
  } catch (err) {
    console.error('[limpieza] fallo:', (err as Error).message);
  }
}
// La limpieza de caché (recorrer >70.000 ficheros) se ejecuta periódicamente una vez por semana, nunca en el
// arranque para no congelar el bucle de eventos ni provocar reinicios del vigilante.
// Un lote de miniaturas que murió con el proceso se reanuda, sin prisa: primero que arranque todo.
// (MEDIAWATCH_TRICKPLAY_REANUDAR_MS solo existe para que las pruebas no esperen tres minutos.)
// Antes de reanudar nada: devolver a su rango original lo afinado que no sea plausible.
setTimeout(() => { try { const n = revisarAfinadas(); if (n) console.log(`[creditos-afinado] revisadas: ${n} devueltas a su rango original por no ser plausibles`); } catch (e) { console.error('[creditos-afinado] revision:', (e as Error).message); } }, 20_000).unref();
setTimeout(reanudarAfinadoSiPendiente, Number(process.env.MEDIAWATCH_TRICKPLAY_REANUDAR_MS) || 4 * 60_000).unref();
setTimeout(reanudarLoteSiPendiente, Number(process.env.MEDIAWATCH_TRICKPLAY_REANUDAR_MS) || 3 * 60_000).unref();
setInterval(() => void limpiarSiToca(), 7 * 24 * 60 * 60_000).unref();

// Copia de seguridad diaria; se rota sola en `data/copias` (las 3 ultimas y la mas reciente de cada uno de los
// ultimos 7 dias: ver rotacion-copias.ts).
// En su propio hilo: medido, VACUUM INTO bloqueaba ~466 ms sobre 168 MB, y
// esta corre sola, sin que nadie la pida — el servidor no debe congelarse
// por una copia de fondo. Ver `optimizarBaseDeDatosEnWorker` en db.ts.
async function copiaSiToca() {
  try {
    const ruta = await backupBaseDeDatosEnWorker();
    console.log(`[copia] guardada en ${ruta}`);
  } catch (err) {
    console.error('[copia] fallo:', (err as Error).message);
  }
}
setTimeout(() => void copiaSiToca(), 60_000).unref();
setInterval(() => void copiaSiToca(), 24 * 60 * 60_000).unref();

await app.register(authRoutes);
await app.register(libraryRoutes);
await app.register(playRoutes);
await app.register(preferenceRoutes);
await app.register(enrichRoutes);
await app.register(identificarRoutes);
await app.register(scraperRoutes);
await app.register(gestorRoutes);
await app.register(movilRoutes);
await app.register(servicioRoutes);
await app.register(subtitleRoutes);
await app.register(novedadesRoutes);
await app.register(animeRoutes);
await app.register(actividadRoutes);
await app.register(historialRoutes);
await app.register(descargaRoutes);
await app.register(mandoRoutes);
await app.register(mantenimientoRoutes);
await app.register(plataformaRoutes);
await app.register(registroClienteRoutes);
await app.register(systemRoutes);
await app.register(licenciaRoutes);

let scanning = false;

/**
 * Marca el sello de la biblioteca si el escaneo movió algo, y devuelve los cambios tal cual.
 *
 * Solo cuando hay cambios de verdad: si se marcara en todo escaneo, la pasada de las 02:00 tiraría cada noche la
 * portada guardada de todos los aparatos sin que hubiera nada nuevo que ver. Ver `media/version-biblioteca.ts`.
 */
function marcarSiCambio(cambios: CambiosEscaneo): CambiosEscaneo {
  if (cambios.titulosAnadidos || cambios.titulosRetirados || cambios.ficherosAnadidos || cambios.ficherosRetirados) {
    marcarCambioBiblioteca();
  }
  return cambios;
}

/** Títulos (por carpeta) y ficheros (por ruta) de la biblioteca, sin las carpetas de entrada: antes y después de escanear. */
function fotoBiblioteca(): FotoBiblioteca {
  const titulos = new Map<string, string>();
  for (const r of db.prepare('SELECT folder, title FROM items_biblioteca').all() as { folder: string; title: string }[]) titulos.set(r.folder, r.title);
  const ficheros = new Set<string>();
  const filas = db.prepare(`SELECT f.path FROM media_files f
    WHERE f.item_id IN (SELECT id FROM items_biblioteca)
       OR f.episode_id IN (SELECT id FROM episodes_biblioteca)`).all() as { path: string }[];
  for (const r of filas) ficheros.add(r.path);
  return { titulos, ficheros };
}

app.post('/api/scan', async (req, reply) => {
  if (!currentUser(req)?.is_admin) return reply.code(403).send({ error: 'Solo un administrador puede escanear' });
  if (scanning) return { started: false, reason: 'Ya hay un escaneo en curso' };
  scanning = true;
  const ruta = (req.body as { ruta?: string } | null)?.ruta;
  const solo = ruta && [...config.libraries, ...config.fuentesScraper].some((l) => l.path === ruta) ? [ruta] : undefined;
  escaneoIniciado(solo ? solo[0] : null);
  // Sin esperar: la petición contesta ya, y el escaneo (ahora por lotes, cede
  // el hilo entre lotes) sigue de fondo sin bloquear al resto del servidor.
  void (async () => {
    try {
      const antes = fotoBiblioteca();
      const results = await scanAllEnWorker(escaneoAvanza, solo);
      escaneoTerminado(results, marcarSiCambio(compararFotos(antes, fotoBiblioteca())));
      console.log('Escaneo completado:', results.map((r) => `${r.name}=${r.count}`).join(' '));
      medirTrasEscanear();
    } catch (err) {
      escaneoFallido(String(err));
      console.error('Escaneo fallido:', err);
    } finally {
      scanning = false;
    }
  })();
  return { started: true };
});

/** Por dónde va el escaneo y cómo acabó el último: lo pide la app de Android tras lanzarlo. */
app.get('/api/scan/estado', async (req, reply) => {
  if (!currentUser(req)?.is_admin) return reply.code(403).send({ error: 'Solo un administrador' });
  return estadoEscaneo();
});

app.get('/api/scan/stream', async (req, reply) => {
  if (!currentUser(req)?.is_admin) return reply.code(403).send({ error: 'Solo un administrador' });
  reply.raw.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  const send = (event: string, data: unknown) => reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  if (scanning) {
    send('error', { message: 'Ya hay un escaneo en curso' });
    return reply.raw.end();
  }

  scanning = true;
  escaneoIniciado(null);
  try {
    const antes = fotoBiblioteca();
    const results = await scanAllEnWorker((p: ScanProgress) => { escaneoAvanza(p); send('progress', p); });
    const cambios = marcarSiCambio(compararFotos(antes, fotoBiblioteca()));
    escaneoTerminado(results, cambios);
    send('done', { results, cambios });
    medirTrasEscanear();
  } catch (err) {
    escaneoFallido(String(err));
    send('error', { message: String(err) });
  } finally {
    scanning = false;
    reply.raw.end();
  }
});

/*
 * Y que no haya que pulsar nada: lo que aparece en los discos entra solo.
 *
 * Aquí abajo y no arriba a propósito: necesita `scanning` y `escaneando`, que son las dos banderas que evitan dos
 * escaneos a la vez, y están declaradas más arriba pero con `let` (zona muerta si se leyeran antes de tiempo).
 *
 * `ocupado()` junta las tres razones para no empezar ahora: hay un escaneo manual en marcha, hay uno automático en
 * marcha, o hay alguien viendo algo —la biblioteca vive en un plato mecánico y escanear a mitad de película es lo que
 * tumbó el anterior vigilante en 2026-09. Lo apuntado no se pierde: espera al siguiente tic.
 */
arrancarVigilante({
  escanear: (raiz, carpetas) => escanearSiToca('vigilante', raiz ? [raiz] : undefined, carpetas.length ? carpetas : undefined),
  ocupado: () => scanning || escaneando || hayAlguienViendo(),
  // Como `MEDIAWATCH_TRICKPLAY_REANUDAR_MS`: solo para que las pruebas no esperen el minuto y medio de rigor.
  esperaMs: Number(process.env.MEDIAWATCH_VIGILANTE_ESPERA_MS) || undefined,
  ticMs: Number(process.env.MEDIAWATCH_VIGILANTE_TIC_MS) || undefined,
});

/*
 * La última versión de la app Android y sus novedades: la app lo pregunta al
 * abrirse y, si es más nueva que la suya, avisa y lleva a instalar.html.
 * Abierta: también se pregunta desde la pantalla de entrada.
 */
app.get('/api/app/version', async (req) =>
  ((req.query as { app?: string }).app === 'mwscraper' ? ultimaVersionApp('MWScraper', 'CHANGELOG-MWSCRAPER.md') : ultimaVersionApp()) ?? { version: null, novedades: [] });

app.get('/api/stats', async () => {
  return db
    .prepare(`SELECT
      (SELECT COUNT(*) FROM items_biblioteca WHERE kind='movie') AS movies,
      (SELECT COUNT(*) FROM items_biblioteca WHERE kind='show')  AS shows,
      (SELECT COUNT(*) FROM episodes_biblioteca)                 AS episodes,
      (SELECT COUNT(*) FROM users)                               AS users,
      (SELECT SUM(size) FROM media_files_biblioteca)             AS bytes`)
    .get();
});

/*
 * La app de televisión también se sirve por HTTP: así se puede probar desde el
 * navegador de la tele antes de empaquetarla e instalarla como app de Tizen.
 */
const tvDist = join(ROOT, 'tv', 'dist');
if (existsSync(tvDist)) {
  await app.register(fastifyStatic, { root: tvDist, prefix: '/tv/', decorateReply: false });
}

const webDist = join(ROOT, 'web', 'dist');
if (existsSync(webDist)) {
  // Lo de `assets/` lleva el hash en el nombre: si cambia, cambia la URL. Sin
  // esto salia con `max-age=0` y el navegador lo revalidaba en cada carga.
  // Registro aparte porque `setHeaders` lo pisan las cabeceras de `send`; y
  // `index.html` queda como estaba, que es el que apunta a los nuevos.
  await app.register(fastifyStatic, {
    root: join(webDist, 'assets'),
    prefix: '/assets/',
    decorateReply: false,
    maxAge: '365d',
    immutable: true,
    // El build deja .br y .gz al lado (web/scripts/precomprimir.mjs). En casa no hay Caddy que
    // comprima: el JS principal baja de 463 KB a 128 KB (medido el 14/10/2026).
    preCompressed: true,
  });
  await app.register(fastifyStatic, {
    root: webDist,
    setHeaders: (reply, path) => {
      if (path.endsWith('index.html') || path.endsWith('sw.js')) {
        reply.header('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    },
  });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api')) return reply.code(404).send({ error: 'No encontrado' });
    reply.header('Cache-Control', 'no-cache, no-store, must-revalidate');
    return reply.sendFile('index.html');
  });
}

await app.listen({ port: config.port, host: config.host });

// Si este equipo puede pasar HDR a SDR con libplacebo (ver media/tono.ts). Sin esperar: mientras, se usa el de la grafica.
if (config.tonemap && config.hwaccel === 'qsv') void probarPlacebo().then((ok) => console.log(`[tono] HDR a SDR con ${ok ? 'libplacebo' : 'la grafica (sin libplacebo)'}`));

// Si el servidor se queda "vivo pero sin responder" (20/10/2026, dos veces en 14 h, sin rastro), esto distingue un
// listener cerrado de un bucle atascado: el primero deja estas lineas en latido.log, el segundo no deja nada.
{
  const apuntarServidor = (texto: string) => {
    try {
      appendFileSync(join(DATA_DIR, 'latido.log'), `${new Date().toISOString()}  [servidor] ${texto}\n`);
    } catch {
      /* apuntar no puede tumbar nada */
    }
  };
  app.server.on('close', () => apuntarServidor('el listener se cerro'));
  app.server.on('error', (e) => apuntarServidor(`error del listener: ${(e as Error).message}`));
  process.on('exit', (codigo) => apuntarServidor(`el proceso sale con codigo ${codigo}`));
}
console.log(`TvWatch en http://localhost:${config.port}  (red local: http://<ip-del-equipo>:${config.port})`);
