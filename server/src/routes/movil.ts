import type { FastifyInstance } from 'fastify';
import { envio } from '../scanner/enviar.ts';
import { puesta } from '../scanner/gestor.ts';
import { aplicacion, busqueda, esperandoEnEntrada, renombrado } from '../scanner/lote.ts';
import { sustitucion } from '../scanner/sustituir.ts';
import { deFuera, pinDeConfirmacion, requireUser } from './auth.ts';

/*
 * Lo que el Scraper necesita para usarse desde el movil (app MWScraper) y desde fuera de casa.
 *
 * 1. Fuera de casa, cada operacion que escribe, mueve o copia en los discos exige otra vez el PIN. Tener la sesion abierta en un movil perdido no
 *    basta para tocar la biblioteca. En casa no cambia nada. El PIN viaja en el CUERPO: las cabeceras y las direcciones acaban en el registro del proxy.
 * 2. Un solo sitio que dice por donde va cada trabajo, para que el movil avise cuando acabe.
 * 3. Lo que espera en las carpetas de entrada, que la app mira cada rato para avisar de lo nuevo.
 */
const ESCRIBEN = new Set([
  'POST /api/scraper/lote/aplicar', 'POST /api/scraper/organizar/:id', 'POST /api/scraper/nfo/:id', 'POST /api/scraper/arte-carpeta/:id',
  'POST /api/scraper/enviar', 'PUT /api/scraper/fuentes', 'POST /api/gestor/aplicar', 'POST /api/gestor/sustituir/:id',
]);

/** Va sobre la aplicacion entera y antes de registrar las rutas: un gancho dentro de un `register` no veria las de los demas. */
export function exigirPinFuera(app: FastifyInstance): void {
  app.addHook('preHandler', async (req, reply) => {
    if (!ESCRIBEN.has(`${req.method} ${req.routeOptions.url}`) || !deFuera(req)) return;
    const no = pinDeConfirmacion(req);
    if (no) return reply.code(no.codigo).send({ error: no.error, pin: true });
  });
}

type Trabajo = { clave: string; nombre: string; corriendo: boolean; hechos: number; total: number; actual: string; terminado: string | null; bien: number; fallos: string[] };

function trabajo(clave: string, nombre: string, e: { corriendo: boolean; hechos: number; total: number; actual?: string; terminado: string | null; error?: string | null; resultados: { titulo: string; ok: boolean; error?: string | null }[] }): Trabajo {
  const fallos = e.resultados.filter((r) => !r.ok).map((r) => `${r.titulo}: ${r.error ?? 'no se pudo'}`);
  if (e.error) fallos.unshift(e.error);
  return { clave, nombre, corriendo: e.corriendo, hechos: e.hechos, total: e.total, actual: e.actual ?? '', terminado: e.terminado, bien: e.resultados.filter((r) => r.ok).length, fallos: fallos.slice(0, 10) };
}

export default async function movilRoutes(app: FastifyInstance) {
  app.get('/api/scraper/entrada', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    return { esperando: esperandoEnEntrada() };
  });

  app.get('/api/scraper/trabajos', async (req, reply) => {
    if (!requireUser(req).is_admin) return reply.code(403).send({ error: 'No autorizado' });
    const s = sustitucion;
    return {
      trabajos: [
        trabajo('busqueda', 'Buscar coincidencias', { ...busqueda, resultados: busqueda.resultados.slice(busqueda.resultados.length - busqueda.hechos).map((r) => ({ titulo: r.titulo, ok: true })) }),
        trabajo('aplicacion', 'Guardar datos y arte', aplicacion),
        trabajo('renombrado', 'Renombrar y escribir .nfo', renombrado),
        trabajo('envio', 'Enviar a la biblioteca', envio),
        trabajo('puesta', 'Poner al día', puesta),
        trabajo('sustitucion', 'Sustituir versión', {
          corriendo: s.corriendo, hechos: s.bytesTotal ? Math.round((100 * s.bytesHechos) / s.bytesTotal) : 0, total: 100, actual: s.titulo, terminado: s.terminado,
          resultados: s.resultado ? [{ titulo: s.titulo, ok: s.resultado.ok, error: s.resultado.texto }] : [],
        }),
      ],
    };
  });
}
