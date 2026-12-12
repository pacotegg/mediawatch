import { setPriority, constants } from 'node:os';
import type { ChildProcess } from 'node:child_process';

/**
 * Sube a prioridad alta un ffmpeg que sirve una reproducción.
 *
 * En Windows un hijo de un proceso High nace en Normal (solo heredan Idle y BelowNormal), y el pipeline de encode pone
 * sus ffmpeg/dee en AboveNormal: sin esto, durante un encode la conversión de lo que se está viendo iba por detrás.
 * Lo que se ve va primero (12/12/2026). Si falla (el proceso ya murió), no pasa nada.
 */
export function prioridadDeReproduccion(proc: ChildProcess): void {
  if (!proc.pid) return;
  try { setPriority(proc.pid, constants.priority.PRIORITY_HIGH); } catch { /* ya terminó o no se deja: se queda en Normal */ }
}
