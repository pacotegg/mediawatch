/**
 * Las frases vienen partidas para la letra del archivo. Si entera cabe en una línea con el tamaño elegido, se junta.
 * No se juntan los diálogos (guion delante) ni las canciones: ahí cada línea es de otro o es un verso.
 */
export function juntarLineas(lineas: string[], cabe: (texto: string) => boolean): string[] {
  if (lineas.length < 2 || lineas.some((l) => /^\s*[-–—‐♪♫#]/.test(l))) return lineas;
  const junta = lineas.map((l) => l.trim()).join(' ');
  return cabe(junta) ? [junta] : lineas;
}

/**
 * El texto que entrega AVPlay, limpio y con un salto por línea. Separa con `\r<br>` y acaba en `\r\0` (QN93A, 23/12/2026):
 * quitando el `<br>` como una etiqueta más, los diálogos de dos personas salían seguidos en la misma línea.
 */
export function limpiarTextoAvplay(texto: string): string {
  return texto
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/\{[^}]*\}/g, '')
    .replace(/\\[Nn]/g, '\n')
    .replace(/\u0000/g, '')
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
}
