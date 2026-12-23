/** El menú lateral y el estado que comparten las pantallas (bibliotecas, portada guardada, quién ha entrado). */
import { type Titulo, ultimoCambio } from './api.ts';
import { ordenar, ajustes } from './ajustes.ts';
import { t, tr } from './i18n.ts';
import { actual, alPulsar, alEnfocar, indexar, enfocar } from './nav.ts';
import { Reproductor } from './player.ts';
import { esc, icono, marco } from './comun.ts';
import { idActual, soltarApartada } from './volver.ts';
import { observarImagenes } from './imagenes.ts';
import { pantallaPortada } from './portada.ts';
import { pantallaBiblioteca, pantallaFavoritos, pantallaSagas, pantallaWatchlist } from './listados.ts';
import { pantallaBuscar } from './buscador.ts';
import { pantallaAjustes } from './pantalla-ajustes.ts';
import { pantallaConexion } from './conexion.ts';
import { pantallaPlataformas } from './pantalla-plataformas.ts';

type Destino = { clave: string; etiqueta: string; icono: string; ir: () => void };

export let bibliotecas: { id: number; name: string; kind: string }[] = [];
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerBibliotecas = (v: { id: number; name: string; kind: string }[]) => { bibliotecas = v; };
export let temporizadorHeroe = 0;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerTemporizadorHeroe = (v: typeof temporizadorHeroe) => { temporizadorHeroe = v; };
/** Vuelve a poner en marcha la rotación del destacado, si la pantalla la tiene. */
export let rotarHeroe: (() => void) | null = null;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerRotarHeroe = (v: (() => void) | null) => { rotarHeroe = v; };
/** Cuándo se tocó el mando por última vez; el héroe no rota encima. */
export let ultimaTecla = 0;
document.addEventListener('keydown', () => { ultimaTecla = Date.now(); }, true);

/**
 * La última portada pintada y por dónde iba el foco.
 *
 * Volver de una ficha volvía a pedir `/api/home`, y como las filas de cada
 * biblioteca son al azar, salía OTRA portada con el foco en «Ver ficha»: se
 * perdía el sitio cada vez. Cinco minutos de vigencia, como en el móvil.
 */
export type DatosPortada = { hero: Titulo[]; rows: { key: string; title: string; kind: string; items: Titulo[] }[] };
export let portadaGuardada: { datos: DatosPortada; cuando: number } | null = null;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerPortadaGuardada = (v: { datos: DatosPortada; cuando: number } | null) => { portadaGuardada = v; };
/** Reciente, y sin que se haya cambiado nada desde entonces: tras marcar una vista seguía saliendo en «Continuar viendo». */
export const portadaVale = () => Boolean(portadaGuardada && portadaGuardada.cuando > ultimoCambio() && Date.now() - portadaGuardada.cuando < VIGENCIA_PORTADA_MS);
export let focoPortada: string | null = null;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerFocoPortada = (v: string | null) => { focoPortada = v; };
/** En qué fila (por su título: el número cambia si desaparece otra) y en qué puesto estaba. */
export let filaPortada = '';
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerFilaPortada = (v: typeof filaPortada) => { filaPortada = v; };
export let puestoPortada = 0;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerPuestoPortada = (v: typeof puestoPortada) => { puestoPortada = v; };
export const VIGENCIA_PORTADA_MS = 5 * 60_000;

/** Quién es el perfil de esta sesión; lo que decide si sale «Eliminar». */
export let soyAdmin = false;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerSoyAdmin = (v: typeof soyAdmin) => { soyAdmin = v; };
export let perfilInfantil = false;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerPerfilInfantil = (v: typeof perfilInfantil) => { perfilInfantil = v; };

/** El reproductor de la película que se está viendo ahora, si hay alguna. */
export let reproductorActivo: Reproductor | null = null;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerReproductorActivo = (v: Reproductor | null) => { reproductorActivo = v; };

/** La última saga abierta y la última tarjeta pulsada en Buscar: para volver ahí. */
export let focoSaga: string | null = null;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerFocoSaga = (v: string | null) => { focoSaga = v; };
export let focoBuscar: string | null = null;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerFocoBuscar = (v: string | null) => { focoBuscar = v; };

function iconoBiblioteca(nombre: string, kind: string): string {
  const n = nombre.toLowerCase();
  if (n.indexOf('animaci') !== -1) return 'animacion';
  if (n.indexOf('peque') !== -1 || n.indexOf('infantil') !== -1 || n.indexOf('niño') !== -1) return 'peques';
  if (n.indexOf('concierto') !== -1 || n.indexOf('música') !== -1 || n.indexOf('musica') !== -1) return 'conciertos';
  if (n.indexOf('monólog') !== -1 || n.indexOf('monolog') !== -1 || n.indexOf('comedia') !== -1 || n.indexOf('stand') !== -1) return 'monologos';
  if (n.indexOf('docu') !== -1) return 'documentales';
  if (kind === 'show' || n.indexOf('serie') !== -1) return 'serie';
  return 'pelicula';
}

export function destinosBase(): Destino[] {
  // Contenido primero: accesos rápidos y, con su encabezado, las bibliotecas. Ajustes y el cambio
  // de usuario van al pie, separados (antes iban en medio, entre los accesos y las bibliotecas).
  const fijos: Destino[] = [
    { clave: 'inicio', etiqueta: t('home'), icono: 'inicio', ir: () => void pantallaPortada() },
    { clave: 'buscar', etiqueta: t('search'), icono: 'buscar', ir: () => pantallaBuscar() },
    { clave: 'favoritos', etiqueta: tr('Favoritos', 'Favorites'), icono: 'favorito', ir: () => void pantallaFavoritos() },
    { clave: 'watchlist', etiqueta: tr('Ver más tarde', 'Watchlist'), icono: 'marcador', ir: () => void pantallaWatchlist() },
    { clave: 'sagas', etiqueta: tr('Sagas', 'Collections'), icono: 'saga', ir: () => void pantallaSagas() },
    { clave: 'plataformas', etiqueta: tr('Plataformas', 'Streaming'), icono: 'plataformas', ir: () => void pantallaPlataformas() },
  ];
  const pie: Destino[] = [
    { clave: 'ajustes', etiqueta: t('settings'), icono: 'ajustes', ir: () => pantallaAjustes() },
    { clave: 'usuario', etiqueta: tr('Cambiar de usuario', 'Switch user'), icono: 'usuario', ir: () => void pantallaConexion() },
  ];
  const libs = bibliotecas.map((b) => ({
    clave: 'lib-' + b.id,
    etiqueta: b.name,
    icono: iconoBiblioteca(b.name, b.kind),
    ir: () => void pantallaBiblioteca(b.id, b.name),
  }));
  return fijos.concat(libs, pie);
}

/** Lo que ve el menú: el orden elegido y sin las secciones escondidas. */
const destinos = (): Destino[] => ordenar(destinosBase());

function menuHtml(activa: string): string {
  const lista = destinos();
  let html =
    '<nav class="menu" data-menu><div class="menu-interior">' + // capa que compensa el deslizamiento (app.css)
    // Plegado se ve el icono; desplegado, el icono y el nombre. Antes salía
    // el nombre cortado a la mitad contra el borde del menú.
    '<div class="menu-marca"><img class="menu-icono" src="./icon.png" alt="">' +
    '<span class="menu-nombre">Media Watch</span></div>';
  let seccionPuesta = false;
  const ordenPropio = ajustes().ordenMenu.length > 0;
  let anteriorEsBiblioteca: boolean | null = null;

  lista.forEach((d) => {
    const esBiblioteca = d.clave.indexOf('lib-') === 0;
    if (esBiblioteca && !seccionPuesta && !ordenPropio) {
      html += '<div class="menu-seccion">' + tr('Bibliotecas', 'Libraries') + '</div>';
      seccionPuesta = true;
    }
    if (d.clave === 'ajustes' && !ordenPropio) {
      html += '<div class="menu-seccion menu-pie" aria-hidden="true"></div>';
    }
    // Con el menú reordenado no salía ninguna raya (29/10/2026): una al pasar de los accesos a las bibliotecas o al revés.
    if (ordenPropio && anteriorEsBiblioteca !== null && esBiblioteca !== anteriorEsBiblioteca) {
      html += '<div class="menu-seccion menu-pie" aria-hidden="true"></div>';
    }
    anteriorEsBiblioteca = esBiblioteca;
    html +=
      '<button data-nav data-destino="' + d.clave + '" class="opcion' + (d.clave === activa ? ' activa' : '') + '">' +
      icono(d.icono) +
      '<span class="etiqueta">' + esc(d.etiqueta) + '</span></button>';
  });

  return html + '</div></nav>';
}

function conectarMenu() {
  const lista = destinos();
  marco.querySelectorAll<HTMLElement>('[data-destino]').forEach((el) => {
    el.addEventListener('click', () => {
      const d = lista.filter((x) => x.clave === el.getAttribute('data-destino'))[0];
      if (d) d.ir();
    });
  });
}

/** El menú se ensancha solo cuando el foco entra en él. */
export function ajustarMenu() {
  const menu = marco.querySelector<HTMLElement>('[data-menu]');
  if (!menu) return;
  const foco = actual();
  const dentro = !!(foco && foco.closest('[data-menu]'));
  if (dentro) menu.classList.add('abierto');
  else menu.classList.remove('abierto');
}

/** El menú pintado ahora (sin marcar ninguna sección): si no cambia, se deja puesto. */
export let menuPintado = '';
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerMenuPintado = (v: typeof menuPintado) => { menuPintado = v; };
/** La sección marcada en el menú. Una ficha o una persona no la cambian: se sigue «dentro» de donde se vino. */
export let seccionMenu = 'inicio';
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerSeccionMenu = (v: typeof seccionMenu) => { seccionMenu = v; };
/** Qué se está viendo, para animar solo al cambiar de pantalla y no al repintar la misma. */
export let vistaPintada = '';
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerVistaPintada = (v: typeof vistaPintada) => { vistaPintada = v; };
export let esperaCargando = 0;

export const conMovimiento = () => ajustes().rendimiento !== 'rapido';

/** Marca la sección y cierra el menú: el foco pasa a la pantalla nueva. */
function marcarMenu(menu: HTMLElement, seccion: string) {
  menu.querySelectorAll<HTMLElement>('.opcion').forEach((el) => {
    el.classList.remove('enfocado');
    if (el.getAttribute('data-destino') === seccion) el.classList.add('activa');
    else el.classList.remove('activa');
  });
  menu.classList.remove('abierto');
}

/** Hacia dónde entra la pantalla: desde abajo si su sección está más abajo en el menú, desde arriba si está más arriba. */
function claseDeEntrada(antes: string, ahora: string): string {
  if (cartelDeVuelta) return ' entra';
  const orden = destinos().map((d) => d.clave);
  const a = orden.indexOf(antes);
  const b = orden.indexOf(ahora);
  if (a < 0 || b < 0 || a === b) return ' entra';
  return b > a ? ' entra entra-abajo' : ' entra entra-arriba';
}

/**
 * Pinta una pantalla: menú + lienzo desplazable. `activa` es su sección del menú; `null` (ficha, persona) deja la que hubiera.
 *
 * El menú NO se rehace si es el mismo: antes se tiraba y se volvía a crear en cada cambio, y se cerraba de golpe en vez de
 * deslizarse. Solo se sustituye el contenido, que entra con un fundido corto (opacity y transform, que compone la GPU).
 */
export function pintar(activa: string | null, contenido: string, provisional = false) {
  // Otra sección: la lista que esperaba debajo de la ficha ya no es a donde se vuelve.
  if (activa !== null) soltarApartada();
  window.clearInterval(temporizadorHeroe);
  rotarHeroe = null;
  window.clearTimeout(esperaCargando);
  alPulsar(null);
  alEnfocar(null);
  // Cualquier pantalla que no sea el reproductor vuelve a tener fondo opaco.
  document.body.classList.remove('viendo');

  const antes = seccionMenu;
  if (activa !== null) seccionMenu = activa;
  const vista = (activa || '') + '|' + idActual;
  // La ficha tiene su propia entrada (el vuelo del cartel).
  const entra = !provisional && vista !== vistaPintada && !(activa === null && idActual.indexOf('ficha-') === 0)
    ? claseDeEntrada(seccionAlSalir || antes, seccionMenu)
    : '';
  // Tras un «Cargando…» lo que llega también entra con su fundido.
  vistaPintada = provisional ? '' : vista;
  if (!provisional) seccionAlSalir = '';

  // `quieto`: lo recién puesto se coloca sin animar el desplazamiento (al volver a mitad de una lista se veía correr).
  const cuerpo = '<div class="contenido quieto' + entra + '"><div class="lienzo" data-lienzo>' + contenido + '</div></div>';
  const menuNuevo = menuHtml('');
  const caja = marco.querySelector<HTMLElement>('.marco');
  const menu = caja ? caja.querySelector<HTMLElement>('[data-menu]') : null;
  if (caja && menu && menuNuevo === menuPintado) {
    // Fuera las capas y avisos de la pantalla anterior, y su contenido.
    Array.prototype.slice.call(marco.children).forEach((el: HTMLElement) => { if (el !== caja) marco.removeChild(el); });
    Array.prototype.slice.call(caja.children).forEach((el: HTMLElement) => { if (el !== menu) caja.removeChild(el); });
    menu.insertAdjacentHTML('afterend', cuerpo);
    marcarMenu(menu, seccionMenu);
  } else {
    marco.innerHTML = '<div class="marco">' + menuNuevo + cuerpo + '</div>';
    menuPintado = menuNuevo;
    marcarMenu(marco.querySelector<HTMLElement>('[data-menu]')!, seccionMenu);
    conectarMenu();
  }

  const nuevo = marco.querySelector<HTMLElement>('.contenido')!;
  requestAnimationFrame(() => requestAnimationFrame(() => nuevo.classList.remove('quieto')));
  if (cartelDeVuelta && !provisional) requestAnimationFrame(aterrizarCartel);
  observarImagenes();
  indexar();
}

/**
 * «Cargando…» solo si de verdad hay que esperar. Con el servidor en casa la respuesta llega en unas décimas, y el cartel era
 * un parpadeo entre dos pantallas: ahora la de antes se queda atenuada y, si a los 0,3 s no hay nada, sale.
 * Mientras, el mando no hace nada: lo que se ve ya no es la pantalla en la que se está.
 */
export function pintarCargando(activa: string | null) {
  const cartel = '<div class="vacio">Cargando…</div>';
  const contenido = marco.querySelector<HTMLElement>('.contenido');
  const menu = marco.querySelector<HTMLElement>('[data-menu]');
  if (!seccionAlSalir) seccionAlSalir = seccionMenu;
  if (!contenido || !menu || document.body.classList.contains('viendo')) {
    pintar(activa, cartel, true);
    return;
  }
  window.clearInterval(temporizadorHeroe);
  window.clearTimeout(esperaCargando);
  alEnfocar(null);
  alPulsar(() => true);
  marcarMenu(menu, activa !== null ? activa : seccionMenu);
  contenido.classList.add('saliendo');
  esperaCargando = window.setTimeout(() => pintar(activa, cartel, true), 300);
}
/** La sección de la que se salió, para saber por qué lado entra la nueva aunque haya un «Cargando…» en medio. */
let seccionAlSalir = '';
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerSeccionAlSalir = (v: typeof seccionAlSalir) => { seccionAlSalir = v; };

/*
 * La vuelta de la ficha: el cartel, que al abrirla vino hacia delante, regresa a su hueco en la lista. Lo pide Atrás en la
 * ficha (`cartelDeVuelta`) y lo hace la pantalla siguiente si el foco cae en esa misma tarjeta.
 */
export let cartelDeVuelta: { id: number; hasta: number } | null = null;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerCartelDeVuelta = (v: { id: number; hasta: number } | null) => { cartelDeVuelta = v; };

export function aterrizarCartel() {
  const c = cartelDeVuelta;
  cartelDeVuelta = null;
  const el = actual();
  if (!c || !el || Date.now() > c.hasta || !conMovimiento() || Number(el.getAttribute('data-id')) !== c.id) return;
  const lamina = el.querySelector<HTMLElement>('.lamina');
  const img = lamina ? lamina.querySelector<HTMLImageElement>('img') : null;
  const src = img ? img.src || img.getAttribute('data-src') : '';
  if (!lamina || !src) return;

  const r = lamina.getBoundingClientRect();
  const vuelo = document.createElement('div');
  vuelo.className = 'vuelo-cartel viniendo';
  vuelo.style.left = r.left + 'px';
  vuelo.style.top = r.top + 'px';
  vuelo.style.width = r.width + 'px';
  vuelo.style.height = r.height + 'px';
  vuelo.innerHTML = '<img decoding="sync" src="' + esc(src) + '" alt="">';
  document.body.appendChild(vuelo);
  lamina.style.visibility = 'hidden';

  const escala = 2.6;
  const dx = Math.round(960 - r.left - (r.width * escala) / 2);
  const dy = Math.round(540 - r.top - (r.height * escala) / 2);
  const anim = vuelo.animate([
    { transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(' + escala + ')', opacity: 0 },
    { opacity: 1, offset: 0.2 },
    { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
  ], { duration: 340, easing: 'cubic-bezier(0.2, 0.6, 0.2, 1)', fill: 'forwards' });
  let seguridad = 0;
  const fin = () => {
    window.clearTimeout(seguridad);
    document.removeEventListener('keydown', fin, true);
    lamina.style.visibility = '';
    if (vuelo.parentElement) vuelo.parentElement.removeChild(vuelo);
  };
  anim.onfinish = fin;
  // Si se pulsa algo antes de llegar, la lista se mueve: el cartel no puede quedarse volando hacia el sitio viejo.
  document.addEventListener('keydown', fin, true);
  seguridad = window.setTimeout(fin, 1000);
}

/** Desde cualquier pantalla, Atrás lleva al menú; desde el menú, a Inicio. */
export function atrasHaciaMenu(): boolean {
  const foco = actual();
  if (foco && foco.closest('[data-menu]')) {
    const inicio = marco.querySelector<HTMLElement>('[data-destino="inicio"]');
    if (inicio && !inicio.classList.contains('activa')) {
      void pantallaPortada();
      return true;
    }
    return false;
  }
  const opcion = marco.querySelector<HTMLElement>('.opcion.activa') || marco.querySelector<HTMLElement>('.opcion');
  if (opcion) {
    enfocar(opcion);
    ajustarMenu();
    return true;
  }
  return false;
}
