/** Las carátulas y las filas de la portada. */
import { type Titulo, anotarSello, imagen } from './api.ts';
import { esc, marco } from './comun.ts';
import { ponerFilaPortada, ponerFocoBuscar, ponerFocoPortada, ponerPuestoPortada } from './menu.ts';
import { idActual } from './volver.ts';
import { pantallaFicha } from './ficha.ts';

export function tarjeta(t: Titulo): string {
  const duracion = t.progressDuration || (t.runtime ? t.runtime * 60 : 0);
  const pct = t.position && duracion ? Math.min(100, (t.position / duracion) * 100) : 0;
  anotarSello(t);
  return (
    '<div class="tarjeta" data-nav data-id="' + t.id + '" data-title="' + esc(t.title) + '" data-year="' + (t.year || '') + '">' +
    '<div class="lamina">' +
    (t.has_poster
      ? '<img data-src="' + imagen.poster(t.id, 320) + '" alt="">'
      : '<span class="sin-lamina">' + esc(t.title) + '</span>') +
    (pct > 1 ? '<div class="progreso"><i style="width:' + pct.toFixed(0) + '%"></i></div>' : '') +
    '</div>' +
    '<div class="nombre' + (t.watched ? ' vista' : '') + '">' + esc(t.title) + '</div>' +
    '<div class="anyo">' + (t.year || '') + '</div>' +
    '</div>'
  );
}

export const filaHtml = (titulo: string, items: Titulo[], clase = '') =>
  '<section class="fila' + (clase ? ' ' + clase : '') + '" data-bloque><h2>' + esc(titulo) + '</h2>' +
  '<div class="carrusel" data-carrusel><div class="pista">' + items.map(tarjeta).join('') + '</div></div></section>';

/**
 * Marca las que ya tienen manejador: las rejillas grandes se van completando
 * por paginas y sin la marca cada pagina nueva volvia a enganchar un `click`
 * mas a todas las anteriores.
 */
export function conectarTarjetas() {
  marco.querySelectorAll<HTMLElement>('.tarjeta:not([data-lista])').forEach((el) => {
    el.setAttribute('data-lista', '1');
    el.addEventListener('click', () => {
      // Para volver aquí mismo desde la ficha.
      if (idActual === 'portada') {
        ponerFocoPortada(el.getAttribute('data-id'));
        const fila = el.closest('.fila');
        ponerFilaPortada((fila && fila.querySelector('h2')!.textContent) || '');
        ponerPuestoPortada(el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0);
      }
      if (idActual === 'buscar') ponerFocoBuscar(el.getAttribute('data-id'));
      void pantallaFicha(Number(el.getAttribute('data-id')), null, undefined, el);
    });
  });
}

/*
 * La portada tiene unas 240 carátulas, cada una en su capa, y la tele las movía todas en cada pulsación aunque se vieran 25.
 * Medido en la QN93A el 22/12/2026, instalada: bajando y subiendo por las filas, de 25 a 43 fps dibujando solo las de alrededor.
 * Las lejanas guardan su sitio (la lámina tiene tamaño fijo), así que ni la página ni el índice del mando se mueven.
 */
const filasCerca = new WeakMap<HTMLElement, string>();
export function dibujarFilas(foco: HTMLElement) {
  if (idActual !== 'portada' || foco.closest('[data-menu], .capa')) return;
  const filas = marco.querySelectorAll<HTMLElement>('.fila');
  const propia = Math.max(0, Array.prototype.indexOf.call(filas, foco.closest('.fila')));
  filas.forEach((fila, n) => {
    const pista = fila.querySelector<HTMLElement>('.pista');
    if (!pista) return;
    // Dos filas por encima y tres por debajo; dentro de cada una, lo que se ve y tres carátulas más por cada lado.
    const cerca = n >= propia - 2 && n <= propia + 3;
    const x = parseFloat((/translateX\(-?([0-9.]+)px\)/.exec(pista.style.transform || '') || ['', '0'])[1]) || 0;
    const primera = Math.floor(x / ANCHO_TARJETA) - 3;
    const rango = cerca ? primera + '' : 'no';
    if (filasCerca.get(pista) === rango) return;
    filasCerca.set(pista, rango);
    const hijas = pista.children;
    for (let i = 0; i < hijas.length; i++) {
      hijas[i].classList.toggle('lejos', !(cerca && i >= primera && i <= primera + 14));
    }
  });
}
/** Ancho de una tarjeta de fila con su margen (app.css, .tarjeta: 214 + 26). */
const ANCHO_TARJETA = 240;
