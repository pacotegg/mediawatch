/**
 * Traduce al español las biografías que quedaron en inglés. Ver `scanner/traducir-biografias.ts`.
 *
 *   node src/cli/traducir-biografias.ts [--limite 20]
 */
import { traducirBiografias } from '../scanner/traducir-biografias.ts';

const i = process.argv.indexOf('--limite');
const r = await traducirBiografias({
  limite: i !== -1 ? Number(process.argv[i + 1]) : undefined,
  alAvanzar: (e) => {
    if (e.hechas % 200 === 0) console.log(`${new Date().toISOString().slice(11, 19)}  ${e.hechas}/${e.total} · traducidas ${e.traducidas} (Gemini ${e.gemini}, Google ${e.google}) · fallos ${e.fallos}`);
  },
});
console.log(`Traducidas: ${r.traducidas} (Gemini ${r.gemini}, Google ${r.google}) · fallos: ${r.fallos}`);
