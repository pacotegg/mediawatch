/** Volver a la pantalla anterior tal y como estaba: apartar, guardar y restaurar. */
import { imagen, ultimoCambio, type Titulo } from './api.ts';
import { ajustes } from './ajustes.ts';
import { actual, guardarNav, usarRaiz } from './nav.ts';
import { marco, ponerMarco } from './comun.ts';
import {
  VIGENCIA_PORTADA_MS, aterrizarCartel, cartelDeVuelta, conMovimiento, esperaCargando, menuPintado, ponerMenuPintado,
  ponerRotarHeroe, ponerSeccionAlSalir, ponerSeccionMenu, ponerVistaPintada, portadaGuardada, rotarHeroe, seccionMenu,
  temporizadorHeroe, vistaPintada,
} from './menu.ts';
import { tarjeta } from './tarjetas.ts';
import { observador, observarImagenes, ponerObservador } from './imagenes.ts';

/*
 * Dos memorias muy cortas, que es lo que separa «una lista de botones» de algo
 * que se maneja como el Apple TV.
 *
 * 1. De dónde vengo. Al salir de una película se volvía SIEMPRE a la portada:
 *    después de bajar por 700 títulos de Películas, Atrás te dejaba en el
 *    inicio y había que rehacer el camino entero.
 * 2. Por dónde iba. Al volver a una biblioteca se pedían otra vez los primeros
 *    120 títulos y el foco caía en el primero, así que daba igual lo que
 *    hubieras bajado.
 */
let reabrirActual: (() => void) | null = null;
/** Qué pantalla es la de ahora, para no tomarla como su propio «atrás». */
export let idActual = '';
/** De dónde se vino a la pantalla de ahora. */
export let volverDesde: (() => void) | null = null;

export let audioTema: HTMLAudioElement | null = null;

export function pararTemaMusical() {
  if (audioTema) {
    audioTema.pause();
    audioTema.src = '';
    audioTema = null;
  }
}

export function reproducirTemaMusical(id: number) {
  pararTemaMusical();
  if (!ajustes().sintoniaFicha) return;
  try {
    const a = new Audio(imagen.tema(id));
    a.loop = true;
    a.volume = 0.15;
    a.play().catch(() => undefined);
    audioTema = a;
  } catch (e) {
    // Silencioso en caso de error
  }
}

/**
 * Anota que se entra en una pantalla y desde dónde.
 *
 * La comprobación del identificador es lo importante: al salir de una película
 * se vuelve a pintar la MISMA ficha, y sin ella la ficha se quedaba apuntada
 * como su propio origen. Resultado: Atrás la reabría una y otra vez y no había
 * forma de salir de ahí — que es justo lo que pasaba.
 */
/*
 * Turno de pantalla: sube con cada `entrarEn`. Una pantalla que espera al servidor guarda el suyo y, si al volver ya
 * no es el actual (te has ido a otra mientras cargaba), no pinta: antes la portada lenta acababa encima del buscador.
 */
export let turnoPantalla = 0;

export function entrarEn(id: string, comoVolverAqui: () => void) {
  turnoPantalla++;
  if (!id.startsWith('ficha-')) { pararTemaMusical(); prepararVuelta = null; }
  if (!id.startsWith('ficha-') && !id.startsWith('persona-')) {
    soltarApartada();
    refrescarLista = null;
    entradaEn = Date.now();
  }
  if (idActual !== id) volverDesde = reabrirActual;
  idActual = id;
  reabrirActual = comoVolverAqui;
}

/*
 * La vuelta, pedida por adelantado. Mientras se está en una ficha, la pantalla de la que se vino pide ya lo que necesitará
 * para repintarse, y Atrás no espera al servidor. Tras ver una película la portada guardada se tira (cambia «Continuar
 * viendo»), y era justo entonces cuando más se notaba la espera.
 */
let prepararVuelta: (() => void) | null = null;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerPrepararVuelta = (v: (() => void) | null) => { prepararVuelta = v; };
const adelantos: Record<string, { cuando: number; datos: Promise<unknown> }> = {};
export function adelantar<T>(clave: string, traer: () => Promise<T>) {
  const datos = traer();
  datos.catch(() => { delete adelantos[clave]; });
  Object.keys(adelantos).forEach((k) => delete adelantos[k]);
  adelantos[clave] = { cuando: Date.now(), datos };
}
/** Lo adelantado, si es de hace poco y nada ha cambiado desde entonces. Se usa una sola vez. */
export function adelantado<T>(clave: string): Promise<T> | null {
  const a = adelantos[clave];
  delete adelantos[clave];
  return a && a.cuando > ultimoCambio() && Date.now() - a.cuando < VIGENCIA_PORTADA_MS ? (a.datos as Promise<T>) : null;
}

/*
 * La lista de la que se abre una ficha NO se tira: se queda debajo, oculta y colocada, y la ficha se pinta en otra raíz encima.
 * Atrás solo quita la ficha. Antes se volvía a construir entera (portada: ~240 tarjetas), y ese era el parón al volver que
 * quedaba en la QN93A (~0,3 s, 23/12/2026) y lo que obligaba a esperar antes de poder animar nada.
 */
type Apartada = {
  raiz: HTMLElement;
  nav: () => void;
  id: string;
  /** La misma función que la ficha tiene como «de dónde vengo»: así sabe si lo de debajo es a donde se vuelve. */
  reabrir: () => void;
  volverDesde: (() => void) | null;
  seccion: string;
  vista: string;
  menu: string;
  preparar: (() => void) | null;
  rotar: (() => void) | null;
  /** De cuándo son sus datos: si después se cambió algo (vista, punto guardado), hay que ponerla al día. */
  cuando: number;
  refrescar: (() => Promise<() => boolean>) | null;
  refrescando: boolean;
};
export let apartada: Apartada | null = null;
let entradaEn = 0;
/** Pide lo de la lista otra vez y devuelve cómo aplicarlo en el sitio; esa función dice `false` si hay que repintarla. */
let refrescarLista: (() => Promise<() => boolean>) | null = null;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerRefrescarLista = (v: (() => Promise<() => boolean>) | null) => { refrescarLista = v; };

/** La pantalla de ahora, si es una lista que se puede dejar debajo de una ficha. */
export function listaDeAhora(): Apartada | null {
  if (apartada || !reabrirActual || !/^(portada$|favoritos$|watchlist$|lib-|saga-)/.test(idActual)) return null;
  if (!marco.querySelector('.contenido:not(.saliendo) .tarjeta') || marco.querySelector('.capa') || !actual()) return null;
  return {
    raiz: marco, nav: guardarNav(), id: idActual, reabrir: reabrirActual, volverDesde, seccion: seccionMenu, vista: vistaPintada,
    menu: menuPintado, preparar: prepararVuelta, rotar: rotarHeroe,
    cuando: idActual === 'portada' && portadaGuardada ? portadaGuardada.cuando : entradaEn,
    refrescar: refrescarLista, refrescando: false,
  };
}

/** Deja `p` debajo y abre una raíz nueva encima, vacía, para la ficha. */
export function apartar(p: Apartada) {
  window.clearInterval(temporizadorHeroe);
  if (observador) { observador.disconnect(); ponerObservador(null); }
  const contenido = p.raiz.querySelector('.contenido');
  if (contenido) contenido.classList.remove('saliendo', 'transicion-saliendo', 'entra', 'entra-abajo', 'entra-arriba');
  p.raiz.classList.add('apartada');
  const nueva = document.createElement('div');
  nueva.className = 'raiz';
  document.body.insertBefore(nueva, p.raiz.nextSibling);
  ponerMarco(nueva);
  usarRaiz(nueva);
  ponerMenuPintado('');
  apartada = p;
}

export function soltarApartada() {
  if (!apartada) return;
  document.body.removeChild(apartada.raiz);
  apartada = null;
}

/** Vuelve a la lista tal como estaba. Vale también antes de haberla apartado (Atrás mientras se abría la ficha). */
export function volverALista(p: Apartada) {
  const vieja = marco;
  turnoPantalla++;
  pararTemaMusical();
  window.clearTimeout(esperaCargando);
  document.body.classList.remove('viendo');
  idActual = p.id;
  reabrirActual = p.reabrir;
  volverDesde = p.volverDesde;
  prepararVuelta = p.preparar;
  refrescarLista = p.refrescar;
  entradaEn = p.cuando;
  ponerSeccionMenu(p.seccion);
  ponerVistaPintada(p.vista);
  ponerSeccionAlSalir('');
  ponerMenuPintado(p.menu);
  if (vieja !== p.raiz) {
    apartada = null;
    p.raiz.classList.remove('apartada');
    ponerMarco(p.raiz);
    usarRaiz(marco);
    // La ficha se funde sobre la lista, que ya está puesta debajo.
    const quitar = () => { if (vieja.parentElement) vieja.parentElement.removeChild(vieja); };
    if (conMovimiento()) { vieja.classList.add('yendose'); window.setTimeout(quitar, 260); }
    else quitar();
  }
  const contenido = marco.querySelector('.contenido');
  if (contenido) contenido.classList.remove('saliendo', 'transicion-saliendo');
  p.nav();
  // Las carátulas que falten, cuando el cartel haya llegado a su sitio: lo que se ve ya está puesto.
  const miRaiz = marco;
  const miTurno = turnoPantalla;
  window.setTimeout(() => { if (marco === miRaiz && turnoPantalla === miTurno) observarImagenes(); }, 350);
  if (p.rotar) { ponerRotarHeroe(p.rotar); p.rotar(); }
  if (cartelDeVuelta) aterrizarCartel();
  ponerListaAlDia(p);
}

/** Trabaja un momento sobre la lista de debajo como si fuera la pantalla de ahora. Todo seguido, sin esperas dentro. */
function conLaLista(p: Apartada, hacer: () => boolean): boolean {
  const ahora = { marco, nav: guardarNav(), id: idActual };
  ponerMarco(p.raiz);
  usarRaiz(marco);
  idActual = p.id;
  p.nav();
  const bien = hacer();
  p.nav = guardarNav();
  ponerMarco(ahora.marco);
  usarRaiz(marco);
  idActual = ahora.id;
  ahora.nav();
  return bien;
}

/**
 * Lo cambiado desde la ficha (marcar vista, lo visto de la película) se pasa a la lista de debajo ANTES de volver, cambiando
 * solo lo que toca. Si se vuelve antes de que conteste el servidor, se aplica con la lista ya a la vista.
 */
function ponerListaAlDia(p: Apartada) {
  if (!p.refrescar || p.refrescando) return;
  if (p.cuando > ultimoCambio() && Date.now() - p.cuando < VIGENCIA_PORTADA_MS) return;
  const pedido = Date.now();
  p.refrescando = true;
  p.refrescar().then((aplicar) => {
    p.refrescando = false;
    const debajo = apartada === p;
    if (!debajo && !(marco === p.raiz && idActual === p.id && !marco.querySelector('.capa'))) return;
    // Se cambió algo más mientras contestaba: esto ya es viejo.
    if (pedido <= ultimoCambio()) { window.setTimeout(() => ponerListaAlDia(p), 0); return; }
    p.cuando = pedido;
    entradaEn = debajo ? entradaEn : pedido;
    if (debajo ? conLaLista(p, aplicar) : aplicar()) return;
    if (debajo) soltarApartada();
    else p.reabrir();
  }, () => { p.refrescando = false; });
}

/** Desde una ficha: que lo que hay al volver esté al día. Con la lista debajo se retoca; si no, se pide para repintarla. */
export function prepararLaVuelta() {
  if (apartada) ponerListaAlDia(apartada);
  else if (prepararVuelta) prepararVuelta();
}

/** Pasa a una tarjeta ya puesta lo que puede haber cambiado de su título: visto y por dónde se va. */
export function repasarTarjeta(el: HTMLElement, t: Titulo) {
  const molde = document.createElement('div');
  molde.innerHTML = tarjeta(t);
  const nueva = molde.firstElementChild as HTMLElement;
  const lamina = el.querySelector<HTMLElement>('.lamina');
  if (!lamina) return;
  const antes = lamina.querySelector('.progreso');
  const ahora = nueva.querySelector('.progreso');
  if ((antes ? antes.outerHTML : '') !== (ahora ? ahora.outerHTML : '')) {
    if (antes) lamina.removeChild(antes);
    if (ahora) lamina.appendChild(ahora);
  }
  const nombre = el.querySelector('.nombre');
  const suNombre = nueva.querySelector('.nombre');
  if (nombre && suNombre && nombre.className !== suNombre.className) nombre.className = suNombre.className;
}

/** `indice`: qué título es dentro de la biblioteca; `altura`: a qué altura de la ventana estaba su fila. */
type PosicionRejilla = { foco: number; base: number; indice: number; columnas: number; altura: number };
export const posiciones: Record<string, PosicionRejilla> = {};
