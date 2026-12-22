import type { FastifyInstance } from 'fastify';
import { config, saveConfig } from '../config.ts';
import { normalize } from '../db.ts';
import { requireUser } from './auth.ts';
import { medirPendientes } from '../media/medir-pendientes.ts';
import { scanAllEnWorker } from '../scanner/scan.ts';
import { cuentaGestion, descartarSugerencia, listar, planDe, ponerAlDia, puesta, revisarEnWorker, revision, type Encargo } from '../scanner/gestor.ts';
import { planSustitucion, sustitucion, sustituirDeFondo, SustituirError, versionEnBiblioteca } from '../scanner/sustituir.ts';

/*
 * «Al día» (solo administrador): que títulos tienen el nombre, el .nfo o la edición viejos, ver qué se haría y hacerlo. Escriben en la biblioteca
 * `POST /api/gestor/aplicar` y `POST /api/gestor/sustituir/:id`, las dos solo con lo que se ha marcado y con la confirmación expresa.
 */
const encargos = (x: unknown): Encargo[] => (Array.isArray(x) ? x : [])
  .filter((e) => Number.isInteger(e?.id) && (e.edicion === undefined || (typeof e.edicion === 'string' && e.edicion.length <= 60 && !/[\u0000-\u001f]/.test(e.edicion))))
  .map((e) => ({ id: e.id, ...(e.edicion === undefined ? {} : { edicion: e.edicion }) }));

const tmdbDe = (x: unknown): string | null => (/^\d{1,9}$/.test(String(x ?? '')) ? String(x) : null);

export default async function gestorRoutes(app: FastifyInstance) {
  const admin = (req: Parameters<typeof requireUser>[0], reply: { code: (n: number) => { send: (b: unknown) => unknown } }) =>
    requireUser(req).is_admin ? true : (reply.code(403).send({ error: 'No autorizado' }), false);

  app.get('/api/gestor', async (req, reply) => {
    if (!admin(req, reply)) return;
    return { gestionarNfo: config.gestionarNfo === true, ...cuentaGestion(), revision, puesta: { ...puesta, resultados: puesta.resultados.slice(-200) }, sustitucion };
  });

  app.get('/api/gestor/lista', async (req, reply) => {
    if (!admin(req, reply)) return;
    const q = req.query as { motivo?: string; q?: string; offset?: string };
    return listar({ motivo: q.motivo || undefined, q: normalize(q.q ?? ''), offset: Math.max(0, Math.trunc(Number(q.offset)) || 0) });
  });

  app.post('/api/gestor/revisar', async (req, reply) => {
    if (!admin(req, reply)) return;
    if (revision.corriendo || puesta.corriendo) return reply.code(409).send({ error: 'Ya hay un trabajo en marcha' });
    void revisarEnWorker();
    return { started: true };
  });

  app.post('/api/gestor/gestionar', async (req, reply) => {
    if (!admin(req, reply)) return;
    const activo = (req.body as { activo?: unknown } | null)?.activo;
    if (typeof activo !== 'boolean') return reply.code(400).send({ error: 'Falta activo' });
    saveConfig({ ...config, gestionarNfo: activo });
    // Antes de mandar la base se lee la biblioteca una ultima vez: lo que digan hoy los .nfo es el punto de partida.
    if (activo) void scanAllEnWorker().catch((e) => console.error('[gestor] escaneo previo:', (e as Error).message)).then(() => medirPendientes({ soloBiblioteca: true })).then(() => revisarEnWorker());
    return { ok: true };
  });

  /** Qué se haría exactamente con los títulos marcados. No toca nada. */
  app.post('/api/gestor/plan', async (req, reply) => {
    if (!admin(req, reply)) return;
    const lista = encargos((req.body as { items?: unknown } | null)?.items).slice(0, 50);
    if (!lista.length) return reply.code(400).send({ error: 'Marca algún título' });
    const planes = [];
    for (const e of lista) {
      try { planes.push(await planDe(e)); } catch (err) { planes.push({ id: e.id, titulo: String(e.id), pasos: [], nfo: [], avisos: [(err as Error).message] }); }
    }
    return { planes };
  });

  app.post('/api/gestor/aplicar', async (req, reply) => {
    if (!admin(req, reply)) return;
    const b = (req.body ?? {}) as { items?: unknown; confirmar?: unknown };
    if (b.confirmar !== true) return reply.code(400).send({ error: 'Falta la confirmación expresa' });
    if (puesta.corriendo || revision.corriendo) return reply.code(409).send({ error: 'Ya hay un trabajo en marcha' });
    const lista = encargos(b.items).slice(0, 3000);
    if (!lista.length) return reply.code(400).send({ error: 'Marca algún título' });
    void ponerAlDia(lista).catch((e) => console.error('[gestor]', (e as Error).message));
    return { started: true, total: lista.length };
  });

  app.post('/api/gestor/descartar/:id', async (req, reply) => {
    if (!admin(req, reply)) return;
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id)) return reply.code(400).send({ error: 'Título no válido' });
    await descartarSugerencia(id);
    return { ok: true };
  });

  app.get('/api/gestor/sustituir/:id', async (req, reply) => {
    if (!admin(req, reply)) return;
    const id = Number((req.params as { id: string }).id);
    const q = req.query as { tmdb?: string; plan?: string };
    const ya = Number.isInteger(id) ? versionEnBiblioteca(id, tmdbDe(q.tmdb)) : null;
    // Saber si ya esta es gratis; comparar mide los dos videos, asi que solo se hace cuando se pide.
    if (!ya || q.plan !== '1') return { existe: ya?.title ?? null, plan: null };
    try {
      return { existe: ya.title, plan: await planSustitucion(id, tmdbDe(q.tmdb)) };
    } catch (e) {
      return reply.code(e instanceof SustituirError ? 400 : 500).send({ error: (e as Error).message });
    }
  });

  app.post('/api/gestor/sustituir/:id', async (req, reply) => {
    if (!admin(req, reply)) return;
    const b = (req.body ?? {}) as { confirmar?: unknown; completa?: unknown; tmdb?: unknown };
    const id = Number((req.params as { id: string }).id);
    if (b.confirmar !== true) return reply.code(400).send({ error: 'Falta la confirmación expresa' });
    if (!Number.isInteger(id)) return reply.code(400).send({ error: 'Título no válido' });
    if (sustitucion.corriendo) return reply.code(409).send({ error: 'Ya se está sustituyendo otra' });
    void sustituirDeFondo(id, { completa: b.completa === true, tmdb: tmdbDe(b.tmdb) });
    return { started: true };
  });
}
