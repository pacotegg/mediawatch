import type { FastifyInstance } from 'fastify';
import { historialUsuario, resumenUsuario } from '../media/historial-visionado.ts';
import { requireUser } from './auth.ts';

export default async function historialRoutes(app: FastifyInstance) {
  app.get('/api/historial/:id', async (req, reply) => {
    const yo = requireUser(req);
    const id = Number((req.params as { id: string }).id);
    if (yo.id !== id && !yo.is_admin) return reply.code(403).send({ error: 'Ese historial no es tuyo' });

    const { limit, offset } = req.query as { limit?: string; offset?: string };
    const l = Math.min(Number(limit) || 50, 200);
    const o = Number(offset) || 0;
    return { items: historialUsuario(id, l, o), resumen: resumenUsuario(id) };
  });
}
