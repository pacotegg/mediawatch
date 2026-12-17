/*
 * ¿Alguien esta viendo ESTE titulo? Renombrar o escribir el .nfo de otro es instantaneo y no le quita disco a nadie, asi que no hay por que
 * esperar a que la casa este quieta (para copiar ficheros grandes si: ver media/ocupado.ts). Todos los clientes informan de su avance.
 */
import { db } from '../db.ts';

const MARGEN_MS = 10 * 60_000;

export function seEstaViendo(itemId: number): boolean {
  const desde = new Date(Date.now() - MARGEN_MS).toISOString();
  return Boolean(db.prepare('SELECT 1 AS si FROM playbacks WHERE item_id = ? AND finished = 0 AND updated_at > ? LIMIT 1').get(itemId, desde));
}
