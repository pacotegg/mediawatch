/**
 * Tarea «Actores y actrices» de Ajustes (23/12/2026): fotos, biografías y traducción, por este orden.
 *
 *   1. `completarPersonas`: identifica al reparto de los títulos nuevos por el reparto que da TMDb de ese título.
 *   2. `completarDetalles`: biografía, fechas y foto por id (nunca por nombre: así salieron 28 fotos de otra persona).
 *   3. `traducirBiografias`: al español las que siguen en inglés.
 *
 * La lanza `routes/mantenimiento.ts` con `fork`, en proceso aparte. Se puede cortar cuando sea: cada persona se guarda
 * por separado y al volver a lanzarla sigue por las que faltan. Mientras alguien ve algo, espera. También vale a mano:
 *   node src/cli/personas-lote.ts
 */
import { completarDetalles, estadoDetalles } from '../scanner/detalles-personas.ts';
import { completarPersonas, estadoPersonas } from '../scanner/personas.ts';
import { traducirBiografias } from '../scanner/traducir-biografias.ts';
import { esperarSiHayAlguienViendo, hayAlguienViendo } from '../media/ocupado.ts';

export type FaseActores = 'identificar' | 'fichas' | 'fotos' | 'traducir';
export type AvanceActores = {
  fase: FaseActores; hechos: number; total: number; ultimo: string;
  fotos: number; biografias: number; traducidas: number; fallos: number;
  /** Por qué está parada ahora mismo, si lo está. */
  espera: '' | 'viendo' | 'traductor';
  error: string | null;
};

const a: AvanceActores = { fase: 'identificar', hechos: 0, total: 0, ultimo: '', fotos: 0, biografias: 0, traducidas: 0, fallos: 0, espera: '', error: null };

// Si el servidor se para, esta tarea no se queda sola corriendo.
process.on('disconnect', () => process.exit(0));
const contar = () => { if (process.connected) process.send?.(a); };

const antes = async () => {
  if (!hayAlguienViendo()) return;
  a.espera = 'viendo';
  contar();
  await esperarSiHayAlguienViendo(() => true);
  a.espera = '';
};

const leer = () => {
  const p = estadoPersonas();
  const d = estadoDetalles();
  if (a.fase === 'identificar') Object.assign(a, { hechos: p.hechos, total: p.total, ultimo: p.ultimo });
  else if (a.fase !== 'traducir') Object.assign(a, { fase: d.fase === 'tvdb' ? 'fotos' : 'fichas', hechos: d.hechos, total: d.total, ultimo: d.ultimo });
  a.fotos = p.fotos + d.fotos + d.fotosTvdb;
  a.biografias = d.biografias;
  a.error = p.error ?? d.error;
};
const reloj = setInterval(() => { leer(); contar(); }, 2000);
const apuntar = () => { leer(); console.log(`${new Date().toISOString()}  ${JSON.stringify(a)}`); };
const registro = setInterval(apuntar, 60_000);

await completarPersonas({ antes });
leer();
apuntar();
if (!a.error) {
  a.fase = 'fichas';
  await completarDetalles({ antes });
  apuntar();
}
// Sin clave de TMDb no hay fichas, pero traducir lo que ya está no la necesita.
a.fase = 'traducir';
await traducirBiografias({
  antes,
  alAvanzar: (t) => { Object.assign(a, { hechos: t.hechas, total: t.total, ultimo: t.ultimo, traducidas: t.traducidas, fallos: t.fallos }); a.espera = t.esperandoTraductor ? 'traductor' : ''; },
});
clearInterval(reloj);
clearInterval(registro);
apuntar();
contar();
if (process.connected) process.disconnect();
