/**
 * Qué ficheros se han analizado ya, para que las tandas automáticas no repitan cada noche lo que no dio resultado (una serie
 * sin cabecera, un vídeo del que no salen miniaturas). Por ruta y tamaño: si el fichero se sustituye, se vuelve a mirar.
 */
import { db } from '../db.ts';

db.exec(`
CREATE TABLE IF NOT EXISTS analisis_hecho (
  path   TEXT NOT NULL,
  tipo   TEXT NOT NULL,
  size   INTEGER NOT NULL,
  cuando TEXT NOT NULL,
  PRIMARY KEY (path, tipo)
);
`);

export type TipoAnalisis = 'cabecera' | 'creditos' | 'miniaturas';

export function apuntarAnalisis(tipo: TipoAnalisis, ficheros: { path: string; size: number | null }[]): void {
  const alta = db.prepare(`INSERT INTO analisis_hecho (path, tipo, size, cuando) VALUES (?,?,?,?)
                           ON CONFLICT(path, tipo) DO UPDATE SET size = excluded.size, cuando = excluded.cuando`);
  const ahora = new Date().toISOString();
  for (const f of ficheros) alta.run(f.path, tipo, f.size ?? 0, ahora);
}

/** Trozo de SQL: «este fichero (`f`) no se ha analizado, o ha cambiado desde entonces». `tipo` nunca viene de fuera. */
export const sinAnalizar = (tipo: TipoAnalisis) =>
  `NOT EXISTS (SELECT 1 FROM analisis_hecho a WHERE a.path = f.path AND a.tipo = '${tipo}' AND a.size = COALESCE(f.size, 0))`;
