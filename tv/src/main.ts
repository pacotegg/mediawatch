import {
  api,
  enviarRegistro,
  guardarServidor,
  guardarToken,
  imagen,
  anotarSello,
  olvidarToken,
  servidor,
  token,
  idioma,
  plataformaTV,
  urlReproduccion,
  corteLimpio,
  teleLeeAv1,
  type Extra,
  type Ficha,
  type InfoReproduccion,
  type RangoSalto,
  type Tira,
  type Titulo,
  type DialogoHit,
  type CandidatoSubtitulo,
  ultimoCambio,
} from './api.ts';
import { ajustes, cargarAjustes, guardarAjustes, ordenar, type Rendimiento } from './ajustes.ts';
import { t, tr } from './i18n.ts';
import { actual, ajustarListaEpisodios, ajustarVentanaRejilla, alEnfocar, alEnfocarEnTodas, alPulsar, alturaEnVentana, anadirPorArriba, situarEnVentana, situarFila, avisarDeFallos, enfocables, enfocar, guardarNav, indexar, indexarAdemas, iniciarNavegacion, manejadorActual, TECLA, usarRaiz } from './nav.ts';
import { Reproductor, calcularRectDisplay } from './player.ts';
import { abrirApp, cargarAppsInstaladas, idDeApp } from './plataformas.ts';
import { apuntar } from './registro.ts';
import { itemDeLaVistaPrevia, publicarVistaPrevia } from './vista-previa.ts';
import { quitarEsquema, urlServidor } from './servidor-url.ts';
import { pasarAConvertir, posicionDeReintento } from './reintento.ts';
import { etiquetaNR } from './edad.ts';
import { colocarFilas } from './logos.ts';
import { trozoAlVolver, trozoDeArriba } from './rejilla.ts';
import { guardarPortada, leerPortada } from './portada-guardada.ts';
// El formato es el mismo en los dos clientes: un solo descodificador.
import { fraseEn } from './frase';
import { PintorPgs } from '../../web/src/lib/pgs.ts';

/** Donde se pinta la pantalla de ahora. Cambia al abrir una ficha: la lista de la que se viene se queda debajo (`apartar`). */
let marco = document.getElementById('app') as HTMLElement;
marco.className = 'raiz';

/* ------------------------------------------------------------- utilidades */

function reloj(segundos: number): string {
  if (!isFinite(segundos) || segundos < 0) segundos = 0;
  const h = Math.floor(segundos / 3600);
  const m = Math.floor((segundos % 3600) / 60);
  const s = Math.floor(segundos % 60);
  const dos = (n: number) => (n < 10 ? '0' + n : String(n));
  return h > 0 ? h + ':' + dos(m) + ':' + dos(s) : m + ':' + dos(s);
}

/**
 * La hora del reloj de pared dentro de `segundos`.
 *
 * Saber que quedan 47 minutos obliga a hacer la cuenta; saber que termina a las
 * 23:40 se entiende sin pensar, que es de lo que más se pide en Plex y lo que
 * el Apple TV lleva puesto de serie. Se enseña en formato de 24 h, que es como
 * está la casa.
 */
function horaDeFin(segundos: number): string {
  const fin = new Date(Date.now() + segundos * 1000);
  const dos = (n: number) => (n < 10 ? '0' + n : String(n));
  return dos(fin.getHours()) + ':' + dos(fin.getMinutes());
}

/** Los títulos vienen de ficheros del disco: pueden traer comillas o < >. */
function esc(texto: string | null | undefined): string {
  if (!texto) return '';
  return String(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Los premios llegan de OMDb en inglés («Won 1 Oscar. 19 wins & 22 nominations total»): solo se traducen las palabras fijas. */
function premiosEnEspanol(texto: string | null | undefined): string {
  const t = (texto || '').trim();
  if (!t || /^n\/a$/i.test(t)) return '';
  return t
    .replace(/\bNominated for\b/g, 'Nominada a').replace(/\bWon\b/g, 'Ganó').replace(/\bAnother\b/g, 'Otros')
    .replace(/\bOscars?\b/g, 'Óscar').replace(/\bPrimetime Emmys?\b/g, 'Emmys')
    .replace(/\bwins\b/g, 'premios').replace(/\bwin\b/g, 'premio')
    .replace(/\bnominations\b/g, 'nominaciones').replace(/\bnomination\b/g, 'nominación')
    .replace(/ & /g, ' y ').replace(/\btotal\b/g, 'en total');
}

const ICONOS: Record<string, string> = {
  inicio: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z',
  buscar: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-3.5-3.5',
  saga: 'M4 6h10M4 12h16M4 18h13',
  favorito: 'M12 20.5s-7-4.4-8.7-8.4A5 5 0 0 1 12 6.8a5 5 0 0 1 8.7 5.3C19 16.1 12 20.5 12 20.5Z',
  marcador: 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z',
  pelicula: 'M3 5.5h18v13H3zM3 9.5h18M8 5.5v4M16 5.5v4',
  serie: 'M4 8h16v11H4zM9 4l3 4 3-4',
  ajustes: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M4 12h2M18 12h2M12 4v2M12 18v2',
  plataformas: 'M4 5h16v10H4zM9 19h6M12 15v4',
  usuario: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.5 20c1.2-3.6 4-5 7.5-5s6.3 1.4 7.5 5',
  animacion: 'M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09zM12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2zM9 12H4s.55-3.03 2-4.5c1.45-1.45 4.5-2 4.5-2M15 9V4s3.03.55 4.5 2c1.45 1.45 2 4.5 2 4.5M15 9l-6 6',
  peques: 'M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10zM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01',
  documentales: 'M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z',
  conciertos: 'M9 18V5l12-2v13M9 9l12-2M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  monologos: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8',
};

/* La misma que `version` de public/config.xml: al subirla, subir las dos. */
const VERSION_APP = '3.68.29';

function versionTizen(): string {
  try {
    const sis = (window as unknown as { tizen?: { systeminfo: { getCapability(n: string): string } } }).tizen?.systeminfo;
    return sis ? sis.getCapability('http://tizen.org/feature/platform.version') : '?';
  } catch (e) {
    return '?';
  }
}

function infoPlataforma(): string {
  const plat = plataformaTV();
  if (plat === 'tizen') return 'Samsung Tizen ' + versionTizen();
  if (plat === 'webos') return 'LG webOS';
  return 'Web / Emulador';
}

/*
 * Iconos de las acciones de la ficha. Mismo trazo que los del menú (24 px,
 * 1,8 de grosor, extremos redondeados); «vista» y «favorito» tienen versión
 * rellena para el estado activo.
 */
const ACCIONES: Record<string, string> = {
  play: '<path d="M7.5 4.8v14.4L19 12z" fill="currentColor" stroke="none"/>',
  reiniciar: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>',
  trailer: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M10.2 9.4v5.2l4.4-2.6z" fill="currentColor"/>',
  audio: '<path d="M4 9.5h3.2L11.5 6v12l-4.3-3.5H4z"/><path d="M15 9.2a4 4 0 0 1 0 5.6M17.6 6.7a7.5 7.5 0 0 1 0 10.6"/>',
  subtitulos: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M7 12h4M13.5 12H17M7 15h6.5M15.5 15H17"/>',
  extras: '<rect x="7" y="4" width="13.5" height="10.5" rx="1.5"/><path d="M4 7.5v10.2c0 .8.7 1.5 1.5 1.5H17"/>',
  vista: '<circle cx="12" cy="12" r="8.6"/><path d="M8.3 12.4l2.6 2.6 5-5.4" stroke-width="2.4"/>',
  vistaSi: '<circle cx="12" cy="12" r="9.2" fill="currentColor" stroke="none"/><path class="contraste" d="M8.3 12.4l2.6 2.6 5-5.4" stroke-width="2.6"/>',
  favorito: '<path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>',
  favoritoSi: '<path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" fill="currentColor"/>',
  marcador: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  marcadorSi: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" fill="currentColor"/>',
  metadatos: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
  eliminar: '<path d="M4.5 7h15M9.5 7V4.6h5V7M6.6 7l.9 12.4h9l.9-12.4M10.2 10.8v5.4M13.8 10.8v5.4"/>',
  // Reproductor (03/12/2026): los botones del OSD pasan de texto a iconos, como los de la ficha.
  atras: '<path d="M11.5 6.5L5 12l6.5 5.5zM19 6.5L12.5 12l6.5 5.5z" fill="currentColor" stroke="none"/>',
  alante: '<path d="M12.5 6.5L19 12l-6.5 5.5zM5 6.5L11.5 12 5 17.5z" fill="currentColor" stroke="none"/>',
  pausa: '<rect x="6.5" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="13.9" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none"/>',
  escucha: '<path d="M6 4v16M12 4v16M18 4v16"/><circle cx="6" cy="14.5" r="2.2" fill="currentColor"/><circle cx="12" cy="8.5" r="2.2" fill="currentColor"/><circle cx="18" cy="15.5" r="2.2" fill="currentColor"/>',
  capitulos: '<path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20"/><circle cx="5" cy="6.5" r="1.3" fill="currentColor"/><circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="5" cy="17.5" r="1.3" fill="currentColor"/>',
  siguiente: '<path d="M5.5 5.5L15 12l-9.5 6.5z" fill="currentColor" stroke="none"/><path d="M18.3 5.5v13" stroke-width="2.4"/>',
  marcar: '<path d="M5.5 21V4M5.5 4.5h11.5l-2.4 4.2 2.4 4.3H5.5"/>',
  dormir: '<path d="M20 14.6A8.5 8.5 0 1 1 9.4 4a6.9 6.9 0 0 0 10.6 10.6z"/>',
  info: '<circle cx="12" cy="12" r="8.6"/><path d="M12 11v5.6"/><circle cx="12" cy="7.8" r="1.1" fill="currentColor" stroke="none"/>',
};

const iconoAccion = (nombre: string) =>
  '<svg class="icono-accion" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round">' + ACCIONES[nombre] + '</svg>';

/**
 * Botón redondo solo con icono; el nombre sale debajo al enfocarlo. Ocupan un
 * tercio del ancho de los de texto y se siguen leyendo a la distancia del sofá.
 */
const botonIcono = (atributos: string, nombre: string, rotulo: string, clase = '') =>
  '<button class="boton boton-icono' + clase + '" data-nav ' + atributos + ' aria-label="' + esc(rotulo) + '">' +
  iconoAccion(nombre) + '<span class="rotulo">' + esc(rotulo) + '</span></button>';

const icono = (nombre: string) =>
  '<svg class="icono" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round"><path d="' + ICONOS[nombre] + '"/></svg>';

function aviso(mensaje: string) {
  const el = document.createElement('div');
  el.className = 'aviso';
  el.textContent = mensaje;
  marco.appendChild(el);
  setTimeout(() => {
    if (el.parentElement) el.parentElement.removeChild(el);
  }, 4500);
}

/**
 * Confirmación rápida de un cambio que ya se ve en pantalla (la pista elegida
 * queda marcada, el desfase se mueve en vivo): no hace falta que ocupe media
 * pantalla ni que dure 4,5 s como un aviso de error.
 */
function avisoRapido(mensaje: string) {
  const el = document.createElement('div');
  el.className = 'aviso rapido';
  el.textContent = mensaje;
  marco.appendChild(el);
  setTimeout(() => {
    if (el.parentElement) el.parentElement.removeChild(el);
  }, 1800);
}

/* ------------------------------------------------------------ menú lateral */

type Destino = { clave: string; etiqueta: string; icono: string; ir: () => void };

let bibliotecas: { id: number; name: string; kind: string }[] = [];
let temporizadorHeroe = 0;
/** Vuelve a poner en marcha la rotación del destacado, si la pantalla la tiene. */
let rotarHeroe: (() => void) | null = null;
/** Cuándo se tocó el mando por última vez; el héroe no rota encima. */
let ultimaTecla = 0;
document.addEventListener('keydown', () => { ultimaTecla = Date.now(); }, true);

/**
 * La última portada pintada y por dónde iba el foco.
 *
 * Volver de una ficha volvía a pedir `/api/home`, y como las filas de cada
 * biblioteca son al azar, salía OTRA portada con el foco en «Ver ficha»: se
 * perdía el sitio cada vez. Cinco minutos de vigencia, como en el móvil.
 */
type DatosPortada = { hero: Titulo[]; rows: { key: string; title: string; kind: string; items: Titulo[] }[] };
let portadaGuardada: { datos: DatosPortada; cuando: number } | null = null;
/** Reciente, y sin que se haya cambiado nada desde entonces: tras marcar una vista seguía saliendo en «Continuar viendo». */
const portadaVale = () => Boolean(portadaGuardada && portadaGuardada.cuando > ultimoCambio() && Date.now() - portadaGuardada.cuando < VIGENCIA_PORTADA_MS);
let focoPortada: string | null = null;
/** En qué fila (por su título: el número cambia si desaparece otra) y en qué puesto estaba. */
let filaPortada = '';
let puestoPortada = 0;
const VIGENCIA_PORTADA_MS = 5 * 60_000;

/** Quién es el perfil de esta sesión; lo que decide si sale «Eliminar». */
let soyAdmin = false;
let perfilInfantil = false;

/** El reproductor de la película que se está viendo ahora, si hay alguna. */
let reproductorActivo: Reproductor | null = null;

/** La última saga abierta y la última tarjeta pulsada en Buscar: para volver ahí. */
let focoSaga: string | null = null;
let focoBuscar: string | null = null;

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

function destinosBase(): Destino[] {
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
function ajustarMenu() {
  const menu = marco.querySelector<HTMLElement>('[data-menu]');
  if (!menu) return;
  const foco = actual();
  const dentro = !!(foco && foco.closest('[data-menu]'));
  if (dentro) menu.classList.add('abierto');
  else menu.classList.remove('abierto');
}

/** El menú pintado ahora (sin marcar ninguna sección): si no cambia, se deja puesto. */
let menuPintado = '';
/** La sección marcada en el menú. Una ficha o una persona no la cambian: se sigue «dentro» de donde se vino. */
let seccionMenu = 'inicio';
/** Qué se está viendo, para animar solo al cambiar de pantalla y no al repintar la misma. */
let vistaPintada = '';
let esperaCargando = 0;

const conMovimiento = () => ajustes().rendimiento !== 'rapido';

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
function pintar(activa: string | null, contenido: string, provisional = false) {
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
function pintarCargando(activa: string | null) {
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

/*
 * La vuelta de la ficha: el cartel, que al abrirla vino hacia delante, regresa a su hueco en la lista. Lo pide Atrás en la
 * ficha (`cartelDeVuelta`) y lo hace la pantalla siguiente si el foco cae en esa misma tarjeta.
 */
let cartelDeVuelta: { id: number; hasta: number } | null = null;

function aterrizarCartel() {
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
function atrasHaciaMenu(): boolean {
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

/* --------------------------------------------------- volver donde estabas */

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
let idActual = '';
/** De dónde se vino a la pantalla de ahora. */
let volverDesde: (() => void) | null = null;

let audioTema: HTMLAudioElement | null = null;

function pararTemaMusical() {
  if (audioTema) {
    audioTema.pause();
    audioTema.src = '';
    audioTema = null;
  }
}

function reproducirTemaMusical(id: number) {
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
let turnoPantalla = 0;

function entrarEn(id: string, comoVolverAqui: () => void) {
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
const adelantos: Record<string, { cuando: number; datos: Promise<unknown> }> = {};
function adelantar<T>(clave: string, traer: () => Promise<T>) {
  const datos = traer();
  datos.catch(() => { delete adelantos[clave]; });
  Object.keys(adelantos).forEach((k) => delete adelantos[k]);
  adelantos[clave] = { cuando: Date.now(), datos };
}
/** Lo adelantado, si es de hace poco y nada ha cambiado desde entonces. Se usa una sola vez. */
function adelantado<T>(clave: string): Promise<T> | null {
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
let apartada: Apartada | null = null;
let entradaEn = 0;
/** Pide lo de la lista otra vez y devuelve cómo aplicarlo en el sitio; esa función dice `false` si hay que repintarla. */
let refrescarLista: (() => Promise<() => boolean>) | null = null;

/** La pantalla de ahora, si es una lista que se puede dejar debajo de una ficha. */
function listaDeAhora(): Apartada | null {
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
function apartar(p: Apartada) {
  window.clearInterval(temporizadorHeroe);
  if (observador) { observador.disconnect(); observador = null; }
  const contenido = p.raiz.querySelector('.contenido');
  if (contenido) contenido.classList.remove('saliendo', 'transicion-saliendo', 'entra', 'entra-abajo', 'entra-arriba');
  p.raiz.classList.add('apartada');
  const nueva = document.createElement('div');
  nueva.className = 'raiz';
  document.body.insertBefore(nueva, p.raiz.nextSibling);
  marco = nueva;
  usarRaiz(nueva);
  menuPintado = '';
  apartada = p;
}

function soltarApartada() {
  if (!apartada) return;
  document.body.removeChild(apartada.raiz);
  apartada = null;
}

/** Vuelve a la lista tal como estaba. Vale también antes de haberla apartado (Atrás mientras se abría la ficha). */
function volverALista(p: Apartada) {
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
  seccionMenu = p.seccion;
  vistaPintada = p.vista;
  seccionAlSalir = '';
  menuPintado = p.menu;
  if (vieja !== p.raiz) {
    apartada = null;
    p.raiz.classList.remove('apartada');
    marco = p.raiz;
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
  if (p.rotar) { rotarHeroe = p.rotar; p.rotar(); }
  if (cartelDeVuelta) aterrizarCartel();
  ponerListaAlDia(p);
}

/** Trabaja un momento sobre la lista de debajo como si fuera la pantalla de ahora. Todo seguido, sin esperas dentro. */
function conLaLista(p: Apartada, hacer: () => boolean): boolean {
  const ahora = { marco, nav: guardarNav(), id: idActual };
  marco = p.raiz;
  usarRaiz(marco);
  idActual = p.id;
  p.nav();
  const bien = hacer();
  p.nav = guardarNav();
  marco = ahora.marco;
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
function prepararLaVuelta() {
  if (apartada) ponerListaAlDia(apartada);
  else if (prepararVuelta) prepararVuelta();
}

/** Pasa a una tarjeta ya puesta lo que puede haber cambiado de su título: visto y por dónde se va. */
function repasarTarjeta(el: HTMLElement, t: Titulo) {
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
const posiciones: Record<string, PosicionRejilla> = {};

/* ------------------------------------------------------------- tarjetas */

function tarjeta(t: Titulo): string {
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

const filaHtml = (titulo: string, items: Titulo[], clase = '') =>
  '<section class="fila' + (clase ? ' ' + clase : '') + '" data-bloque><h2>' + esc(titulo) + '</h2>' +
  '<div class="carrusel" data-carrusel><div class="pista">' + items.map(tarjeta).join('') + '</div></div></section>';

/**
 * Marca las que ya tienen manejador: las rejillas grandes se van completando
 * por paginas y sin la marca cada pagina nueva volvia a enganchar un `click`
 * mas a todas las anteriores.
 */
function conectarTarjetas() {
  marco.querySelectorAll<HTMLElement>('.tarjeta:not([data-lista])').forEach((el) => {
    el.setAttribute('data-lista', '1');
    el.addEventListener('click', () => {
      // Para volver aquí mismo desde la ficha.
      if (idActual === 'portada') {
        focoPortada = el.getAttribute('data-id');
        const fila = el.closest('.fila');
        filaPortada = (fila && fila.querySelector('h2')!.textContent) || '';
        puestoPortada = el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0;
      }
      if (idActual === 'buscar') focoBuscar = el.getAttribute('data-id');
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
function dibujarFilas(foco: HTMLElement) {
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

/* ------------------------------------------------------ carga de imágenes */

let observador: IntersectionObserver | null = null;

/*
 * Las carátulas se enseñan de tres en tres por fotograma y ya descodificadas. Al bajar deprisa llegaban ocho a la vez y las
 * ocho se descodificaban y abrían su fundido en el mismo fotograma.
 */
const porPoner: HTMLImageElement[] = [];
let poniendo = false;
function ponerSiguientes() {
  for (let n = 0; n < 3 && porPoner.length; n++) {
    const img = porPoner.shift() as HTMLImageElement;
    // Fuera de la pantalla, sin fundido: no se ve y era una animación más encima del desplazamiento.
    const r = img.getBoundingClientRect();
    if (r.top > 1080 || r.bottom < 0 || r.left > 1920 || r.right < 0) img.classList.add('directa');
    img.classList.add('puesta');
  }
  if (porPoner.length) requestAnimationFrame(ponerSiguientes);
  else poniendo = false;
}
function ponerCaratula(img: HTMLImageElement) {
  const lista = () => {
    porPoner.push(img);
    if (!poniendo) { poniendo = true; requestAnimationFrame(ponerSiguientes); }
  };
  if (typeof img.decode === 'function') img.decode().then(lista, lista);
  else lista();
}

/** Pide una carátula que aún no se había pedido. */
function pedirCaratula(img: HTMLImageElement) {
  const src = img.getAttribute('data-src');
  if (!src) return;
  // La clase se pone al cargar, no antes: si se pusiera ya, el fundido correria con el hueco vacio y la caratula seguiria
  // apareciendo de golpe al final.
  img.onload = () => ponerCaratula(img);
  img.onerror = () => img.classList.add('puesta');
  img.src = src;
  img.removeAttribute('data-src');
  // Ya estaba en la cache del navegador: sin fundido, directa, que es lo que hace que volver a una biblioteca se sienta
  // instantaneo.
  if (img.complete) img.classList.add('puesta');
}

/** Suma al observador las carátulas de unas tarjetas recién añadidas, sin volver a empezar con las demás. */
function observarNuevas(tarjetas: HTMLElement[]) {
  if (!observador) { observarImagenes(); return; }
  tarjetas.forEach((el) => {
    const img = el.querySelector<HTMLImageElement>('img[data-src]');
    if (!img) return;
    observador!.observe(img);
    const u = img.getAttribute('data-src');
    if (u && !pedidas[u]) cola.push(u);
  });
  window.clearTimeout(arranqueCola);
  arranqueCola = window.setTimeout(siguienteDeLaCola, 1000);
}

/**
 * Una portada puede traer 180 carátulas. Cargarlas todas de golpe ahoga a la
 * tele; así solo se piden las que están a punto de verse, y el desplazamiento
 * se mantiene suave.
 */
function observarImagenes() {
  if (!('IntersectionObserver' in window)) {
    marco.querySelectorAll<HTMLImageElement>('img[data-src]').forEach((img) => {
      img.onload = () => img.classList.add('puesta');
      img.onerror = () => img.classList.add('puesta');
      img.src = img.getAttribute('data-src') || '';
      img.removeAttribute('data-src');
    });
    return;
  }

  if (observador) observador.disconnect();
  observador = new IntersectionObserver(
    (entradas) => {
      entradas.forEach((entrada) => {
        if (!entrada.isIntersecting) return;
        const img = entrada.target as HTMLImageElement;
        pedirCaratula(img);
        observador!.unobserve(img);
      });
    },
    { rootMargin: '900px 600px' },
  );

  marco.querySelectorAll<HTMLImageElement>('img[data-src]').forEach((img) => observador!.observe(img));
  precargar();
}

/*
 * Precarga de caratulas.
 *
 * El observador solo pide la imagen cuando esta a punto de verse, y en una
 * rejilla de 1372 titulos eso significa esperar en cada pantallazo. Aqui se
 * piden todas las de la pantalla en segundo plano, de cuatro en cuatro y
 * empezando un segundo despues de pintar, para no competir con las que se ven.
 *
 * El servidor las manda con `Cache-Control` de treinta dias, asi que basta con
 * que el navegador las haya pedido una vez; ademas se guarda la referencia a las
 * ultimas 150 `Image` para que no las descarte enseguida. Mas no: una caratula
 * de 320 px descomprimida ocupa medio mega, y la memoria de esta tele no da
 * para guardar la biblioteca entera abierta.
 */
const pedidas: Record<string, boolean> = {};
const retenidas: HTMLImageElement[] = [];
let cola: string[] = [];
let enVuelo = 0;
let arranqueCola = 0;

function siguienteDeLaCola() {
  while (enVuelo < 4 && cola.length) {
    const url = cola.shift() as string;
    if (pedidas[url]) continue;
    pedidas[url] = true;
    enVuelo++;
    const img = new Image();
    const fin = () => {
      enVuelo--;
      siguienteDeLaCola();
    };
    img.onload = fin;
    img.onerror = fin;
    img.src = url;
    retenidas.push(img);
    if (retenidas.length > 150) retenidas.shift();
  }
}

/**
 * Suelta lo que la precarga tenga cogido.
 *
 * Al empezar una pelicula: la cola seguia pidiendo caratulas de la pantalla
 * anterior mientras el video arrancaba —mas peticiones y mas imagenes que
 * descodificar justo en el peor momento— y las 150 `Image` retenidas ocupan
 * memoria de video que la tele necesita para otra cosa.
 */
function soltarPrecarga() {
  cola = [];
  window.clearTimeout(arranqueCola);
  retenidas.length = 0;
  if (observador) {
    observador.disconnect();
    observador = null;
  }
}

function precargar() {
  const urls: string[] = [];
  marco.querySelectorAll<HTMLImageElement>('img[data-src]').forEach((img) => {
    const u = img.getAttribute('data-src');
    if (u && !pedidas[u]) urls.push(u);
  });
  // La cola se reemplaza: al cambiar de pantalla, lo de la anterior ya no sirve.
  cola = urls;
  window.clearTimeout(arranqueCola);
  arranqueCola = window.setTimeout(siguienteDeLaCola, 1000);
}

/* ------------------------------------------------------------- portada */

async function pantallaPortada(volviendo = false) {
  entrarEn('portada', () => void pantallaPortada(true));
  const turno = turnoPantalla;

  let datos: DatosPortada;
  const guardada = volviendo && portadaVale() ? portadaGuardada!.datos : null;
  if (guardada) {
    datos = guardada;
  } else {
    pintarCargando('inicio');
    try {
      datos = await ((volviendo && adelantado<DatosPortada>('portada')) || api.portada());
      if (turno !== turnoPantalla) return;
      portadaGuardada = { datos, cuando: Date.now() };
      guardarPortada(localStorage, datos, bibliotecas);
      publicarVistaPrevia(datos.rows);
    } catch (e) {
    if (turno !== turnoPantalla) return;
    if ((e as { status?: number }).status === 401) {
      olvidarToken();
      void pantallaConexion();
      return;
    }
    /*
     * El servidor puede estar reiniciándose: el vigilante lo levanta en menos
     * de un minuto. Antes la app se quedaba con el cartel puesto para siempre y
     * había que salir y volver a entrar; ahora vuelve a intentarlo sola.
     */
    pintar(
      'inicio',
      '<div class="vacio">No se pudo conectar con el servidor.<br>' +
        '<span class="dato" data-reintento>Reintentando…</span>' +
        '<div class="acciones" data-bloque><button class="boton" data-nav data-ahora>Reintentar ahora</button>' +
        '<button class="boton" data-nav data-otro-servidor>Cambiar de servidor</button></div></div>',
    );
    enfocar(marco.querySelector<HTMLElement>('[data-ahora]'));
    const ahora = marco.querySelector<HTMLElement>('[data-ahora]');
    if (ahora) ahora.addEventListener('click', () => void pantallaPortada());
    const otro = marco.querySelector<HTMLElement>('[data-otro-servidor]');
    if (otro) otro.addEventListener('click', () => pantallaServidor());
    window.setTimeout(() => {
      // Si ya se ha ido a otra pantalla, no se molesta a nadie.
      if (marco.querySelector('[data-reintento]')) void pantallaPortada();
    }, 6000);
    return;
    }
  }

  const heroes = datos.hero.slice(0, 6);
  heroes.forEach(anotarSello);
  let html = '';

  if (heroes.length) {
    html +=
      '<div class="heroe" data-bloque data-heroe>' +
      heroes
        .map((h, i) =>
          '<div class="heroe-fondo' + (i === 0 ? ' visible' : '') + '" data-fondo="' + i + '">' +
          // 1280 y no 1920: preparar la imagen al empezar cada fundido es la mitad
          // del parón que queda (medido el 07/10 en la QN93A: 155-211 ms a 1920,
          // 126-165 a 1280). Va bajo los velos, la diferencia de nitidez no se ve.
          (h.has_fanart ? '<img src="' + imagen.fondo(h.id, 1280) + '" alt="">' : '') +
          '</div>',
        )
        .join('') +
      '<div class="velo-izq"></div><div class="velo-abajo"></div>' +
      '<div class="heroe-texto" data-heroe-texto></div>' +
      '<div class="puntos" data-puntos>' +
      heroes.map((_, i) => '<span class="punto' + (i === 0 ? ' activo' : '') + '"></span>').join('') +
      '</div></div>';
  }

  /*
   * Primero las filas que se ven y alguna más; el resto, de una en una con la pantalla ya puesta. Colocar de golpe las 240
   * tarjetas era el parón al volver a la portada (0,3-0,5 s en la QN93A). Se añaden por debajo: nada de lo puesto se mueve.
   */
  let filas = datos.rows.filter((f) => f.items.length);
  const tiene = (f: { items: Titulo[] } | undefined) => Boolean(f && f.items.some((t) => String(t.id) === focoPortada));
  // La misma película puede estar en varias filas: se vuelve a la fila de la que se salió, aunque ella ya no esté (al
  // marcarla vista se va de «Continuar viendo»).
  const suFila = filas.findIndex((f) => f.title === filaPortada);
  const filaFoco = !volviendo || !focoPortada ? -1 : suFila >= 0 ? suFila : filas.findIndex(tiene);
  const primeras = Math.max(0, filaFoco) + 4;
  filas.slice(0, primeras).forEach((f) => { html += filaHtml(f.title, f.items); });

  pintar('inicio', html);
  conectarTarjetas();
  prepararVuelta = () => { if (!portadaVale()) adelantar('portada', () => api.portada()); };
  const lienzoPortada = marco.querySelector<HTMLElement>('[data-lienzo]');
  const miRaiz = marco;
  const ponerFila = (n: number) => {
    if (n >= filas.length || !lienzoPortada || !lienzoPortada.isConnected) return;
    // Con una ficha encima se espera: aquí todo se mide y se conecta en la pantalla de ahora.
    if (marco !== miRaiz) { window.setTimeout(() => ponerFila(n), 400); return; }
    lienzoPortada.insertAdjacentHTML('beforeend', filaHtml(filas[n].title, filas[n].items));
    conectarTarjetas();
    const nuevas = Array.prototype.slice.call(lienzoPortada.lastElementChild!.querySelectorAll('.tarjeta')) as HTMLElement[];
    indexarAdemas(nuevas);
    const foco = actual();
    if (foco) dibujarFilas(foco);
    observarNuevas(nuevas);
    window.setTimeout(() => ponerFila(n + 1), 50);
  };
  window.setTimeout(() => ponerFila(primeras), 500);

  // Las filas que no han cambiado se dejan; las demás se rehacen, y el foco sigue en su título o, si se fue, en su puesto.
  refrescarLista = () => api.portada().then((nuevos) => () => {
    portadaGuardada = { datos: nuevos, cuando: Date.now() };
    guardarPortada(localStorage, nuevos, bibliotecas);
    publicarVistaPrevia(nuevos.rows);
    if (!lienzoPortada) return false;
    const foco = actual();
    const suFila = foco ? foco.closest<HTMLElement>('.fila') : null;
    const puestas = [].slice.call(lienzoPortada.querySelectorAll('.fila')) as HTMLElement[];
    const nFila = suFila ? puestas.indexOf(suFila) : -1;
    const idFoco = foco ? foco.getAttribute('data-id') : null;
    const puesto = suFila && foco && foco.parentElement ? Array.prototype.indexOf.call(foco.parentElement.children, foco) : 0;
    const huella = (f: { title: string; items: Titulo[] }) => f.title + JSON.stringify(f.items);
    const antes = filas.map(huella);
    filas = nuevos.rows.filter((f) => f.items.length);
    let cambios = 0;
    const quedan = filas.map((f) => {
      const n = antes.indexOf(huella(f));
      if (n >= 0 && puestas[n]) return puestas[n];
      cambios++;
      const molde = document.createElement('div');
      molde.innerHTML = filaHtml(f.title, f.items);
      return molde.firstElementChild as HTMLElement;
    });
    if (!cambios && quedan.length === puestas.length && quedan.every((el, n) => el === puestas[n])) return true;
    puestas.forEach((el) => { if (quedan.indexOf(el) < 0) lienzoPortada.removeChild(el); });
    // `insertBefore` solo donde el orden no coincide: mover un nodo que ya está en su sitio lo recoloca entero.
    let sigue = lienzoPortada.querySelector('.fila');
    quedan.forEach((el) => {
      if (el === sigue) { sigue = el.nextElementSibling; return; }
      lienzoPortada.insertBefore(el, sigue);
    });
    conectarTarjetas();
    indexar();
    if (!foco || foco.isConnected) { if (foco) enfocar(foco); return true; }
    const contenido = marco.querySelector('.contenido');
    if (contenido) {
      contenido.classList.add('quieto');
      window.setTimeout(() => contenido.classList.remove('quieto'), 60);
    }
    const mismaPorTitulo = quedan.filter((el, n) => filas[n].title === ((suFila && suFila.querySelector('h2')!.textContent) || ''))[0];
    const fila = mismaPorTitulo || quedan[Math.min(Math.max(0, nFila), quedan.length - 1)];
    const suyas = fila ? ([].slice.call(fila.querySelectorAll('.tarjeta')) as HTMLElement[]) : [];
    enfocar(suyas.filter((el) => el.getAttribute('data-id') === idFoco)[0] || suyas[Math.min(puesto, suyas.length - 1)] ||
      marco.querySelector<HTMLElement>('[data-heroe] [data-nav]') || enfocables()[0]);
    // Sus carátulas, ya: el observador no trabaja con la portada debajo de la ficha.
    marco.querySelectorAll<HTMLImageElement>('.fila .tarjeta:not(.lejos) img[data-src]').forEach(pedirCaratula);
    return true;
  });

  if (heroes.length) montarHeroe(heroes);
  // Al volver, a la tarjeta en la que se estaba; si ya no está, al héroe.
  const enFila = filaFoco >= 0 ? marco.querySelectorAll('.fila')[filaFoco].querySelectorAll<HTMLElement>('.tarjeta') : null;
  const deAntes = enFila
    ? [].slice.call(enFila).filter((el: HTMLElement) => el.getAttribute('data-id') === focoPortada)[0] || enFila[Math.min(puestoPortada, enFila.length - 1)]
    : null;
  enfocar(deAntes || marco.querySelector<HTMLElement>('[data-heroe] [data-nav]') || enfocables()[0]);

  alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
}

/**
 * El héroe rota entre varias películas. El texto se reescribe en su sitio para
 * no rehacer los fondos, que ya están cargados y solo se cruzan con opacidad.
 */
function montarHeroe(heroes: Titulo[]) {
  let indice = 0;

  /*
   * El bloque (y sus botones) se crea una vez; en cada cambio solo se cambian
   * logo, datos y sinopsis. Antes se rehacía entero con `innerHTML` y había
   * que volver a medir los 260 enfocables y recolocar el foco: medido en la
   * QN93A el 07/10, cada cambio costaba un parón de ~200 ms. Los botones no se
   * mueven aunque cambie el alto del texto, porque el bloque va anclado abajo,
   * así que el índice de navegación sigue valiendo.
   */
  const precargarLogo = (h: Titulo) => {
    if (!h.has_logo) return;
    const im = new Image();
    im.src = imagen.logo(h.id, 520);
    if (im.decode) im.decode().catch(() => { /* ya se cargará al mostrarlo */ });
  };

  const pintarTexto = () => {
    const h = heroes[indice];
    const caja = marco.querySelector<HTMLElement>('[data-heroe-texto]');
    if (!caja) return;

    if (!caja.querySelector('[data-heroe-ver]')) {
      caja.innerHTML =
        '<div data-heroe-cabecera></div><div class="heroe-meta" data-heroe-meta></div>' +
        '<div class="heroe-sinopsis" data-heroe-sinopsis></div>' +
        '<button class="boton primario" data-nav data-heroe-ver>Ver ficha</button>' +
        '<button class="boton" data-nav data-heroe-anterior>Anterior</button>' +
        '<button class="boton" data-nav data-heroe-siguiente>Siguiente</button>';
      const ver = caja.querySelector<HTMLElement>('[data-heroe-ver]');
      if (ver) ver.addEventListener('click', () => void pantallaFicha(heroes[indice].id));
      const ant = caja.querySelector<HTMLElement>('[data-heroe-anterior]');
      if (ant) ant.addEventListener('click', () => cambiar((indice - 1 + heroes.length) % heroes.length));
      const sig = caja.querySelector<HTMLElement>('[data-heroe-siguiente]');
      if (sig) sig.addEventListener('click', () => cambiar((indice + 1) % heroes.length));
      indexar();
    }

    const cabecera = caja.querySelector<HTMLElement>('[data-heroe-cabecera]');
    if (cabecera) {
      cabecera.innerHTML = h.has_logo
        ? '<img class="heroe-logo" src="' + imagen.logo(h.id, 520) + '" alt="">'
        : '<h1 class="heroe-titulo">' + esc(h.title) + '</h1>';
    }
    const meta = caja.querySelector<HTMLElement>('[data-heroe-meta]');
    if (meta) {
      meta.innerHTML =
        [h.year, h.runtime ? Math.round(h.runtime) + ' min' : '', h.library_name].filter(Boolean).join('  ·  ') +
        (h.rating ? '  ·  <span class="nota">★ ' + h.rating.toFixed(1) + '</span>' : '');
    }
    const sinopsis = caja.querySelector<HTMLElement>('[data-heroe-sinopsis]');
    if (sinopsis) {
      sinopsis.textContent = h.plot || '';
      sinopsis.style.display = h.plot ? '' : 'none';
    }

    // El del siguiente, ya cargado y descodificado para cuando le toque.
    if (heroes.length > 1) precargarLogo(heroes[(indice + 1) % heroes.length]);
  };

  /*
   * En dos tiempos. Medido en la QN93A el 07/10: preparar la imagen nueva
   * (~100 ms) y redibujar el texto (~50-100 ms) son trabajo de la GPU que no
   * se puede quitar, y caían en el primer fotograma del fundido: se veía como
   * un tirón. Primero se cambia el texto y se deja la imagen siguiente a
   * opacidad casi nula (`preparando`), que obliga a prepararla con la pantalla
   * quieta; el fundido empieza después, con todo listo.
   */
  let preparacion = 0;
  const cambiar = (nuevo: number) => {
    indice = nuevo;
    const fondos = marco.querySelectorAll<HTMLElement>('[data-fondo]');
    const siguiente = fondos[indice];
    pintarTexto();
    marco.querySelectorAll<HTMLElement>('[data-puntos] .punto').forEach((el, i) => {
      if (i === indice) el.classList.add('activo');
      else el.classList.remove('activo');
    });
    if (siguiente) siguiente.classList.add('preparando');
    window.clearTimeout(preparacion);
    preparacion = window.setTimeout(() => {
      fondos.forEach((el, i) => {
        el.classList.remove('preparando');
        if (i === indice) el.classList.add('visible');
        else el.classList.remove('visible');
      });
    }, 350);
  };

  pintarTexto();
  window.clearInterval(temporizadorHeroe);
  // Rota siempre: pausarlo cuando el foco estaba en el héroe significaba no
  // rotar nunca, porque ahí es donde arranca el foco al abrir la portada.
  // `pintarTexto` vuelve a colocar el foco en el mismo botón tras el cambio.
  //
  // Pero no mientras se usa el mando: cada cambio repinta el texto y abre un
  // fundido a pantalla completa, y cayendo en mitad de la navegación se veía
  // como un tirón. Se espera a que el mando lleve un rato quieto.
  rotarHeroe = () => {
    window.clearInterval(temporizadorHeroe);
    if (!ajustes().heroeRotar) return;
    temporizadorHeroe = window.setInterval(() => {
      if (Date.now() - ultimaTecla < 4000) return;
      cambiar((indice + 1) % heroes.length);
    }, ajustes().heroeSegundos * 1000);
  };
  rotarHeroe();
}

/* ---------------------------------------------------------- rejilla común */

/** Pasa a la rejilla puesta lo que haya cambiado de estos títulos; `false` si la lista ya no es la misma. */
let repasarRejilla: ((nuevos: Titulo[], desde: number, total: number) => boolean) | null = null;

/** Cuantos titulos se piden de una vez. Peliculas tiene 1372. */
const PAGINA = 120;

type Letra = { letra: string; offset: number };

/**
 * `base` es el offset de la primera tarjeta pintada: 0 salvo tras saltar a una
 * letra, que la lista empieza ahi. `letras` es el abecedario del borde derecho.
 */
type MasTitulos = { total: number; traer: (offset: number) => Promise<Titulo[]>; base?: number; letras?: Letra[] };

function pantallaRejilla(
  activa: string,
  titulo: string,
  subtitulo: string,
  items: Titulo[],
  mas?: MasTitulos,
  barraHtml?: string,
  alMontarBarra?: (el: HTMLElement) => void,
) {
  const letras = mas && mas.letras && mas.letras.length > 1 ? mas.letras : [];
  const conLetras = letras.length > 0;
  // De entrada, hasta unas filas por debajo de la tarjeta a la que se vuelve; el resto se añade con la pantalla ya puesta.
  const deEntrada = mas ? (posiciones[activa] ? Math.max(0, posiciones[activa].indice - (mas.base || 0)) : 0) + 48 : items.length;
  /*
   * Cabecera FIJA arriba, y debajo la ventana de la rejilla que ocupa todo el
   * espacio vertical restante. «Seguir viendo» solo queda en la portada.
   */
  const cuerpo =
    '<div class="cabecera compacta" data-bloque><h1 class="cat-titulo">' + esc(titulo) + '</h1><span class="cat-sep">—</span><p data-subtitulo>' + esc(subtitulo) + '</p></div>' +
    (barraHtml || '') +
    (items.length
      ? '<div class="rejilla-ventana" data-ventana><div class="rejilla' + (conLetras ? ' con-alfabeto' : '') + '" data-bloque>' +
        items.slice(0, deEntrada).map(tarjeta).join('') + '</div></div>'
      : '<div class="vacio">No hay títulos que coincidan con estos filtros.</div>');

  pintar(activa, cuerpo);
  conectarTarjetas();
  if (alMontarBarra) {
    const barra = marco.querySelector<HTMLElement>('.barra-filtros');
    if (barra) alMontarBarra(barra);
  }

  const ventanaRejilla = marco.querySelector<HTMLElement>('[data-ventana]');
  if (ventanaRejilla) {
    const lienzoFijo = marco.querySelector<HTMLElement>('[data-lienzo]');
    if (lienzoFijo) lienzoFijo.setAttribute('data-fijo', '');
    ajustarVentanaRejilla(ventanaRejilla);
    indexar();
  }

  // Con las tarjetas pequenas el titulo no cabe: el de la enfocada sale entero en
  // la cabecera, con su ano. Vuelve a la cuenta cuando el foco sale de la rejilla.
  const subtituloEl = marco.querySelector<HTMLElement>('[data-subtitulo]');
  if (subtituloEl) {
    alEnfocar((el) => {
      const t = el.classList.contains('tarjeta') ? el : null;
      if (!t) { subtituloEl.textContent = subtitulo; return; }
      const tit = t.getAttribute('data-title') || t.querySelector('.nombre')?.textContent || '';
      const anyo = t.getAttribute('data-year') || t.querySelector('.anyo')?.textContent || '';
      subtituloEl.innerHTML = esc(tit) + (anyo ? ' <span class="sub-anyo">(' + esc(anyo) + ')</span>' : '');
    });
  }

  /*
   * El abecedario va en `.contenido`, no en el lienzo: el lienzo se desplaza y
   * la franja tiene que quedarse quieta en el borde. Solo salen las letras que
   * existen, que en una biblioteca de 55 series son 18 y no 27.
   */
  const base0 = mas && mas.base ? mas.base : 0;
  const enTitulo = posiciones[activa] ? posiciones[activa].indice : base0;
  const letraActiva = letras.filter((l) => l.offset <= enTitulo).pop() || letras[0];
  if (conLetras) {
    const contenido = marco.querySelector<HTMLElement>('.contenido');
    if (contenido) {
      contenido.insertAdjacentHTML(
        'beforeend',
        '<div class="alfabeto" data-alfabeto>' +
          letras
            .map((l) => '<div class="letra' + (l === letraActiva ? ' activa' : '') + '" data-nav data-letra="' + esc(l.letra) + '">' + esc(l.letra) + '</div>')
            .join('') +
          '</div>',
      );
      indexar();
    }
  }

  // Si ya se había estado aquí, se vuelve a la misma tarjeta.
  const guardado = posiciones[activa];
  const volverA = guardado
    ? marco.querySelector<HTMLElement>('.rejilla .tarjeta[data-id="' + guardado.foco + '"]') ||
      // Ese título ya no está (borrado, o visto con el filtro de no vistos): el que ocupa su sitio.
      (mas ? marco.querySelectorAll<HTMLElement>('.rejilla .tarjeta')[guardado.indice - base0] || null : null)
    : null;
  const enBarra = actual() && actual()!.closest('.barra-filtros');
  if (!enBarra) {
    if (guardado && volverA && ventanaRejilla) situarEnVentana(ventanaRejilla, volverA, guardado.altura);
    enfocar(volverA || marco.querySelector<HTMLElement>('.rejilla [data-nav]') || marco.querySelector<HTMLElement>('.barra-filtros [data-nav]') || marco.querySelector<HTMLElement>('.opcion.activa'));
  }

  /*
   * Carga por paginas.
   *
   * Antes se pedian 120 titulos y ahi se acababa la rejilla: «Peques» tiene 188
   * y «Películas» 1372, asi que la mitad de la biblioteca no existia para la
   * tele —de ahi que Peques terminase en «Merlín el encantado»—. Ahora, cuando
   * el foco se acerca al final de lo cargado, se pide el trozo siguiente y se
   * anade. Pintar los 1372 de golpe llenaria la pantalla de nodos que la tele
   * no mueve bien; asi el DOM crece solo hasta donde se ha llegado mirando.
   */
  const rejilla = marco.querySelector<HTMLElement>('.rejilla');
  let base = base0;
  let columnas = 0;

  /*
   * Solo se dibujan las tarjetas de alrededor del foco (siete filas por cada lado); las demás dejan su hueco, del mismo
   * tamaño. Con mil carátulas puestas, cada pulsación al fondo de Películas repintaba la lista entera: medido el 22/12/2026
   * en el PC con el procesador frenado, fotogramas de 100 ms. Así cuesta lo mismo en la fila 5 que en la 200.
   */
  let verDesde = -1;
  let verHasta = -1;
  const dibujarCerca = (todas = false) => {
    if (!rejilla || !ventanaRejilla) return;
    const foco = actual();
    const i = foco ? Array.prototype.indexOf.call(rejilla.children, foco) : -1;
    if (i < 0) return;
    const desde = Math.max(0, i - 42);
    const hasta = i + 42;
    const poner = (a: number, b: number) => {
      for (let n = Math.max(0, a); n <= b && n < rejilla.children.length; n++) {
        const lejos = n < desde || n > hasta;
        const el = rejilla.children[n] as HTMLElement;
        if (el.classList.contains('lejos') !== lejos) el.classList.toggle('lejos', lejos);
        // Las tres filas de cada lado se piden ya. El observador no las ve hasta que asoman: el margen no cuenta dentro de
        // una ventana que recorta. (La precarga suele llegar antes: a los 0,25 s no se midió ninguna vacía ni antes ni ahora.)
        if (Math.abs(n - i) <= 24) {
          const img = el.querySelector<HTMLImageElement>('img[data-src]');
          if (img) pedirCaratula(img);
        }
      }
    };
    if (todas || verDesde < 0) poner(0, rejilla.children.length - 1);
    else if (desde !== verDesde || hasta !== verHasta) { poner(verDesde, verHasta); poner(desde, hasta); }
    verDesde = desde;
    verHasta = hasta;
  };
  dibujarCerca(true);

  const miRaiz = marco;
  repasarRejilla = (nuevos, desde, total) => {
    if (!rejilla || total !== (mas ? mas.total : items.length)) return false;
    for (let n = 0; n < nuevos.length; n++) {
      const el = rejilla.children[desde + n - base] as HTMLElement | undefined;
      if (!el) continue;
      if (Number(el.getAttribute('data-id')) !== nuevos[n].id) return false;
      repasarTarjeta(el, nuevos[n]);
    }
    return true;
  };

  const apuntarSitio = () => {
    dibujarCerca();
    const foco = actual();
    if (!foco || !rejilla || !rejilla.contains(foco)) return;
    const id = Number(foco.getAttribute('data-id'));
    if (!id) return;
    if (!columnas) {
      const arriba = (rejilla.children[0] as HTMLElement).offsetTop;
      while (columnas < rejilla.children.length && (rejilla.children[columnas] as HTMLElement).offsetTop === arriba) columnas++;
    }
    const indice = base + Array.prototype.indexOf.call(rejilla.children, foco);
    posiciones[activa] = { foco: id, base, indice, columnas, altura: alturaEnVentana(rejilla, foco) };
  };

  if (!mas || !rejilla) {
    alPulsar((tecla) => {
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) return atrasHaciaMenu();
      // Favoritos, «Ver más tarde» y las sagas también vuelven a su tarjeta.
      window.setTimeout(apuntarSitio, 0);
      return false;
    });
    return;
  }

  let cargados = base + Math.min(items.length, deEntrada);
  let cargando = false;
  let porAnadir = items.slice(deEntrada);

  // De 24 en 24 y no las 120 de golpe: crear, medir y observar una página entera caía en un solo fotograma.
  const anadirTrozo = () => {
    // Con una ficha encima se espera: aquí todo se mide y se conecta en la pantalla de ahora.
    if (marco !== miRaiz) { if (rejilla.isConnected) window.setTimeout(anadirTrozo, 400); return; }
    const trozo = porAnadir.splice(0, 24);
    if (!trozo.length || !rejilla.isConnected) return;
    const desde = rejilla.children.length;
    cargados += trozo.length;
    rejilla.insertAdjacentHTML('beforeend', trozo.map(tarjeta).join(''));
    conectarTarjetas();
    // Solo se miden las tarjetas nuevas: volver a medir las 600 anteriores
    // costaba 53 ms y se notaba como un tironcito al bajar.
    const recien: HTMLElement[] = [];
    for (let n = desde; n < rejilla.children.length; n++) recien.push(rejilla.children[n] as HTMLElement);
    indexarAdemas(recien);
    dibujarCerca(true);
    observarNuevas(recien);
    window.setTimeout(anadirTrozo, 40);
  };
  if (porAnadir.length) window.setTimeout(anadirTrozo, 500);

  const traerMas = () => {
    if (cargando || porAnadir.length || cargados >= mas.total) return;
    cargando = true;
    mas
      .traer(cargados)
      .then((nuevos) => {
        cargando = false;
        porAnadir = nuevos;
        anadirTrozo();
      })
      .catch(() => {
        cargando = false;
      });
  };

  /*
   * Saltar a una letra: la lista se rehace desde el offset de esa letra. Pintar
   * desde el principio hasta ahi seria pintar 1.000 tarjetas para llegar a la M,
   * y la tele no las mueve bien; asi el DOM sigue siendo de una pagina. Para ir
   * a lo anterior se vuelve a usar el abecedario.
   */
  const marcarLetra = (l: Letra) => {
    marco.querySelectorAll<HTMLElement>('[data-alfabeto] .letra').forEach((el) => {
      if (el.getAttribute('data-letra') === l.letra) el.classList.add('activa');
      else el.classList.remove('activa');
    });
  };

  /*
   * Hacia arriba tambien se pagina: tras saltar a la M hay que poder subir a la L.
   * Se carga la pagina anterior y se ANADE por encima compensando el
   * desplazamiento, para que la tarjeta enfocada no se mueva. Sin esto, subir
   * desde la primera fila iba a «Seguir viendo», que es lo unico que habia encima.
   */
  const traerAnteriores = () => {
    if (cargando || base <= 0) return;
    cargando = true;
    if (!columnas) apuntarSitio();
    const cuantos = trozoDeArriba(base, columnas, PAGINA);
    const inicio = base - cuantos;
    mas
      .traer(inicio)
      .then((nuevos) => {
        cargando = false;
        const previos = nuevos.slice(0, cuantos);
        // Con una ficha encima, nada: se volverá a pedir al subir.
        if (!previos.length || !rejilla.isConnected || marco !== miRaiz) return;
        anadirPorArriba(rejilla, previos.map(tarjeta).join(''));
        base = inicio;
        dibujarCerca(true);
        conectarTarjetas();
        observarImagenes();
        // Todo lo de debajo ha cambiado de sitio: hay que medir otra vez.
        indexar();
        apuntarSitio();
      })
      .catch(() => {
        cargando = false;
      });
  };

  marco.querySelectorAll<HTMLElement>('[data-alfabeto] .letra').forEach((el) => {
    el.addEventListener('click', () => {
      const l = letras.filter((x) => x.letra === el.getAttribute('data-letra'))[0];
      if (!l || cargando) return;
      cargando = true;
      porAnadir = [];
      // La letra y la pagina anterior a ella: la fila de la letra queda arriba,
      // pero por encima hay titulos a los que subir.
      const inicioPrevia = Math.max(0, l.offset - PAGINA);
      Promise.all([
        mas.traer(l.offset),
        l.offset > 0 ? mas.traer(inicioPrevia) : Promise.resolve([] as Titulo[]),
      ])
        .then(([nuevos, anterior]) => {
          cargando = false;
          if (!nuevos.length || !rejilla.isConnected || marco !== miRaiz) return;
          const previos = anterior.slice(0, l.offset - inicioPrevia);
          base = l.offset - previos.length;
          cargados = l.offset + nuevos.length;
          rejilla.style.transform = '';
          rejilla.innerHTML = previos.concat(nuevos).map(tarjeta).join('');
          conectarTarjetas();
          observarImagenes();
          indexar();
          marcarLetra(l);
          const primera = rejilla.children[previos.length] as HTMLElement | undefined;
          enfocar(primera);
          if (primera && ventanaRejilla) situarFila(ventanaRejilla, primera);
          dibujarCerca(true);
          apuntarSitio();
        })
        .catch(() => {
          cargando = false;
        });
    });
  });

  // Media pagina de margen: pedir con 30 de antelacion llegaba justo y se veia
  // el hueco; con 60, la peticion (113 ms) termina antes de que se llegue.
  const MARGEN_PAGINA = 60;
  const cercaDelFinal = () => {
    const foco = actual();
    if (!foco || !rejilla.contains(foco)) return;
    const tarjetas = rejilla.children;
    for (let i = Math.max(0, tarjetas.length - MARGEN_PAGINA); i < tarjetas.length; i++) {
      if (tarjetas[i] === foco) {
        traerMas();
        return;
      }
    }
  };

  const cercaDelPrincipio = () => {
    const foco = actual();
    if (!foco || !rejilla.contains(foco) || base <= 0) return;
    const tarjetas = rejilla.children;
    for (let i = 0; i < Math.min(tarjetas.length, MARGEN_PAGINA); i++) {
      if (tarjetas[i] === foco) {
        traerAnteriores();
        return;
      }
    }
  };

  alPulsar((tecla) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) return atrasHaciaMenu();
    // El foco lo mueve la navegacion despues de este manejador, asi que la
    // comprobacion se hace cuando ya se ha movido.
    window.setTimeout(() => {
      cercaDelFinal();
      cercaDelPrincipio();
      apuntarSitio();
    }, 0);
    return false;
  });
}

type EstadoFiltrosBiblioteca = {
  sort: string;
  genre: string;
  decade: string;
  quality: string;
  runtime: string;
  studio: string;
  person: number;
  personName: string;
  unwatched: boolean;
  seed?: number;
};

const FILTROS_DEFECTO: EstadoFiltrosBiblioteca = {
  sort: 'title',
  genre: '',
  decade: '',
  quality: '',
  runtime: '',
  studio: '',
  person: 0,
  personName: '',
  unwatched: false,
};

const filtrosPorLib: Record<number, EstadoFiltrosBiblioteca> = {};
function getFiltrosLib(id: number): EstadoFiltrosBiblioteca {
  if (!filtrosPorLib[id]) filtrosPorLib[id] = Object.assign({}, FILTROS_DEFECTO);
  return filtrosPorLib[id];
}

const ETIQUETAS_SORT: Record<string, string> = {
  title: 'Título (A-Z)',
  title_desc: 'Título (Z-A)',
  year_desc: 'Año (recientes)',
  year_asc: 'Año (antiguos)',
  rating_desc: 'Mejor valoradas',
  rating_asc: 'Menor valoración',
  added_desc: 'Añadidas recientemente',
  added_asc: 'Añadidas antiguamente',
  runtime_desc: 'Duración (más largas)',
  runtime_asc: 'Duración (más cortas)',
  size: 'Tamaño (mayor)',
  size_asc: 'Tamaño (menor)',
  random: 'Aleatorio',
};

const ETIQUETAS_DECADA: Record<string, string> = {
  '': 'Todos',
  '2020': '2020s',
  '2010': '2010s',
  '2000': '2000s',
  '1990': '1990s',
  '1980': '1980s',
  '1970': '1970s',
  '<1970': '<1970 (Clásicos)',
};

const ETIQUETAS_CALIDAD: Record<string, string> = {
  '': 'Todas',
  '4k': '4K UHD',
  '1080p': '1080p FHD',
  '720p': '720p HD',
  'sd': 'SD (<720p)',
};

const ETIQUETAS_DURACION: Record<string, string> = {
  '': 'Todas',
  'short': '< 90 min',
  'medium': '90–120 min',
  'long': '> 120 min',
};

function hayFiltrosActivos(f: EstadoFiltrosBiblioteca): boolean {
  return (
    f.sort !== 'title' ||
    !!f.genre ||
    !!f.decade ||
    !!f.quality ||
    !!f.runtime ||
    !!f.studio ||
    f.person > 0 ||
    f.unwatched
  );
}

function abrirDialogoFiltro(
  titulo: string,
  opciones: { clave: string | number; etiqueta: string; count?: number }[],
  seleccionada: string | number,
  alElegir: (clave: string | number, etiqueta: string) => void,
) {
  const anterior = actual();
  const teclasAntes = manejadorActual();

  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML =
    '<div class="panel panel-filtro"><h3>' + esc(titulo) + '</h3>' +
    opciones
      .map(
        (o) =>
          '<button class="linea' + (String(o.clave) === String(seleccionada) ? ' elegida' : '') + '" data-nav data-clave="' + esc(String(o.clave)) + '">' +
          esc(o.etiqueta) +
          (o.count !== undefined ? '<span class="recuento-opcion">' + o.count + '</span>' : '') +
          '</button>',
      )
      .join('') +
    '</div>';
  marco.appendChild(capa);
  indexar();

  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    indexar();
    enfocar(anterior);
    alPulsar(teclasAntes);
  };

  const elegidaEl = capa.querySelector<HTMLElement>('.linea.elegida');
  enfocar(elegidaEl || capa.querySelector<HTMLElement>('.linea[data-nav]'));

  capa.querySelectorAll<HTMLElement>('.linea[data-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      const c = el.getAttribute('data-clave') ?? '';
      const texto = (el.childNodes[0]?.textContent || '').trim();
      cerrar();
      alElegir(c, texto);
    });
  });

  alPulsar((tecla) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      cerrar();
      return true;
    }
    return false;
  });
}

async function pantallaBiblioteca(id: number, nombre: string, enfocarFiltro?: string) {
  entrarEn('lib-' + id, () => void pantallaBiblioteca(id, nombre));
  const turno = turnoPantalla;
  pintarCargando('lib-' + id);
  try {
    const f = getFiltrosLib(id);
    const activos = hayFiltrosActivos(f);
    /** Qué trozo toca según dónde se esté, y cómo se pide: títulos y abecedario a la vez. */
    const peticion = () => {
      const trozo = trozoAlVolver(posiciones['lib-' + id] || null, PAGINA);
      return {
        base: trozo.base,
        clave: 'lib-' + id + JSON.stringify([trozo, f]),
        traer: () => Promise.all([
          api.titulos(id, trozo.base, trozo.cuantos, f),
          f.sort === 'title' ? api.letras(id, f).then((r) => r.letras).catch(() => [] as Letra[]) : Promise.resolve([] as Letra[]),
        ]),
      };
    };
    const p = peticion();
    const base = p.base;
    const [datos, letras] = await (adelantado<[Awaited<ReturnType<typeof api.titulos>>, Letra[]]>(p.clave) || p.traer());
    if (turno !== turnoPantalla) return;
    prepararVuelta = () => { const v = peticion(); adelantar(v.clave, v.traer); };

    const barraHtml =
      '<div class="barra-filtros" data-bloque>' +
      '<button class="chip-filtro' + (f.sort !== 'title' ? ' activo' : '') + '" data-nav data-filtro="sort">' +
        '<span class="chip-k">⇅</span> <span class="chip-v">' + esc(ETIQUETAS_SORT[f.sort] || f.sort) + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.genre ? ' activo' : '') + '" data-nav data-filtro="genre">' +
        '<span class="chip-k">Género:</span> <span class="chip-v">' + esc(f.genre || 'Todos') + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.decade ? ' activo' : '') + '" data-nav data-filtro="decade">' +
        '<span class="chip-k">Año:</span> <span class="chip-v">' + esc(ETIQUETAS_DECADA[f.decade] || f.decade || 'Todos') + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.quality ? ' activo' : '') + '" data-nav data-filtro="quality">' +
        '<span class="chip-k">Calidad:</span> <span class="chip-v">' + esc(ETIQUETAS_CALIDAD[f.quality] || 'Todas') + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.runtime ? ' activo' : '') + '" data-nav data-filtro="runtime">' +
        '<span class="chip-k">Duración:</span> <span class="chip-v">' + esc(ETIQUETAS_DURACION[f.runtime] || 'Todas') + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.studio ? ' activo' : '') + '" data-nav data-filtro="studio">' +
        '<span class="chip-k">Estudio:</span> <span class="chip-v">' + esc(f.studio || 'Todos') + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.person ? ' activo' : '') + '" data-nav data-filtro="person">' +
        '<span class="chip-k">Actor:</span> <span class="chip-v">' + esc(f.personName || 'Todos') + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.unwatched ? ' activo' : '') + '" data-nav data-filtro="unwatched">' +
        '<span class="chip-k">Vistos:</span> <span class="chip-v">' + (f.unwatched ? 'Solo no vistos' : 'Todos') + '</span>' +
      '</button>' +
      (activos ? '<button class="chip-filtro chip-limpiar" data-nav data-filtro="limpiar">✕ Limpiar</button>' : '') +
      '</div>';

    pantallaRejilla(
      'lib-' + id,
      nombre,
      datos.total + ' títulos' + (activos ? ' (filtrados)' : ''),
      datos.items,
      {
        total: datos.total,
        traer: (offset) => api.titulos(id, offset, PAGINA, f).then((d) => d.items),
        base,
        letras,
      },
      barraHtml,
      (barra) => {
        const reanudar = (nuevoFoco: string) => {
          delete posiciones['lib-' + id];
          void pantallaBiblioteca(id, nombre, nuevoFoco);
        };

        barra.querySelectorAll<HTMLElement>('.chip-filtro[data-nav]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const tipo = btn.getAttribute('data-filtro');
            if (tipo === 'limpiar') {
              filtrosPorLib[id] = Object.assign({}, FILTROS_DEFECTO);
              reanudar('sort');
              return;
            }
            if (tipo === 'sort') {
              const ops = Object.entries(ETIQUETAS_SORT).map(([clave, etiqueta]) => ({ clave, etiqueta }));
              abrirDialogoFiltro('Ordenar por', ops, f.sort, (clave) => {
                f.sort = String(clave);
                // Elegir «Aleatorio» otra vez vuelve a barajar.
                if (f.sort === 'random') f.seed = 1 + Math.floor(Math.random() * 2000000000);
                reanudar('sort');
              });
              return;
            }
            if (tipo === 'genre') {
              let generos: { id: number; name: string; count: number }[] = [];
              try { generos = await api.generos(id); } catch {}
              const ops = [{ clave: '', etiqueta: 'Todos los géneros' }].concat(
                generos.map((g) => ({ clave: g.name, etiqueta: g.name, count: g.count })),
              );
              abrirDialogoFiltro('Filtrar por género', ops, f.genre, (clave) => {
                f.genre = String(clave);
                reanudar('genre');
              });
              return;
            }
            if (tipo === 'decade') {
              const ops = Object.entries(ETIQUETAS_DECADA).map(([clave, etiqueta]) => ({ clave, etiqueta }));
              abrirDialogoFiltro('Filtrar por año / década', ops, f.decade, (clave) => {
                f.decade = String(clave);
                reanudar('decade');
              });
              return;
            }
            if (tipo === 'quality') {
              const ops = Object.entries(ETIQUETAS_CALIDAD).map(([clave, etiqueta]) => ({ clave, etiqueta }));
              abrirDialogoFiltro('Filtrar por calidad', ops, f.quality, (clave) => {
                f.quality = String(clave);
                reanudar('quality');
              });
              return;
            }
            if (tipo === 'runtime') {
              const ops = Object.entries(ETIQUETAS_DURACION).map(([clave, etiqueta]) => ({ clave, etiqueta }));
              abrirDialogoFiltro('Filtrar por duración', ops, f.runtime, (clave) => {
                f.runtime = String(clave);
                reanudar('runtime');
              });
              return;
            }
            if (tipo === 'studio') {
              let estudios: { name: string; count: number }[] = [];
              try { estudios = await api.estudios(id); } catch {}
              const ops = [{ clave: '', etiqueta: 'Todos los estudios' }].concat(
                estudios.map((e) => ({ clave: e.name, etiqueta: e.name, count: e.count })),
              );
              abrirDialogoFiltro('Filtrar por estudio', ops, f.studio, (clave) => {
                f.studio = String(clave);
                reanudar('studio');
              });
              return;
            }
            if (tipo === 'person') {
              let actores: { id: number; name: string; count: number }[] = [];
              try { actores = await api.actores(id); } catch {}
              const ops = [{ clave: 0, etiqueta: 'Todos los actores' }].concat(
                actores.map((a) => ({ clave: a.id, etiqueta: a.name, count: a.count })),
              );
              abrirDialogoFiltro('Filtrar por actor principal', ops, f.person, (clave, texto) => {
                f.person = Number(clave);
                f.personName = Number(clave) ? texto : '';
                reanudar('person');
              });
              return;
            }
            if (tipo === 'unwatched') {
              const ops = [
                { clave: 'todos', etiqueta: 'Todos los títulos' },
                { clave: 'no-vistos', etiqueta: 'Solo no vistos' },
              ];
              abrirDialogoFiltro('Estado de reproducción', ops, f.unwatched ? 'no-vistos' : 'todos', (clave) => {
                f.unwatched = clave === 'no-vistos';
                reanudar('unwatched');
              });
              return;
            }
          });
        });

        if (enfocarFiltro) {
          const btnFoco = barra.querySelector<HTMLElement>('[data-filtro="' + enfocarFiltro + '"]');
          if (btnFoco) enfocar(btnFoco);
        }
      },
    );
    const repasar = repasarRejilla;
    refrescarLista = () => {
      const trozo = trozoAlVolver(posiciones['lib-' + id] || null, PAGINA);
      return api.titulos(id, trozo.base, trozo.cuantos, f).then((d) => () => Boolean(repasar && repasar(d.items, trozo.base, d.total)));
    };
  } catch (e) {
    if (turno !== turnoPantalla) return;
    pintar('lib-' + id, '<div class="vacio">No se pudo cargar la biblioteca.' +
      '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>Reintentar</button>' +
      '<button class="boton" data-nav data-inicio>Ir al inicio</button></div></div>');
    const rein = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (rein) rein.addEventListener('click', () => void pantallaBiblioteca(id, nombre));
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(rein);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
  }
}

/*
 * Catálogo de las plataformas del usuario.
 *
 * Aquí NO se reproduce: Movistar+, Prime y Apple TV+ van cifradas y solo las
 * sirve su propia app. Lo que ya está en la biblioteca se marca y abre la copia
 * de casa; lo demás ofrece abrir la app de la plataforma, sin intentar saltar al
 * título (los enlaces profundos de esas apps no están documentados).
 */
/*
 * `toLocaleString('es-ES')` no se usa: hay teles con ICU recortado, donde esa
 * llamada no falla pero devuelve separadores ingleses (8,076 en vez de 8.076).
 */
const milesConPunto = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

let plataformaActiva = '';
let plataformaKind: 'movie' | 'show' = 'movie';
let plataformaPagina = 1;

async function pantallaPlataformas(clave?: string, kind?: 'movie' | 'show', pagina = 1) {
  entrarEn('plataformas', () => void pantallaPlataformas(plataformaActiva, plataformaKind, plataformaPagina));
  const turno = turnoPantalla;
  pintarCargando('plataformas');

  let todas: { clave: string; nombre: string; mia?: boolean }[];
  let titulosPorPlataforma: { [clave: string]: number } = {};
  try {
    const r = await api.plataformas();
    if (turno !== turnoPantalla) return;
    todas = r.plataformas;
    (r.porPlataforma || []).forEach((x) => { titulosPorPlataforma[x.clave] = x.titulos; });
  } catch (e) {
    if (turno !== turnoPantalla) return;
    pintar('plataformas', '<div class="vacio">No se pudieron cargar las plataformas.' +
      '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>Reintentar</button>' +
      '<button class="boton" data-nav data-inicio>Ir al inicio</button></div></div>');
    const rein = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (rein) rein.addEventListener('click', () => void pantallaPlataformas(clave, kind, pagina));
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(rein);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
    return;
  }
  if (!todas.length) {
    pintar('plataformas', '<div class="vacio">No hay ninguna plataforma configurada.' +
      '<div class="acciones" data-bloque><button class="boton" data-nav data-inicio>Ir al inicio</button></div></div>');
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(ini);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
    return;
  }
  // Solo las del perfil son pestañas; el resto se «conectan» en la pantalla de elegir (la pestaña «＋»).
  const lista = todas.filter((p) => p.mia);
  if (!lista.length || clave === '+') {
    pantallaMisPlataformas(todas, titulosPorPlataforma);
    return;
  }

  plataformaActiva = clave && lista.some((p) => p.clave === clave) ? clave : plataformaActiva || lista[0].clave;
  plataformaKind = kind || plataformaKind;
  plataformaPagina = Math.max(1, pagina);
  const nombre = (lista.filter((p) => p.clave === plataformaActiva)[0] || lista[0]).nombre;

  let datos;
  try {
    datos = await api.catalogoPlataforma(plataformaActiva, plataformaKind, 'popular', plataformaPagina);
    if (turno !== turnoPantalla) return;
  } catch (e) {
    if (turno !== turnoPantalla) return;
    // El catálogo sale de internet (TMDb) y puede fallar de vez en cuando: se
    // dice y se deja reintentar, en vez de quedarse en «Cargando…».
    pintar(
      'plataformas',
      '<div class="vacio">No se pudo pedir el catálogo de ' + esc(nombre) + '.' +
        '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>Reintentar</button></div></div>',
    );
    const otra = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (otra) otra.addEventListener('click', () => void pantallaPlataformas(plataformaActiva, plataformaKind, plataformaPagina));
    enfocar(otra);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
    return;
  }

  const pestanyas =
    '<div class="plat-barra" data-bloque>' +
    lista
      .map((p) => '<button class="plat-pestanya' + (p.clave === plataformaActiva ? ' activa' : '') + '" data-nav data-plat="' + p.clave + '">' + esc(p.nombre) + '</button>')
      .join('') +
    '<button class="plat-pestanya" data-nav data-plat="+">＋ Plataformas</button>' +
    '<span class="plat-separador"></span>' +
    (['movie', 'show'] as const)
      .map((k) => '<button class="plat-pestanya' + (k === plataformaKind ? ' activa' : '') + '" data-nav data-plat-kind="' + k + '">' + (k === 'movie' ? 'Películas' : 'Series') + '</button>')
      .join('') +
    '</div>';

  const tarjetas = datos.items
    .map((x) => {
      const marca = x.enBiblioteca !== null ? '<span class="plat-marca">En tu biblioteca</span>' : '';
      // `data-src`, no `src`: el observador de imágenes (observarImagenes) es
      // quien les pone la clase `puesta`, y sin ella `.lamina img` se queda a
      // opacidad 0. Con `src` directo la imagen se descarga pero no se ve nunca.
      const lamina = x.poster
        ? '<img data-src="' + imagen.plataforma(x.poster, 342) + '" alt="">'
        : '<span class="sin-lamina">' + esc(x.title) + '</span>';
      return (
        '<div class="tarjeta" data-nav data-plat-item="' + x.tmdbId + '"' +
        (x.enBiblioteca !== null ? ' data-en-casa="' + x.enBiblioteca + '"' : '') + '>' +
        '<div class="lamina">' + lamina + marca + '</div>' +
        '<div class="nombre">' + esc(x.title) + '</div>' +
        '<div class="anyo">' + (x.year || '') + '</div>' +
        '</div>'
      );
    })
    .join('');

  const paginacion =
    '<div class="plat-paginas" data-bloque>' +
    (plataformaPagina > 1 ? '<button class="boton" data-nav data-plat-antes>Anterior</button>' : '') +
    '<span class="dato">Página ' + plataformaPagina + ' de ' + datos.paginas + '</span>' +
    (plataformaPagina < datos.paginas ? '<button class="boton" data-nav data-plat-despues>Siguiente</button>' : '') +
    '</div>';

  pintar(
    'plataformas',
    '<div class="cabecera" data-bloque><h1>' + esc(nombre) + '</h1><p>' +
      milesConPunto(datos.total) + ' ' + (plataformaKind === 'movie' ? 'películas' : 'series') +
      ' · no se reproducen aquí: se abren en su aplicación · datos de JustWatch</p></div>' +
      pestanyas +
      (tarjetas ? '<div class="rejilla" data-bloque>' + tarjetas + '</div>' : '<div class="vacio">Sin resultados.</div>') +
      paginacion,
  );

  marco.querySelectorAll<HTMLElement>('[data-plat]').forEach((el) => {
    el.addEventListener('click', () => void pantallaPlataformas(el.getAttribute('data-plat') || '', plataformaKind, 1));
  });
  marco.querySelectorAll<HTMLElement>('[data-plat-kind]').forEach((el) => {
    el.addEventListener('click', () => void pantallaPlataformas(plataformaActiva, el.getAttribute('data-plat-kind') as 'movie' | 'show', 1));
  });
  const antes = marco.querySelector<HTMLElement>('[data-plat-antes]');
  if (antes) antes.addEventListener('click', () => void pantallaPlataformas(plataformaActiva, plataformaKind, plataformaPagina - 1));
  const despues = marco.querySelector<HTMLElement>('[data-plat-despues]');
  if (despues) despues.addEventListener('click', () => void pantallaPlataformas(plataformaActiva, plataformaKind, plataformaPagina + 1));

  marco.querySelectorAll<HTMLElement>('[data-plat-item]').forEach((el) => {
    el.addEventListener('click', () => {
      const enCasa = el.getAttribute('data-en-casa');
      if (enCasa) { void pantallaFicha(Number(enCasa)); return; }
      if (!abrirApp(plataformaActiva)) aviso('Para verla, abre ' + nombre + ' en la tele');
    });
  });

  enfocar(marco.querySelector<HTMLElement>('.rejilla [data-nav]') || marco.querySelector<HTMLElement>('.plat-barra [data-nav]'));
  alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
}

/**
 * Las plataformas posibles (las que JustWatch da en España) y un botón para «conectarlas».
 * No hay inicio de sesión —van cifradas y no tienen API para terceros—: conectar es decir
 * «tengo esta suscripción», y entonces los títulos muestran «también en…» solo de las tuyas.
 */
function pantallaMisPlataformas(todas: { clave: string; nombre: string; mia?: boolean }[], titulos: { [clave: string]: number }) {
  pintar(
    'plataformas',
    '<div class="ajustes" data-bloque>' +
      '<h1 class="titulo-pantalla">Mis plataformas</h1>' +
      '<p class="pista-ayuda" style="margin-bottom:26px">Abre la aplicación de cada plataforma, y marca «Conectar» en las que tengas contratadas: los títulos de tu biblioteca que estén en ellas lo dirán en su ficha. Disponibilidad según JustWatch, en España.</p>' +
      todas.map((p) =>
        '<div class="orden-fila' + (p.mia ? '' : ' oculta') + '"><span class="nom-menu">' + esc(p.nombre) + (titulos[p.clave] ? ' · ' + titulos[p.clave] + ' títulos' : '') + '</span>' +
        '<button class="mini" data-nav data-abrir-app="' + p.clave + '">Abrir</button>' +
        '<button class="mini" data-nav data-conectar="' + p.clave + '">' + (p.mia ? 'Conectada ✓' : 'Conectar') + '</button></div>',
      ).join('') +
      '<div style="margin-top:26px"><button class="boton primario" data-nav data-listo>Listo</button></div>' +
      '</div>',
  );
  marco.querySelectorAll<HTMLElement>('[data-conectar]').forEach((el) => {
    el.addEventListener('click', () => {
      const p = todas.filter((x) => x.clave === el.getAttribute('data-conectar'))[0];
      if (!p) return;
      const pintarEstado = () => {
        el.textContent = p.mia ? 'Conectada ✓' : 'Conectar';
        if (el.parentElement) {
          if (p.mia) el.parentElement.classList.remove('oculta');
          else el.parentElement.classList.add('oculta');
        }
      };
      p.mia = !p.mia;
      pintarEstado();
      api.guardarMisPlataformas(todas.filter((x) => x.mia).map((x) => x.clave))
        .then(() => aviso(p.mia ? p.nombre + ' conectada: verás «también en ' + p.nombre + '» en tus títulos' : p.nombre + ' quitada'))
        .catch(() => { p.mia = !p.mia; pintarEstado(); aviso('No se pudo guardar'); });
    });
  });
  marco.querySelectorAll<HTMLElement>('[data-abrir-app]').forEach((el) => {
    el.addEventListener('click', () => {
      const clave = el.getAttribute('data-abrir-app') || '';
      const p = todas.filter((x) => x.clave === clave)[0];
      if (!abrirApp(clave)) aviso('Para abrirla, instala ' + (p ? p.nombre : 'la aplicación') + ' en la tele');
    });
  });
  const listo = marco.querySelector<HTMLElement>('[data-listo]');
  if (listo) {
    listo.addEventListener('click', () => {
      const primera = todas.filter((x) => x.mia)[0];
      void pantallaPlataformas(primera ? primera.clave : undefined, plataformaKind, 1);
    });
  }
  enfocar(marco.querySelector<HTMLElement>('[data-conectar]'));
  alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
}


/** Para las listas que llegan enteras: favoritos, ver más tarde y una saga. */
function refrescarEntera(traer: () => Promise<Titulo[]>): () => Promise<() => boolean> {
  const repasar = repasarRejilla;
  return () => traer().then((items) => () => Boolean(repasar && repasar(items, 0, items.length)));
}

async function pantallaWatchlist() {
  entrarEn('watchlist', () => void pantallaWatchlist());
  const turno = turnoPantalla;
  pintarCargando('watchlist');
  try {
    const items = await api.watchlist();
    if (turno !== turnoPantalla) return;
    pantallaRejilla('watchlist', tr('Ver más tarde', 'Watchlist'), items.length + ' títulos', items);
    refrescarLista = refrescarEntera(() => api.watchlist());
  } catch (e) {
    if (turno !== turnoPantalla) return;
    pintar('watchlist', '<div class="vacio">' + tr('No se pudo cargar la lista.', 'Could not load watchlist.') +
      '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>' + tr('Reintentar', 'Retry') + '</button>' +
      '<button class="boton" data-nav data-inicio>' + tr('Ir al inicio', 'Go to home') + '</button></div></div>');
    const rein = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (rein) rein.addEventListener('click', () => void pantallaWatchlist());
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(rein);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
  }
}

async function pantallaFavoritos() {
  entrarEn('favoritos', () => void pantallaFavoritos());
  const turno = turnoPantalla;
  pintarCargando('favoritos');
  try {
    const items = await api.favoritos();
    if (turno !== turnoPantalla) return;
    pantallaRejilla('favoritos', 'Favoritos', items.length + ' títulos', items);
    refrescarLista = refrescarEntera(() => api.favoritos());
  } catch (e) {
    if (turno !== turnoPantalla) return;
    pintar('favoritos', '<div class="vacio">No se pudieron cargar los favoritos.' +
      '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>Reintentar</button>' +
      '<button class="boton" data-nav data-inicio>Ir al inicio</button></div></div>');
    const rein = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (rein) rein.addEventListener('click', () => void pantallaFavoritos());
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(rein);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
  }
}

async function pantallaSagas() {
  entrarEn('sagas', () => void pantallaSagas());
  const turno = turnoPantalla;
  pintarCargando('sagas');
  let sagas;
  try {
    sagas = await api.colecciones();
    if (turno !== turnoPantalla) return;
  } catch (e) {
    if (turno !== turnoPantalla) return;
    pintar('sagas', '<div class="vacio">No se pudieron cargar las sagas.' +
      '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>Reintentar</button>' +
      '<button class="boton" data-nav data-inicio>Ir al inicio</button></div></div>');
    const rein = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (rein) rein.addEventListener('click', () => void pantallaSagas());
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(rein);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
    return;
  }

  const cuerpo =
    '<div class="cabecera" data-bloque><h1>Sagas</h1><p>' + sagas.length + ' colecciones</p></div>' +
    '<div class="rejilla" data-bloque>' +
    sagas
      .map(
        (s) =>
          '<div class="tarjeta" data-nav data-saga="' + esc(s.name) + '">' +
          '<div class="lamina">' +
          (s.imagen_propia
            ? '<img data-src="' + imagen.saga(s.name, 320) + '" alt="">'
            : s.poster_id
              ? '<img data-src="' + imagen.poster(s.poster_id, 320) + '" alt="">'
              : '<span class="sin-lamina">' + esc(s.name) + '</span>') +
          '</div>' +
          '<div class="nombre">' + esc(s.name) + '</div>' +
          '<div class="anyo">' + s.count + ' títulos</div>' +
          '</div>',
      )
      .join('') +
    '</div>';

  pintar('sagas', cuerpo);
  marco.querySelectorAll<HTMLElement>('[data-saga]').forEach((el) => {
    el.addEventListener('click', () => {
      focoSaga = el.getAttribute('data-saga');
      void pantallaSaga(focoSaga || '');
    });
  });
  // Al volver de una saga, a su tarjeta; si no, a la primera.
  const deAntes = focoSaga ? Array.prototype.filter.call(marco.querySelectorAll<HTMLElement>('[data-saga]'), (el: HTMLElement) => el.getAttribute('data-saga') === focoSaga)[0] as HTMLElement | undefined : null;
  enfocar(deAntes || marco.querySelector<HTMLElement>('.rejilla [data-nav]'));
  alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
}

async function pantallaSaga(nombre: string) {
  entrarEn('saga-' + nombre, () => void pantallaSaga(nombre));
  const turno = turnoPantalla;
  pintarCargando('sagas');
  try {
    const datos = await api.coleccion(nombre);
    if (turno !== turnoPantalla) return;
    pantallaRejilla('sagas', datos.name, datos.items.length + ' títulos, en orden cronológico', datos.items);
    refrescarLista = refrescarEntera(() => api.coleccion(nombre).then((d) => d.items));

  } catch (e) {
    if (turno !== turnoPantalla) return;
    void pantallaSagas();
  }
}

/* -------------------------------------------------------------- buscador */

const TECLAS_ABC = 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ0123456789'.split('');

function pantallaBuscar(inicial = '') {
  // Volver de una ficha a la búsqueda con la caja vacía obligaba a teclear el
  // título otra vez con el mando, que es justo lo que a nadie le apetece.
  let consulta = inicial;
  entrarEn('buscar', () => pantallaBuscar(consulta));
  const turno = turnoPantalla;
  let resultados: Titulo[] = [];
  let dialogos: DialogoHit[] = [];
  let buscando = 0;

  const pintarTodo = () => {
    const foco = actual();
    const claveFoco = foco ? foco.getAttribute('data-tecla') || foco.getAttribute('data-id') || foco.getAttribute('data-dialogo') : null;

    let htmlDialogos = '';
    if (dialogos.length) {
      htmlDialogos =
        '<div class="dialogos-busqueda" data-bloque>' +
        '<h3>Frases y diálogos (' + dialogos.length + ')</h3>' +
        '<div class="lista-dialogos">' +
        dialogos.map((d, i) =>
          '<button class="linea-dialogo" data-nav data-dialogo="' + i + '">' +
          // esc() antes de resaltar: el texto sale de subtítulos de internet (misma trampa que en la web).
          '<div class="dialogo-texto">«' + esc(d.snippet).replace(/«/g, '<b>').replace(/»/g, '</b>') + '»</div>' +
          '<div class="dialogo-meta">' + esc(d.title) +
          (d.season ? ' · T' + d.season + 'E' + d.episode : d.year ? ' · ' + d.year : '') +
          ' <span class="dialogo-tiempo">' + reloj(Math.floor(d.startMs / 1000)) + '</span>' +
          '</div>' +
          '</button>',
        ).join('') +
        '</div></div>';
    }

    const cuerpo =
      '<div class="buscador" data-bloque>' +
      '<div class="consulta">' + (esc(consulta) || '<span class="cursor">Escribe un título o frase…</span>') + '</div>' +
      '<div class="teclado">' +
      TECLAS_ABC.map((c) => '<button class="tecla" data-nav data-tecla="' + c + '">' + c + '</button>').join('') +
      '<button class="tecla ancha" data-nav data-tecla="ESPACIO">espacio</button>' +
      '<button class="tecla ancha" data-nav data-tecla="BORRAR">borrar</button>' +
      '</div>' +
      '<p class="desde-el-movil">O escríbelo en el móvil: abre Media Watch, busca y pulsa «Enviar a la tele».</p>' +
      '</div>' +
      (resultados.length
        ? '<div class="seccion-busqueda-titulos" data-bloque>' +
          (dialogos.length ? '<h3 class="cabecera-seccion" style="padding: 16px 0 8px 150px; font-size: 22px; color: var(--texto-sec);">Películas y series (' + resultados.length + ')</h3>' : '') +
          '<div class="rejilla">' + resultados.map(tarjeta).join('') + '</div></div>'
        : consulta.length >= 2 && !dialogos.length
          ? '<div class="vacio">Sin resultados para «' + esc(consulta) + '»</div>'
          : '') +
      htmlDialogos;

    pintar('buscar', cuerpo);
    conectarTarjetas();

    marco.querySelectorAll<HTMLElement>('[data-tecla]').forEach((el) => {
      el.addEventListener('click', () => pulsar(el.getAttribute('data-tecla') || ''));
    });

    marco.querySelectorAll<HTMLElement>('[data-dialogo]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-dialogo'));
        const hit = dialogos[idx];
        if (!hit) return;
        aviso('Abriendo escena de «' + hit.title + '»…');
        api.ficha(hit.itemId)
          .then((f) => pantallaReproductor(f, hit.fileId, hit.episodeId, Math.max(0, Math.floor(hit.startMs / 1000) - 2)))
          .catch(() => aviso('No se pudo abrir la escena'));
      });
    });

    // Al volver de una ficha, a la tarjeta que se pulsó; si no, donde estaba
    // el foco antes de repintar; si no, la primera tecla.
    const volver = claveFoco
      ? marco.querySelector<HTMLElement>('[data-tecla="' + claveFoco + '"]') ||
        marco.querySelector<HTMLElement>('[data-id="' + claveFoco + '"]') ||
        marco.querySelector<HTMLElement>('[data-dialogo="' + claveFoco + '"]')
      : focoBuscar
        ? marco.querySelector<HTMLElement>('[data-id="' + focoBuscar + '"]')
        : null;
    focoBuscar = null;
    enfocar(volver || marco.querySelector<HTMLElement>('[data-tecla]'));
    alPulsar(manejar);
  };

  const buscar = () => {
    const propia = ++buscando;
    const q = consulta.trim();
    if (q.length < 2) {
      resultados = [];
      dialogos = [];
      pintarTodo();
      return;
    }
    api
      .buscar(q)
      .then((r) => {
        // Llegó tarde: hay una búsqueda más nueva, o ya se ha salido del buscador (repintarlo taparía la ficha).
        if (propia !== buscando || turno !== turnoPantalla) return;
        resultados = r.items;
        pintarTodo();
      })
      .catch(() => undefined);

    if (q.length >= 3) {
      api
        .buscarDialogo(q)
        .then((r) => {
          if (propia !== buscando || turno !== turnoPantalla) return;
          dialogos = r.hits || [];
          pintarTodo();
        })
        .catch(() => undefined);
    } else {
      dialogos = [];
    }
  };

  const pulsar = (tecla: string) => {
    if (tecla === 'ESPACIO') consulta += ' ';
    else if (tecla === 'BORRAR') consulta = consulta.slice(0, -1);
    else consulta += tecla;
    buscar();
  };

  const manejar = (tecla: number) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      const foco = actual();
      if (foco && foco.closest('.rejilla, .dialogos-busqueda')) {
        const primeraTecla = marco.querySelector<HTMLElement>('[data-tecla]');
        if (primeraTecla) {
          enfocar(primeraTecla);
          return true;
        }
      }
      return atrasHaciaMenu();
    }
    return false;
  };

  pintarTodo();
  if (consulta.length >= 2) buscar();
}

/* ----------------------------------------------------------------- ficha */

/**
 * Las notas de cada sitio, con su escala.
 *
 * IMDb y TMDb puntúan sobre 10 y los tomatómetros sobre 100: se enseña cada una
 * como la da su casa, porque convertirlas a una escala común daría números que
 * no coinciden con los que se ven en ningún sitio. Si no hay ninguna, se cae a
 * la nota suelta de siempre.
 */
const LOGOS_NOTAS: Record<string, string> = {
  imdb: '<svg class="logo-nota" width="40" height="20" viewBox="0 0 48 24"><rect width="48" height="24" rx="4" fill="#f5c518"/><text x="24" y="17" font-family="sans-serif" font-size="14" font-weight="900" fill="#000" text-anchor="middle">IMDb</text></svg>',
  tomatometerallcritics: '<svg class="logo-nota" width="22" height="22" viewBox="0 0 24 24"><circle cx="12" cy="13" r="9" fill="#fa320a"/><path d="M12 4 C11 1, 13 1, 12 4 M8 7 C11 4, 13 4, 16 7" stroke="#00d000" stroke-width="2.5" fill="none" stroke-linecap="round"/></svg>',
  tmdb: '<svg class="logo-nota" width="42" height="20" viewBox="0 0 50 24"><rect width="50" height="24" rx="4" fill="#01b4e4"/><text x="25" y="17" font-family="sans-serif" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">TMDb</text></svg>',
  themoviedb: '<svg class="logo-nota" width="42" height="20" viewBox="0 0 50 24"><rect width="50" height="24" rx="4" fill="#01b4e4"/><text x="25" y="17" font-family="sans-serif" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">TMDb</text></svg>',
  tvdb: '<svg class="logo-nota" width="42" height="20" viewBox="0 0 50 24"><rect width="50" height="24" rx="4" fill="#20b26c"/><text x="25" y="17" font-family="sans-serif" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">TVDB</text></svg>',
  thetvdb: '<svg class="logo-nota" width="42" height="20" viewBox="0 0 50 24"><rect width="50" height="24" rx="4" fill="#20b26c"/><text x="25" y="17" font-family="sans-serif" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">TVDB</text></svg>',
  metacritic: '<svg class="logo-nota" width="22" height="22" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#333"/><text x="12" y="16" font-family="sans-serif" font-size="11" font-weight="700" fill="#6c3" text-anchor="middle">mc</text></svg>',
};

function notasHtml(ficha: Ficha): string {
  const notas = ficha.ratings || [];
  if (!notas.length) {
    return ficha.rating ? '<div class="linea-nota">★ ' + ficha.rating.toFixed(1) + '</div>' : '';
  }
  return (
    '<div class="linea-nota">' +
    notas
      .map((n) => {
        const logo = LOGOS_NOTAS[n.fuente] || '';
        const valor = n.maximo === 100 ? Math.round(n.valor) + '%' : (Math.round(n.valor * 10) / 10).toFixed(1);
        return (
          '<span class="nota-fuente">' +
          logo +
          '<b>' +
          valor +
          '</b>' +
          (!logo ? esc(n.etiqueta) : '') +
          '</span>'
        );
      })
      .join('') +
    '</div>'
  );
}

/*
 * Transición del cartel a la ficha: el cartel se viene hacia delante. Se copia a una capa fija encima de todo (fuera de
 * `marco`, que se repinta) y, debajo de él, una capa del color del fondo tapa la página mientras la ficha se pinta. Al
 * aterrizar, el cartel crece OPACO hasta tapar la pantalla y sigue de largo mientras se desvanece; la capa de fondo
 * desaparece justo cuando el cartel ya cubre todo, así que lo que queda es la ficha.
 *
 * Se atragantaba (19/10/2026) por tres cosas, quitadas aquí:
 *   - la fase 2 la arrancaba un setTimeout: si el hilo estaba ocupado con la ficha nueva, llegaba tarde y daba un tirón.
 *     Ahora todo es una sola animación (Web Animations, compositor) con dos tramos;
 *   - ocultar y mostrar `marco` con opacity repintaba la página entera a mitad del movimiento: ahora es una capa propia;
 *   - el cartel grande se cambiaba en pleno vuelo (decodificar a mitad): ahora solo si ya está decodificado al empezar.
 * Y arranca dos fotogramas después de pintar la ficha, para no coincidir con ese repintado.
 */
/*
 * El cartel grande del vuelo se pide al detenerse el foco en una tarjeta (0,3 s quieto), no al pulsarla: si no llegaba a
 * tiempo, el vuelo ampliaba ~15 veces el de 320 px y se veía pixelado. Se guarda la última para que siga decodificada.
 */
let precargaCartel = 0;
let cartelPrecargado: HTMLImageElement | null = null;
/** Solo para que el navegador no las suelte. */
let fichaPrecargada: HTMLImageElement[] = [];
/*
 * En una temporada muy larga solo se dibujan los episodios de alrededor del foco (cinco filas por lado): con 243 puestos,
 * cada pulsación paraba 84 ms en la QN93A y así, 42 (23/12/2026). Con pocos no se nota y se dejan todos.
 */
function dibujarEpisodiosCerca(lista: HTMLElement, i: number) {
  if (lista.children.length <= 60) return;
  for (let n = 0; n < lista.children.length; n++) {
    const lejos = Math.abs(n - i) > 30;
    const el = lista.children[n];
    if (el.classList.contains('lejos') !== lejos) el.classList.toggle('lejos', lejos);
  }
}

alEnfocarEnTodas((el) => {
  if (el.classList.contains('episodio') && el.parentElement) {
    dibujarEpisodiosCerca(el.parentElement, Array.prototype.indexOf.call(el.parentElement.children, el));
  }
  dibujarFilas(el);
  window.clearTimeout(precargaCartel);
  if (!el.classList.contains('tarjeta')) return;
  const id = Number(el.getAttribute('data-id'));
  if (!id || !el.querySelector('.lamina img')) return;
  precargaCartel = window.setTimeout(() => {
    const url = imagen.poster(id, 800);
    if (cartelPrecargado && cartelPrecargado.src === url) return;
    const i = new Image();
    i.src = url;
    if (typeof i.decode === 'function') i.decode().catch(() => undefined);
    cartelPrecargado = i;
    // Y lo que enseña la ficha al destaparse: la primera vez el servidor tiene que hacer el fondo, y llegaba con la ficha ya puesta.
    fichaPrecargada = [imagen.fondo(id, 1920), imagen.logo(id, 480), imagen.poster(id, 500)].map((u) => { const x = new Image(); x.src = u; return x; });
  }, 300);
});

function despegarCartel(elOrigen: HTMLElement): { aterrizar: () => void; cancelar: () => void; vuela: boolean } {
  const lamina = elOrigen.querySelector<HTMLElement>('.lamina') || elOrigen;
  const img = lamina.querySelector<HTMLImageElement>('img');
  const cont = elOrigen.closest('.contenido');
  if (!img || !img.src) {
    if (cont) cont.classList.add('transicion-saliendo');
    return { aterrizar: () => {}, cancelar: () => cont && cont.classList.remove('transicion-saliendo'), vuela: false };
  }

  const r = lamina.getBoundingClientRect();
  const fondo = document.createElement('div');
  fondo.className = 'vuelo-fondo';
  document.body.appendChild(fondo);
  const vuelo = document.createElement('div');
  vuelo.className = 'vuelo-cartel';
  vuelo.style.left = r.left + 'px';
  vuelo.style.top = r.top + 'px';
  vuelo.style.width = r.width + 'px';
  vuelo.style.height = r.height + 'px';
  const idCartel = Number(elOrigen.getAttribute('data-id'));
  // Con el cartel grande ya precargado se vuela con él desde el principio: cambiarlo a mitad era otro parón.
  const yaGrande = Boolean(idCartel && cartelPrecargado && cartelPrecargado.complete && cartelPrecargado.naturalWidth &&
    cartelPrecargado.src === new URL(imagen.poster(idCartel, 800), location.href).href);
  /*
   * En un lienzo y no en un <img>: la tele redibujaba el cartel al tamaño final (1.960 x 2.940, 70 trozos y 0,55 s de trabajo)
   * y hasta acabar no dejaba salir la ficha. Un lienzo es una textura ya hecha y solo se estira (medido en la QN93A, 23/12/2026).
   */
  const lienzoVuelo = document.createElement('canvas');
  lienzoVuelo.width = 600;
  lienzoVuelo.height = Math.round((600 * r.height) / r.width);
  const c2d = lienzoVuelo.getContext('2d', { alpha: false });
  const dibujar = (de: HTMLImageElement) => {
    if (!c2d || !de.naturalWidth) return;
    // Como `object-fit: cover`.
    const e = Math.max(lienzoVuelo.width / de.naturalWidth, lienzoVuelo.height / de.naturalHeight);
    const w = de.naturalWidth * e;
    const h = de.naturalHeight * e;
    c2d.drawImage(de, (lienzoVuelo.width - w) / 2, (lienzoVuelo.height - h) / 2, w, h);
  };
  dibujar(yaGrande ? cartelPrecargado! : img);
  vuelo.appendChild(lienzoVuelo);
  document.body.appendChild(vuelo);
  lamina.style.visibility = 'hidden';

  /*
   * Un solo movimiento, y arranca con la tecla: en 0,3 s el cartel tapa la pantalla mientras la ficha se dibuja detrás, y se
   * deshace en 0,18 s. Antes venía despacio hasta tener la ficha pintada y
   * aceleraba después: abrir costaba más de 1 s, y se notó como que iba peor (23/12/2026).
   */
  let seguridad = 0;
  let empezo = 0;
  const quitar = () => {
    window.clearTimeout(seguridad);
    lamina.style.visibility = '';
    if (vuelo.parentElement) vuelo.parentElement.removeChild(vuelo);
    if (fondo.parentElement) fondo.parentElement.removeChild(fondo);
  };
  const a = (escala: number) => {
    // Centro del cartel al centro de la pantalla (1920 x 1080); el origen de la transformación es la esquina.
    const dx = 960 - r.left - (r.width * escala) / 2;
    const dy = 540 - r.top - (r.height * escala) / 2;
    return 'translate(' + Math.round(dx) + 'px, ' + Math.round(dy) + 'px) scale(' + escala.toFixed(3) + ')';
  };
  const cubre = Math.max(1920 / r.width, 1080 / r.height) * 1.02;
  if (idCartel && !yaGrande) {
    // Pulsado sin llegar a pararse: el grande solo si está listo al arrancar. Cambiarlo más tarde era un parón a mitad de vuelo.
    const grande = new Image();
    grande.src = imagen.poster(idCartel, 800);
    if (typeof grande.decode === 'function') {
      grande.decode().then(() => {
        if (vuelo.parentElement && (!empezo || Date.now() - empezo < 120)) dibujar(grande);
      }, () => undefined);
    }
  }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!vuelo.parentElement) return;
    empezo = Date.now();
    fondo.classList.add('visible');
    vuelo.animate([{ transform: 'none' }, { transform: a(cubre) }], { duration: CUBRIR_MS, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'forwards' });
  }));
  return {
    vuela: true,
    cancelar: quitar,
    aterrizar: () => {
      // Fuera de los fotogramas: si el navegador no los da (app en segundo plano), la ficha no puede quedarse tapada.
      seguridad = window.setTimeout(quitar, 2000);
      const deshacer = () => {
        if (!vuelo.parentElement) return;
        fondo.style.display = 'none';
        const anim = vuelo.animate([
          { transform: a(cubre), opacity: 1 },
          { transform: a(cubre * 1.12), opacity: 0 },
        ], { duration: 180, easing: 'ease-out', fill: 'forwards' });
        anim.onfinish = quitar;
      };
      // La ficha ya se pinta con sus imágenes, y Chrome no enseña un cambio hasta tenerlo dibujado entero: el fundido puede salir en
      // el mismo fotograma. Esperar dos más costaba 0,25 s en la tele, y dejarlo encargado con `delay` salió 0,1 s más lento. Solo falta que el cartel haya terminado de tapar.
      const queda = empezo + CUBRIR_MS - Date.now();
      if (empezo && queda < 30) requestAnimationFrame(deshacer);
      else window.setTimeout(deshacer, empezo ? queda : CUBRIR_MS);
    },
  };
}
const CUBRIR_MS = 300;

/** Se cumple cuando están descargadas (o no existen), y como mucho a los 0,45 s: no se espera más por un adorno. */
function esperarImagenes(urls: string[]): Promise<unknown> {
  // Sin `decode()`: en la tele cada uno espera a un fotograma entero, y al abrir una ficha eso eran 0,3 s más.
  const todas = urls.map((url) => new Promise<void>((lista) => {
    const i = new Image();
    i.onload = i.onerror = () => lista();
    i.src = url;
  }));
  return Promise.race([Promise.all(todas), new Promise((res) => window.setTimeout(res, 450))]);
}

/*
 * Todos los logos de estudio, uno debajo de otro y con el mismo peso visual: misma ÁREA, no misma altura. Con una caja fija
 * (260 x 75) un logo casi cuadrado como el león de MGM salía a 116 x 75, la mitad que uno alargado. Cada uno espera a
 * tener su tamaño antes de verse, para no dar saltos. Los que no cargan se quitan.
 */
// Los tamaños (áreas de partida, topes) viven en logos.ts, junto a la elección del hueco.
/*
 * Hasta dónde pueden bajar: la fila de Reparto empieza hacia los 912 px. Medido el 19/10/2026 sobre 1.973 títulos: 611
 * tienen un logo, 561 dos, 299 tres y 227 de cuatro a ocho; a tamaño normal caben tres. Con más, se encogen TODOS por igual
 * hasta caber, en vez de dejar alguno fuera.
 */
const FONDO_LOGOS = 890;
async function pintarLogosEstudio(id: number, caja: HTMLElement) {
  let estudios: string[] = [];
  try { estudios = (await api.logosEstudio(id)).estudios; } catch { /* sin lista: sin logos */ }
  if (!caja.isConnected) return;
  if (!estudios.length) { caja.style.display = 'none'; return; }
  // Rótulo hermano de «Dirigida por» (mismo estilo, .direccion): pedido el 19/10/2026.
  const rotulo = document.createElement('div');
  rotulo.className = 'direccion producida-por';
  rotulo.textContent = 'Producida por';
  caja.appendChild(rotulo);
  let pendientes = estudios.length;
  /*
   * Uno solo, grande como siempre. Varios, de dos en dos: el segundo al lado del primero, el tercero y el cuarto debajo
   * (pedido el 19/10/2026), todos con la misma área. Si las filas no caben hasta el reparto, se encogen todos por igual.
   */
  const colocar = () => {
    const imgs = Array.prototype.slice.call(caja.querySelectorAll('img')) as HTMLImageElement[];
    if (!imgs.length) { caja.style.display = 'none'; return; }
    // `en-flujo` (series sin pestañas de temporada): una sola fila compacta, uno al lado del otro, que
    // envuelve a una segunda línea sola si no caben todos — en vez de la rejilla de dos en dos (pensada
    // para flotar junto al cartel) que aquí solo empuja los episodios más de lo necesario.
    if (caja.classList.contains('en-flujo')) {
      const ALTO_LOGO = 54;
      const filaFlujo = document.createElement('div');
      filaFlujo.className = 'fila-logos-flujo';
      imgs.forEach((img) => {
        const r = img.naturalWidth / img.naturalHeight || 1;
        img.style.height = ALTO_LOGO + 'px';
        img.style.width = Math.round(ALTO_LOGO * r) + 'px';
        img.classList.add('listo');
        filaFlujo.appendChild(img);
      });
      caja.appendChild(filaFlujo);
      return;
    }
    /*
     * Dónde cabe, MIDIENDO la ficha (logos.ts). Antes la caja se ensanchaba hacia la izquierda suponiendo que allí no había
     * nada, y sí: la sinopsis llega hasta x≈1170 y los siete botones hasta x≈1411. Con cinco logos («Project Hail Mary»,
     * 12/11/2026) salían encima de los botones y de la etiqueta de audio, amontonados. Sin hueco ni encogiendo: mejor ningún
     * logo que uno pisando los botones.
     */
    caja.style.display = colocarFilas(caja, rotulo, marco, imgs, FONDO_LOGOS) ? '' : 'none';
  };
  // En flujo, los logos empujan los episodios hacia abajo al terminar de cargar: igual que con el logo
  // del título (ver más abajo), la ventana de la lista y el índice de navegación se habían medido con
  // la ficha más corta (sin los logos todavía) y se quedaban tapando una posición que ya no era la
  // suya — el foco se perdía pantalla abajo, fuera de lo que el lienzo dejaba ver.
  const hecho = () => {
    if (--pendientes !== 0 || !caja.isConnected) return;
    colocar();
    if (caja.classList.contains('en-flujo')) {
      const listaEp = marco.querySelector<HTMLElement>('[data-lista-episodios]');
      if (listaEp) { ajustarListaEpisodios(listaEp); indexar(); }
      return;
    }
    /*
     * Lo de debajo de los logos puede cambiar DESPUÉS de colocarlos: «también está en tu suscripción» llega del servidor y
     * empuja el reparto, y las etiquetas de audio/subtítulos se repintan al elegir pista. Se vuelve a colocar, con un pequeño
     * retraso para juntar varios cambios seguidos. Solo se observa el cuerpo de la ficha: la caja de logos es su hermana, así
     * que colocarla no dispara el observador otra vez.
     */
    const cuerpoFicha = marco.querySelector<HTMLElement>('.ficha-cuerpo');
    if (cuerpoFicha && typeof MutationObserver !== 'undefined') {
      let espera = 0;
      const obs = new MutationObserver(() => {
        if (!caja.isConnected) { obs.disconnect(); return; }
        window.clearTimeout(espera);
        espera = window.setTimeout(() => { if (caja.isConnected) colocar(); }, 200);
      });
      obs.observe(cuerpoFicha, { childList: true, subtree: true, characterData: true });
    }
  };
  for (const nombre of estudios) {
    const img = document.createElement('img');
    img.className = 'logo-estudio-3d';
    img.alt = nombre;
    img.onload = hecho;
    img.onerror = () => { if (img.parentElement) img.parentElement.removeChild(img); hecho(); };
    img.src = imagen.estudioNombre(nombre, 400);
    caja.appendChild(img);
  }
}

async function pantallaFicha(id: number, volverA?: (() => void) | null, focoInicialId?: number, elOrigen?: HTMLElement | null) {
  const previa = listaDeAhora();
  entrarEn('ficha-' + id, () => void pantallaFicha(id, volverA, focoInicialId));
  const turno = turnoPantalla;
  const vengoDe = volverA || volverDesde;
  const vuelo = elOrigen ? despegarCartel(elOrigen) : null;
  let imagenesFicha: Promise<unknown> = Promise.resolve();
  if (previa) {
    // Mientras llega la ficha, Atrás la cancela y no se mueve nada más.
    alEnfocar(null);
    alPulsar((tecla) => {
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) { if (vuelo) vuelo.cancelar(); volverALista(previa); }
      return true;
    });
    const contenido = marco.querySelector('.contenido');
    if (!vuelo && contenido) contenido.classList.add('saliendo');
    // El fondo y el logo se piden ya, no al pintar la ficha: llegan durante el vuelo.
    imagenesFicha = esperarImagenes([imagen.fondo(id, 1920), imagen.logo(id, 480), imagen.poster(id, 500)]);
  } else if (!elOrigen) pintarCargando(null);

  let ficha: Ficha;
  try {
    const pFicha = api.ficha(id);
    ficha = await pFicha;
    // Se pinta una vez y completa. Pintarla sin imágenes y otra vez al llegar costaba el doble (medido en la tele, 23/12/2026).
    await imagenesFicha;
    if (turno !== turnoPantalla) { if (vuelo) vuelo.cancelar(); return; }
    anotarSello(ficha);
    if (ficha.has_theme) {
      reproducirTemaMusical(ficha.id);
    } else {
      pararTemaMusical();
    }
  } catch (e) {
    if (vuelo) vuelo.cancelar();
    if (turno !== turnoPantalla) return;
    /*
     * Antes esto te echaba a la portada. Si el servidor tarda —porque está
     * ocupado, o acaba de reiniciarse— te encontrabas en el inicio sin saber
     * por qué, justo después de salir de una película. Mejor quedarse aquí y
     * ofrecer volver a intentarlo.
     */
    if (previa) apartar(previa);
    pintar(
      null,
      '<div class="vacio">No se pudo abrir la ficha.' +
        '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>Reintentar</button>' +
        '<button class="boton" data-nav data-inicio>Ir al inicio</button></div></div>',
    );
    const rein = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (rein) rein.addEventListener('click', () => void pantallaFicha(id, volverA, focoInicialId));
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(rein);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? (void pantallaPortada(), true) : false));
    return;
  }

  const esSerie = ficha.kind === 'show';
  const fichero = ficha.files.filter((f) => !f.episode_id)[0];
  const progreso = ficha.progress.filter((p) => p.episode_id === null)[0];
  let reanudar = ajustes().reanudar && progreso && !progreso.watched && progreso.position >= 45 ? progreso.position : 0;
  /*
   * Fichero cuyas pistas se enseñan en la ficha: la película, o en una serie el
   * episodio que toca (o el primero). Lo que se elige en una serie vale, por idioma,
   * para todos sus episodios (ver `seleccionSerie`).
   */
  const ficheroPistasId: number | null = esSerie
    ? (ficha.nextUp ? (ficha.files.filter((f) => f.episode_id === ficha.nextUp!.id)[0] || { id: 0 }).id || null : null) ||
      ((ficha.episodes || []).filter((e) => e.file_id).sort((a, b) => a.season - b.season || a.episode - b.episode)[0] || { file_id: null }).file_id
    : (fichero ? fichero.id : null);

function formatoAspecto(ancho?: number | null, alto?: number | null): string {
  if (!ancho || !alto || alto === 0) return '';
  const r = ancho / alto;
  if (r >= 2.30 && r <= 2.45) return '2.39:1';
  if (r >= 2.15 && r < 2.30) return '2.20:1';
  if (r >= 1.95 && r < 2.15) return '2.00:1';
  if (r >= 1.80 && r < 1.95) return '1.85:1';
  if (r >= 1.70 && r < 1.80) return '16:9';
  if (r >= 1.55 && r < 1.70) return '16:10';
  if (r >= 1.45 && r < 1.55) return '1.50:1';
  if (r >= 1.30 && r < 1.45) return '4:3';
  return r.toFixed(2) + ':1';
}

  const etiquetas: string[] = [];
  if (fichero) {
    const alto = fichero.height || 0;
    const ancho = fichero.width || 0;
    if (ancho >= 3500 || alto >= 1600) etiquetas.push('4K');
    else if (ancho >= 1900 || alto >= 800) etiquetas.push('1080p');
    else if (ancho >= 1200 || alto >= 700) etiquetas.push('720p');
    if (fichero.video_codec) etiquetas.push(fichero.video_codec.toUpperCase());
    if (fichero.hdr) etiquetas.push(fichero.hdr);
    const formato = formatoAspecto(ancho, alto);
    if (formato) etiquetas.push(formato);

    // El audio importa tanto como la resolución: saber si hay 5.1 o si la pista
    // está en tu idioma es lo que decide si vas a poder verla esta noche.
    (fichero.audio || []).slice(0, 3).forEach((a: { codec: string | null; language: string | null; channels: number | null }) => {
      const nombre = nombreCodecAudio(a.codec, false);
      const canales = disposicionCanales(a.channels);
      const lengua = a.language ? idioma(a.language) : '';
      const texto = [nombre, canales, lengua].filter(Boolean).join(' ');
      if (texto && etiquetas.indexOf(texto) < 0) etiquetas.push(texto);
    });

    const subs = (fichero.subtitles || []).map((x: { language: string | null }) => x.language).filter(Boolean);
    const distintos: string[] = [];
    subs.forEach((l: string | null) => { if (l && distintos.indexOf(l) < 0) distintos.push(l); });
    if (distintos.length) etiquetas.push('Subs: ' + distintos.slice(0, 3).map(idioma).join(', '));
  }

  let vista = Boolean(progreso && progreso.watched === 1);
  let esFavorita = ficha.favorite === 1;
  let enWatchlist = Boolean(ficha.watchlist);
  let acciones = '';
  // Reproducir es el único con texto: es a lo que se viene. El resto, iconos
  // con su nombre al enfocarlos (ver botonIcono).
  if (!esSerie && fichero) {
    acciones =
      '<button class="boton primario boton-play" data-nav data-reproducir>' + iconoAccion('play') +
      (reanudar > 0 ? 'Reanudar ' + reloj(reanudar) + textoQueFalta(reanudar, (fichero.duration || (ficha.runtime ? ficha.runtime * 60 : 0))) : 'Reproducir') + '</button>' +
      (reanudar > 0 ? botonIcono('data-desde-cero', 'reiniciar', 'Desde el principio') : '') +
      botonIcono('data-pistas="audio"', 'audio', 'Audio') +
      botonIcono('data-pistas="subs"', 'subtitulos', 'Subtítulos');
  } else if (esSerie && ficheroPistasId) {
    acciones =
      botonIcono('data-pistas="audio"', 'audio', 'Audio') +
      botonIcono('data-pistas="subs"', 'subtitulos', 'Subtítulos');
  }
  // «Eliminar» va el último a propósito: es lo único que no se puede deshacer,
  // y no debe quedar de paso entre los botones que se usan todos los días.
  if (ficha.extras_count && ficha.extras_count > 0) {
    acciones += botonIcono('data-extras', 'extras', 'Extras (' + ficha.extras_count + ')');
  }
  acciones +=
    botonIcono('data-vista', vista ? 'vistaSi' : 'vista', vista ? 'Vista · quitar' : 'Marcar vista', vista ? ' activo' : '') +
    botonIcono('data-favorito', esFavorita ? 'favoritoSi' : 'favorito', esFavorita ? 'Quitar de favoritos' : 'Añadir a favoritos', esFavorita ? ' activo' : '') +
    botonIcono('data-watchlist', enWatchlist ? 'marcadorSi' : 'marcador', enWatchlist ? 'Quitar de ver más tarde' : 'Ver más tarde', enWatchlist ? ' activo' : '') +
    (soyAdmin ? botonIcono('data-editar', 'metadatos', 'Editar metadatos / Arte') : '') +
    (soyAdmin ? botonIcono('data-borrar', 'eliminar', 'Eliminar', ' peligro') : '');

  const directores = (ficha.cast || []).filter((c) => c.role === 'director');
  const actores = (ficha.cast || []).filter((c) => c.role === 'actor').slice(0, 10);
  const reparto = [...directores.map((d) => ({ ...d, character: 'Dirección' })), ...actores];

  // Duración en horas y minutos: «1h 34m» se lee de un vistazo desde el sofá,
  // «94 min» hay que traducirlo mentalmente.
  const duracion = !esSerie && ficha.runtime
    ? (ficha.runtime >= 60 ? Math.floor(ficha.runtime / 60) + 'h ' + Math.round(ficha.runtime % 60) + 'm' : Math.round(ficha.runtime) + 'm')
    : '';
  // Edad en la ficha: «Sin calificación»/NR si es NR; si no, la etiqueta del aviso de reproducción; sin dato, nada.
  const edad = !(ficha.mpaa && String(ficha.mpaa).trim())
    ? ''
    : etiquetaNR(ficha.mpaa, ajustes().idiomaInterfaz === 'es') || generarAvisoEdad(ficha).badge;
  const datos = [ficha.year ? String(ficha.year) : '', duracion, edad].filter(Boolean);
  const generos = (ficha.genres || []).slice(0, 4).join(', ');
  const direccion = (ficha.cast || []).filter((c) => c.role === 'director').map((c) => c.name).slice(0, 2).join(', ');

  /*
   * Una sola columna de texto sobre el fotograma, como en Plex: identidad,
   * datos, sinopsis y acciones bajan en el orden en que se leen. No hay cartel
   * porque el fondo ya es la imagen, y el detalle técnico se aparta a una
   * esquina: interesa antes de darle a reproducir, pero no compite con el resto.
   */
  // Entrada (03/12/2026): el fondo se funde y el contenido sube, ~0,3 s, solo transform y opacity. Al abrir la ficha, no al
  // repintarla (focoInicialId: se vuelve a ella) ni cuando el cartel ya vuela a pantalla completa, que hace de transición.
  const conEntrada = focoInicialId === undefined && !(vuelo && vuelo.vuela);
  let cuerpo =
    '<div class="ficha-fondo' + (conEntrada ? ' animar-entrada' : '') + '">' + (ficha.has_fanart ? '<img decoding="sync" src="' + imagen.fondo(ficha.id, 1920) + '" alt="">' : '') + '</div>' +
    '<div class="ficha-velo"></div>' +
    '<div class="ficha' + (conEntrada ? ' animar-entrada' : '') + '" data-bloque>' +
    '<div class="ficha-cuerpo">' +

    (ficha.has_logo
      ? '<img class="ficha-logo" decoding="sync" src="' + imagen.logo(ficha.id, 480) + '" alt="">' +
        '<div class="ficha-titulo-es">' + esc(ficha.title) + '</div>'
      : '<h1 class="ficha-titulo">' + esc(ficha.title) + '</h1>') +

    // Siempre presente (vacía no ocupa: ver CSS), para poder poner la marca «Vista» sin repintar la ficha.
    ('<div class="linea-datos">' +
        datos.map((d) => '<span>' + esc(d) + '</span>').join('') +
        (vista ? '<span class="chip-vista">Vista</span>' : '') +
        '</div>') +
    (generos ? '<div class="linea-generos">' + esc(generos) + '</div>' : '') +
    notasHtml(ficha) +
    (premiosEnEspanol(ficha.premios) ? '<div class="linea-premios">' + esc(premiosEnEspanol(ficha.premios)) + '</div>' : '') +

    (ficha.plot ? '<div class="sinopsis-caja" data-sinopsis><div class="sinopsis">' + esc(ficha.plot) + '</div><span class="sinopsis-ok">OK · leer entera</span></div>' : '') +
    (direccion ? '<div class="direccion">Dirigida por ' + esc(direccion) + '</div>' : '') +

    // En flujo y no en posicion absoluta: a 730 px fijos acababan encima de
    // los nombres del reparto en cuanto la sinopsis tenia tres lineas.
    // Las de audio y subtítulos van en su propio hueco: se repintan al elegir
    // pista, marcando la que se va a usar.
    (etiquetas.length || fichero || ficheroPistasId
      ? '<div class="tecnicas">' +
        etiquetas.filter((t) => !esEtiquetaDePista(t)).map((t) => '<span class="etiqueta-tec' + (t === '4K' || t.indexOf('HDR') === 0 ? ' destacada' : '') + '">' + esc(t) + '</span>').join('') +
        '<span data-chips-pistas>' +
        etiquetas.filter(esEtiquetaDePista).map((t) => '<span class="etiqueta-tec">' + esc(t) + '</span>').join('') +
        '</span></div>'
      : '') +

    '<div class="acciones">' + acciones + '</div>' +
    // Hueco para «también está en tu suscripción»; se rellena cuando conteste
    // el servidor, para no retrasar la ficha por un dato secundario.
    '<div data-donde-ver></div>' +
    '</div>' +
    (ajustes().estuche3D && ficha.has_poster
      ? '<div class="estuche-3d-tv" data-nav data-estuche tabindex="0" role="button" aria-label="Ver edición física">' +
        (ficha.has_discart ? '<img class="estuche-disco-tv" src="' + imagen.disco(ficha.id, 600) + '" alt="">' : '') +
        '<div class="estuche-caja-tv">' +
        '<div class="estuche-lomo-sup-tv' + ((ficha.tags || []).indexOf('4K') >= 0 ? ' es-4k' : '') + '">' +
        '<span class="estuche-lomo-texto-tv">' + (formatoFisico(ficha) === '4K ULTRA HD' ? '4K ULTRA HD' : formatoFisico(ficha) === 'DVD' ? 'DVD' : 'Blu-ray') + '</span>' +
        '</div>' +
        '<img class="estuche-poster-tv" decoding="sync" src="' + imagen.poster(ficha.id, 500) + '" alt="">' +
        '<div class="estuche-brillo-tv"></div>' +
        '<div class="estuche-haz-luz-tv"></div>' +
        '</div>' +
        '<div class="estuche-hint-tv">Edición física · Enter</div>' +
        '</div>'
      : '') +
    // Los logos (todos los estudios, uno debajo de otro) se ponen al llegar la lista: ver pintarLogosEstudio.
    // En series sin pestañas de temporada (sin_temporadas) el hueco de cabecera es demasiado corto
    // para flotar los logos sobre el fondo sin pisar la ventana de episodios, que empieza justo
    // debajo: van en flujo normal, empujando los episodios en vez de solaparlos.
    (ficha.studio
      ? '<div class="estudio-logo-tv-wrap' + (ficha.sin_temporadas ? ' en-flujo' : (ajustes().estuche3D && ficha.has_poster ? '' : ' sin-estuche')) + '" data-logos-estudio></div>'
      : '') +
    '</div>';

  // En una serie, los episodios van justo debajo de las acciones: es a lo que
  // se viene. El reparto y las relacionadas, después.
  let bloqueEpisodios = '';
  if (esSerie && ficha.episodes && ficha.episodes.length) {
    // La ayuda va FUERA de [data-lista-episodios]: nav.ts asume que el primer hijo de esa caja
    // es la pista que se recorta y se desplaza (ajustarListaEpisodios/desplazarLista). Metida dentro
    // como primer hijo (hasta el 03/11/2026), esas funciones medían y desplazaban la ayuda (22 px) en
    // vez de la pista real: en listas largas (sin_temporadas) la ventana nunca se recortaba ni se
    // desplazaba, y el foco se perdía pantalla abajo sin que nada lo trajera de vuelta.
    const ayudaEpisodios = '<div class="pista-ayuda-episodios">OK: opciones y sinopsis · ▶: reproducir directo</div>';
    if (ficha.sin_temporadas) {
      // Series muy largas (Los Simpson): la lista de episodios se enseña ya, sin pestañas de temporada.
      bloqueEpisodios = '<div class="episodios"><h3>Episodios</h3>' + ayudaEpisodios + '<div data-lista-episodios></div></div>';
    } else {
      const temporadas: number[] = [];
      ficha.episodes.forEach((e) => {
        if (temporadas.indexOf(e.season) < 0) temporadas.push(e.season);
      });
      temporadas.sort((a, b) => a - b);
      // La primera temporada por defecto es la 1; los especiales (0) quedan como pestaña destacada.
      let primera = temporadas[0];
      for (let i = 0; i < temporadas.length; i++) { if (temporadas[i] > 0) { primera = temporadas[i]; break; } }
      const inicial = ficha.nextUp ? ficha.nextUp.season : primera;

      bloqueEpisodios =
        '<div class="episodios"><h3>Episodios</h3><div class="temporadas">' +
        temporadas
          .map(
            (n) =>
              '<button class="temporada' + (n === inicial ? ' activa' : '') + (n === 0 ? ' especial' : '') + '" data-nav data-temporada="' + n + '">' +
              (n === 0 ? '★ Especiales' : 'Temporada ' + n) + '</button>',
          )
          .join('') +
        '</div>' + ayudaEpisodios + '<div data-lista-episodios></div></div>';
    }
  }
  cuerpo += bloqueEpisodios;

  if (reparto.length) {
    cuerpo +=
      // Misma mecanica que las filas de la portada: una pista sin saltos de
      // linea dentro de un carrusel, que se desplaza para traer al enfocado.
      // Antes el septimo actor caia a una segunda fila y se cortaba.
      // `data-bloque` es lo que permite al foco bajar hasta aqui desplazando
      // la pantalla: sin el, la fila quedaba fija y los nombres se cortaban.
      // Con la clase `fila` la navegacion lo coloca a altura fija, como a las
      // filas de la portada, en vez de medir la tarjeta: la medida se tomaba
      // antes de cargar fotos y nombres y dejaba el nombre 20 px fuera.
      '<div class="reparto fila" data-bloque><h3>Reparto</h3><div class="carrusel" data-carrusel><div class="pista">' +
      reparto
        .map(
          (p) =>
            '<div class="persona" data-nav data-persona="' + p.id + '"><div class="foto">' +
            (p.has_thumb ? '<img data-src="' + imagen.persona(p.id, 160) + '" alt="">' : '') +
            '</div><div class="nom">' + esc(p.name) + '</div>' +
            (p.character ? '<div class="pap">' + esc(p.character) + '</div>' : '') +
            '</div>',
        )
        .join('') +
      '</div></div></div>';
  }

  cuerpo += '<div data-bloque-resenas></div>';
  cuerpo += '<div data-bloque-extras></div>';

  let filasDeAbajo = '';
  if (ficha.collectionItems && ficha.collectionItems.length > 1) filasDeAbajo += filaHtml(ficha.collection || 'En la misma saga', ficha.collectionItems);
  if (ficha.similar && ficha.similar.length) filasDeAbajo += filaHtml('Relacionadas', ficha.similar);
  // Quedan por debajo de la pantalla: al abrir desde una lista se ponen con la ficha ya quieta, y pintarla cuesta menos.
  if (!previa) cuerpo += filasDeAbajo;

  cuerpo += '</div>';
  if (previa) apartar(previa);
  pintar(null, cuerpo);
  if (vuelo) vuelo.aterrizar();
  // La entrada deja `will-change` y un transform fijados (fill forwards): una capa de pantalla completa reservada
  // mientras dure la ficha. Al acabar, fuera.
  const fichaEntrando = marco.querySelector<HTMLElement>('.ficha.animar-entrada');
  if (fichaEntrando) {
    fichaEntrando.addEventListener('animationend', function fin(e) {
      if (e.target !== fichaEntrando) return;
      fichaEntrando.classList.remove('animar-entrada');
      fichaEntrando.removeEventListener('animationend', fin);
    });
  }
  // Solo se puede enfocar si se corta: parar en un texto que ya se lee entero sería una pulsación de más.
  // Con la ficha ya quieta: medirlo durante la transición salía ~50 ms peor en la QN93A (medianas de 8 aperturas, 23/12/2026).
  const cajaSinopsis = marco.querySelector<HTMLElement>('[data-sinopsis]');
  if (cajaSinopsis) window.setTimeout(() => {
    if (turno !== turnoPantalla || !cajaSinopsis.isConnected || !seCorta(cajaSinopsis.firstElementChild as HTMLElement)) return;
    cajaSinopsis.setAttribute('data-nav', '');
    cajaSinopsis.setAttribute('role', 'button');
    indexarAdemas([cajaSinopsis]);
    cajaSinopsis.addEventListener('click', () => dialogoSinopsis({
      titulo: ficha.title,
      datos: datos.concat(generos ? [generos] : []),
      texto: ficha.plot || '',
      pie: direccion ? 'Dirigida por ' + direccion : '',
      foto: ficha.has_poster ? imagen.poster(ficha.id, 500) : '',
    }));
  }, 900);
  const cajaLogos = marco.querySelector<HTMLElement>('[data-logos-estudio]');
  if (cajaLogos) void pintarLogosEstudio(ficha.id, cajaLogos);

  const conectarDeAbajo = () => marco.querySelectorAll<HTMLElement>('.tarjeta:not([data-lista])').forEach((el) => {
    el.setAttribute('data-lista', '1');
    el.addEventListener('click', () => {
      const relId = Number(el.getAttribute('data-id'));
      if (relId) {
        void pantallaFicha(relId, () => void pantallaFicha(ficha.id, vengoDe, relId), undefined, el);
      }
    });
  });
  conectarDeAbajo();
  if (previa && filasDeAbajo) {
    window.setTimeout(() => {
      const lienzo = marco.querySelector<HTMLElement>('[data-lienzo]');
      if (turno !== turnoPantalla || !lienzo || !lienzo.querySelector('.ficha')) return;
      const antes = lienzo.children.length;
      lienzo.insertAdjacentHTML('beforeend', filasDeAbajo);
      conectarDeAbajo();
      const nuevas: HTMLElement[] = [];
      for (let n = antes; n < lienzo.children.length; n++) nuevas.push(...([].slice.call(lienzo.children[n].querySelectorAll('.tarjeta')) as HTMLElement[]));
      indexarAdemas(nuevas);
      observarNuevas(nuevas);
    }, 700);
  }

  const volverAqui = () => void pantallaFicha(ficha.id, vengoDe, focoInicialId);
  const abrir = (fileId: number, episodeId: number | null, desde: number) =>
    pantallaReproductor(ficha, fileId, episodeId, desde, volverAqui);

  const bRep = marco.querySelector<HTMLElement>('[data-reproducir]');
  if (bRep && fichero) bRep.addEventListener('click', () => abrir(fichero.id, null, reanudar));
  const bCero = marco.querySelector<HTMLElement>('[data-desde-cero]');
  if (bCero && fichero) bCero.addEventListener('click', () => abrir(fichero.id, null, 0));

  const bVista = marco.querySelector<HTMLElement>('[data-vista]');
  if (bVista) {
    bVista.addEventListener('click', () => {
      // Se cambia en el sitio, como favoritos: repintar la ficha entera parecía una recarga (22/12/2026).
      api
        .marcarVista(ficha.id, !vista)
        .then(() => {
          vista = !vista;
          prepararLaVuelta(); // lo que se vea al volver ya no es lo de antes
          // El servidor deja la posición a cero tanto al marcar como al desmarcar: ya no hay nada que reanudar.
          const p = ficha.progress.filter((x) => x.episode_id === null)[0];
          if (p) { p.watched = vista ? 1 : 0; p.position = 0; }
          else ficha.progress.push({ episode_id: null, position: 0, duration: null, watched: vista ? 1 : 0 });
          // Si mientras contestaba se salió de la ficha, no hay nada que pintar.
          if (!bVista.isConnected) return;
          reanudar = 0;
          const rotulo = vista ? 'Vista · quitar' : 'Marcar vista';
          bVista.classList.toggle('activo', vista);
          bVista.innerHTML = iconoAccion(vista ? 'vistaSi' : 'vista') + '<span class="rotulo">' + rotulo + '</span>';
          bVista.setAttribute('aria-label', rotulo);
          if (bRep) bRep.innerHTML = iconoAccion('play') + 'Reproducir';
          if (bCero && bCero.parentElement) bCero.parentElement.removeChild(bCero);
          const linea = marco.querySelector<HTMLElement>('.linea-datos');
          const chip = marco.querySelector<HTMLElement>('.chip-vista');
          if (vista && !chip && linea) linea.insertAdjacentHTML('beforeend', '<span class="chip-vista">Vista</span>');
          else if (!vista && chip && chip.parentElement) chip.parentElement.removeChild(chip);
          indexar();
          avisoRapido(vista ? 'Marcada como vista' : 'Marcada como no vista');
        })
        .catch(() => aviso('No se pudo guardar'));
    });
  }

  const bEditar = marco.querySelector<HTMLElement>('[data-editar]');
  if (bEditar) {
    bEditar.addEventListener('click', () => {
      menuEditarMetadatos(ficha, () => {
        void pantallaFicha(ficha.id, vengoDe, focoInicialId);
      });
    });
  }

  const bBorrar = marco.querySelector<HTMLElement>('[data-borrar]');
  if (bBorrar) {
    bBorrar.addEventListener('click', () => {
      confirmar(
        'Eliminar «' + ficha.title + '»',
        (esSerie ? 'Se borra la serie ENTERA con su carpeta' : 'Se borra la carpeta de la película') + ', sin papelera. No se puede deshacer.',
        () => {
          api
            .borrar(ficha.id, ficha.title)
            .then((r) => {
              aviso('Eliminada: ' + r.titulo);
              void pantallaPortada();
            })
            .catch((e) => aviso((e as Error).message || 'No se pudo eliminar'));
        },
      );
    });
  }

  const bEstuche = marco.querySelector<HTMLElement>('[data-estuche]');
  if (bEstuche) {
    bEstuche.addEventListener('click', () => {
      dialogoEdicionColeccionista(ficha, bEstuche);
    });
  }

  /*
   * El botón de extras solo existe en el DOM si el título tiene extras (ficha.extras_count > 0).
   * Al pulsarlo se piden los extras y se abre el menú.
   */
  const bExtras = marco.querySelector<HTMLElement>('[data-extras]');
  if (bExtras) {
    bExtras.addEventListener('click', () => {
      const primera = marco.querySelector<HTMLElement>('[data-extra]');
      if (primera) {
        enfocar(primera);
        return;
      }
      api
        .extras(ficha.id)
        .then((r) => {
          const losExtras = r.extras || [];
          if (losExtras.length === 0) {
            aviso('Este título no tiene material extra');
            return;
          }
          menuExtras(ficha, losExtras, volverAqui, () => {
            indexar();
            enfocar(bExtras);
          });
        })
        .catch(() => { /* sin conexión */ });
    });
  }

  const bFav = marco.querySelector<HTMLElement>('[data-favorito]');
  if (bFav) {
    bFav.addEventListener('click', () => {
      // Antes estaba fijo en `true`: solo sabía añadir, nunca quitar, y el botón
      // no cambiaba, así que parecía que no hacía nada.
      // Se cambia en el sitio: repintar la ficha mandaba el foco a Reproducir.
      api
        .favorito(ficha.id, !esFavorita)
        .then(() => {
          esFavorita = !esFavorita;
          bFav.classList.toggle('activo', esFavorita);
          const rotulo = esFavorita ? 'Quitar de favoritos' : 'Añadir a favoritos';
          bFav.innerHTML = iconoAccion(esFavorita ? 'favoritoSi' : 'favorito') + '<span class="rotulo">' + rotulo + '</span>';
          bFav.setAttribute('aria-label', rotulo);
          avisoRapido(esFavorita ? 'Añadida a favoritos' : 'Quitada de favoritos');
        })
        .catch(() => aviso('No se pudo guardar'));
    });
  }

  const bWatch = marco.querySelector<HTMLElement>('[data-watchlist]');
  if (bWatch) {
    bWatch.addEventListener('click', () => {
      api
        .watchlistToggle(ficha.id, !enWatchlist)
        .then(() => {
          enWatchlist = !enWatchlist;
          bWatch.classList.toggle('activo', enWatchlist);
          const rotulo = enWatchlist ? 'Quitar de ver más tarde' : 'Ver más tarde';
          bWatch.innerHTML = iconoAccion(enWatchlist ? 'marcadorSi' : 'marcador') + '<span class="rotulo">' + rotulo + '</span>';
          bWatch.setAttribute('aria-label', rotulo);
          avisoRapido(enWatchlist ? 'Añadida a ver más tarde' : 'Quitada de ver más tarde');
        })
        .catch(() => aviso('No se pudo guardar'));
    });
  }

  /*
   * Las etiquetas de audio y subtítulos enseñan **lo que se va a oír y leer**:
   * la pista elegida (o la que se pondría sola) va marcada en ámbar, y si la
   * tele no la lee, se dice que se convertirá. Se pintan al abrir la ficha y
   * se repintan al elegir otra cosa en «Audio» o «Subtítulos».
   */
  const pintarChipsDePistas = (info: InfoReproduccion) => {
    const hueco = marco.querySelector<HTMLElement>('[data-chips-pistas]');
    if (!hueco || !ficheroPistasId) return;
    const propia = seleccion.fileId === ficheroPistasId;
    const deLaSerie = esSerie && seleccionSerie && seleccionSerie.itemId === ficha.id ? resolverSerie(info, seleccionSerie) : null;
    const guardadas = pistasGuardadas(info);
    const iAudio = propia ? seleccion.audio : guardadas.audio !== null ? guardadas.audio : deLaSerie ? deLaSerie.audio : pistaInicial(info.audio);
    const iSub = propia ? seleccion.subtitulo : guardadas.subtitulo !== null ? guardadas.subtitulo : deLaSerie ? deLaSerie.subtitulo : -1;
    const chip = (texto: string, elegida: boolean) =>
      '<span class="etiqueta-tec' + (elegida ? ' elegida' : '') + '">' + (elegida ? '\u25b6 ' : '') + esc(texto) + '</span>';
    let html = '';
    info.audio.forEach((a, i) => {
      if (i !== iAudio && i >= 3) return;
      html += chip(nombreAudio(a) + (a.compatible === false && i === iAudio ? ' \u00b7 se convertirá a DD+' : ''), i === iAudio);
    });
    const subsIncrustados = info.subtitles.filter((s) => s.source === 'embedded');
    const subsExternos = info.subtitles.filter((s) => s.source === 'external');
    const totalSubs = subsIncrustados.length + subsExternos.length;
    const subTexto = (() => {
      if (iSub === -1) {
        return totalSubs > 0 ? 'Subtítulos: Desactivados (' + totalSubs + ' disp.)' : 'Sin subtítulos';
      }
      if (iSub >= 0 && subsIncrustados[iSub]) {
        const s = subsIncrustados[iSub];
        return 'Subtítulos: ' + (s.title ? s.title + ' (' + idioma(s.language) + ')' : idioma(s.language) + (s.forced ? ' (forzados)' : ''));
      }
      if (iSub <= -10 && subsExternos[-(iSub + 10)]) {
        const s = subsExternos[-(iSub + 10)];
        return 'Subtítulos (SRT): ' + (s.title ? s.title : idioma(s.language) + (s.forced ? ' (forzados)' : ''));
      }
      return 'Sin subtítulos';
    })();
    html += chip(subTexto, iSub !== -1);
    hueco.innerHTML = html;
  };
  if (ficheroPistasId) api.pistas(ficheroPistasId).then(pintarChipsDePistas).catch(() => undefined);

  marco.querySelectorAll<HTMLElement>('[data-pistas]').forEach((el) => {
    el.addEventListener('click', () => {
      if (ficheroPistasId) void menuPistas(ficheroPistasId, el.getAttribute('data-pistas') === 'audio' ? 'audio' : 'subs', pintarChipsDePistas, esSerie ? ficha.id : undefined);
    });
  });

  marco.querySelectorAll<HTMLElement>('[data-persona]').forEach((el) => {
    el.addEventListener('click', () => void pantallaPersona(Number(el.getAttribute('data-persona')), () => void pantallaFicha(ficha.id, vengoDe, focoInicialId)));
  });

  if (esSerie && ficha.episodes) {
    const panelDetalleEpisodio = (ep: NonNullable<Ficha['episodes']>[number], elEp: HTMLElement) => {
      const teclasAntes = manejadorActual();
      const focoAntes = actual();
      const p = ficha.progress.filter((x) => x.episode_id === ep.id)[0];
      const pos = p ? p.position : 0;
      const esVisto = Boolean(p && p.watched);
      const totalSeg = (p && p.duration) || ep.duration || 0;
      const durMin = totalSeg > 0 ? Math.round(totalSeg / 60) + ' min' : '';
      const tieneProgreso = pos >= 45 && !esVisto;

      const capa = document.createElement('div');
      capa.className = 'capa';

      const urlFoto = ep.has_thumb ? imagen.episodio(ep.id, 480) : '';

      capa.innerHTML =
        '<div class="panel panel-detalle-ep">' +
        '<div class="detalle-ep-cabecera">' +
        (urlFoto ? '<div class="detalle-ep-foto-wrap"><img src="' + esc(urlFoto) + '" alt="" class="detalle-ep-foto" /></div>' : '') +
        '<div class="detalle-ep-info">' +
        '<div class="detalle-ep-sub">Temporada ' + ep.season + ' · Episodio ' + ep.episode + (durMin ? ' · ' + durMin : '') + '</div>' +
        '<h3 class="detalle-ep-titulo">' + esc(ep.title || 'Episodio ' + ep.episode) + '</h3>' +
        '<div class="detalle-ep-estado' + (esVisto ? ' visto' : '') + '">' + (esVisto ? '✓ Marcado como visto' : tieneProgreso ? 'En reproducción (' + reloj(Math.round(pos)) + ')' : 'Pendiente de ver') + '</div>' +
        '</div>' +
        '</div>' +
        (ep.plot ? '<div class="sinopsis-caja" data-sinopsis><div class="detalle-ep-sinopsis">' + esc(ep.plot) + '</div></div>' : '<div class="detalle-ep-sinopsis vacia">Sin sinopsis disponible para este episodio.</div>') +
        '<div class="detalle-ep-botones">' +
        '<button class="linea enfocado" data-nav data-ep-play>' + (tieneProgreso ? 'Reanudar desde ' + reloj(Math.round(pos)) : 'Reproducir') + '</button>' +
        (tieneProgreso || esVisto ? '<button class="linea" data-nav data-ep-inicio>Reproducir desde el inicio</button>' : '') +
        '<button class="linea" data-nav data-ep-toggle>' + (esVisto ? 'Marcar como no visto' : 'Marcar como visto') + '</button>' +
        '<button class="linea" data-nav data-ep-cerrar>Cerrar</button>' +
        '</div>' +
        '</div>';

      marco.appendChild(capa);
      const cajaPlot = capa.querySelector<HTMLElement>('[data-sinopsis]');
      if (cajaPlot && seCorta(cajaPlot.firstElementChild as HTMLElement)) {
        cajaPlot.setAttribute('data-nav', '');
        cajaPlot.setAttribute('role', 'button');
        cajaPlot.insertAdjacentHTML('beforeend', '<span class="sinopsis-ok">OK · leer entera</span>');
        cajaPlot.addEventListener('click', () => dialogoSinopsis({
          titulo: ep.title || 'Episodio ' + ep.episode,
          datos: [ficha.title, 'Temporada ' + ep.season + ' · Episodio ' + ep.episode].concat(durMin ? [durMin] : []),
          texto: ep.plot || '',
          pie: '',
          foto: ficha.has_poster ? imagen.poster(ficha.id, 500) : '',
        }));
      }
      indexar();

      const cerrar = () => {
        if (capa.parentElement) capa.parentElement.removeChild(capa);
        indexar();
        alPulsar(teclasAntes);
        if (focoAntes) enfocar(focoAntes);
      };

      const btnPlay = capa.querySelector<HTMLElement>('[data-ep-play]');
      const btnInicio = capa.querySelector<HTMLElement>('[data-ep-inicio]');
      const btnToggle = capa.querySelector<HTMLElement>('[data-ep-toggle]');
      const btnCerrar = capa.querySelector<HTMLElement>('[data-ep-cerrar]');

      if (btnPlay) {
        btnPlay.addEventListener('click', () => {
          cerrar();
          if (ep.file_id) abrir(ep.file_id, ep.id, tieneProgreso ? pos : 0);
        });
      }
      if (btnInicio) {
        btnInicio.addEventListener('click', () => {
          cerrar();
          if (ep.file_id) abrir(ep.file_id, ep.id, 0);
        });
      }
      if (btnToggle) {
        btnToggle.addEventListener('click', () => {
          const nuevoVisto = !esVisto;
          void api.marcarVista(ficha.id, nuevoVisto, ep.id).then(() => {
            prepararLaVuelta();
            let prog = ficha.progress.filter((x) => x.episode_id === ep.id)[0];
            if (prog) {
              prog.watched = nuevoVisto ? 1 : 0;
              if (!nuevoVisto) prog.position = 0;
            } else {
              ficha.progress.push({ episode_id: ep.id, position: 0, duration: ep.duration, watched: nuevoVisto ? 1 : 0 });
            }
            if (nuevoVisto) {
              elEp.classList.add('vista');
              if (!elEp.querySelector('.ep-visto')) {
                const imgWrap = elEp.querySelector('.ep-imagen');
                if (imgWrap) imgWrap.insertAdjacentHTML('beforeend', '<span class="ep-visto" title="Visto">✓</span>');
              }
              const pBar = elEp.querySelector('.progreso');
              if (pBar && pBar.parentElement) pBar.parentElement.removeChild(pBar);
            } else {
              elEp.classList.remove('vista');
              const check = elEp.querySelector('.ep-visto');
              if (check && check.parentElement) check.parentElement.removeChild(check);
            }
            aviso(nuevoVisto ? 'Episodio marcado como visto' : 'Episodio marcado como pendiente');
            cerrar();
          }).catch((err) => {
            aviso('Error al actualizar: ' + ((err as Error).message || 'desconocido'));
          });
        });
      }
      if (btnCerrar) btnCerrar.addEventListener('click', cerrar);

      enfocar(btnPlay || btnCerrar);
      alPulsar((tecla) => {
        if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
          cerrar();
          return true;
        }
        return false;
      });
    };

    let temporadaPintada: number | null = null;
    const pintarEpisodios = (temporada: number) => {
      const caja = marco.querySelector<HTMLElement>('[data-lista-episodios]');
      if (!caja) return;
      const deLaTemporada = ficha.sin_temporadas
        ? ficha.episodes!.filter((e) => e.file_id)
        : ficha.episodes!.filter((e) => e.season === temporada && e.file_id);

      caja.innerHTML =
        '<div class="pista-episodios">' + deLaTemporada
        .map((e) => {
          const p = ficha.progress.filter((x) => x.episode_id === e.id)[0];
          const total = (p && p.duration) || e.duration || 0;
          const pct = p && !p.watched && total ? Math.min(100, (p.position / total) * 100) : 0;
          const durMin = total > 0 ? Math.round(total / 60) + ' min' : '';
          const esVisto = p && p.watched;
          return (
            '<div class="episodio' + (esVisto ? ' vista' : '') + '" data-nav data-file="' + e.file_id + '" data-ep="' + e.id + '">' +
            '<div class="ep-imagen">' +
            (e.has_thumb ? '<img data-src="' + imagen.episodio(e.id, 320) + '" alt="">' : '') +
            '<span class="ep-num">' + (ficha.sin_temporadas ? e.season + 'x' + e.episode : 'E' + e.episode) + '</span>' +
            (durMin ? '<span class="ep-duracion">' + esc(durMin) + '</span>' : '') +
            (esVisto ? '<span class="ep-visto" title="Visto">✓</span>' : '') +
            (pct > 1 ? '<div class="progreso"><i style="width:' + pct.toFixed(0) + '%"></i></div>' : '') +
            '</div>' +
            '<div class="ep-titulo">' + esc(e.title || 'Episodio ' + e.episode) + '</div>' +
            '</div>'
          );
        })
        .join('') + '</div>';
      dibujarEpisodiosCerca(caja.firstElementChild as HTMLElement, 0);
      observarImagenes();

      caja.querySelectorAll<HTMLElement>('.episodio').forEach((el) => {
        const epId = Number(el.getAttribute('data-ep'));
        const epObj = ficha.episodes?.find((x) => x.id === epId);

        el.addEventListener('abrir-detalle', () => {
          if (epObj) panelDetalleEpisodio(epObj, el);
        });

        el.addEventListener('click', () => {
          if (epObj) panelDetalleEpisodio(epObj, el);
        });
      });

      if (!ficha.sin_temporadas) {
        marco.querySelectorAll<HTMLElement>('[data-temporada]').forEach((el) => {
          if (Number(el.getAttribute('data-temporada')) === temporada) el.classList.add('activa');
          else el.classList.remove('activa');
        });
      }
      ajustarListaEpisodios(caja);
      indexar();
      // Al cambiar de temporada los episodios entran por el lado hacia el que se va.
      if (temporadaPintada !== null && temporadaPintada !== temporada && conMovimiento()) {
        const lado = temporada > temporadaPintada ? 70 : -70;
        caja.animate([
          { opacity: 0, transform: 'translateX(' + lado + 'px)' },
          { opacity: 1, transform: 'translateX(0px)' },
        ], { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      }
      temporadaPintada = temporada;
    };

    // El logo carga despues de pintar y empuja todo lo de debajo: la ventana de
    // la lista y las posiciones del indice se tomaron con la ficha mas corta.
    const logo = marco.querySelector<HTMLImageElement>('.ficha-logo');
    if (logo && !logo.complete) {
      logo.addEventListener('load', () => {
        const caja = marco.querySelector<HTMLElement>('[data-lista-episodios]');
        if (caja) ajustarListaEpisodios(caja);
        indexar();
      });
    }

    if (ficha.sin_temporadas) {
      pintarEpisodios(0);
    } else {
      marco.querySelectorAll<HTMLElement>('[data-temporada]').forEach((el) => {
        el.addEventListener('click', () => pintarEpisodios(Number(el.getAttribute('data-temporada'))));
      });
      pintarEpisodios(ficha.nextUp ? ficha.nextUp.season : Number(marco.querySelector<HTMLElement>('[data-temporada]')!.getAttribute('data-temporada')));
    }
  }

  /*
   * El foco empieza en «Reproducir» (o «Reanudar»); en una serie, en el
   * episodio que toca ver. Antes apuntaba a una clase que no existía y caía
   * en la primera cosa navegable de la página: el «Inicio» del menú.
   */
  /*
   * «También en tu suscripción», sin bloquear la ficha: si el lote todavía no
   * ha pasado por este título no sale nada, y ya está. El botón abre la app de
   * la plataforma —no se puede reproducir aquí, va cifrada— y solo se ofrece si
   * esa app está instalada de verdad, según `getAppsInfo()`.
   */
  void api
    .dondeVer(id)
    .then((d) => {
      const hueco = marco.querySelector<HTMLElement>('[data-donde-ver]');
      if (!hueco || !d.suscripcion.length) return;
      hueco.innerHTML =
        '<div class="donde-ver"><span class="donde-ver-texto">También en:</span>' +
        d.suscripcion
          .map((p) => {
            const app = idDeApp(p.clave);
            return app
              ? '<button class="boton donde-ver-app" data-nav data-abrir-app="' + p.clave + '">' + esc(p.nombre) + '</button>'
              : '<span class="donde-ver-chip">' + esc(p.nombre) + '</span>';
          })
          .join('') +
        '</div>';
      hueco.querySelectorAll<HTMLElement>('[data-abrir-app]').forEach((el) => {
        el.addEventListener('click', () => {
          if (!abrirApp(el.getAttribute('data-abrir-app') || '')) aviso('No se pudo abrir la aplicación');
        });
      });
      indexar();
    })
    .catch(() => undefined);

  /*
   * «Tráiler» solo si TMDb tiene alguno: se pregunta después de pintar para
   * no retrasar la ficha. En una serie, al pulsarlo se pide el de la
   * temporada elegida (el servidor da el de la serie si esa no tiene).
   */
  void api
    .trailer(id)
    .then((r) => {
      const acciones = marco.querySelector<HTMLElement>('.ficha .acciones');
      if (!r.trailer || !acciones || acciones.querySelector('[data-trailer]')) return;
      const molde = document.createElement('div');
      molde.innerHTML = botonIcono('data-trailer', 'trailer', 'Tráiler');
      const boton = molde.firstChild as HTMLElement;
      acciones.insertBefore(boton, acciones.querySelector('[data-extras], [data-vista]'));
      boton.addEventListener('click', () => {
        const activa = marco.querySelector<HTMLElement>('.temporada.activa');
        const temporada = esSerie && activa ? Number(activa.getAttribute('data-temporada')) : undefined;
        api
          .trailer(id, temporada)
          .then((t) => { if (t.trailer) verTrailer(t.trailer.youtube); })
          .catch(() => aviso('No se pudo cargar el tráiler'));
      });
      indexar();
    })
    .catch(() => undefined);

  void api
    .resenas(id)
    .then((r) => {
      const hueco = marco.querySelector<HTMLElement>('[data-bloque-resenas]');
      if (!hueco || !r.items || !r.items.length) return;
      hueco.innerHTML =
        '<div class="resenas fila" data-bloque><h3>Reseñas</h3><div class="carrusel" data-carrusel><div class="pista">' +
        r.items
          .map(
            (res) =>
              '<div class="tarjeta-resena" data-nav data-resena>' +
              '<div class="resena-cabecera"><span class="resena-autor">' +
              esc(res.autor) +
              '</span>' +
              (res.valor ? '<span class="nota">★ ' + res.valor.toFixed(1) + '</span>' : '') +
              '</div><div class="resena-cuerpo">' +
              esc(res.contenido) +
              '</div>' +
              (res.pie ? '<div class="resena-pie">' + esc(res.pie) + '</div>' : '') +
              '</div>',
          )
          .join('') +
        // Faltaba este cierre: el resultado de la línea siguiente (undefined)
        // acababa pintado como texto y los clics se conectaban antes de que
        // existieran las tarjetas, así que no se podía abrir ninguna.
        '</div></div></div>';
      hueco.querySelectorAll<HTMLElement>('[data-resena]').forEach((el, idx) => {
        el.addEventListener('click', () => {
          const res = r.items[idx];
          if (res) dialogoResena(res.autor, NOMBRE_FUENTE[res.fuente] || '', res.contenido + (res.pie ? '\n\n' + res.pie : ''));
        });
      });
      indexar();
    })
    .catch(() => undefined);

  if (ficha.extras_count && ficha.extras_count > 0) {
    void api
      .extras(ficha.id)
      .then((r) => {
        const hueco = marco.querySelector<HTMLElement>('[data-bloque-extras]');
        if (!hueco || !r.extras || !r.extras.length) return;
        const extras = r.extras;
        hueco.innerHTML =
          '<div class="extras-fila fila" data-bloque><h3>Material adicional y Extras (' + extras.length + ')</h3><div class="carrusel" data-carrusel><div class="pista">' +
          extras
            .map((e) => {
              const dur = e.duration ? minutos(e.duration) : '';
              const pct = e.duration ? Math.min(100, (puntoExtra(e) / e.duration) * 100) : 0;
              return (
                '<div class="tarjeta-extra" data-nav data-extra="' + e.id + '">' +
                '<div class="extra-foto">' +
                '<img data-src="' + imagen.extra(e.id) + '" alt="">' +
                '<span class="badge-tipo">' + esc(e.tipo) + '</span>' +
                (dur ? '<span class="badge-dur">' + esc(dur) + '</span>' : '') +
                (pct > 1 ? '<div class="progreso"><i style="width:' + pct.toFixed(0) + '%"></i></div>' : '') +
                '</div>' +
                '<div class="nombre">' + esc(e.titulo) + '</div>' +
                (e.grupo ? '<div class="sub">' + esc(e.grupo) + '</div>' : '') +
                '</div>'
              );
            })
            .join('') +
          '</div></div></div>';
        hueco.querySelectorAll<HTMLElement>('[data-extra]').forEach((el) => {
          const idExtra = Number(el.getAttribute('data-extra'));
          const elExtra = extras.find((x) => x.id === idExtra);
          if (elExtra) {
            el.addEventListener('click', () => {
              verExtra(ficha, elExtra, volverAqui);
            });
          }
        });
        indexar();
        observarImagenes();
        const visto = extraAlVolver ? hueco.querySelector<HTMLElement>('[data-extra="' + extraAlVolver + '"]') : null;
        extraAlVolver = 0;
        if (visto) enfocar(visto);
      })
      .catch(() => undefined);
  }

  const tarjetaDeAntes = focoInicialId ? marco.querySelector<HTMLElement>('.tarjeta[data-id="' + focoInicialId + '"]') : null;
  const episodioQueToca = ficha.nextUp
    ? marco.querySelector<HTMLElement>('[data-ep="' + ficha.nextUp.id + '"]')
    : null;
  enfocar(
    tarjetaDeAntes ||
      (esSerie ? episodioQueToca || marco.querySelector<HTMLElement>('[data-lista-episodios] [data-nav]') : null) ||
      marco.querySelector<HTMLElement>('.acciones [data-nav]') ||
      marco.querySelector<HTMLElement>('.ficha [data-nav]'),
  );
  alPulsar((tecla) => {
    if (tecla === TECLA.REPRODUCIR || tecla === TECLA.PLAY_PAUSA) {
      const foco = actual();
      if (foco && foco.classList.contains('episodio')) {
        const epId = Number(foco.getAttribute('data-ep'));
        const fileId = Number(foco.getAttribute('data-file'));
        const p = ficha.progress.filter((x) => x.episode_id === epId)[0];
        abrir(fileId, epId, p && !p.watched ? p.position : 0);
        return true;
      }
      if (!esSerie && fichero) {
        abrir(fichero.id, null, reanudar);
        return true;
      }
      if (esSerie && ficha.nextUp) {
        const ep = (ficha.episodes || []).find((e) => e.id === ficha.nextUp!.id);
        if (ep && ep.file_id) {
          const p = ficha.progress.filter((x) => x.episode_id === ep.id)[0];
          abrir(ep.file_id, ep.id, p && !p.watched && p.position >= 45 ? p.position : 0);
          return true;
        }
      }
    }
    if (tecla === TECLA.INFO) {
      const foco = actual();
      if (foco && foco.classList.contains('episodio')) {
        foco.dispatchEvent(new CustomEvent('abrir-detalle'));
        return true;
      }
    }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      // A la pantalla de la que se vino, con su sitio; solo si no hay de dónde,
      // a la portada.
      cartelDeVuelta = { id: ficha.id, hasta: Date.now() + 1500 };
      if (apartada && apartada.reabrir === vengoDe) { volverALista(apartada); return true; }
      const irse = () => {
        if (turno !== turnoPantalla) return;
        if (vengoDe) vengoDe();
        else void pantallaPortada();
      };
      const cuerpoAhora = marco.querySelector<HTMLElement>('.contenido');
      if (!conMovimiento() || !cuerpoAhora) { irse(); return true; }
      // La ficha se apaga nada más pulsar, y solo entonces se monta la pantalla de antes: si no, mientras se montaba no se
      // veía ninguna reacción a la tecla.
      alPulsar(() => true);
      cuerpoAhora.classList.add('saliendo');
      let ido = false;
      const una = () => { if (!ido) { ido = true; irse(); } };
      requestAnimationFrame(() => requestAnimationFrame(una));
      window.setTimeout(una, 150);
      return true;
    }
    return false;
  });
  // Con la ficha ya quieta, se pide lo que hará falta para volver.
  window.setTimeout(() => { if (turno === turnoPantalla) prepararLaVuelta(); }, 900);
}


/* ---------------------------------------------------- pistas y personas */

/**
 * Selección de audio y subtítulos. Se guarda por fichero y el reproductor la
 * aplica sobre AVPlay, que enumera sus propias pistas en el orden del fichero.
 */
export const seleccion: { fileId: number; audio: number; subtitulo: number; audioId?: number; convertir: boolean } =
  { fileId: 0, audio: 0, subtitulo: -1, convertir: false };

type PistaInfo = { id: number; codec: string; language: string | null; channels: number | null; default?: boolean; compatible?: boolean; atmos?: boolean };

const esAtmos = (a: PistaInfo) => a.atmos === true || /atmos|joc/i.test(a.codec);

/** Nombre limpio de un códec de audio («Dolby Digital Plus Atmos», «Dolby TrueHD Atmos», «DTS-HD Master Audio»…): nunca el identificador interno. */
function nombreCodecAudio(codec: string | null | undefined, atmos: boolean): string {
  const c = (codec || '').toLowerCase().replace(/[\s/.:-]+/g, '_');
  const conAtmos = atmos || c.indexOf('atmos') >= 0 || c.indexOf('joc') >= 0;
  if (c.indexOf('truehd') === 0 || c.indexOf('mlp') === 0) return conAtmos ? 'Dolby TrueHD Atmos' : 'Dolby TrueHD';
  if (c.indexOf('eac3') === 0 || c === 'ddp') return conAtmos ? 'Dolby Digital Plus Atmos' : 'Dolby Digital Plus';
  if (c.indexOf('ac3') === 0 || c === 'dd') return 'Dolby Digital';
  if (c.indexOf('dts') === 0) {
    if (c.indexOf('_x') >= 0) return 'DTS:X';
    if (c.indexOf('ma') >= 0 && c.indexOf('hd') >= 0) return 'DTS-HD Master Audio';
    if (c.indexOf('hra') >= 0) return 'DTS-HD High Resolution';
    if (c.indexOf('hd') >= 0) return 'DTS-HD';
    return 'DTS';
  }
  const otros: { [k: string]: string } = { aac: 'AAC', flac: 'FLAC', mp3: 'MP3', mp2: 'MP2', opus: 'Opus', vorbis: 'Vorbis', alac: 'ALAC' };
  if (otros[c]) return otros[c];
  if (c.indexOf('pcm') === 0) return 'PCM';
  return c ? c.replace(/_/g, ' ').toUpperCase() : '';
}

function disposicionCanales(canales: number | null | undefined): string {
  const mapa: { [k: number]: string } = { 1: '1.0', 2: '2.0', 3: '2.1', 4: '4.0', 5: '5.0', 6: '5.1', 7: '6.1', 8: '7.1' };
  return canales ? (mapa[canales] || canales + 'ch') : '';
}

/**
 * Que pista de audio se pone al empezar, si nadie ha elegido a mano.
 *
 * AVPlay reproduce la primera del contenedor y no mira la marca `default`
 * (Samsung no documenta que la respete). En 81 peliculas de la biblioteca la
 * pista Atmos es la inglesa, en segunda posicion, asi que hay que decidirlo
 * aqui: idioma preferido primero; dentro del idioma, Atmos antes que 5.1 a
 * secas; y si asi se prefiere, Atmos aunque sea en otro idioma. Las pistas que
 * la tele no decodifica solo se cogen si no hay otra.
 */
function pistaInicial(audios: PistaInfo[]): number {
  if (audios.length === 0) return 0;
  const def = audios.findIndex((a) => a.default && a.compatible !== false);
  if (def >= 0) return def;
  const comp = audios.findIndex((a) => a.compatible !== false);
  return comp >= 0 ? comp : 0;
}

/** `1 h 28 min` / `24 min`: lo que falta de una película. Vacío si no se sabe el total. */
function textoQueFalta(posicion: number, total: number): string {
  const min = Math.round((total - posicion) / 60);
  if (!total || min < 1) return '';
  return ' · faltan ' + (min >= 60 ? Math.floor(min / 60) + ' h ' + (min % 60) + ' min' : min + ' min');
}

/**
 * Lo elegido en una serie, por IDIOMA y no por número de pista: cada episodio es
 * otro fichero con sus propias pistas. Vale para todos los episodios de ese título
 * mientras la app siga abierta (mismo criterio que la app del móvil).
 */
type SeleccionSerie = { itemId: number; audioIdioma: string | null; sub: { language: string | null; forced: boolean } | null };
let seleccionSerie: SeleccionSerie | null = null;

function mismoIdioma(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const base = (x: string) => x.toLowerCase().trim().split(/[-_]/)[0];
  const es = (x: string) => ['spa', 'es', 'esp', 'spanish', 'castellano'].indexOf(base(x)) >= 0;
  return (es(a) && es(b)) || base(a) === base(b);
}

/** Qué pista de audio y de subtítulos de ESTE fichero corresponden a lo elegido para la serie. */
function resolverSerie(info: InfoReproduccion, s: SeleccionSerie): { audio: number; subtitulo: number } {
  let audio = pistaInicial(info.audio);
  if (s.audioIdioma) {
    const i = info.audio.findIndex((a) => mismoIdioma(a.language, s.audioIdioma));
    if (i >= 0) audio = i;
  }
  let subtitulo = -1;
  if (s.sub) {
    const q = s.sub;
    const inc = info.subtitles.filter((x) => x.source === 'embedded');
    const ext = info.subtitles.filter((x) => x.source === 'external');
    let i = inc.findIndex((x) => mismoIdioma(x.language, q.language) && !!x.forced === q.forced);
    if (i < 0) i = inc.findIndex((x) => mismoIdioma(x.language, q.language));
    if (i >= 0) subtitulo = i;
    else {
      const j = ext.findIndex((x) => mismoIdioma(x.language, q.language));
      if (j >= 0) subtitulo = -(10 + j);
    }
  }
  return { audio, subtitulo };
}

/** Anota en la serie lo que se acaba de elegir (audio u ordinal de subtítulo). */
function recordarSerie(itemId: number, tipo: 'audio' | 'subs', info: InfoReproduccion, v: number) {
  const s: SeleccionSerie = seleccionSerie && seleccionSerie.itemId === itemId ? seleccionSerie : { itemId, audioIdioma: null, sub: null };
  if (tipo === 'audio') {
    s.audioIdioma = info.audio[v] ? info.audio[v].language : null;
  } else if (v === -1) {
    s.sub = null;
  } else {
    const inc = info.subtitles.filter((x) => x.source === 'embedded');
    const ext = info.subtitles.filter((x) => x.source === 'external');
    const pista = v >= 0 ? inc[v] : ext[-(v + 10)];
    s.sub = pista ? { language: pista.language, forced: !!pista.forced } : null;
  }
  seleccionSerie = s;
}

/** Pregunta antes de algo irreversible. «Volver» del mando cancela. */
function confirmar(titulo: string, detalle: string, alAceptar: () => void) {
  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML =
    '<div class="panel"><h3>' + esc(titulo) + '</h3><p class="dato">' + esc(detalle) + '</p>' +
    '<button class="linea" data-nav data-cancelar>Cancelar</button>' +
    '<button class="linea peligro" data-nav data-aceptar>Sí, eliminar</button></div>';
  marco.appendChild(capa);
  indexar();
  const anterior = actual();
  // El mando vuelve a quien lo tenía, no a la portada: cancelar un borrado y
  // pulsar Volver te sacaba al inicio desde cualquier sitio.
  const teclasAntes = manejadorActual();
  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    indexar();
    enfocar(anterior);
    alPulsar(teclasAntes);
  };
  const bCancelar = capa.querySelector<HTMLElement>('[data-cancelar]');
  const bAceptar = capa.querySelector<HTMLElement>('[data-aceptar]');
  if (bCancelar) bCancelar.addEventListener('click', cerrar);
  if (bAceptar) bAceptar.addEventListener('click', () => { cerrar(); alAceptar(); });
  enfocar(bCancelar);
  alPulsar((tecla) => { if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) { cerrar(); return true; } return false; });
}

/** Las etiquetas de la ficha que hablan de pistas, para pintarlas aparte. */
function esEtiquetaDePista(t: string): boolean {
  return t.indexOf('Subs:') === 0 || /^(Dolby|DTS|AAC|FLAC|MP3|Opus|PCM|TRUEHD|EAC3|AC3)/i.test(t);
}

/**
 * Lo que este perfil dejó elegido en este fichero (audio y subtítulos), como ordinales de la lista de pistas, o null si
 * no hay nada guardado. Una sola función para la ficha, el menú y el reproductor: la ficha la ignoraba y enseñaba
 * «Español» y «Desactivados» aunque estuviera guardado el inglés con subtítulos (visto el 19/10/2026; el servidor sí lo
 * guardaba, por perfil, en `progress.audio_track` y `subtitle_track`).
 */
function pistasGuardadas(info: InfoReproduccion): { audio: number | null; subtitulo: number | null } {
  let audio: number | null = null;
  let subtitulo: number | null = null;
  if (info.savedAudio != null) {
    const idx = info.audio.findIndex((a) => String(a.id) === String(info.savedAudio));
    if (idx >= 0) audio = idx;
  }
  if (info.savedSubtitle === 'off') {
    subtitulo = -1;
  } else if (info.savedSubtitle) {
    const subsInc = info.subtitles.filter((x) => x.source === 'embedded');
    const subsExt = info.subtitles.filter((x) => x.source === 'external');
    const iInc = subsInc.findIndex((x) => x.id === info.savedSubtitle);
    const iExt = subsExt.findIndex((x) => x.id === info.savedSubtitle);
    if (iInc >= 0) subtitulo = iInc;
    else if (iExt >= 0) subtitulo = -(10 + iExt);
  }
  return { audio: audio, subtitulo: subtitulo };
}

async function menuPistas(fileId: number, tipo: 'audio' | 'subs', alCambiar?: (info: InfoReproduccion) => void, serieId?: number) {
  let info: InfoReproduccion;
  try {
    info = await api.pistas(fileId);
  } catch (e) {
    // El servidor explica por que (p. ej. el fichero ya no esta); si no, generico.
    const mensaje = e && (e as Error).message && (e as Error).message.indexOf('Error ') !== 0 ? (e as Error).message : 'No se pudieron leer las pistas';
    aviso(mensaje);
    return;
  }

  if (seleccion.fileId !== fileId) {
    seleccion.fileId = fileId;
    seleccion.audio = 0;
    seleccion.subtitulo = -1;
    const guardadas = pistasGuardadas(info);
    if (guardadas.audio !== null) {
      seleccion.audio = guardadas.audio;
      seleccion.audioId = info.audio[guardadas.audio].id;
      seleccion.convertir = info.audio[guardadas.audio].compatible === false;
    }
    if (guardadas.subtitulo !== null) seleccion.subtitulo = guardadas.subtitulo;
    // En una serie, si no había pista guardada para este episodio, partir de lo ya elegido para ella (por idioma)
    if (serieId !== undefined && seleccionSerie && seleccionSerie.itemId === serieId && info.savedAudio == null) {
      const r = resolverSerie(info, seleccionSerie);
      seleccion.audio = r.audio;
      seleccion.subtitulo = r.subtitulo;
      const p = info.audio[r.audio];
      seleccion.audioId = p ? p.id : undefined;
      seleccion.convertir = !!p && p.compatible === false;
    }
  }

  const subsIncrustados = info.subtitles.filter((s) => s.source === 'embedded');
  const subsExternos = info.subtitles.filter((s) => s.source === 'external');

  const opcionesSubs: { i: number; texto: string }[] = [{ i: -1, texto: 'Desactivados' }];
  subsIncrustados.forEach((sb, idx) => {
    const pgsTag = sb.codec === 'hdmv_pgs_subtitle' ? ' [PGS]' : '';
    opcionesSubs.push({
      i: idx,
      texto: 'Incrustado: ' + (sb.title ? sb.title + ' (' + idioma(sb.language) + ')' : idioma(sb.language) + (sb.forced ? ' (forzados)' : '')) + pgsTag,
    });
  });
  subsExternos.forEach((sb, idx) => {
    opcionesSubs.push({
      i: -(10 + idx),
      texto: 'Externo (SRT): ' + (sb.title ? sb.title : idioma(sb.language) + (sb.forced ? ' (forzados)' : '')),
    });
  });
  if (tipo === 'subs' && soyAdmin) {
    opcionesSubs.push({
      i: -99,
      texto: '🔍 Buscar subtítulos en internet…',
    });
  }

  const opciones =
    tipo === 'audio'
      ? info.audio.map((a, i) => ({
          i,
          texto:
            idioma(a.language) + ' · ' +
            nombreCodecAudio(a.codec, esAtmos(a)) +
            (a.channels ? ' ' + disposicionCanales(a.channels) : '') +
            (a.compatible === false ? ' · la tele no la lee: se convertirá a DD+' : ''),
        }))
      : opcionesSubs;

  const elegida = tipo === 'audio' ? seleccion.audio : seleccion.subtitulo;

  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML =
    '<div class="panel"><h3>' + (tipo === 'audio' ? 'Pista de audio' : 'Subtítulos') + '</h3>' +
    opciones
      .map(
        (o) =>
          '<button class="linea' + (o.i === elegida ? ' elegida' : '') + '" data-nav data-elegir="' + o.i + '">' +
          esc(o.texto) + '</button>',
      )
      .join('') +
    '</div>';
  marco.appendChild(capa);
  indexar();

  const anterior = actual();
  const teclasAntes = manejadorActual();
  let cancelado = false;
  const cerrar = () => {
    cancelado = true;
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    indexar();
    enfocar(anterior);
    alPulsar(teclasAntes);
  };

  const buscarSubtitulosFicha = async () => {
    capa.innerHTML =
      '<div class="panel"><h3>Buscar subtítulos</h3>' +
      '<p class="vacio" style="font-size:22px;padding:30px 0;">Buscando subtítulos (ES y EN) en internet…</p>' +
      '</div>';
    indexar();
    try {
      const res = await api.buscarCandidatosSubtitulos(fileId, 'es,en');
      if (cancelado) return;
      if (!res.ok || !res.candidates || res.candidates.length === 0) {
        capa.innerHTML =
          '<div class="panel"><h3>Buscar subtítulos</h3>' +
          '<p class="vacio" style="font-size:22px;padding:30px 0;">No se encontraron subtítulos en internet</p>' +
          '<button class="linea" data-nav data-volver>Volver</button>' +
          '</div>';
        indexar();
        const bVolver = capa.querySelector<HTMLElement>('[data-volver]');
        if (bVolver) {
          bVolver.addEventListener('click', () => {
            cerrar();
            void menuPistas(fileId, 'subs', alCambiar, serieId);
          });
          enfocar(bVolver);
        }
        return;
      }

      const opciones: OpcionLista[] = res.candidates.map((c, i) => {
        const flag = c.language === 'es' ? '🇪🇸' : '🇬🇧';
        const forz = c.forced ? ' [Forz.]' : '';
        const sdh = c.hearingImpaired ? ' [SDH]' : '';
        const notaPartes: string[] = [`[${c.provider}]`];
        if (c.rating > 0) notaPartes.push(`⭐ ${c.rating}`);
        if (c.downloads > 0) notaPartes.push(`${c.downloads} desc.`);
        if (c.comment) notaPartes.push(c.comment);

        return {
          valor: i,
          texto: `${flag} ${c.language.toUpperCase()}${forz}${sdh}: ${c.release}`,
          nota: notaPartes.join(' · '),
        };
      });

      cerrar();
      menuLista(
        'Descargar subtítulo',
        opciones,
        0,
        async (idx) => {
          const elegido = res.candidates[idx];
          if (!elegido) return;
          aviso('Descargando subtítulo…');
          try {
            const dlRes = await api.descargarCandidatoSubtitulo(fileId, elegido);
            if (dlRes.ok) {
              aviso('¡Subtítulo descargado!');
              const nuevaInfo = await api.pistas(fileId);
              const extTracks = nuevaInfo.subtitles.filter((s) => s.source === 'external');
              const extIdx = extTracks.findIndex((s) => dlRes.trackId ? s.id === dlRes.trackId : (dlRes.fileName ? s.title === dlRes.fileName : false));
              seleccion.fileId = fileId;
              if (extIdx >= 0) seleccion.subtitulo = -(10 + extIdx);
              else if (extTracks.length > 0) seleccion.subtitulo = -(10 + extTracks.length - 1);
              if (serieId !== undefined) recordarSerie(serieId, 'subs', nuevaInfo, seleccion.subtitulo);
              if (alCambiar) alCambiar(nuevaInfo);
            } else {
              aviso('Fallo al descargar el subtítulo');
            }
          } catch (err) {
            aviso('Error al descargar: ' + (err as Error).message);
          }
        },
        () => {
          void menuPistas(fileId, 'subs', alCambiar, serieId);
        },
      );
    } catch (e) {
      aviso('Error buscando subtítulos: ' + (e as Error).message);
      cerrar();
    }
  };

  capa.querySelectorAll<HTMLElement>('[data-elegir]').forEach((el) => {
    el.addEventListener('click', () => {
      const v = Number(el.getAttribute('data-elegir'));
      if (tipo === 'subs' && v === -99) {
        void buscarSubtitulosFicha();
        return;
      }
      if (tipo === 'audio') {
        seleccion.audio = v;
        const pista = info.audio[v];
        seleccion.audioId = pista ? pista.id : undefined;
        seleccion.convertir = !!pista && pista.compatible === false;
      } else seleccion.subtitulo = v;
      if (serieId !== undefined) recordarSerie(serieId, tipo, info, v);
      cerrar();
      // Sin cartel: la línea elegida ya se queda marcada en amarillo, y el
      // aviso tapaba la pantalla 4,5 s para decir lo que ya se ve.
      if (alCambiar) alCambiar(info);
    });
  });

  enfocar(capa.querySelector<HTMLElement>('[data-nav]'));
  alPulsar((tecla) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      cerrar();
      return true;
    }
    return false;
  });
}

async function pantallaPersona(id: number, volverA?: number | (() => void) | null) {
  entrarEn('persona-' + id, () => void pantallaPersona(id, volverA));
  const turno = turnoPantalla;
  pintarCargando(null);
  const volverFn = () => {
    if (typeof volverA === 'function') volverA();
    else if (volverA) void pantallaFicha(volverA);
    else void pantallaPortada();
  };
  let persona;
  try {
    persona = await api.persona(id);
    if (turno !== turnoPantalla) return;
  } catch (e) {
    if (turno !== turnoPantalla) return;
    pintar(null, '<div class="vacio">No se pudo abrir la ficha de esa persona.' +
      '<div class="acciones" data-bloque>' +
      '<button class="boton primario" data-nav data-reintentar>Reintentar</button>' +
      '<button class="boton" data-nav data-volver>Volver</button>' +
      '</div></div>');
    const bReintentar = marco.querySelector<HTMLElement>('[data-reintentar]');
    const bVolver = marco.querySelector<HTMLElement>('[data-volver]');
    if (bReintentar) bReintentar.addEventListener('click', () => void pantallaPersona(id, volverA));
    if (bVolver) bVolver.addEventListener('click', volverFn);
    enfocar(bReintentar || bVolver);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? (volverFn(), true) : false));
    return;
  }

  const d = persona.detalle;
  const anyos = (fecha: string | null | undefined) => (fecha ? fecha.slice(0, 4) : '');
  const vida = d && d.birthday ? anyos(d.birthday) + (d.deathday ? ' – ' + anyos(d.deathday) : '') : '';
  const datos = [vida, d && d.birthplace ? d.birthplace : ''].filter(Boolean).join('  ·  ');

  // La foto de TMDb suele ser más reciente que la que quedó guardada al
  // scrapear la película, que es de la que se queja todo el mundo en Plex.
  // La de TMDb, por el servidor: la tele no carga https y la ficha de 37.000 actores salía sin foto. Las de Wikimedia
  // (unas 30) se quedan con la guardada, que el proxy de arte es solo para administradores.
  const deTmdb = d && d.profile && /^https:\/\/image\.tmdb\.org\//.test(d.profile) ? imagen.externa(d.profile) : '';
  const foto = deTmdb || (persona.has_thumb ? imagen.persona(id, 600) : '');

  const cuerpo =
    '<div class="persona-ficha" data-bloque>' +
    '<div class="persona-foto' + (foto ? ' con-foto" data-nav role="button" tabindex="0' : '') + '">' + (foto ? '<img src="' + esc(foto) + '" alt="">' : '') + '</div>' +
    '<div class="persona-datos">' +
    '<h1>' + esc(persona.name) + '</h1>' +
    (datos ? '<p class="persona-vida">' + esc(datos) + '</p>' : '') +
    (d && d.biography ? '<div class="persona-bio" data-nav role="button" tabindex="0">' + esc(d.biography.replace(/\*+([^*]+)\*+/g, '$1')) + '</div>' : '') +
    '<p class="persona-cuenta">' + persona.credits.length + ' títulos en tu biblioteca</p>' +
    '</div></div>' +
    '<div class="rejilla" data-bloque>' + persona.credits.map(tarjeta).join('') + '</div>';

  pintar(null, cuerpo);
  conectarTarjetas();

  const bioTexto = d && d.biography ? d.biography.replace(/\*+([^*]+)\*+/g, '$1') : '';
  const abrirBio = () => {
    dialogoBio(persona.name, 'Biografía', bioTexto, foto);
  };

  const elBio = marco.querySelector<HTMLElement>('.persona-bio');
  if (elBio) {
    elBio.addEventListener('click', abrirBio);
  }

  const elFoto = marco.querySelector<HTMLElement>('.persona-foto.con-foto');
  if (elFoto) {
    elFoto.addEventListener('click', abrirBio);
  }

  const focoInicial = marco.querySelector<HTMLElement>('.rejilla [data-nav]') || marco.querySelector<HTMLElement>('.persona-bio');
  enfocar(focoInicial);
  // Volver debe devolverte a la película desde la que entraste, no al inicio.
  alPulsar((tecla) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      volverFn();
      return true;
    }
    return false;
  });
}

/* ------------------------------------------------------------ reproductor */

/** Peso legible, para la pantalla de información. */
function peso(bytes: number): string {
  if (!bytes) return '—';
  const gb = bytes / 1073741824;
  return gb >= 1 ? gb.toFixed(2) + ' GB' : Math.round(bytes / 1048576) + ' MB';
}

/** ffprobe devuelve «matroska,webm»; en pantalla basta con «MKV». */
function nombreContenedor(c: string | undefined): string {
  const primero = (c || '').split(',')[0];
  if (primero === 'matroska') return 'MKV';
  if (primero === 'mov' || primero === 'mp4') return 'MP4';
  return primero.toUpperCase();
}

function nombreAudio(a: PistaInfo): string {
  const canales = a.channels ? ' ' + disposicionCanales(a.channels) : '';
  return idioma(a.language) + ' · ' + nombreCodecAudio(a.codec, esAtmos(a)) + canales;
}

type OpcionLista = { valor: number; texto: string; nota?: string };

/**
 * Lista de opciones con su propio teclado. Quien la abre decide a dónde se
 * vuelve al cerrarla, porque el reproductor no quiere lo mismo que la ficha.
 */
/**
 * Los extras de un titulo: featurettes, «como se hizo», escenas eliminadas.
 *
 * Dos niveles cuando son muchos -Breaking Bad tiene 143, repartidos por
 * temporada en el propio disco-: primero las secciones y dentro los videos. Con
 * pocos se entra directo, que para seis un menu de paso sobra.
 *
 * A diferencia de `menuLista`, este pinta la miniatura del video enfocado: son
 * nombres como «301 No Mas» que no dicen nada por si solos.
 */
/**
 * Tráiler a pantalla completa. El reproductor de YouTube no se puede incrustar
 * en la app directamente (error 153: la app es un fichero local), así que se
 * carga la página `/trailer` del servidor, que lo incrusta por http y reenvía
 * los mensajes del reproductor. Comprobado en la QN93A el 07/10: 1080p.
 * OK o Play pausa; Atrás o Stop sale; al acabar o si falla, sale solo.
 */
function verTrailer(youtube: string) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();
  document.body.classList.add('viendo');

  const marcoVideo = document.createElement('iframe');
  marcoVideo.className = 'capa-trailer';
  marcoVideo.setAttribute('allow', 'autoplay; encrypted-media');
  marcoVideo.setAttribute('tabindex', '-1');
  marcoVideo.src = servidor() + '/trailer?v=' + encodeURIComponent(youtube);
  marco.appendChild(marcoVideo);

  let pausado = false;
  let cerrado = false;
  const orden = (func: string) => {
    if (marcoVideo.contentWindow) marcoVideo.contentWindow.postMessage(JSON.stringify({ event: 'command', func: func, args: [] }), '*');
  };
  const cerrar = () => {
    if (cerrado) return;
    cerrado = true;
    window.removeEventListener('message', alMensaje);
    if (marcoVideo.parentElement) marcoVideo.parentElement.removeChild(marcoVideo);
    document.body.classList.remove('viendo');
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };
  const alMensaje = (e: MessageEvent) => {
    if (e.source !== marcoVideo.contentWindow) return;
    let d: { event?: string; info?: { playerState?: number } | number } = {};
    try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (x) { return; }
    if (d.event === 'onError') {
      cerrar();
      aviso('Este tráiler no se puede ver aquí');
    } else if (d.event === 'infoDelivery' && d.info && typeof d.info === 'object' && d.info.playerState === 0) {
      cerrar(); // terminado
    }
  };
  window.addEventListener('message', alMensaje);
  // Que las teclas sigan llegando a la app y no al reproductor.
  window.focus();

  alPulsar((tecla) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.PARAR) { cerrar(); return true; }
    if (tecla === TECLA.ENTRAR || tecla === TECLA.PLAY_PAUSA || tecla === TECLA.PAUSA || tecla === TECLA.REPRODUCIR) {
      pausado = tecla === TECLA.PAUSA ? true : tecla === TECLA.REPRODUCIR ? false : !pausado;
      orden(pausado ? 'pauseVideo' : 'playVideo');
      return true;
    }
    return true;
  });
}

/** Cómo se nombra cada fuente en el diálogo de una reseña. */
const NOMBRE_FUENTE: Record<string, string> = {
  sensacine: 'SensaCine · espectador',
  'sensacine-prensa': 'Prensa · vía SensaCine',
  tmdb: 'TMDb',
};

/** ¿Se queda texto fuera de las líneas que enseña? Los 4 px descartan el redondeo de alturas. */
function seCorta(el: HTMLElement): boolean {
  return el.scrollHeight - el.clientHeight > 4;
}

/**
 * La sinopsis entera, en grande, sobre la ficha. El 77 % de los títulos (1.452 de 1.889, 23/12/2026) tiene más texto del que
 * cabe en las tres líneas de la ficha. Si aun así no cabe, arriba y abajo lo deslizan (con `transform`, no a saltos).
 */
function dialogoSinopsis(d: { titulo: string; datos: string[]; texto: string; pie: string; foto: string }) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();
  const capa = document.createElement('div');
  capa.className = 'capa capa-sinopsis';
  capa.innerHTML =
    '<div class="panel-sinopsis' + (d.foto ? '' : ' sin-foto') + '">' +
    (d.foto ? '<img class="sinopsis-poster" decoding="async" src="' + esc(d.foto) + '" alt="">' : '') +
    '<div class="sinopsis-lado">' +
    '<h3>' + esc(d.titulo) + '</h3>' +
    '<div class="sinopsis-datos">' + d.datos.map((x) => '<span>' + esc(x) + '</span>').join('') + '</div>' +
    '<div class="sinopsis-ventana"><div class="sinopsis-texto">' + esc(d.texto) + '</div></div>' +
    (d.pie ? '<div class="sinopsis-pie">' + esc(d.pie) + '</div>' : '') +
    '<div class="sinopsis-ayuda"></div>' +
    '</div></div>';
  marco.appendChild(capa);

  const ventana = capa.querySelector<HTMLElement>('.sinopsis-ventana')!;
  const texto = capa.querySelector<HTMLElement>('.sinopsis-texto')!;
  const maximo = Math.max(0, texto.offsetHeight - ventana.offsetHeight);
  capa.querySelector<HTMLElement>('.sinopsis-ayuda')!.textContent = (maximo ? '▲ ▼ para seguir leyendo · ' : '') + 'OK o Volver para cerrar';
  let y = 0;
  const mover = (a: number) => {
    y = Math.max(0, Math.min(maximo, a));
    texto.style.transform = 'translate3d(0,' + -y + 'px,0)';
    ventana.classList.toggle('queda-arriba', y > 0);
    ventana.classList.toggle('queda-abajo', y < maximo);
  };
  mover(0);

  let cerrada = false;
  const cerrar = () => {
    if (cerrada) return;
    cerrada = true;
    capa.classList.add('cerrando');
    window.setTimeout(() => { if (capa.parentElement) capa.parentElement.removeChild(capa); }, 150);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };
  alPulsar((tecla, e) => {
    if (tecla === TECLA.ABAJO) mover(y + 132);
    else if (tecla === TECLA.ARRIBA) mover(y - 132);
    // Con OK mantenido, la repetición de la tecla cerraba la ventana recién abierta.
    else if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || (tecla === TECLA.ENTRAR && !e.repeat)) cerrar();
    return true;
  });
}

/** Modal inmersivo para leer la biografía de un actor con su foto grande fija al lado. */
function dialogoBio(autor: string, fuente: string, contenido: string, fotoUrl?: string) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML =
    '<div class="panel panel-bio' + (fotoUrl ? ' con-foto' : '') + '">' +
    (fotoUrl
      ? '<div class="bio-modal-foto-wrap"><img src="' + esc(fotoUrl) + '" class="bio-modal-foto" alt="" /></div>'
      : '') +
    '<div class="bio-modal-info">' +
    '<h3>' + esc(autor) + (fuente ? '<span class="nota-linea">' + esc(fuente) + '</span>' : '') + '</h3>' +
    '<div class="bio-modal-scroll">' +
    (contenido ? '<div class="resena-modal-cuerpo">' + esc(contenido) + '</div>' : '<p class="vacio-modal">Sin biografía disponible</p>') +
    '</div>' +
    '<p class="pista-ayuda">Enter o Volver para cerrar</p>' +
    '</div>' +
    '</div>';
  marco.appendChild(capa);

  const scrollEl = (capa.querySelector<HTMLElement>('.bio-modal-scroll') || capa.querySelector<HTMLElement>('.panel'))!;
  scrollEl.scrollTop = 0;

  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };

  alPulsar((tecla, e) => {
    if (tecla === TECLA.ENTRAR && e.repeat) return true; // OK mantenido: la repetición la cerraba nada más abrirse
    if (tecla === TECLA.ABAJO) { scrollEl.scrollTop += 90; return true; }
    if (tecla === TECLA.ARRIBA) { scrollEl.scrollTop -= 90; return true; }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.ENTRAR) {
      cerrar();
      return true;
    }
    return true;
  });
}

/** Modal para leer una reseña completa con el mando. */
function dialogoResena(autor: string, fuente: string, contenido: string) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML =
    '<div class="panel panel-resena">' +
    '<h3>' + esc(autor) + (fuente ? '<span class="nota-linea">' + esc(fuente) + '</span>' : '') + '</h3>' +
    '<div class="resena-modal-cuerpo">' + esc(contenido) + '</div>' +
    '<p class="pista-ayuda">Enter o Volver para cerrar</p>' +
    '</div>';
  marco.appendChild(capa);

  const panel = capa.querySelector<HTMLElement>('.panel')!;
  panel.scrollTop = 0;

  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };

  alPulsar((tecla, e) => {
    if (tecla === TECLA.ENTRAR && e.repeat) return true;
    if (tecla === TECLA.ABAJO) { panel.scrollTop += 80; return true; }
    if (tecla === TECLA.ARRIBA) { panel.scrollTop -= 80; return true; }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.ENTRAR) {
      cerrar();
      return true;
    }
    return true;
  });
}

/** Formato de la edición física por la resolución real del mejor fichero: antes un DVD de 480p salía como Blu-ray. */
function formatoFisico(ficha: Ficha): string {
  if ((ficha.tags || []).indexOf('4K') >= 0) return '4K ULTRA HD';
  const alto = ficha.files.reduce((m, f) => Math.max(m, f.height || 0), 0);
  const ancho = ficha.files.reduce((m, f) => Math.max(m, f.width || 0), 0);
  if (alto >= 1000 || ancho >= 1800) return 'BLU-RAY 1080P';
  if (alto >= 700 || ancho >= 1200) return 'HD 720P';
  return alto > 0 ? 'DVD' : 'BLU-RAY';
}

/** Modal inmersivo a pantalla completa para admirar la edición física coleccionista en la TV. */
function dialogoEdicionColeccionista(ficha: Ficha, elOrigen?: HTMLElement | null) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  let rotacionY = -8;
  let deltaX = 0;
  let deltaY = 0;
  let escalaInicial = 0.42;
  if (elOrigen) {
    const rect = elOrigen.getBoundingClientRect();
    const centroX = rect.left + rect.width / 2;
    const centroY = rect.top + rect.height / 2;
    deltaX = Math.round(centroX - 1920 / 2);
    deltaY = Math.round(centroY - 1080 / 2);
    escalaInicial = Math.max(0.35, Math.min(0.55, rect.width / 860));
  }

  const es4k = (ficha.tags || []).indexOf('4K') >= 0;
  const chips: string[] = [];
  const formato = formatoFisico(ficha);
  chips.push(formato);
  const hdrTag = (ficha.tags || []).find((t) => t.indexOf('HDR') === 0 || t === 'DV');
  if (hdrTag) chips.push(hdrTag);
  const audioTag = (ficha.tags || []).find((t) => t === 'Atmos' || t === 'DTS-HD' || t === 'TrueHD' || t === '5.1' || t === '7.1');
  if (audioTag) chips.push(audioTag);
  // Se redondea el total antes de partirlo: con 119,6 min salía «1h 60m».
  const minutosTotales = ficha.runtime ? Math.round(ficha.runtime) : 0;
  if (minutosTotales) {
    const horas = Math.floor(minutosTotales / 60);
    const mins = minutosTotales % 60;
    chips.push(horas > 0 ? horas + 'h ' + mins + 'm' : mins + 'm');
  }

  /*
   * Libreto de la hoja de dentro: lo que se vería impreso en el interior de una edición de coleccionista. Todo sale de la
   * ficha que ya está cargada; lo que falte, no se pinta.
   */
  const nombresDe = (rol: string, tope: number) =>
    (ficha.cast || []).filter((p) => p.role === rol).slice(0, tope).map((p) => p.name).join(', ');
  const direccion = nombresDe('director', 2);
  const reparto = nombresDe('actor', 6);
  const generos = (ficha.genres || []).slice(0, 3).join(', ');
  const estudio = ficha.studio || '';
  const fichaVideo = ficha.files.filter((f) => f.id !== undefined && f.height).sort((a, b) => (b.height || 0) - (a.height || 0))[0];
  const textoVideo = fichaVideo
    ? (fichaVideo.width || '?') + '×' + fichaVideo.height + (fichaVideo.video_codec ? ' ' + fichaVideo.video_codec.toUpperCase() : '') + (fichaVideo.hdr ? ' · ' + fichaVideo.hdr : '')
    : '';
  // Los nombres de las pistas del mejor fichero, limpios y sin repetir (dos pistas iguales en idiomas distintos salen una vez).
  // Atmos y más canales primero: con las dos primeras en el orden del fichero, un Atmos que fuera tercero no salía.
  const nombresAudio: string[] = [];
  const conAtmos = (c: string | null) => /atmos|joc/i.test(c || '');
  ((fichaVideo && fichaVideo.audio) || []).slice()
    .sort((a, b) => (conAtmos(b.codec) ? 1 : 0) - (conAtmos(a.codec) ? 1 : 0) || (b.channels || 0) - (a.channels || 0))
    .forEach((a: { codec: string | null; channels: number | null }) => {
      const t = (nombreCodecAudio(a.codec, false) + ' ' + disposicionCanales(a.channels)).trim();
      if (t && nombresAudio.indexOf(t) < 0) nombresAudio.push(t);
    });
  const textoAudio = nombresAudio.slice(0, 2).join(' · ');
  const idiomasSubs: string[] = [];
  ((fichaVideo && fichaVideo.subtitles) || []).forEach((st: { language: string | null }) => {
    const l = (st.language || '').toUpperCase();
    if (l && idiomasSubs.indexOf(l) < 0) idiomasSubs.push(l);
  });
  const textoSubs = idiomasSubs.slice(0, 4).join(', ');
  const fila = (clave: string, valor: string) =>
    valor ? '<div class="libreto-fila"><b>' + clave + '</b><span>' + esc(valor) + '</span></div>' : '';

  const marcaFormato = '<div class="estuche-lomo-sup-tv' + (es4k ? ' es-4k' : '') + '" style="height: 28px;">' +
    '<span class="estuche-lomo-texto-tv" style="font-size: 12px;">' + (es4k ? '4K ULTRA HD' : formato === 'DVD' ? 'DVD' : 'Blu-ray') + '</span></div>';

  const capa = document.createElement('div');
  capa.className = 'capa capa-coleccionista preparando';
  capa.style.setProperty('--origen-x', deltaX + 'px');
  capa.style.setProperty('--origen-y', deltaY + 'px');
  capa.style.setProperty('--escala-inicial', String(escalaInicial));
  capa.innerHTML =
    // Una sola imagen pequeña para el fondo y la bandeja: ampliada a pantalla ya sale suave, sin `filter: blur` sobre
    // 1920x1080 (caro en la tele) y sin pedir dos tamaños del mismo fondo.
    (ficha.has_fanart ? '<img class="coleccionista-fondo-pantalla" src="' + imagen.fondo(ficha.id, 640) + '" alt="">' : '') +
    '<div class="coleccionista-escenario">' +
    '<div class="coleccionista-estuche animando-apertura" style="--rot-y: ' + rotacionY + 'deg;">' +
    '<div class="coleccionista-libro">' +
    // Hoja izquierda: la tapa. Cerrada, está girada 180° sobre la bandeja con la carátula a la vista; al abrirse pasa a la
    // izquierda y enseña el libreto. Dos caras, cada una oculta cuando mira hacia atrás: sin eso, la carátula se veía en espejo
    // mientras giraba.
    '<div class="coleccionista-pagina">' +
    '<div class="coleccionista-tapa">' +
    '<div class="cara cara-exterior">' + marcaFormato +
    '<img src="' + imagen.poster(ficha.id, 1000) + '" alt="' + esc(ficha.title) + '">' +
    '<div class="estuche-brillo-tv"></div><div class="estuche-haz-luz-tv"></div></div>' +
    '<div class="cara cara-interior">' +
    // Sin «TVWATCH ARCHIVE» (28/10/2026): el año va pegado al título y, si no cabe, baja solo a la línea siguiente.
    '<div class="libreto-titulo">' + esc(ficha.title) + (ficha.year ? ' <small>' + esc(String(ficha.year)) + '</small>' : '') + '</div>' +
    (ficha.tagline ? '<div class="libreto-eslogan">«' + esc(ficha.tagline) + '»</div>' : '') +
    fila('Dirección', direccion) + fila('Reparto', reparto) + fila('Género', generos) +
    fila('Estudio', estudio) +
    '<div class="libreto-tecnica">' + fila('Vídeo', textoVideo) + fila('Audio', textoAudio) + fila('Subtítulos', textoSubs) +
    fila('Duración', minutosTotales ? Math.floor(minutosTotales / 60) + ' h ' + (minutosTotales % 60) + ' min' : '') + '</div>' +
    '</div>' +
    '</div>' +
    '</div>' +
    // Bisagra central
    '<div class="coleccionista-lomo-bisagra"></div>' +
    // Hoja derecha: bandeja con el disco
    '<div class="coleccionista-bandeja">' +
    // Se destapa al ritmo de la tapa (ver .coleccionista-destapado en app.css).
    '<div class="coleccionista-destapado"><div class="coleccionista-destapado-dentro">' +
    (ficha.has_fanart ? '<img class="coleccionista-bandeja-fondo" src="' + imagen.fondo(ficha.id, 640) + '" alt="">' : '') +
    '<div class="coleccionista-bandeja-circulo"></div>' +
    (ficha.has_discart
      ? '<img class="coleccionista-disco" src="' + imagen.disco(ficha.id, 800) + '" alt="Disco ' + esc(ficha.title) + '">'
      : '<img class="coleccionista-disco" src="' + imagen.poster(ficha.id, 800) + '" style="border-radius:50%; object-fit:cover;" alt="Disco">') +
    '<div class="coleccionista-reflejo"></div>' +
    '<div class="coleccionista-pivote"></div>' +
    '</div></div>' +
    '</div>' +
    '</div>' +
    '</div>' +
    '</div>' +
    '<div class="coleccionista-info">' +
    '<div class="coleccionista-chips">' +
    chips.map((c) => '<span class="coleccionista-chip' + (c.indexOf('4K') >= 0 ? ' dorado' : '') + '">' + esc(c) + '</span>').join('') +
    '</div>' +
    '<div class="coleccionista-ayuda">◀ ▶ Inclinar perspectiva 3D · Enter o Volver para cerrar</div>' +
    '</div>';

  marco.appendChild(capa);

  const estuche = capa.querySelector<HTMLElement>('.coleccionista-estuche')!;
  let abierto = false;

  // El giro con las flechas sigue al objetivo fotograma a fotograma (requestAnimationFrame) en vez de con una transición
  // CSS: cada pulsación reiniciaba la transición de 0,5 s y, con la tecla mantenida, avanzaba a tirones y muy despacio.
  let rotacionVista = rotacionY;
  let giroPendiente = 0;
  let ultimoFotograma = 0;
  const actualizarPerspectiva = () => {
    estuche.style.transform = 'translate(0, 0) scale(1) rotateY(' + rotacionVista.toFixed(2) + 'deg) rotateX(2deg)';
  };
  const pasoGiro = (ahora: number) => {
    const dt = ultimoFotograma ? Math.min(64, ahora - ultimoFotograma) : 16.7;
    ultimoFotograma = ahora;
    const falta = rotacionY - rotacionVista;
    if (Math.abs(falta) < 0.05) {
      rotacionVista = rotacionY;
      actualizarPerspectiva();
      giroPendiente = 0;
      ultimoFotograma = 0;
      return;
    }
    // ~90 % del camino en 160 ms, independiente de los fotogramas por segundo de la tele.
    rotacionVista += falta * (1 - Math.pow(0.75, dt / 16.7));
    actualizarPerspectiva();
    giroPendiente = window.requestAnimationFrame(pasoGiro);
  };

  // Al acabar la apertura (vuelo, tapa y disco: 2,1 s; ver app.css) se suelta la clase: la tapa y el libro ya están en
  // su sitio definitivo, el transform en línea deja inclinar con las flechas sin que la animación lo pise, y `abierto`
  // arranca el movimiento de reposo (la caja flota; el disco se queda quieto).
  let temporizadorApertura = 0;
  let cerrando = false;
  const arrancar = () => {
    if (cerrando || !capa.classList.contains('preparando')) return;
    capa.classList.remove('preparando');
    temporizadorApertura = window.setTimeout(() => {
      estuche.classList.remove('animando-apertura');
      estuche.classList.add('abierto');
      abierto = true;
      rotacionVista = rotacionY;
      actualizarPerspectiva();
    }, 2150);
  };
  // La apertura espera a tener las imágenes decodificadas (carátula de 1000 px, disco de 800), con un tope de 0,4 s:
  // decodificarlas a mitad del vuelo era lo que daba el tirón.
  const decodificando = Array.prototype.slice.call(capa.querySelectorAll('img')).map((img: HTMLImageElement) =>
    img.decode ? img.decode().catch(() => undefined) : Promise.resolve());
  void Promise.all(decodificando).then(arrancar);
  window.setTimeout(arrancar, 400);

  const cerrar = () => {
    if (cerrando) return;
    cerrando = true;
    window.clearTimeout(temporizadorApertura);
    if (giroPendiente) window.cancelAnimationFrame(giroPendiente);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
    capa.classList.remove('preparando');
    capa.classList.add('cerrando');
    window.setTimeout(() => { if (capa.parentElement) capa.parentElement.removeChild(capa); }, 270);
  };

  alPulsar((tecla) => {
    if (tecla === TECLA.IZQUIERDA || tecla === TECLA.DERECHA) {
      // Antes de que termine la apertura, la animación manda: tocar el transform ahora lo haría saltar.
      if (!abierto) return true;
      rotacionY = tecla === TECLA.IZQUIERDA ? Math.max(-35, rotacionY - 12) : Math.min(35, rotacionY + 12);
      if (!giroPendiente) giroPendiente = window.requestAnimationFrame(pasoGiro);
      return true;
    }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.ENTRAR) {
      cerrar();
      return true;
    }
    return true;
  });
}

const EXTRAS_DIRECTO = 10;

function menuExtras(ficha: Ficha, extras: Extra[], volverAFicha: () => void, alCerrar: () => void) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();
  const seccionDe = (e: Extra) => (e.grupo ? e.tipo + ' · ' + e.grupo : e.tipo);
  const secciones: string[] = [];
  for (let n = 0; n < extras.length; n++) {
    const nom = seccionDe(extras[n]);
    if (secciones.indexOf(nom) < 0) secciones.push(nom);
  }

  const porSecciones = extras.length > EXTRAS_DIRECTO && secciones.length > 1;

  const cerrarTodo = () => {
    alPulsar(teclasAntes);
    alCerrar();
    if (focoAntes) enfocar(focoAntes);
  };

  const verLista = (titulo: string, lista: Extra[], alVolver: () => void) => {
    const capa = document.createElement('div');
    capa.className = 'capa';
    capa.innerHTML =
      '<div class="panel panel-extras"><h3>' + esc(titulo) + '</h3>' +
      '<div class="extras-cuerpo">' +
      '<div class="extras-previa"><img alt=""><p class="extras-pie"></p></div>' +
      '<div class="extras-lista">' +
      lista
        .map((e) => '<button class="linea">' + esc(e.titulo) +
          (e.duration ? '<span class="nota-linea">' + (puntoExtra(e) ? reloj(puntoExtra(e)) + ' de ' : '') + minutos(e.duration) + '</span>' : '') + '</button>')
        .join('') +
      '</div></div></div>';
    marco.appendChild(capa);

    const lineas: HTMLElement[] = [];
    capa.querySelectorAll<HTMLElement>('.linea').forEach((el) => lineas.push(el));
    const previa = capa.querySelector<HTMLImageElement>('.extras-previa img')!;
    const pie = capa.querySelector<HTMLElement>('.extras-pie')!;
    let i = 0;

    const prev = actual();
    if (prev) prev.classList.remove('enfocado');

    const pintarFoco = () => {
      for (let n = 0; n < lineas.length; n++) {
        if (n === i) lineas[n].classList.add('enfocado');
        else lineas[n].classList.remove('enfocado');
      }
      if (lineas[i]) lineas[i].scrollIntoView({ block: 'nearest' });
      if (lista[i]) {
        previa.src = imagen.extra(lista[i].id);
        pie.textContent = lista[i].tipo + (lista[i].grupo ? ' · ' + lista[i].grupo : '');
      }
    };
    pintarFoco();

    const cerrar = () => {
      if (capa.parentElement) capa.parentElement.removeChild(capa);
    };

    const elegir = (n: number) => {
      const e = lista[n];
      if (!e) return;
      cerrar();
      cerrarTodo();
      verExtra(ficha, e, volverAFicha);
    };

    lineas.forEach((b, n) => {
      b.addEventListener('click', () => elegir(n));
    });

    alPulsar((tecla) => {
      if (tecla === TECLA.ABAJO) { i = Math.min(lineas.length - 1, i + 1); pintarFoco(); return true; }
      if (tecla === TECLA.ARRIBA) { i = Math.max(0, i - 1); pintarFoco(); return true; }
      if (tecla === TECLA.ENTRAR) { elegir(i); return true; }
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) { cerrar(); alVolver(); return true; }
      return true;
    });
  };

  if (!porSecciones) {
    verLista('Extras', extras, cerrarTodo);
    return;
  }

  const verSecciones = () => {
    const opciones = secciones.map((nom, n) => {
      let cuantos = 0;
      for (let k = 0; k < extras.length; k++) if (seccionDe(extras[k]) === nom) cuantos++;
      return { texto: nom, nota: String(cuantos), valor: n };
    });
    menuLista(
      'Extras',
      opciones,
      -1,
      (v) => {
        const lista: Extra[] = [];
        for (let k = 0; k < extras.length; k++) if (seccionDe(extras[k]) === secciones[v]) lista.push(extras[k]);
        verLista(secciones[v], lista, verSecciones);
      },
      cerrarTodo,
    );
  };
  verSecciones();
}

/** «12 min», para la lista de extras. */
function minutos(segundos: number): string {
  const m = Math.round(segundos / 60);
  return m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : m + ' min';
}

/**
 * Diálogo interactivo para revisar la propuesta de TMDb y seleccionar qué campos
 * sobrescribir con el mando a distancia (sin sobreescribir a ciegas ni botones engañosos).
 */
function dialogoRevisarMetadatos(
  ficha: Ficha,
  propuesta: { tmdbId: number; title: string; year?: number | null; overview?: string; posterUrl?: string },
  alTerminar: () => void,
  alCancelar: () => void,
) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  const capa = document.createElement('div');
  capa.className = 'capa';

  const campos = [
    { clave: 'plot', nombre: 'Sinopsis', activo: true },
    { clave: 'genres', nombre: 'Géneros', activo: true },
    { clave: 'rating', nombre: 'Puntuación', activo: true },
    { clave: 'poster', nombre: 'Póster', activo: true },
    { clave: 'fanart', nombre: 'Fondo', activo: true },
    { clave: 'logo', nombre: 'Logotipo', activo: true },
  ];

  capa.innerHTML =
    '<div class="panel" style="width:800px;margin-left:-400px">' +
    '<h3>Revisar y aplicar metadatos</h3>' +
    '<div class="propuesta-tmdb">' +
    (propuesta.posterUrl ? '<img src="' + esc(imagen.externa(propuesta.posterUrl)) + '" alt="" />' : '') +
    '<div class="info">' +
    '<div class="titulo-propuesta">' + esc(propuesta.title) + (propuesta.year ? ' (' + propuesta.year + ')' : '') + '</div>' +
    (propuesta.overview ? '<div class="sinopsis-propuesta">' + esc(propuesta.overview) + '</div>' : '') +
    '</div></div>' +
    '<p class="dato" style="margin-top:12px;margin-bottom:8px">Elige qué datos quieres actualizar (pulsa OK para conmutar):</p>' +
    '<div class="campos-meta">' +
    campos
      .map(
        (c, idx) =>
          '<button class="campo-meta' + (c.activo ? ' activo' : '') + '" data-campo="' + idx + '">' +
          (c.activo ? '✓ ' : '✗ ') + esc(c.nombre) +
          '</button>',
      )
      .join('') +
    '</div>' +
    '<button class="linea enfocado" style="margin-top:16px" data-aplicar>Aplicar campos seleccionados</button>' +
    '<button class="linea" data-cancelar>Cancelar</button>' +
    '</div>';
  marco.appendChild(capa);

  const botonesCampos = capa.querySelectorAll<HTMLElement>('.campo-meta');
  const btnAplicar = capa.querySelector<HTMLElement>('[data-aplicar]')!;
  const btnCancelar = capa.querySelector<HTMLElement>('[data-cancelar]')!;

  const todosControles: HTMLElement[] = [...Array.from(botonesCampos), btnAplicar, btnCancelar];
  let i = 0;

  const pintarFoco = () => {
    todosControles.forEach((el, n) => {
      if (n === i) el.classList.add('enfocado');
      else el.classList.remove('enfocado');
    });
    if (todosControles[i]) todosControles[i].scrollIntoView({ block: 'nearest' });
  };
  pintarFoco();

  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };

  const conmutarCampo = (idxCampo: number) => {
    campos[idxCampo].activo = !campos[idxCampo].activo;
    const btn = botonesCampos[idxCampo];
    if (btn) {
      if (campos[idxCampo].activo) {
        btn.classList.add('activo');
        btn.textContent = '✓ ' + campos[idxCampo].nombre;
      } else {
        btn.classList.remove('activo');
        btn.textContent = '✗ ' + campos[idxCampo].nombre;
      }
    }
  };

  const aplicar = () => {
    const camposActivos = campos.filter((c) => c.activo).map((c) => c.clave);
    if (camposActivos.length === 0) {
      aviso('Selecciona al menos un campo para actualizar');
      return;
    }
    cerrar();
    aviso('Descargando metadatos de TMDb…');
    api.enrichApply({
      itemId: ficha.id,
      tmdbId: propuesta.tmdbId,
      kind: ficha.kind === 'show' ? 'show' : 'movie',
      fields: camposActivos,
      overwrite: true,
    })
      .then(() => {
        aviso('Metadatos actualizados');
        alTerminar();
      })
      .catch((e) => aviso((e as Error).message || 'No se pudieron aplicar'));
  };

  alPulsar((tecla) => {
    if (tecla === TECLA.ABAJO) {
      i = Math.min(todosControles.length - 1, i + 1);
      pintarFoco();
      return true;
    }
    if (tecla === TECLA.ARRIBA) {
      i = Math.max(0, i - 1);
      pintarFoco();
      return true;
    }
    if (tecla === TECLA.IZQUIERDA) {
      if (i < campos.length && i > 0) {
        i--;
        pintarFoco();
        return true;
      }
    }
    if (tecla === TECLA.DERECHA) {
      if (i < campos.length - 1) {
        i++;
        pintarFoco();
        return true;
      }
    }
    if (tecla === TECLA.ENTRAR) {
      if (i < campos.length) {
        conmutarCampo(i);
        return true;
      }
      if (i === campos.length) {
        aplicar();
        return true;
      }
      if (i === campos.length + 1) {
        cerrar();
        alCancelar();
        return true;
      }
      return true;
    }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      cerrar();
      alCancelar();
      return true;
    }
    return true;
  });
}

/**
 * Selector visual de arte en cuadrícula con miniaturas reales navegables por D-pad.
 */
function selectorVisualArte(
  ficha: Ficha,
  papel: { papel: string; nombre: string },
  listaTmdb: { url: string; vista: string; idioma?: string; ancho?: number; alto?: number }[],
  listaBuzon: { nombre: string; bytes: number }[],
  alTerminar: () => void,
  alCancelar: () => void,
) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  const capa = document.createElement('div');
  capa.className = 'capa';

  type ElementoArte =
    | { tipo: 'restaurar' }
    | { tipo: 'tmdb'; url: string; vista: string; idioma?: string; ancho?: number; alto?: number }
    | { tipo: 'buzon'; nombre: string; bytes: number };

  const items: ElementoArte[] = [
    { tipo: 'restaurar' },
    ...listaTmdb.slice(0, 20).map((t): ElementoArte => ({ tipo: 'tmdb', ...t })),
    ...listaBuzon.map((b): ElementoArte => ({ tipo: 'buzon', ...b })),
  ];

  const cols = papel.papel === 'poster' ? 5 : papel.papel === 'discart' ? 4 : 4;

  let htmlCards = '';
  items.forEach((item, idx) => {
    if (item.tipo === 'restaurar') {
      htmlCards +=
        '<div class="tarjeta-arte" data-idx="' + idx + '">' +
        '<div class="miniatura-arte ' + papel.papel + '" style="display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.08);font-size:36px;color:#cbd5e1">↺</div>' +
        '<div class="pie-arte">Restaurar original</div>' +
        '</div>';
    } else if (item.tipo === 'tmdb') {
      const dim = item.ancho && item.alto ? item.ancho + '×' + item.alto : '';
      const lang = item.idioma ? '[' + item.idioma + ']' : '';
      htmlCards +=
        '<div class="tarjeta-arte" data-idx="' + idx + '">' +
        '<img src="' + esc(imagen.externa(item.vista || item.url)) + '" class="miniatura-arte ' + papel.papel + '" alt="" />' +
        '<div class="pie-arte">' + esc([lang, dim].filter(Boolean).join(' ') || 'TMDb') + '</div>' +
        '</div>';
    } else {
      const tk = token();
      const urlBuzon = servidor() + '/api/enrich/arte/buzon/' + encodeURIComponent(item.nombre) + (tk ? '?token=' + encodeURIComponent(tk) : '');
      htmlCards +=
        '<div class="tarjeta-arte" data-idx="' + idx + '">' +
        '<img src="' + esc(urlBuzon) + '" class="miniatura-arte ' + papel.papel + '" alt="" loading="lazy" />' +
        '<div class="pie-arte">📁 ' + esc(item.nombre) + '</div>' +
        '</div>';
    }
  });

  capa.innerHTML =
    '<div class="panel" style="width:1050px;max-height:820px;margin-left:-525px">' +
    '<h3>Elige imagen para ' + esc(papel.nombre) + '</h3>' +
    '<div class="grid-arte ' + papel.papel + '">' +
    htmlCards +
    '</div>' +
    '</div>';
  marco.appendChild(capa);

  const tarjetas = capa.querySelectorAll<HTMLElement>('.tarjeta-arte');
  let i = 0;

  const pintarFoco = () => {
    tarjetas.forEach((el, n) => {
      if (n === i) el.classList.add('enfocado');
      else el.classList.remove('enfocado');
    });
    if (tarjetas[i]) tarjetas[i].scrollIntoView({ block: 'nearest' });
  };
  pintarFoco();

  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };

  const aplicarItem = (item: ElementoArte) => {
    cerrar();
    if (item.tipo === 'restaurar') {
      api.enrichArte({ itemId: ficha.id, papel: papel.papel, url: null })
        .then(() => { aviso('Imagen restaurada a la original'); alTerminar(); })
        .catch((e) => aviso((e as Error).message || 'Error al restaurar'));
    } else if (item.tipo === 'tmdb') {
      api.enrichArte({ itemId: ficha.id, papel: papel.papel, url: item.url })
        .then(() => { aviso('Imagen actualizada'); alTerminar(); })
        .catch((e) => aviso((e as Error).message || 'Error al guardar imagen'));
    } else {
      api.enrichArteBuzon({ itemId: ficha.id, papel: papel.papel, nombre: item.nombre })
        .then(() => { aviso('Imagen actualizada desde buzón'); alTerminar(); })
        .catch((e) => aviso((e as Error).message || 'Error al guardar imagen'));
    }
  };

  alPulsar((tecla) => {
    if (tecla === TECLA.DERECHA) {
      if (i < items.length - 1) { i++; pintarFoco(); return true; }
    }
    if (tecla === TECLA.IZQUIERDA) {
      if (i > 0) { i--; pintarFoco(); return true; }
    }
    if (tecla === TECLA.ABAJO) {
      if (i + cols < items.length) { i += cols; pintarFoco(); return true; }
      else if (i < items.length - 1) { i = items.length - 1; pintarFoco(); return true; }
    }
    if (tecla === TECLA.ARRIBA) {
      if (i - cols >= 0) { i -= cols; pintarFoco(); return true; }
      else if (i > 0) { i = 0; pintarFoco(); return true; }
    }
    if (tecla === TECLA.ENTRAR) {
      if (items[i]) aplicarItem(items[i]);
      return true;
    }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      cerrar();
      alCancelar();
      return true;
    }
    return true;
  });
}

/**
 * Menú de edición y escrapeo de metadatos desde TMDb para el mando a distancia.
 */
function menuEditarMetadatos(ficha: Ficha, alTerminar: () => void) {
  const opciones: OpcionLista[] = [
    { valor: 1, texto: '⚡ Actualizar metadatos desde TMDb', nota: 'Revisar y elegir qué datos o arte sustituir' },
    { valor: 2, texto: '🎨 Cambiar imágenes con selector visual', nota: 'Póster, fondo, logotipo, disco con miniaturas' },
    { valor: 3, texto: '📚 Cambiar saga / colección', nota: ficha.collection ? 'Ahora: ' + ficha.collection : 'Sin saga' },
  ];
  menuLista('Editar metadatos / Arte', opciones, -1, (v) => {
    if (v === 1) {
      aviso('Buscando en TMDb…');
      api.enrichSearch(ficha.title, ficha.kind === 'show' ? 'show' : 'movie', ficha.year)
        .then((res) => {
          if (!res.results || res.results.length === 0) {
            aviso('No se encontró nada en TMDb con ese título');
            return;
          }
          if (res.results.length === 1) {
            dialogoRevisarMetadatos(
              ficha,
              res.results[0],
              alTerminar,
              () => menuEditarMetadatos(ficha, alTerminar),
            );
          } else {
            const propuestas: OpcionLista[] = res.results.slice(0, 8).map((p, idx) => ({
              valor: idx,
              texto: p.title + (p.year ? ' (' + p.year + ')' : ''),
              nota: p.overview ? p.overview.slice(0, 50) + '…' : '',
            }));
            menuLista('Elige la coincidencia en TMDb', propuestas, 0, (idx) => {
              dialogoRevisarMetadatos(
                ficha,
                res.results[idx],
                alTerminar,
                () => menuEditarMetadatos(ficha, alTerminar),
              );
            }, () => menuEditarMetadatos(ficha, alTerminar));
          }
        })
        .catch((e) => aviso((e as Error).message || 'Error al buscar en TMDb'));
    } else if (v === 2) {
      menuSeleccionarArte(ficha, alTerminar);
    } else if (v === 3) {
      menuCambiarSaga(ficha, alTerminar);
    }
  }, () => alTerminar());
}

/*
 * Cambiar o quitar la saga de un título. Arriba: quitarla, la actual y las sugeridas (las que comparten una palabra con el
 * título: «Alien - Colección» para «Alien: Romulus»); después el resto por orden alfabético. Una saga NUEVA se crea desde la
 * web: aquí no hay teclado.
 */
function menuCambiarSaga(ficha: Ficha, alTerminar: () => void) {
  aviso('Buscando sagas…');
  api.colecciones().then((todas) => {
    const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const actual = ficha.collection || '';
    const palabra = (norm(ficha.title).match(/[a-z0-9]{4,}/) || [''])[0];
    const nombres = todas.map((s) => s.name).filter((n) => n && n !== actual);
    const sugeridas = palabra ? nombres.filter((n) => norm(n).indexOf(palabra) >= 0) : [];
    const resto = nombres.filter((n) => sugeridas.indexOf(n) < 0).sort((a, b) => (norm(a) < norm(b) ? -1 : norm(a) > norm(b) ? 1 : 0));
    const opciones: OpcionLista[] = [{ valor: 0, texto: '✕ Quitar de la saga', nota: actual ? 'Ahora: ' + actual : 'Ahora no tiene saga' }];
    const elegida: string[] = ['']; // elegida[valor] = nombre de la saga; la 0 es «quitar»
    if (actual) { opciones.push({ valor: elegida.length, texto: actual, nota: 'Actual' }); elegida.push(actual); }
    sugeridas.forEach((n) => { opciones.push({ valor: elegida.length, texto: n, nota: 'Sugerida' }); elegida.push(n); });
    resto.forEach((n) => { opciones.push({ valor: elegida.length, texto: n }); elegida.push(n); });
    menuLista('Saga de «' + ficha.title + '»', opciones, actual ? 1 : 0, (v) => {
      const nueva = v === 0 ? null : elegida[v];
      if ((nueva || '') === actual) { menuEditarMetadatos(ficha, alTerminar); return; }
      aviso(nueva ? 'Guardando saga…' : 'Quitando de la saga…');
      api.ponerColeccion(ficha.id, nueva)
        .then(() => { aviso(nueva ? 'Saga: ' + nueva : 'Ya no tiene saga'); alTerminar(); })
        .catch((e) => aviso((e as Error).message || 'No se pudo cambiar la saga'));
    }, () => menuEditarMetadatos(ficha, alTerminar));
  }).catch((e) => aviso((e as Error).message || 'No se pudieron leer las sagas'));
}

function menuSeleccionarArte(ficha: Ficha, alTerminar: () => void) {
  const papeles: { papel: string; nombre: string }[] = [
    { papel: 'poster', nombre: 'Carátula (Póster)' },
    { papel: 'fanart', nombre: 'Fondo' },
    { papel: 'clearlogo', nombre: 'Logotipo' },
    { papel: 'discart', nombre: 'Disco (CD/Blu-ray)' },
    { papel: 'landscape', nombre: 'Miniatura' },
  ];
  const opcionesPapel: OpcionLista[] = papeles.map((p, idx) => ({
    valor: idx,
    texto: p.nombre,
  }));
  menuLista('Selecciona tipo de imagen', opcionesPapel, 0, (idxPapel) => {
    const papelElegido = papeles[idxPapel];
    aviso('Buscando imágenes disponibles…');
    Promise.all([
      api.enrichSearch(ficha.title, ficha.kind === 'show' ? 'show' : 'movie', ficha.year)
        .then((r) => (r.results && r.results[0] ? r.results[0].tmdbId : null))
        .then((tmdbId) => (tmdbId ? api.enrichImagenes(ficha.kind === 'show' ? 'show' : 'movie', tmdbId) : null))
        .catch(() => null),
      api.buzonArte().catch(() => ({ imagenes: [] as { nombre: string; bytes: number }[] })),
    ]).then(([imgsTmdb, buzon]) => {
      const listaTmdb = imgsTmdb && imgsTmdb[papelElegido.papel] ? imgsTmdb[papelElegido.papel] : [];
      const listaBuzon = buzon && buzon.imagenes ? buzon.imagenes : [];

      if (listaTmdb.length === 0 && listaBuzon.length === 0) {
        aviso('No hay ' + papelElegido.nombre.toLowerCase() + ' en TMDb ni en buzón');
        menuSeleccionarArte(ficha, alTerminar);
        return;
      }

      selectorVisualArte(
        ficha,
        papelElegido,
        listaTmdb,
        listaBuzon,
        alTerminar,
        () => menuSeleccionarArte(ficha, alTerminar),
      );
    });
  }, () => menuEditarMetadatos(ficha, alTerminar));
}

/** Punto desde el que seguir un extra; 0 si no se empezó, se acabó o apenas se vio. */
function puntoExtra(e: Extra): number {
  return !e.watched && e.position > 5 ? e.position : 0;
}

/** Extra al que devolver el foco cuando la ficha se vuelva a montar. */
let extraAlVolver = 0;

/**
 * Un extra se ve con el reproductor de siempre (16/12/2026): pistas, subtítulos y reanudar. Para el servidor es un
 * fichero más, con su número en negativo.
 */
function verExtra(ficha: Ficha, extra: Extra, volverAFicha: () => void) {
  const abrir = (desde: number) => {
    extraAlVolver = extra.id;
    pantallaReproductor(ficha, -extra.id, null, desde, volverAFicha, false, extra);
  };
  const punto = puntoExtra(extra);
  if (!punto) { abrir(0); return; }
  menuLista(extra.titulo, [
    { valor: 1, texto: 'Seguir desde ' + reloj(punto) },
    { valor: 0, texto: 'Ver desde el principio' },
  ], 1, (v) => abrir(v ? punto : 0));
}

function menuLista(
  titulo: string,
  opciones: OpcionLista[],
  elegida: number,
  alElegir: (valor: number) => void,
  alCerrar?: () => void,
  anclaX?: number,
) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  /*
   * `anclaX`: menú pequeño del reproductor (03/12/2026), encima del botón pulsado y sin oscurecer la pantalla; el vídeo
   * sigue a la vista. Sin él, el panel de siempre en el centro con la capa oscura.
   */
  const compacto = anclaX !== undefined;
  const capa = document.createElement('div');
  capa.className = compacto ? 'capa capa-compacta' : 'capa';
  capa.innerHTML =
    '<div class="panel' + (compacto ? ' panel-compacto' : '') + '"' +
    (compacto ? ' style="left: ' + Math.max(60, Math.min(1920 - 620, Math.round(anclaX as number) - 20)) + 'px"' : '') +
    '><h3>' + esc(titulo) + '</h3>' +
    opciones
      .map(
        (o) =>
          '<button class="linea' + (o.valor === elegida ? ' elegida' : '') + '">' +
          esc(o.texto) +
          (o.nota ? '<span class="nota-linea">' + esc(o.nota) + '</span>' : '') +
          '</button>',
      )
      .join('') +
    '</div>';
  marco.appendChild(capa);

  const lineas: HTMLElement[] = [];
  capa.querySelectorAll<HTMLElement>('.linea').forEach((el) => lineas.push(el));
  let i = 0;
  for (let n = 0; n < opciones.length; n++) if (opciones[n].valor === elegida) i = n;

  const pintarFoco = () => {
    for (let n = 0; n < lineas.length; n++) {
      if (n === i) lineas[n].classList.add('enfocado');
      else lineas[n].classList.remove('enfocado');
    }
    if (lineas[i]) lineas[i].scrollIntoView({ block: 'nearest' });
  };
  pintarFoco();

  const quitar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };

  const seleccionar = (idx: number) => {
    const v = opciones[idx]?.valor;
    if (v !== undefined) {
      quitar();
      alElegir(v);
    }
  };

  lineas.forEach((b, n) => {
    b.addEventListener('click', () => seleccionar(n));
  });

  alPulsar((tecla) => {
    if (tecla === TECLA.ABAJO) { i = Math.min(lineas.length - 1, i + 1); pintarFoco(); return true; }
    if (tecla === TECLA.ARRIBA) { i = Math.max(0, i - 1); pintarFoco(); return true; }
    if (tecla === TECLA.ENTRAR) { seleccionar(i); return true; }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      quitar();
      if (alCerrar) alCerrar();
      return true;
    }
    return true;
  });
}

type Cue = { start: number; end: number; text: string };

function parseVttSimple(text: string): Cue[] {
  const parseTime = (raw: string) => {
    const parts = raw.trim().split(':');
    const sec = Number((parts.pop() || '0').replace(',', '.'));
    const min = Number(parts.pop() || '0');
    const hr = Number(parts.pop() || '0');
    return hr * 3600 + min * 60 + sec;
  };
  const cues: Cue[] = [];
  const blocks = text.replace(/\r\n/g, '\n').split(/\n{2,}/);
  for (const b of blocks) {
    const lines = b.split('\n').filter(Boolean);
    const arrowIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowIdx < 0) continue;
    const [startRaw, endRaw] = lines[arrowIdx].split('-->');
    if (!startRaw || !endRaw) continue;
    const body = lines.slice(arrowIdx + 1).join('\n').replace(/<[^>]*>/g, '').trim();
    if (!body) continue;
    cues.push({
      start: parseTime(startRaw),
      end: parseTime(endRaw.trim().split(' ')[0]),
      text: body,
    });
  }
  return cues;
}

/** Lo que el panel de controles deja libre a cada lado; igual que su `padding`. */
const MARGEN_OSD = 110;
/** Las miniaturas son de 160 px: en una pantalla de 1920 hay que agrandarlas. */
const ESCALA_PREVIA = 2;

/**
 * Qué pone el botón de saltar.
 *
 * Los créditos tienen dos finales distintos: si detrás queda metraje, es una
 * escena post-créditos y saltar lleva justo ahí —que es lo que la gente quiere,
 * no perdérsela ni tragarse cinco minutos de rótulos—; si no queda nada, saltar
 * es dar por terminado y pasar al siguiente episodio.
 */
const NOMBRE_TRAMO: Record<string, string> = { intro: 'Saltar cabecera', credits: 'Saltar créditos', recap: 'Saltar resumen' };
/** Metraje que tiene que quedar tras los créditos para llamarlo escena final. */
const MINIMO_POSTCREDITOS = 20;

function generarAvisoEdad(ficha: Ficha): { badge: string; motivos: string[] } {
  const m = (ficha.mpaa || '').toUpperCase();
  const es = ajustes().idiomaInterfaz === 'es';
  let badge = '12';
  let cat = '12';

  if (m.indexOf('18') >= 0 || m.indexOf('NC-17') >= 0 || m.indexOf('TV-MA') >= 0 || m.indexOf('R ') >= 0 || m.endsWith(' R') || m.indexOf('ADULTO') >= 0) {
    cat = '18';
    badge = es ? '18' : (m.indexOf('TV-MA') >= 0 ? 'TV-MA' : m.indexOf('NC-17') >= 0 ? 'NC-17' : '18+');
  } else if (m.indexOf('16') >= 0 || m.indexOf('TV-14') >= 0) {
    cat = '16';
    badge = es ? '16' : (m.indexOf('TV-14') >= 0 ? 'TV-14' : '16+');
  } else if (m.indexOf('12') >= 0 || m.indexOf('13') >= 0 || m.indexOf('PG-13') >= 0) {
    cat = '12';
    badge = es ? '12' : (m.indexOf('PG-13') >= 0 ? 'PG-13' : '12+');
  } else if (m.indexOf('7') >= 0 || m.indexOf('PG') >= 0 || m.indexOf('TV-PG') >= 0 || m.indexOf('TV-Y7') >= 0) {
    cat = '7';
    badge = es ? '7' : (m.indexOf('TV-PG') >= 0 ? 'TV-PG' : 'PG');
  } else if (m.indexOf('TP') >= 0 || m.indexOf('APTA') >= 0 || m.indexOf(':A') >= 0 || m.startsWith('G') || m.indexOf('TV-G') >= 0 || m.indexOf('TV-Y') >= 0) {
    cat = 'TP';
    badge = es ? 'TP' : (m.indexOf('TV-G') >= 0 ? 'TV-G' : 'G');
  } else {
    const g = (ficha.genres || []).map((x) => x.toLowerCase());
    if (g.some((x) => x.indexOf('terror') >= 0 || x.indexOf('crimen') >= 0)) {
      cat = '16';
      badge = es ? '16' : '16+';
    } else {
      cat = '12';
      badge = es ? '12' : '12+';
    }
  }

  const generos = (ficha.genres || []).map((x) => x.toLowerCase());
  const motivos: string[] = [];

  if (cat === '18') {
    if (generos.some((g) => g.indexOf('terror') >= 0 || g.indexOf('misterio') >= 0)) {
      motivos.push(es ? 'Terror y escenas perturbadoras' : 'Horror and intense fear');
    }
    if (generos.some((g) => g.indexOf('acci') >= 0 || g.indexOf('bélic') >= 0 || g.indexOf('belic') >= 0)) {
      motivos.push(es ? 'Violencia gráfica y explícita' : 'Graphic violence');
    } else {
      motivos.push(es ? 'Violencia y tensión intensa' : 'Intense violence and gore');
    }
    motivos.push(es ? 'Lenguaje inapropiado fuerte' : 'Strong language');
    if (motivos.length < 3) motivos.push(es ? 'Temas sugerentes para adultos' : 'Mature thematic content');
  } else if (cat === '16') {
    if (generos.some((g) => g.indexOf('terror') >= 0)) {
      motivos.push(es ? 'Terror y suspense psicológico' : 'Horror and psychological suspense');
    } else if (generos.some((g) => g.indexOf('acci') >= 0 || g.indexOf('crimen') >= 0)) {
      motivos.push(es ? 'Violencia y acción continuada' : 'Action violence');
    } else {
      motivos.push(es ? 'Violencia moderada' : 'Moderate violence');
    }
    if (generos.some((x) => x.indexOf('comedia') >= 0 || x.indexOf('humor') >= 0)) motivos.splice(0, 1, es ? 'Humor adulto' : 'Adult humour');
    motivos.push(es ? 'Lenguaje soez' : 'Coarse language');
    if (motivos.length < 3) motivos.push(es ? 'Situaciones de conflicto y tensión' : 'Suggestive material');
  } else if (cat === '12') {
    if (generos.some((g) => g.indexOf('acci') >= 0 || g.indexOf('aventur') >= 0)) {
      motivos.push(es ? 'Violencia fantástica y acción' : 'Action and fantasy violence');
    } else {
      motivos.push(es ? 'Tensión dramática moderada' : 'Moderate thematic elements');
    }
    if (generos.some((x) => x.indexOf('comedia') >= 0 || x.indexOf('humor') >= 0)) motivos.splice(0, 1, es ? 'Humor y situaciones cómicas' : 'Comedic situations');
    motivos.push(es ? 'Lenguaje moderado' : 'Mild coarse language');
  } else if (cat === '7') {
    motivos.push(es ? 'Violencia fantástica leve' : 'Mild fantasy action');
    motivos.push(es ? 'Situaciones de leve inquietud' : 'Mild peril and mischief');
  } else {
    motivos.push(es ? 'Apto para todos los públicos' : 'General audiences');
    motivos.push(es ? 'Entretenimiento para toda la familia' : 'Family friendly entertainment');
  }
  return { badge, motivos: motivos.slice(0, 3) };
}

function mostrarAvisoEdad(ficha: Ficha, cont: HTMLElement) {
  // Sin calificación real no hay aviso: antes se inventaba un «12» con «Tensión dramática moderada» (visto en monólogos de humor).
  if (!ficha.mpaa || !String(ficha.mpaa).trim()) return;
  const { badge, motivos } = generarAvisoEdad(ficha);
  const div = document.createElement('div');
  div.className = 'aviso-edad-reproductor';
  div.innerHTML =
    '<div class="aviso-edad-icono">' + esc(badge) + '</div>' +
    '<div class="aviso-edad-separador"></div>' +
    '<div class="aviso-edad-textos">' +
    motivos.map((m) => '<span class="aviso-edad-motivo">' + esc(m) + '</span>').join('') +
    '</div>';
  cont.appendChild(div);
  window.setTimeout(() => {
    if (div.parentElement) div.parentElement.removeChild(div);
  }, 5500);
}

/** `encadenado`: llega del episodio anterior (cuenta atrás o «Siguiente episodio»); es lo que activa el modo maratón. */
function pantallaReproductor(ficha: Ficha, fileId: number, episodeId: number | null, desde: number, alVolver?: (() => void) | null, encadenado = false, extra: Extra | null = null) {
  pararTemaMusical();
  window.clearInterval(temporizadorHeroe);
  alPulsar(null);
  // Deja pasar el plano de vídeo, que está por debajo de la página.
  document.body.classList.add('viendo');
  soltarPrecarga();

  const aj = ajustes();
  const fichero = ficha.files.filter((f) => f.id === fileId)[0];
  let duracionFichero = (fichero && fichero.duration) || (extra && extra.duration) || 0;
  const ep = episodeId !== null && ficha.episodes ? ficha.episodes.filter((e) => e.id === episodeId)[0] : undefined;
  const cabeceraEp = extra ? extra.titulo : ep ? 'T' + ep.season + 'E' + ep.episode + (ep.title ? ' · ' + ep.title : '') : '';

  window.clearTimeout(esperaCargando);
  marco.innerHTML =
    '<div class="reproductor">' +
    '<div class="lienzo-video" data-video></div>' +
    // Los PGS van en su sitio exacto (el que les dio el disco), por debajo de los controles.
    '<canvas class="pgs-tv" data-pgs width="1920" height="1080"></canvas>' +
    // Mientras arranca: el fondo y el logo de la película (los mismos que ya tenía la ficha), y se funden al empezar.
    '<div class="arranque-video" data-arranque>' +
    (ficha.has_fanart ? '<img class="arranque-fondo" src="' + imagen.fondo(ficha.id, 1920) + '" alt="">' : '') +
    '<div class="arranque-centro">' +
    (ficha.has_logo ? '<img class="arranque-logo" src="' + imagen.logo(ficha.id, 480) + '" alt="">' : '<span>' + esc(ficha.title) + '</span>') +
    '</div></div>' +
    '<div class="osd" data-osd>' +
    // El disco va dentro del OSD, justo encima del título: aparece y se va con
    // los controles, y en pausa se queda con ellos. Quieto: girando distraía
    // y arriba a la derecha tapaba la pantalla de información.
    (ficha.has_discart && !extra ? '<img class="disco" alt="" src="' + imagen.disco(ficha.id, 600) + '">' : '') +
    '<div class="osd-titulo">' + esc(ficha.title) + '</div>' +
    (cabeceraEp ? '<div class="osd-episodio">' + esc(cabeceraEp) + '</div>' : '') +
    '<div class="previa" data-previa><i data-previa-foto></i><span data-previa-hora>0:00</span></div>' +
    '<div class="barra-tiempo" data-barra><i data-progreso></i><b data-marca></b></div>' +
    '<div class="tiempos"><span data-actual>0:00</span><span class="osd-fin" data-fin></span>' +
    '<span class="osd-salto" data-salto></span><span data-total>--:--</span></div>' +
    '<div class="osd-botones" data-botones></div>' +
    '<div class="ayuda">Abajo, los controles · ◀ ▶ saltan · Enter pausa · Volver sale</div>' +
    '</div>' +
    // Detrás del OSD a propósito: así la regla `~` del CSS puede subirlos
    // cuando aparecen los controles, y además quedan por encima del degradado.
    '<div class="subtitulos-tv" data-subtitulos></div>' +
    '<button class="salto-tramo" data-tramo></button>' +
    '<div class="tarjeta-watch-next" data-watch-next></div>' +
    '<div class="info-repro" data-info></div>' +
    '<div class="cargando" data-cargando>Cargando…</div>' +
    '</div>';

  const lienzo = marco.querySelector<HTMLElement>('[data-video]')!;
  const osd = marco.querySelector<HTMLElement>('[data-osd]')!;
  const cargando = marco.querySelector<HTMLElement>('[data-cargando]')!;
  /** Quita la portada de arranque: fundida cuando ya hay imagen, de golpe si hay que enseñar un error. */
  let portadaArranque = marco.querySelector<HTMLElement>('[data-arranque]');
  const quitarPortadaArranque = (fundida: boolean) => {
    const el = portadaArranque;
    if (!el) return;
    portadaArranque = null;
    const fuera = () => { if (el.parentElement) el.parentElement.removeChild(el); };
    if (!fundida || !conMovimiento()) { fuera(); return; }
    el.classList.add('fuera');
    window.setTimeout(fuera, 550);
  };
  // Nunca puede quedarse tapando el vídeo si el reloj no llegara a avanzar.
  window.setTimeout(() => quitarPortadaArranque(true), 20000);
  const barraCaja = marco.querySelector<HTMLElement>('[data-barra]')!;
  const barra = marco.querySelector<HTMLElement>('[data-progreso]')!;
  const marca = marco.querySelector<HTMLElement>('[data-marca]')!;
  const tActual = marco.querySelector<HTMLElement>('[data-actual]')!;
  const tTotal = marco.querySelector<HTMLElement>('[data-total]')!;
  const tSalto = marco.querySelector<HTMLElement>('[data-salto]')!;
  const tFin = marco.querySelector<HTMLElement>('[data-fin]')!;
  const capaSubs = marco.querySelector<HTMLElement>('[data-subtitulos]')!;
  const panelInfo = marco.querySelector<HTMLElement>('[data-info]')!;
  const cajaBotones = marco.querySelector<HTMLElement>('[data-botones]')!;
  const previa = marco.querySelector<HTMLElement>('[data-previa]')!;
  const previaFoto = marco.querySelector<HTMLElement>('[data-previa-foto]')!;
  const previaHora = marco.querySelector<HTMLElement>('[data-previa-hora]')!;
  const botonTramo = marco.querySelector<HTMLElement>('[data-tramo]')!;
  let botones: HTMLElement[] = [];
  let avisoEdadMostrado = false;

  capaSubs.className = 'subtitulos-tv sub-' + aj.tamanoSubtitulos + (aj.fondoSubtitulos === 'caja' ? ' con-caja' : '');
  // La altura elegida en Ajustes. El CSS la suma a las dos alturas que tiene el
  // subtitulo (la normal y la de cuando estan los controles a la vista).
  capaSubs.style.setProperty('--subir', aj.subirSubtitulos + 'px');

  let enBotones = false;
  let iBoton = 1;
  let minutosApagado = 0;
  let timerApagado = 0;
  let ocultarEn = 0;
  let ultimoGuardado = 0;
  // Última posición que el reproductor dio por buena: si AVPlay pierde la conexión su reloj cae a 0.
  // Empieza en el punto pedido: si falla antes de arrancar, el reintento sigue ahí y no en 0 (que luego pisaba lo guardado).
  let ultimaPosBuena = desde;
  let ultimaMuestraPos = 0;
  let destinoSalto: number | null = null;
  let temporizadorSalto = 0;
  let temporizadorSub = 0;
  let infoServidor: InfoReproduccion | null = null;
  let infoVisible = false;
  let ultimaInfo = 0;
  let audioOrdinal = 0;
  let subOrdinal = -1;
  let cuesExternos: Cue[] = [];
  let textoSubExtActual = '';
  /** Sube con cada pista elegida: una descarga que llega tarde de la pista ANTERIOR no pinta encima de la nueva. */
  let pedidoSub = 0;
  let pintorPgs: PintorPgs | null = null;
  const quitarPgs = () => {
    if (pintorPgs) pintorPgs.cerrar();
    pintorPgs = null;
  };
  /** La pista incrustada de texto la está pintando la app y no AVPlay (tiene desfase). */
  let incrustadaPropia = false;
  /** ¿La pinta AVPlay? Las externas, los PGS y las incrustadas con desfase las pinta la app. */
  const subNativo = () => {
    const tr = subOrdinal >= 0 && infoServidor ? infoServidor.subtitles.filter((s) => s.source === 'embedded')[subOrdinal] : undefined;
    return subOrdinal >= 0 && !incrustadaPropia && !(tr && tr.codec === 'hdmv_pgs_subtitle') ? subOrdinal : -1;
  };
  /**
   * El desfase de una pista incrustada lo pone la app. `setSubtitlePosition` de AVPlay contesta «success» y no mueve nada
   * (QN93A, 23/12/2026: pedidos +2, -2 y +5 s, salían a 0,02 s). La de AVPlay sigue puesta hasta que llega el texto.
   */
  const desfasarIncrustada = () => {
    if (!retardoSubs || subNativo() < 0 || !infoServidor) return;
    const tr = infoServidor.subtitles.filter((s) => s.source === 'embedded')[subOrdinal];
    if (!tr || pidiendoPropia === tr.id) return;
    pidiendoPropia = tr.id;
    cargarSubExterno(tr.id, true);
  };
  let pidiendoPropia = '';
  const cargarSubExterno = (trackId: string, relevo = false) => {
    if (!relevo) {
      pidiendoPropia = '';
      incrustadaPropia = false;
      cuesExternos = [];
      textoSubExtActual = '';
      capaSubs.innerHTML = '';
      quitarPgs();
      reproductor.elegirSubtitulo(-1);
    }
    const pedido = ++pedidoSub;
    const pista = infoServidor ? infoServidor.subtitles.filter((s) => s.id === trackId)[0] : undefined;
    if (pista && pista.codec === 'hdmv_pgs_subtitle') {
      // La imagen original, sin OCR. `reproductor.tiempo()` y no el reloj de AVPlay, que vuelve a cero en cada salto.
      pintorPgs = new PintorPgs(
        marco.querySelector<HTMLCanvasElement>('[data-pgs]')!,
        () => {
          const estado = reproductor.estado();
          return estado === 'PLAYING' || estado === 'PAUSED' ? reproductor.tiempo() - retardoSubs / 1000 : null;
        },
        (ventana) => api.subtituloPgs(fileId, trackId, ventana),
        () => avisoRapido('No se pudieron cargar los subtítulos; se reintenta'),
      );
      return;
    }
    let intentos = 0;
    const pedir = () => {
      api.subtituloVtt(fileId, trackId)
        .then((vtt) => {
          if (pedido !== pedidoSub || cerrado) return;
          const frases = parseVttSimple(vtt);
          if (relevo) {
            pidiendoPropia = '';
            if (!frases.length) return;
            incrustadaPropia = true;
            reproductor.elegirSubtitulo(-1);
            textoSubExtActual = '';
          }
          cuesExternos = frases;
          if (relevo) pintarSubExt(reproductor.tiempo());
        })
        .catch((e: Error) => {
          /*
           * Un PGS sin caché obliga al servidor a leer la película entera y pasarle OCR: puede pasar de los 45 s del
           * tope y antes se quedaba sin subtítulos toda la sesión. El servidor sigue y lo guarda, y la petición
           * repetida se une al mismo OCR, así que se vuelve a pedir. Un error HTTP (el OCR falló) no se repite:
           * relanzaría la lectura entera cada vez.
           */
          if (pedido !== pedidoSub || cerrado) return;
          if (/No se pudo descargar/.test(String(e && e.message)) || ++intentos > 20) {
            if (relevo) { pidiendoPropia = ''; avisoRapido('No se ha podido mover este subtítulo'); }
            return;
          }
          if (intentos === 1) avisoRapido('Preparando los subtítulos (la primera vez tarda unos minutos)…');
          window.setTimeout(pedir, 5000);
        });
    };
    pedir();
  };
  let audioId: number | undefined;
  let convertir = false;
  let modoAudio = aj.modoAudio;
  /*
   * El desfase de subtítulos es POR PISTA y lo guarda el servidor (`offsetMs`). Antes arrancaba con el valor GLOBAL de
   * Ajustes, que cada «Enter» del panel de sincronía sobrescribía: lo que se ajustaba en una película se aplicaba a
   * todas las siguientes (11/11/2026). Ahora empieza en 0 y se toma de la pista elegida.
   */
  let retardoSubs = 0;
  let cerrado = false;
  let marcadoVisto = false;

  // La película que va detrás en la saga (el servidor ya las manda por orden de estreno). Se pide al empezar para que
  // esté lista en los créditos. No arranca sola: son dos horas y se ofrece.
  let saga: { ficha: Ficha; fileId: number; desde: number } | null = null;
  if (!ep && !extra && ficha.kind === 'movie') {
    const lista = ficha.collectionItems || [];
    for (let n = 0; n < lista.length - 1; n++) {
      if (lista[n].id !== ficha.id) continue;
      api.ficha(lista[n + 1].id).then((f) => {
        const fich = f.files.filter((x) => !x.episode_id)[0];
        const p = f.progress.filter((x) => !x.episode_id)[0];
        if (fich) saga = { ficha: f, fileId: fich.id, desde: aj.reanudar && p && !p.watched && p.position >= 45 ? p.position : 0 };
      }, () => undefined);
      break;
    }
  }
  let tira: Tira | null = null;
  /** Cortes del flujo que se han intentado recuperar, y cuándo fue el último. */
  let reintentos = 0;
  let ultimoReintento = 0;
  let temporizadorReintento = 0;
  let capaError: HTMLElement | null = null;
  /** Tramo que se está ofreciendo saltar ahora mismo, y si tiene el foco. */
  let tramoActivo: RangoSalto | null = null;
  let enTramo = false;
  const tramosSaltados: Record<string, boolean> = {};

  /** El audio se está reprocesando: el flujo va por tubería de ffmpeg. */
  /*
   * Cuándo la película llega por tubería (ffmpeg) en vez de como fichero:
   * si hay que convertir el audio, si se pide modo noche o voces claras, y
   * también si la pista elegida no es la primera del contenedor: AVPlay
   * cambia de pista con `setSelectTrack` pero deja el audio descuadrado del
   * vídeo, así que el servidor manda la película con esa pista sola, copiada.
   */
  const porTuberia = () => convertir || modoAudio !== 'normal' || audioOrdinal > 0;

  /*
   * Saltar volviendo a pedir la película cortada, en vez de buscar dentro.
   *
   * Medido en la tele: AVPlay no sabe buscar en un MKV servido por HTTP
   * progresivo —`seekTo` contesta `InvalidValuesError` y encima deja la
   * reproducción clavada—, así que en AVPlay todo salto es una reapertura.
   * En el navegador (para desarrollar) sí se puede buscar dentro y se hace,
   * que es instantáneo.
   */
  const saltaReabriendo = () => porTuberia() || reproductor.usaNativo;

  /** Lleva a un punto, por el camino que funcione en este aparato. */
  const llevarA = (segundos: number, modo: 'salto' | 'exacto' = 'exacto') => {
    if (saltaReabriendo()) {
      abrirFlujo(segundos, modo);
      return;
    }
    if (!reproductor.irA(segundos)) {
      aviso('No se pudo saltar: ' + (reproductor.fallo || 'la tele lo rechaza'));
    }
  };

  const total = () => reproductor.duracion() || duracionFichero;

  /** Guarda por dónde va: el de un extra es suyo y no toca el de la película. */
  const guardarPunto = (cuerpo: Parameters<typeof api.progreso>[0]) =>
    extra ? api.progresoExtra(extra.id, cuerpo) : api.progreso(cuerpo);

  const pintarTiempos = (segundos: number) => {
    const t = total();
    barra.style.width = t ? Math.min(100, (segundos / t) * 100) + '%' : '0%';
    tActual.textContent = reloj(segundos);
    tTotal.textContent = t ? '-' + reloj(Math.max(0, t - segundos)) : '--:--';
    /*
     * En pausa no se repinta —el reloj del reproductor deja de avisar— así que
     * la hora se queda con la de antes de pausar y se corrige sola al seguir.
     * Es lo que hace Plex y es lo razonable: mientras está parado no hay una
     * hora de fin que valga.
     */
    tFin.textContent = t && ajustes().horaDeFin ? 'Termina a las ' + horaDeFin(Math.max(0, t - segundos)) : '';
  };

  const mostrar = () => {
    pintarTiempos(destinoSalto !== null ? destinoSalto : reproductor.tiempo());
    osd.classList.add('visible');
    // Cinco segundos y se va todo, disco incluido; en pausa se queda (el
    // reloj del reproductor no avisa y esto no se vuelve a evaluar).
    ocultarEn = Date.now() + 5000;
  };

  const pintarFocoBotones = () => {
    for (let n = 0; n < botones.length; n++) {
      if (enBotones && n === iBoton) botones[n].classList.add('enfocado');
      else botones[n].classList.remove('enfocado');
    }
  };

  // Icono y rótulo del botón: el rótulo solo se ve en el enfocado (como en la ficha) y es el que dice el estado.
  const contenidoBotonOsd = (icono: string, texto: string) =>
    iconoAccion(icono) + '<span class="rotulo">' + esc(texto) + '</span>';
  const refrescarPlay = () => {
    const b = cajaBotones.querySelector<HTMLElement>('[data-accion="play"]');
    if (!b) return;
    const enMarcha = reproductor.reproduciendo();
    const texto = enMarcha ? tr('Pausa', 'Pause') : t('play');
    b.innerHTML = contenidoBotonOsd(enMarcha ? 'pausa' : 'play', texto);
    b.setAttribute('aria-label', texto);
  };

  /** «Capítulos» solo aparece si el fichero los trae; por eso se reconstruye. */
  const construirBotones = () => {
    const enMarcha = reproductor.reproduciendo();
    const lista = [
      { accion: 'atras', icono: 'atras', texto: tr('Retroceder', 'Rewind') },
      { accion: 'play', icono: enMarcha ? 'pausa' : 'play', texto: enMarcha ? tr('Pausa', 'Pause') : t('play') },
      { accion: 'alante', icono: 'alante', texto: tr('Avanzar', 'Forward') },
      { accion: 'audio', icono: 'audio', texto: t('audio') },
      { accion: 'subs', icono: 'subtitulos', texto: t('subtitles') },
      { accion: 'escucha', icono: 'escucha', texto: modoAudio === 'normal' ? tr('Escucha: normal', 'Sound: original') : modoAudio === 'night' ? tr('Escucha: noche', 'Sound: night') : tr('Escucha: voces', 'Sound: voices') },
    ];
    if (infoServidor && infoServidor.chapters && infoServidor.chapters.length > 1) {
      lista.push({ accion: 'capitulos', icono: 'capitulos', texto: tr('Capítulos', 'Chapters') });
    }
    // En series, pasar al siguiente sin esperar a que acabe (con la misma cuenta atrás de siempre).
    if (siguienteEpisodio()) lista.push({ accion: 'siguiente', icono: 'siguiente', texto: tr('Siguiente episodio', 'Next episode') });
    const esSerie = episodeId !== null;
    const skips = infoServidor?.skip || [];
    const introCompleta = skips.some((s) => s.kind === 'intro' && s.confidence >= 100);
    const creditosCompletos = skips.some((s) => s.kind === 'credits' && s.confidence >= 100);
    const todoAl100 = esSerie ? (introCompleta && creditosCompletos) : creditosCompletos;
    if (soyAdmin && !todoAl100 && !extra) lista.push({ accion: 'marcar', icono: 'marcar', texto: tr('Marcar tramo', 'Set markers') });
    const txtDormir = minutosApagado > 0 ? tr('Dormir: ' + minutosApagado + ' min', 'Sleep: ' + minutosApagado + ' min') : tr('Temporizador', 'Sleep timer');
    lista.push({ accion: 'dormir', icono: 'dormir', texto: txtDormir });
    lista.push({ accion: 'info', icono: 'info', texto: tr('Información', 'Info') });

    cajaBotones.innerHTML = lista
      .map((b) => '<button class="boton-osd' + (b.accion === 'play' ? ' principal' : '') + (b.accion === 'dormir' && minutosApagado > 0 ? ' activo' : '') +
        '" data-accion="' + b.accion + '" aria-label="' + esc(b.texto) + '">' + contenidoBotonOsd(b.icono, b.texto) + '</button>')
      .join('');
    botones = [];
    cajaBotones.querySelectorAll<HTMLElement>('[data-accion]').forEach((el) => {
      botones.push(el);
      el.addEventListener('click', () => accionar(el.getAttribute('data-accion')));
    });
    if (iBoton >= botones.length) iBoton = botones.length - 1;
    pintarFocoBotones();
  };

  /** Rayitas en la barra donde empieza cada capítulo, como en un disco. */
  const pintarCapitulos = () => {
    const t = total() || duracionFichero;
    if (!infoServidor || !infoServidor.chapters || infoServidor.chapters.length < 2 || !t) return;
    barraCaja.querySelectorAll('u').forEach((u) => u.parentElement && u.parentElement.removeChild(u));
    let html = '';
    for (const c of infoServidor.chapters) {
      if (c.start <= 0 || c.start >= t) continue;
      html += '<u style="left:' + ((c.start / t) * 100).toFixed(3) + '%"></u>';
    }
    barraCaja.insertAdjacentHTML('beforeend', html);
  };

  /* --------------------------------------------------- vista previa del salto */

  /**
   * Miniatura del punto al que vas a caer.
   *
   * La tira la fabrica el lote del servidor (solo fotogramas clave, hojas de
   * 10x10 miniaturas de 160 px). Pedirla NO la fabrica, y el lote se aparta
   * mientras alguien ve algo: si no está al abrir, no va a aparecer durante la
   * película, así que se pregunta una sola vez (antes, cada 30 s hasta 20 veces).
   */
  const pedirTira = () => {
    if (cerrado || tira) return;
    api
      .tira(fileId)
      .then((r) => {
        if ((r as Tira).times && (r as Tira).times.length) tira = r as Tira;
      })
      .catch(() => undefined);
  };

  /** La miniatura más cercana a ese segundo; los tiempos no vienen ordenados. */
  const miniaturaPara = (segundos: number): number => {
    const t = tira as Tira;
    let mejor = 0;
    let distancia = Infinity;
    for (let n = 0; n < t.times.length; n++) {
      const d = t.times[n] > segundos ? t.times[n] - segundos : segundos - t.times[n];
      if (d < distancia) {
        distancia = d;
        mejor = n;
      }
    }
    return mejor;
  };

  const mostrarPrevia = (segundos: number, porcentaje: number) => {
    if (!tira) return;
    const t = tira;
    const n = miniaturaPara(segundos);
    const porHoja = t.columns * t.rows;
    const hoja = Math.floor(n / porHoja);
    const dentro = n % porHoja;
    const columna = dentro % t.columns;
    const fila = Math.floor(dentro / t.columns);

    const ancho = t.tileWidth * ESCALA_PREVIA;
    const alto = t.tileHeight * ESCALA_PREVIA;
    previaFoto.style.width = ancho + 'px';
    previaFoto.style.height = alto + 'px';
    previaFoto.style.backgroundImage = 'url(' + imagen.tira(fileId, hoja) + ')';
    previaFoto.style.backgroundSize = t.columns * ancho + 'px ' + t.rows * alto + 'px';
    previaFoto.style.backgroundPosition = -columna * ancho + 'px ' + -fila * alto + 'px';
    previaHora.textContent = reloj(segundos);

    // El centro de la miniatura sigue a la marca, sin salirse de los márgenes
    // del panel: pegada al borde se veía cortada.
    const anchoUtil = 1920 - MARGEN_OSD * 2;
    const centro = MARGEN_OSD + (porcentaje / 100) * anchoUtil;
    const media = (t.tileWidth * ESCALA_PREVIA) / 2;
    previa.style.left = Math.round(Math.max(MARGEN_OSD, Math.min(1920 - MARGEN_OSD - media * 2, centro - media))) + 'px';
    previa.style.display = 'block';
  };

  const esconderPrevia = () => {
    previa.style.display = 'none';
  };

  /* ------------------------------------------------------------- el flujo */

  /*
   * El vídeo copiado solo se puede cortar en un fotograma clave. Pidiendo otro segundo llegaban hasta 10 s de imagen de más y
   * el audio no, y la tele tardaba en juntarlos (con AV1, directamente se cuelga). Por eso se pregunta antes dónde cortar y se
   * abre desde ahí, con el reloj puesto en ese segundo (22/12/2026; en AV1, desde el 14/12). No hace falta desde el principio
   * ni cuando el vídeo se recodifica. `pedidoClave` descarta respuestas viejas si se pulsa otra vez mientras tanto.
   */
  let pedidoClave = 0;
  let abiertoA = 0;
  let enMarchaDesde = 0;
  const abrirFlujo = (desdeSegundos: number, modo: 'reanudar' | 'salto' | 'exacto' = 'reanudar') => {
    const mio = ++pedidoClave;
    const esAv1 = Boolean(infoServidor && infoServidor.video && infoServidor.video.codec === 'av1');
    const seRecodifica = esAv1 && !teleLeeAv1();
    if (saltaReabriendo() && !seRecodifica && desdeSegundos > 1) {
      cargando.style.display = 'block';
      const iba = reproductor.reproduciendo() ? reproductor.tiempo() : undefined;
      void corteLimpio(fileId, desdeSegundos, modo, modo === 'salto' ? iba : undefined).then((corte) => {
        if (mio === pedidoClave && !cerrado) abrirFlujoEn(corte.t, corte.t, corte.colchon);
      });
      return;
    }
    abrirFlujoEn(desdeSegundos, saltaReabriendo() && desdeSegundos > 1 ? Math.floor(desdeSegundos) : 0);
  };

  const abrirFlujoEn = (desdeSegundos: number, desfase: number, colchon = 0) => {
    // El servidor recorta con `-ss` y copia las pistas: el flujo empieza en ese
    // segundo y su reloj interno vuelve a cero, de ahí el desfase.
    apuntar('abre fichero ' + fileId + ' desde ' + Math.round(desdeSegundos) + ' s' + (convertir ? ' convertido' : porTuberia() ? ' por tuberia' : ' directo') + (audioOrdinal ? ' audio ' + audioOrdinal : '') + (modoAudio !== 'normal' ? ' ' + modoAudio : '') + ' · tecla hace ' + Math.round((Date.now() - ultimaTecla) / 1000) + ' s · iba por ' + Math.round(reproductor.tiempo()) + ' s ' + reproductor.estado());
    abiertoA = Date.now();
    reproductor.cerrar();
    lienzo.innerHTML = '';
    cargando.style.display = 'block';
    capaSubs.innerHTML = '';
    const v = infoServidor ? infoServidor.video : null;
    const rect = v
      ? calcularRectDisplay(v.width, v.height, v.dar, v.sar)
      : (fichero && fichero.width && fichero.height ? calcularRectDisplay(fichero.width, fichero.height) : undefined);
    reproductor.abrir(
      urlReproduccion(fileId, porTuberia() ? audioId : undefined, desfase, modoAudio, convertir, colchon > 0),
      lienzo,
      desdeSegundos,
      duracionFichero,
      {
        audio: porTuberia() ? 0 : audioOrdinal,
        subtitulo: subNativo(),
      },
      desfase - colchon,
      rect,
    );
    window.setTimeout(() => {
      refrescarPlay();
      desfasarIncrustada();
    }, 1500);
  };

  /* ---------------------------------------------------- cabecera y créditos */

  /**
   * Botón de saltar cabecera o créditos.
   *
   * Aparece solo dentro del tramo detectado, se lleva el foco —como en Netflix,
   * que es donde la gente ha aprendido el gesto— y se quita en cuanto se pulsa
   * cualquier flecha, para no estorbar a quien no quiere saltar.
   */
  const tarjetaWatchNext = marco.querySelector<HTMLElement>('[data-watch-next]')!;
  let cuentaAtrasWatchNext = 0;
  let temporizadorWatchNext = 0;
  let watchNextCancelado = false;
  let watchNextFocoPrimario = true;
  let creditosDeRespaldo: RangoSalto | null = null;

  const cerrarWatchNext = () => {
    window.clearInterval(temporizadorWatchNext);
    temporizadorWatchNext = 0;
    tarjetaWatchNext.classList.remove('visible');
    tarjetaWatchNext.innerHTML = '';
  };

  const pintarFocoWatchNext = () => {
    const bVer = tarjetaWatchNext.querySelector<HTMLElement>('[data-wn-ver]');
    const bCred = tarjetaWatchNext.querySelector<HTMLElement>('[data-wn-cred]');
    if (bVer && bCred) {
      bVer.className = 'boton-watch-next primario' + (watchNextFocoPrimario ? ' enfocado' : '');
      bCred.className = 'boton-watch-next secundario' + (!watchNextFocoPrimario ? ' enfocado' : '');
    }
  };

  const mostrarWatchNext = (sig: NonNullable<Ficha['episodes']>[number]) => {
    if (watchNextCancelado || temporizadorWatchNext) return;
    cuentaAtrasWatchNext = 12;
    watchNextFocoPrimario = true;
    tarjetaWatchNext.classList.add('visible');
    const tieneFoto = Boolean(sig.has_thumb);
    const urlFoto = tieneFoto ? imagen.episodio(sig.id, 480) : '';

    tarjetaWatchNext.innerHTML =
      '<div class="watch-next-cuerpo">' +
      (tieneFoto
        ? '<div class="watch-next-miniatura-wrap">' +
          '<img class="watch-next-miniatura" src="' + esc(urlFoto) + '" alt="" />' +
          '<div class="watch-next-play-badge"><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg></div>' +
          '</div>'
        : '') +
      '<div class="watch-next-info">' +
      '<div class="watch-next-etiqueta"><span class="watch-next-pulso"></span>SIGUIENTE EPISODIO</div>' +
      '<div class="watch-next-titulo">' + esc(sig.title || 'Episodio ' + sig.episode) + '</div>' +
      '<div class="watch-next-sub">Temporada ' + sig.season + ' · Episodio ' + sig.episode + '</div>' +
      (sig.plot ? '<div class="watch-next-sinopsis">' + esc(sig.plot) + '</div>' : '') +
      '</div>' +
      '</div>' +
      '<div class="watch-next-barra-progreso"><div class="watch-next-progreso-fill"></div></div>' +
      '<div class="watch-next-botones">' +
      '<button class="boton-watch-next primario enfocado" data-wn-ver>Reproducir ahora (<span data-wn-cuenta>' + cuentaAtrasWatchNext + '</span>s)</button>' +
      '<button class="boton-watch-next secundario" data-wn-cred>Ver créditos</button>' +
      '</div>';

    const bVer = tarjetaWatchNext.querySelector<HTMLElement>('[data-wn-ver]');
    const bCred = tarjetaWatchNext.querySelector<HTMLElement>('[data-wn-cred]');
    const elCuenta = tarjetaWatchNext.querySelector<HTMLElement>('[data-wn-cuenta]');

    if (bVer) {
      bVer.addEventListener('click', () => {
        cerrarWatchNext();
        saltarTramo();
      });
    }
    if (bCred) {
      bCred.addEventListener('click', () => {
        watchNextCancelado = true;
        cerrarWatchNext();
      });
    }

    temporizadorWatchNext = window.setInterval(() => {
      cuentaAtrasWatchNext--;
      if (elCuenta) elCuenta.textContent = String(cuentaAtrasWatchNext);
      if (cuentaAtrasWatchNext <= 0) {
        cerrarWatchNext();
        saltarTramo();
      }
    }, 1000);
  };

  const revisarTramo = (segundos: number) => {
    if (!infoServidor) return;
    const haySiguiente = !!siguienteEpisodio();
    let rangos: RangoSalto[] = infoServidor.skip || [];
    if (haySiguiente && total() > 300 && !rangos.some((r) => r.kind === 'credits')) {
      if (!creditosDeRespaldo) creditosDeRespaldo = { kind: 'credits', start_s: total() - 40, end_s: total(), confidence: 0 };
      rangos = rangos.concat([creditosDeRespaldo]);
    }
    if (!rangos.length) return;
    let dentro: RangoSalto | null = null;
    for (const r of rangos) {
      // «Siguiente episodio» no depende del ajuste de saltar cabecera: se ofrece siempre.
      const maraton = encadenado && aj.modoMaraton && (r.kind === 'intro' || r.kind === 'recap');
      const ofrecer = aj.saltarCabecera || maraton || (r.kind === 'credits' && (haySiguiente || !!saga));
      if (ofrecer && segundos >= r.start_s && segundos < r.end_s - 1 && !tramosSaltados[r.kind + r.start_s]) dentro = r;
    }
    if (dentro === tramoActivo) return;
    tramoActivo = dentro;
    if (!dentro) {
      botonTramo.classList.remove('visible', 'enfocado');
      enTramo = false;
      cerrarWatchNext();
      return;
    }

    // Modo maratón: solo en un episodio encadenado, ni al abrirlo a mano ni al reanudar (ver ajustes.ts).
    if (encadenado && aj.modoMaraton && (dentro.kind === 'intro' || dentro.kind === 'recap')) {
      saltarTramo();
      return;
    }

    const sig = siguienteEpisodio();
    if (dentro.kind === 'credits' && sig && !watchNextCancelado) {
      mostrarWatchNext(sig);
      enTramo = true;
      return;
    }

    botonTramo.textContent = hayEscenaFinal(dentro)
      ? 'Ver escena final'
      : dentro.kind === 'credits' && haySiguiente ? 'Siguiente episodio'
      : dentro.kind === 'credits' && saga ? 'Siguiente de la saga: ' + saga.ficha.title : NOMBRE_TRAMO[dentro.kind] || 'Saltar';
    botonTramo.classList.add('visible', 'enfocado');
    enTramo = true;
  };

  /** ¿Queda película después de este tramo? Solo tiene sentido en los créditos. */
  const hayEscenaFinal = (tramo: RangoSalto) =>
    tramo.kind === 'credits' && !siguienteEpisodio() && total() > 0 && total() - tramo.end_s > MINIMO_POSTCREDITOS;

  const saltarTramo = () => {
    if (!tramoActivo) return;
    const tramo = tramoActivo;
    tramosSaltados[tramo.kind + tramo.start_s] = true;
    tramoActivo = null;
    enTramo = false;
    botonTramo.classList.remove('visible', 'enfocado');

    // Créditos sin nada detrás: saltarlos es terminar, no ir a los últimos
    // segundos de rótulos para que el vídeo acabe solo dos segundos después.
    if (tramo.kind === 'credits' && !hayEscenaFinal(tramo)) {
      // Con episodio siguiente, el botón dice «Siguiente episodio»: va directo, sin la cuenta atrás de cuando acaba solo.
      alTerminar(true);
      return;
    }
    llevarA(tramo.end_s);
  };

  function tratarError(mensaje: string) {
    cargando.style.display = 'none';
    quitarPortadaArranque(false);
    if (cerrado) return;
    reproductor.cerrar();
    const donde = posicionDeReintento(destinoSalto, reproductor.tiempo(), ultimaPosBuena);

    const quitarCapaError = () => {
      window.clearTimeout(temporizadorReintento);
      if (capaError && capaError.parentElement) {
        capaError.parentElement.removeChild(capaError);
        capaError = null;
      }
      alPulsar(manejarTeclas);
    };

    const reintentarYa = (convertirAhora = true) => {
      quitarCapaError();
      cargando.style.display = 'block';
      cargando.textContent = 'Cargando…';
      // Si falló en crudo, reintentar por tubería (ffmpeg convierte el audio):
      // AVPlay puede rechazar ficheros con cabeceras AAC no estándar (44.1 kHz,
      // codec_private inflado) que ffmpeg lee sin problema.
      if (!convertir && convertirAhora) {
        convertir = true;
        seleccion.convertir = true;
      }
      abrirFlujo(donde);
    };

    const mostrarPanelError = (motivoError: string, intento: number, maxIntentos: number, sEspera: number, aConvertir = true) => {
      if (!capaError) {
        capaError = document.createElement('div');
        capaError.className = 'capa';
        capaError.innerHTML =
          '<div class="panel"><h3>Error de reproducción</h3>' +
          '<p class="dato" style="color:#f87171;font-size:18px;margin-bottom:14px" data-motivo></p>' +
          '<p class="dato" data-estado></p>' +
          '<button class="linea enfocado" data-reintentar>Reintentar (modo compatibilidad)</button>' +
          '<button class="linea" data-salir>Volver a la ficha</button></div>';
        marco.appendChild(capaError);

        const txtMotivo = capaError.querySelector<HTMLElement>('[data-motivo]');
        if (txtMotivo) txtMotivo.textContent = motivoError;
        const btnReintentar = capaError.querySelector<HTMLElement>('[data-reintentar]');
        if (btnReintentar) btnReintentar.addEventListener('click', () => reintentarYa());
        const btnSalir = capaError.querySelector<HTMLElement>('[data-salir]');
        if (btnSalir) btnSalir.addEventListener('click', () => { quitarCapaError(); salir(); });

        let i = 0;
        const lineas = [btnReintentar, btnSalir].filter((b): b is HTMLElement => b !== null);
        const pintarFoco = () => lineas.forEach((el, n) => (n === i ? el.classList.add('enfocado') : el.classList.remove('enfocado')));

        alPulsar((tecla) => {
          if (tecla === TECLA.ABAJO || tecla === TECLA.ARRIBA) {
            i = tecla === TECLA.ABAJO ? Math.min(lineas.length - 1, i + 1) : Math.max(0, i - 1);
            pintarFoco();
            return true;
          }
          if (tecla === TECLA.ENTRAR) {
            if (i === 0) reintentarYa();
            else { quitarCapaError(); salir(); }
            return true;
          }
          if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.PARAR) {
            quitarCapaError();
            salir();
            return true;
          }
          return true;
        });
      }
      const txt = capaError.querySelector<HTMLElement>('[data-estado]');
      if (intento <= maxIntentos) {
        if (txt) txt.textContent = `Reintentando${aConvertir ? ' en modo compatibilidad' : ''} (${intento}/${maxIntentos}) en ${sEspera} s…`;
      } else {
        if (txt) txt.textContent = 'No se pudo reproducir tras 4 intentos. Elige una opción:';
      }
    };

    if (reintentos < 4) {
      reintentos++;
      ultimoReintento = Date.now();
      const pausas = [3000, 8000, 15000, 22000];
      const espera = pausas[reintentos - 1] || 10000;
      // Un corte de red se reintenta en el mismo modo; solo un fallo del fichero (o la red que no vuelve) pasa a convertido.
      const aConvertir = pasarAConvertir(mensaje, reintentos);
      apuntar('reintento ' + reintentos + (aConvertir ? ' en modo compatibilidad' : ' en el mismo modo') + ': ' + mensaje);
      mostrarPanelError(mensaje, reintentos, 4, Math.round(espera / 1000), aConvertir);
      window.clearTimeout(temporizadorReintento);
      temporizadorReintento = window.setTimeout(() => reintentarYa(aConvertir), espera);
      return;
    }
    mostrarPanelError(mensaje, 5, 4, 0);
  }
  /** Pinta la frase de un subtítulo de texto que dibuja la app (externo) para ese segundo de la película. */
  const pintarSubExt = (segundos: number) => {
    if (cuesExternos.length === 0) return;
    const txt = fraseEn(cuesExternos, segundos, retardoSubs);
    if (txt !== textoSubExtActual) {
      textoSubExtActual = txt;
      capaSubs.innerHTML = txt
        ? txt.split('\n').map((l) => '<span>' + esc(l) + '</span>').join('')
        : '';
    }
  };
  const reproductor = new Reproductor({
    onTiempo: (segundos, duracion) => {
      if (segundos > 0) ultimaPosBuena = segundos;
      if (portadaArranque && reproductor.tiempo() > reproductor.inicioDelFlujo + 0.3) quitarPortadaArranque(true);
      if (abiertoA && reproductor.tiempo() > reproductor.inicioDelFlujo + 0.3) {
        apuntar('en marcha a los ' + (Date.now() - abiertoA) + ' ms, en ' + segundos.toFixed(1) + ' s');
        abiertoA = 0;
        enMarchaDesde = Date.now();
      }
      // Con el vídeo ya asentado, para no quitarle disco al arrancar.
      if (enMarchaDesde && Date.now() - enMarchaDesde > 20000) adelantarCapitulos(segundos);
      // Una muestra por minuto: si la película vuelve al principio sola, se ve en qué segundo iba justo antes.
      if (Date.now() - ultimaMuestraPos > 60000) {
        ultimaMuestraPos = Date.now();
        apuntar('posicion ' + Math.round(segundos) + ' s fichero ' + fileId);
      }
      if (capaError && capaError.parentElement) {
        window.clearTimeout(temporizadorReintento);
        capaError.parentElement.removeChild(capaError);
        capaError = null;
        alPulsar(manejarTeclas);
      }
      if (destinoSalto === null) pintarTiempos(segundos);
      if (!avisoEdadMostrado && segundos >= 0) {
        avisoEdadMostrado = true;
        mostrarAvisoEdad(ficha, marco.querySelector<HTMLElement>('.reproductor') || marco);
      }
      pintarSubExt(segundos);
      const t = duracion || duracionFichero;
      revisarTramo(segundos);

      // Si lleva un minuto largo yendo bien, los cortes de antes ya no cuentan.
      if (reintentos && Date.now() - ultimoReintento > 60000) reintentos = 0;

      if (Date.now() - ultimoGuardado > 15000 && segundos > 5) {
        ultimoGuardado = Date.now();
        const trSub = subOrdinal >= 0 ? infoServidor?.subtitles.filter((s) => s.source === 'embedded')[subOrdinal] : subOrdinal <= -10 ? infoServidor?.subtitles.filter((s) => s.source === 'external')[-(subOrdinal + 10)] : null;
        void guardarPunto({
          itemId: ficha.id, episodeId, position: segundos, duration: t || undefined,
          audio: audioId, subtitle: subOrdinal === -1 ? 'off' : trSub ? trSub.id : 'off'
        }).catch(() => undefined);
      }
      // La pantalla de informacion se repinta cada dos segundos, no cada uno:
      // rehacerla obliga a preguntarle las pistas a AVPlay, y es una llamada
      // nativa que no hace falta repetir mientras solo cambia el reloj.
      if (infoVisible && Date.now() - ultimaInfo > 2000) {
        ultimaInfo = Date.now();
        pintarInfo();
      }
      if (osd.classList.contains('visible') && !enBotones && Date.now() > ocultarEn) osd.classList.remove('visible');
    },
    onBuffer: (esperando) => {
      if (esperando) apuntar('buffer en ' + Math.round(reproductor.tiempo()) + ' s');
      cargando.style.display = esperando ? 'block' : 'none';
    },
    onFin: () => {
      apuntar('fin del flujo en ' + Math.round(reproductor.tiempo()) + ' s de ' + Math.round(duracionFichero) + ' s');
      alTerminar();
    },
    onError: (mensaje) => {
      cargando.style.display = 'none';
      if (cerrado) return;
      apuntar('error de reproduccion fichero ' + fileId + ' a los ' + Math.round(reproductor.tiempo()) + ' s: ' + mensaje);
      // Un 403 (perfil sin permiso o tiempo de hoy agotado) no se arregla reintentando: se pregunta al
      // servidor por qué y, si es eso, se dice y se vuelve a la ficha.
      api.pistas(fileId).then(
        () => tratarError(mensaje),
        (e: Error & { status?: number }) => {
          if (cerrado) return;
          if (e.status === 403) { reproductor.cerrar(); avisoRapido(e.message); salir(); }
          else tratarError(mensaje);
        },
      );
    },
    onSubtitulo: (texto, milisegundos) => {
      window.clearTimeout(temporizadorSub);
      if (subOrdinal < 0) {
        capaSubs.innerHTML = '';
        return;
      }
      // AVPlay entrega el texto del MKV tal cual, con las etiquetas de estilo
      // de ASS y sus saltos de línea propios. Los subtítulos los pinta la
      // aplicación: el reproductor no dibuja ninguno, y por eso antes elegirlos
      // no se notaba.
      const limpio = texto.replace(/<[^>]*>/g, '').replace(/\{[^}]*\}/g, '').replace(/\\[Nn]/g, '\n').trim();
      if (!limpio) {
        capaSubs.innerHTML = '';
        return;
      }
      capaSubs.innerHTML = limpio
        .split('\n')
        .map((l) => '<span>' + esc(l) + '</span>')
        .join('');
      /*
       * Se quita cuando toca. AVPlay dice cuánto dura cada línea en el primer
       * argumento de `onsubtitlechange`, y aquí se estaba ignorando: el texto
       * aguantaba hasta la línea siguiente, o 12 s si no llegaba ninguna. En una
       * película con silencios largos —Backrooms— eso deja el último subtítulo
       * clavado en pantalla un buen rato.
       *
       * El tope son 10 s, que es de sobra para leer una línea, y vale también
       * de red para los ficheros que no declaran duración. El mínimo evita que
       * una duración absurdamente corta lo haga parpadear.
       */
      const dura = milisegundos > 0 ? Math.max(700, Math.min(10000, milisegundos)) : 10000;
      temporizadorSub = window.setTimeout(() => { capaSubs.innerHTML = ''; }, dura);
    },
  });
  // Para el salvapantallas: necesita saber si hay algo en pausa ahora mismo,
  // y esta es la única instancia viva mientras dura la película.
  reproductorActivo = reproductor;

  // Solo AVPlay: el <video> del navegador vuelve a pedir su trozo y sigue donde iba.
  if (reproductor.usaNativo) {
    reproductor.alReanudarTarde = (segundos) => {
      apuntar('reanuda tras pausa larga: reabre');
      abrirFlujo(segundos > 0 ? segundos : ultimaPosBuena);
    };
  }

  // AVPlay pierde el decodificador cuando la app pasa a segundo plano (cambiar
  // de app en la tele). Al volver, dispara onerror y sale "Error de reproducción".
  // Pausar al irse y reabrir al volver lo evita.
  var posAlSuspender = -1;
  var suspendido = false;
  var pausadoAlSuspender = false;
  var manejarVisibilidad = function () {
    if (cerrado) return;
    if (document.visibilityState === 'hidden') {
      var est = reproductor.estado();
      if (est === 'PLAYING' || est === 'PAUSED') {
        pausadoAlSuspender = est === 'PAUSED';
        posAlSuspender = reproductor.tiempo();
        // Cerrar, no pausar: en pausa AVPlay mantenía abierta la conexión con el servidor y el decodificador
        // durante todo el reposo de la tele, y al encender costaba arrancar. Al volver se reabre en la misma posición.
        try { reproductor.cerrar(); } catch (e) { /* ya parado */ }
        suspendido = true;
      }
    } else if (suspendido) {
      suspendido = false;
      var pos = posAlSuspender > 0 ? posAlSuspender : desde;
      window.setTimeout(function () {
        if (cerrado) return;
        // Se dejó en pausa: vuelve en pausa (antes arrancaba sola al regresar de YouTube).
        reproductor.pausarAlEmpezar = pausadoAlSuspender;
        abrirFlujo(pos);
      }, 300);
    }
  };
  document.addEventListener('visibilitychange', manejarVisibilidad);

  /* --------------------------------------------------------------- saltos */

  const aplicarSalto = () => {
    if (destinoSalto === null) return;
    const objetivo = destinoSalto;
    destinoSalto = null;
    marca.style.display = 'none';
    tSalto.textContent = '';
    esconderPrevia();
    llevarA(objetivo, 'salto');
    if (!enBotones && tramoActivo && objetivo >= tramoActivo.start_s && objetivo < tramoActivo.end_s - 1) {
      enTramo = true;
      botonTramo.classList.add('visible', 'enfocado');
    }
  };

  /**
   * Los saltos se acumulan y se aplican de una vez.
   *
   * Cada búsqueda real obliga a AVPlay a rellenar el búfer otra vez —un par de
   * segundos por pulsación—, así que pulsar cinco veces seguidas significaba
   * cinco parones. Ahora se va moviendo la marca por la barra y, cuando se deja
   * de pulsar, se salta una sola vez. Es lo que hacen Plex y Netflix.
   */
  const saltar = (delta: number) => {
    const t = total();
    const base = destinoSalto === null ? reproductor.tiempo() : destinoSalto;
    // Si el salto se hace reabriendo, se puede ir a cualquier punto del fichero.
    // Solo cuando se busca DENTRO del flujo hay suelo: el trozo que se está
    // recibiendo empieza donde empieza. Con el suelo puesto siempre, rebobinar
    // después de un salto no pasaba del punto de corte: de 2:43 se iba a 2:36
    // en vez de a 2:13.
    const suelo = saltaReabriendo() ? 0 : reproductor.inicioDelFlujo;
    destinoSalto = Math.max(suelo, Math.min(t > 3 ? t - 3 : t, base + delta));

    const diferencia = destinoSalto - reproductor.tiempo();
    tSalto.textContent = (diferencia >= 0 ? '+' : '−') + reloj(Math.abs(diferencia));
    tActual.textContent = reloj(destinoSalto);
    // La hora de fin también, mientras se elige el salto: saltar diez minutos
    // adelante y ver que se termina diez minutos antes es media gracia de esto.
    if (t && ajustes().horaDeFin) tFin.textContent = 'Termina a las ' + horaDeFin(Math.max(0, t - destinoSalto));
    if (t) {
      marca.style.left = Math.min(100, (destinoSalto / t) * 100) + '%';
      marca.style.display = 'block';
    }
    if (t) mostrarPrevia(destinoSalto, (destinoSalto / t) * 100);
    mostrar();
    window.clearTimeout(temporizadorSalto);
    temporizadorSalto = window.setTimeout(aplicarSalto, 600);
  };

  /* ------------------------------------------------------------- pantalla */

  // «Para» del administrador o del límite diario: lo recoge el sondeo general (escucharAlMovil) y llama aquí.
  alPararDesdeAviso = (motivo) => {
    aviso(motivo || 'El administrador ha parado la reproducción');
    salir();
  };

  /*
   * AVPlay solo avisa del tiempo cada ~0,5 s (medido en la QN93A: saltos de 0,503 s), así que los subtítulos que pinta
   * la app entraban y salían hasta medio segundo tarde. Se pregunta la hora cada 100 ms mientras haya frases cargadas.
   * Se apaga solo al cerrar el reproductor, salga por donde salga.
   */
  const relojSubs = window.setInterval(() => {
    if (cerrado) { window.clearInterval(relojSubs); quitarPgs(); return; }
    if (cuesExternos.length > 0 && reproductor.reproduciendo()) pintarSubExt(reproductor.tiempo());
  }, 100);

  const salir = () => {
    if (cerrado) return;
    cerrado = true;
    alPararDesdeAviso = null;
    // La cuenta atrás de «Siguiente episodio» seguía tras salir por «parar», el límite diario o Stop, y al llegar a
    // cero arrancaba el episodio siguiente desde una pantalla que ya no existía.
    window.clearInterval(temporizadorWatchNext);
    temporizadorWatchNext = 0;
    document.removeEventListener('visibilitychange', manejarVisibilidad);
    reproductorActivo = null;
    portadaGuardada = null;
    window.clearTimeout(temporizadorReintento);
    if (capaError && capaError.parentElement) {
      capaError.parentElement.removeChild(capaError);
      capaError = null;
    }
    window.clearTimeout(temporizadorSalto);
    window.clearTimeout(temporizadorSub);
    const t = reproductor.tiempo();
    reproductor.cerrar();
    const navegar = () => {
      if (alVolver) alVolver();
      else void pantallaFicha(ficha.id);
    };
    if (!marcadoVisto && t > 5) {
      const trSub = subOrdinal >= 0 ? infoServidor?.subtitles.filter((s) => s.source === 'embedded')[subOrdinal] : subOrdinal <= -10 ? infoServidor?.subtitles.filter((s) => s.source === 'external')[-(subOrdinal + 10)] : null;
      let navegado = false;
      const irUnaVez = () => { if (!navegado) { navegado = true; navegar(); } };
      window.setTimeout(irUnaVez, 3000);
      guardarPunto({
        itemId: ficha.id, episodeId, position: t, duration: total() || undefined,
        audio: audioId, subtitle: subOrdinal === -1 ? 'off' : trSub ? trSub.id : 'off'
      }).then(irUnaVez, irUnaVez);
    } else {
      navegar();
    }
  };

  /** El siguiente episodio con fichero, en orden de temporada y número. */
  const siguienteEpisodio = () => {
    if (!ep || !ficha.episodes) return undefined;
    const conFichero = ficha.episodes.filter((e) => e.file_id);
    conFichero.sort((a, b) => (a.season - b.season) || (a.episode - b.episode));
    for (let n = 0; n < conFichero.length - 1; n++) if (conFichero[n].id === ep.id) return conFichero[n + 1];
    return undefined;
  };

  /**
   * Al acabar un episodio, el siguiente solo. Es la petición que más se repite
   * en los foros de Plex y Jellyfin, y con cuenta atrás para poder pararla.
   */
  const alTerminar = (directo = false) => {
    if (cerrado) return;
    cerrado = true;
    window.clearInterval(temporizadorWatchNext);
    temporizadorWatchNext = 0;
    document.removeEventListener('visibilitychange', manejarVisibilidad);
    reproductorActivo = null;
    marcadoVisto = true;
    portadaGuardada = null;
    const durTerminar = total() || duracionFichero;
    if (extra) {
      void guardarPunto({ itemId: ficha.id, position: durTerminar, duration: durTerminar, watched: true }).catch(() => undefined);
    } else if (episodeId !== null) {
      const p = ficha.progress.filter((x) => x.episode_id === episodeId)[0];
      if (p) { p.watched = 1; p.position = durTerminar; }
      else ficha.progress.push({ episode_id: episodeId, position: durTerminar, duration: durTerminar, watched: 1 });
      void api
        .progreso({ itemId: ficha.id, episodeId, position: durTerminar, duration: durTerminar, watched: true })
        .catch(() => undefined);
    } else {
      const p = ficha.progress.filter((x) => !x.episode_id)[0];
      if (p) { p.watched = 1; p.position = durTerminar; }
      else ficha.progress.push({ episode_id: null, position: durTerminar, duration: durTerminar, watched: 1 });
      void api
        .progreso({ itemId: ficha.id, position: durTerminar, duration: durTerminar, watched: true })
        .catch(() => undefined);
    }
    const sig = siguienteEpisodio();
    if (directo && sig && sig.file_id) {
      reproductor.cerrar();
      pantallaReproductor(ficha, sig.file_id, sig.id, 0, alVolver, true);
      return;
    }
    const otra = sig ? null : saga;
    const verOtra = () => pantallaReproductor((otra as { ficha: Ficha }).ficha, otra!.fileId, null, otra!.desde, null);
    if (directo && otra) {
      reproductor.cerrar();
      verOtra();
      return;
    }
    if ((!sig || !sig.file_id) && !otra) {
      reproductor.cerrar();
      if (alVolver) alVolver();
      else void pantallaFicha(ficha.id);
      return;
    }
    reproductor.cerrar();
    lienzo.innerHTML = '';
    osd.classList.remove('visible');

    let quedan = 10;
    const capa = document.createElement('div');
    capa.className = 'capa';
    capa.innerHTML =
      '<div class="panel"><h3>' + (otra ? 'Siguiente de la saga' : 'Siguiente episodio') + '</h3>' +
      '<p class="dato">' + (otra
        ? esc(otra.ficha.title) + (otra.ficha.year ? ' (' + otra.ficha.year + ')' : '')
        : 'T' + sig!.season + 'E' + sig!.episode + (sig!.title ? ' · ' + esc(sig!.title) : '')) + '</p>' +
      '<button class="linea enfocado" data-ver>Ver ahora <span class="nota-linea" data-cuenta>' + (otra ? '' : 'empieza en ' + quedan + ' s') + '</span></button>' +
      '<button class="linea" data-no>Volver a la ficha</button></div>';
    marco.appendChild(capa);

    let i = 0;
    const lineas: HTMLElement[] = [];
    capa.querySelectorAll<HTMLElement>('.linea').forEach((el) => lineas.push(el));
    const pintarFoco = () => lineas.forEach((el, n) => (n === i ? el.classList.add('enfocado') : el.classList.remove('enfocado')));
    const cuenta = capa.querySelector<HTMLElement>('[data-cuenta]')!;

    const parar = () => {
      window.clearInterval(reloj10);
      if (capa.parentElement) capa.parentElement.removeChild(capa);
    };
    const ver = () => {
      parar();
      if (otra) verOtra();
      else pantallaReproductor(ficha, sig!.file_id as number, sig!.id, 0, alVolver, true);
    };
    const reloj10 = otra ? 0 : window.setInterval(() => {
      quedan--;
      cuenta.textContent = 'empieza en ' + quedan + ' s';
      if (quedan <= 0) ver();
    }, 1000);

    alPulsar((tecla) => {
      if (tecla === TECLA.ABAJO || tecla === TECLA.ARRIBA) {
        window.clearInterval(reloj10);
        cuenta.textContent = '';
        i = tecla === TECLA.ABAJO ? Math.min(1, i + 1) : Math.max(0, i - 1);
        pintarFoco();
        return true;
      }
      if (tecla === TECLA.ENTRAR) {
        if (i === 0) ver();
        else { parar(); if (alVolver) alVolver(); else void pantallaFicha(ficha.id); }
        return true;
      }
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.PARAR) {
        parar();
        if (alVolver) alVolver();
        else void pantallaFicha(ficha.id);
        return true;
      }
      return true;
    });
  };

  /* ---------------------------------------------------------- información */

  const filaInfo = (etiqueta: string, valor: string) =>
    '<div class="fila-info"><span>' + esc(etiqueta) + '</span><b>' + esc(valor) + '</b></div>';

  const NOMBRE_MODO: Record<string, string> = {
    normal: 'Normal (la pista original, intacta)',
    night: 'Nocturno: menos golpes, voces al mismo nivel',
    dialogue: 'Voces claras: mezcla a estéreo subiendo el centro',
  };

  function pintarInfo() {
    const inf = infoServidor;
    const v = inf && inf.video ? inf.video : null;
    const pistaAudio = inf && inf.audio[audioOrdinal] ? inf.audio[audioOrdinal] : undefined;
    const subs = reproductor.pistasNativas('TEXT');

    panelInfo.innerHTML =
      '<h3>Reproducción</h3>' +
      filaInfo(
        'Modo',
        modoAudio !== 'normal'
          ? 'Audio reprocesado a DD+ · vídeo sin tocar'
          : convertir
            ? 'Audio convertido a DD+ 5.1 · vídeo sin tocar'
            : 'Directo: el fichero original, sin transcodificar',
      ) +
      filaInfo(
        'Fichero',
        (inf ? nombreContenedor(inf.container) : '') +
          (inf && inf.size ? ' · ' + peso(inf.size) : '') +
          (inf && inf.bitrate ? ' · ' + Math.round(inf.bitrate / 1000000) + ' Mb/s' : ''),
      ) +
      filaInfo(
        'Vídeo',
        v
          ? (v.codec || '').toUpperCase() + ' · ' + v.width + '×' + v.height +
            ' · ' + (Math.round(v.fps * 1000) / 1000) + ' fps' + (v.hdr ? ' · ' + v.hdr : '')
          : '—',
      ) +
      filaInfo(
        'Audio',
        pistaAudio
          ? nombreAudio(pistaAudio) + (porTuberia() ? ' → reprocesado' : ' → tal cual a la barra')
          : '—',
      ) +
      filaInfo('Escucha', NOMBRE_MODO[modoAudio]) +
      filaInfo(
        'Subtítulos',
        subOrdinal < 0
          ? 'Apagados'
          : (subs[subOrdinal] && subs[subOrdinal].idioma ? idioma(subs[subOrdinal].idioma) : 'Pista ' + (subOrdinal + 1)) +
            ' · del propio fichero, sin quemar' +
            (retardoSubs ? ' · desfase ' + (retardoSubs / 1000).toFixed(1) + ' s' : ''),
      ) +
      (inf && inf.chapters && inf.chapters.length > 1 ? filaInfo('Capítulos', String(inf.chapters.length)) : '') +
      filaInfo('Estado', reproductor.estado() + ' · ' + reloj(reproductor.tiempo()) + ' de ' + reloj(total())) +
      filaInfo('Servidor', servidor().replace(/^https?:\/\//, '')) +
      (reproductor.fallo ? filaInfo('Último aviso', reproductor.fallo) : '');
  }

  const alternarInfo = () => {
    infoVisible = !infoVisible;
    panelInfo.style.display = infoVisible ? 'block' : 'none';
    if (infoVisible) pintarInfo();
  };

  /* ------------------------------------------------------------ las pistas */

  /** Dónde abrir el menú pequeño: sobre el botón del OSD que tiene el foco. */
  const anclaMenu = (): number => {
    // offsetLeft y no getBoundingClientRect: este da píxeles de pantalla, que con escala no son los del diseño (1920).
    let x = 0;
    for (let e = enBotones ? botones[iBoton] as HTMLElement | null : null; e; e = e.offsetParent as HTMLElement | null) x += e.offsetLeft;
    return x || 110;
  };

  // Antes, este botón pasaba al modo siguiente a ciegas; ahora se elige en un menú (los mismos tres del de audio).
  const menuEscucha = () => {
    const opciones: OpcionLista[] = [
      { valor: -10, texto: 'Normal', nota: 'la pista llega intacta; el Atmos sigue siendo Atmos' },
      { valor: -11, texto: 'Volumen nocturno', nota: 'comprime los golpes; recodifica a DD+ y se pierde el Atmos' },
      { valor: -12, texto: 'Voces claras', nota: 'estéreo con el canal central subido; se pierde el multicanal' },
    ];
    const actualModo = modoAudio === 'night' ? -11 : modoAudio === 'dialogue' ? -12 : -10;
    menuLista('Escucha', opciones, actualModo, (v) => { cambiarAudio(v); construirBotones(); }, () => alPulsar(manejarTeclas), anclaMenu());
  };

  const menuAudio = () => {
    if (!infoServidor || !infoServidor.audio.length) {
      aviso('Todavía no se han leído las pistas');
      return;
    }
    const opciones: OpcionLista[] = infoServidor.audio.map((a, n) => ({
      valor: n,
      texto: nombreAudio(a),
      nota: a.compatible === false ? 'la tele no la lee: el servidor la convierte a DD+ 5.1' : undefined,
    }));
    // Los modos de escucha tienen su propio botón y menú (menuEscucha) desde el 03/12/2026: aquí solo las pistas.

    menuLista('Pista de audio', opciones, audioOrdinal, cambiarAudio, () => alPulsar(manejarTeclas), anclaMenu());
  };

  function cambiarAudio(n: number) {
    const inf = infoServidor;
    if (!inf) return;

    if (n <= -10) {
      const nuevo = n === -11 ? 'night' : n === -12 ? 'dialogue' : 'normal';
      if (nuevo === modoAudio) return;
      modoAudio = nuevo as 'normal' | 'night' | 'dialogue';
      guardarAjustes({ modoAudio: modoAudio });
      abrirFlujo(reproductor.tiempo());
      avisoRapido(modoAudio === 'normal' ? 'Audio original' : modoAudio === 'night' ? 'Volumen nocturno' : 'Voces claras');
      return;
    }

    const pista = inf.audio[n];
    const necesitaConvertir = !!pista && pista.compatible === false;
    const antes = porTuberia();
    audioOrdinal = n;
    audioId = pista ? pista.id : undefined;
    convertir = necesitaConvertir;
    seleccion.fileId = fileId;
    seleccion.audio = n;
    seleccion.audioId = audioId;
    seleccion.convertir = necesitaConvertir;
    if (ficha.kind === 'show' && !extra) recordarSerie(ficha.id, 'audio', inf, n);

    // Volver a la primera pista es el fichero en crudo; cualquier otra, o una
    // que hay que convertir, es otro flujo del servidor (ver `porTuberia`).
    if (porTuberia() || antes) {
      abrirFlujo(reproductor.tiempo());
      aviso(necesitaConvertir ? 'Convirtiendo el audio a DD+ 5.1…' : 'Cambiando de pista…');
      return;
    }
    if (reproductor.elegirAudio(n)) avisoRapido('Audio: ' + nombreAudio(pista));
    else abrirFlujo(reproductor.tiempo());
  }

  const menuSubtitulos = () => {
    const nativas = reproductor.pistasNativas('TEXT');
    const delServidor = infoServidor ? infoServidor.subtitles.filter((x) => x.source === 'embedded') : [];
    const externos = infoServidor ? infoServidor.subtitles.filter((x) => x.source === 'external') : [];

    const opciones: OpcionLista[] = [{ valor: -1, texto: 'Desactivados' }];
    delServidor.forEach((info, idx) => {
      const lang = info.language || (nativas[idx] && nativas[idx].idioma) || '';
      const pgsTag = info.codec === 'hdmv_pgs_subtitle' ? ' [PGS]' : '';
      opciones.push({
        valor: idx,
        texto: info.title
          ? 'Incrustado: ' + info.title + (lang ? ' (' + idioma(lang) + ')' : '') + pgsTag
          : (idioma(lang) ? 'Incrustado: ' + idioma(lang) + (info.forced ? ' (forzados)' : '') : 'Incrustado ' + (idx + 1)) + pgsTag,
      });
    });
    externos.forEach((ext, idx) => {
      opciones.push({
        valor: -(10 + idx),
        texto: 'Externo (SRT): ' + (ext.title ? ext.title : idioma(ext.language) + (ext.forced ? ' (forzados)' : '')),
      });
    });
    if (soyAdmin && !extra) {
      opciones.push({
        valor: -5,
        texto: '🔍 Buscar subtítulos en internet…',
        nota: 'SubSource / OpenSubtitles',
      });
    }
    opciones.push({
      valor: -3,
      texto: 'Ajustar el desfase…',
      nota: retardoSubs ? 'ahora: ' + (retardoSubs / 1000).toFixed(1) + ' s' : 'ahora: sincronizados',
    });
    menuLista('Subtítulos', opciones, subOrdinal, cambiarSubtitulo, () => alPulsar(manejarTeclas), anclaMenu());
  };

  const buscarSubtitulosInternet = async () => {
    aviso('Buscando subtítulos (ES e EN)…');
    try {
      const res = await api.buscarCandidatosSubtitulos(fileId, 'es,en');
      if (!res.ok || !res.candidates || res.candidates.length === 0) {
        aviso('No se encontraron subtítulos en internet');
        return;
      }
      mostrarSelectorCandidatos(res.candidates);
    } catch (e) {
      aviso('Error buscando subtítulos: ' + (e as Error).message);
    }
  };

  const mostrarSelectorCandidatos = (candidatos: CandidatoSubtitulo[]) => {
    const opciones: OpcionLista[] = candidatos.map((c, i) => {
      const flag = c.language === 'es' ? '🇪🇸' : '🇬🇧';
      const forz = c.forced ? ' (forzados)' : '';
      const sdh = c.hearingImpaired ? ' [SDH]' : '';
      const notaPartes: string[] = [`[${c.provider}]`];
      if (c.rating > 0) notaPartes.push(`⭐ ${c.rating}`);
      if (c.downloads > 0) notaPartes.push(`${c.downloads} descargas`);
      if (c.comment) notaPartes.push(c.comment);

      return {
        valor: i,
        texto: `${flag} ${c.language.toUpperCase()}${forz}${sdh}: ${c.release}`,
        nota: notaPartes.join(' · '),
      };
    });

    menuLista('Elegir subtítulo para descargar', opciones, 0, async (idx) => {
      const elegido = candidatos[idx];
      if (!elegido) return;
      aviso('Descargando subtítulo…');
      try {
        const dlRes = await api.descargarCandidatoSubtitulo(fileId, elegido);
        if (dlRes.ok) {
          aviso('¡Subtítulo descargado!');
          infoServidor = await api.pistas(fileId);
          const extTracks = infoServidor.subtitles.filter((s) => s.source === 'external');
          const extIdx = extTracks.findIndex((s) => dlRes.trackId ? s.id === dlRes.trackId : (dlRes.fileName ? s.title === dlRes.fileName : false));
          if (extIdx >= 0) {
            cambiarSubtitulo(-(10 + extIdx));
          } else if (extTracks.length > 0) {
            cambiarSubtitulo(-10);
          }
        } else {
          aviso('Fallo al descargar el subtítulo');
        }
      } catch (err) {
        aviso('Error al descargar: ' + (err as Error).message);
      }
    }, () => alPulsar(manejarTeclas));
  };

  function cambiarSubtitulo(n: number) {
    if (n === -4) return;
    if (n === -5) {
      void buscarSubtitulosInternet();
      return;
    }
    if (n === -3) {
      panelDesfase();
      return;
    }
    subOrdinal = n;
    seleccion.fileId = fileId;
    seleccion.subtitulo = n;
    if (ficha.kind === 'show' && !extra && infoServidor) recordarSerie(ficha.id, 'subs', infoServidor, n);
    capaSubs.innerHTML = '';
    if (n === -1) {
      pedidoSub++;
      quitarPgs();
      pidiendoPropia = '';
      incrustadaPropia = false;
      cuesExternos = [];
      textoSubExtActual = '';
      reproductor.elegirSubtitulo(-1);
      avisoRapido('Subtítulos apagados');
    } else if (n <= -10 && infoServidor) {
      const extTracks = infoServidor.subtitles.filter((s) => s.source === 'external');
      const tr = extTracks[-(n + 10)];
      if (tr) {
        if (tr.offsetMs !== undefined) retardoSubs = tr.offsetMs;
        reproductor.elegirSubtitulo(-1);
        cargarSubExterno(tr.id);
        avisoRapido('Subtítulo externo puesto');
      }
    } else if (infoServidor) {
      const delServidor = infoServidor.subtitles.filter((x) => x.source === 'embedded');
      const tr = delServidor[n];
      if (tr && tr.offsetMs !== undefined) retardoSubs = tr.offsetMs;
      if (tr && tr.codec === 'hdmv_pgs_subtitle') {
        reproductor.elegirSubtitulo(-1);
        cargarSubExterno(tr.id);
        avisoRapido('Subtítulo PGS puesto');
      } else {
        pedidoSub++;
        quitarPgs();
        pidiendoPropia = '';
        incrustadaPropia = false;
        cuesExternos = [];
        textoSubExtActual = '';
        if (reproductor.elegirSubtitulo(n)) {
          avisoRapido('Subtítulos puestos');
          desfasarIncrustada();
        } else if (tr) {
          cargarSubExterno(tr.id);
          avisoRapido('Subtítulos puestos (servidor)');
        } else {
          aviso('No se pudo cambiar: ' + (reproductor.fallo || 'la tele lo rechaza'));
        }
      }
    }
  }

  /**
   * Desfase de los subtítulos en vivo (HUD translúcido en cabecera sin tapar vídeo ni texto).
   */
  function panelDesfase() {
    const estabaReproduciendo = reproductor.reproduciendo();
    if (estabaReproduciendo) {
      reproductor.pausar();
      refrescarPlay();
    }
    // Ocultar barra, tiempos y OSD para dejar la imagen completamente limpia
    osd.classList.remove('visible');
    enBotones = false;
    pintarFocoBotones();

    const capa = document.createElement('div');
    capa.className = 'capa capa-desfase-hud';
    capa.innerHTML =
      '<div class="panel-desfase-hud">' +
      '<div class="desfase-titulo">Sincronía de subtítulos</div>' +
      '<div class="desfase">◀ <b data-valor>0,0 s</b> ▶</div>' +
      '<p class="pista-ayuda">◄ / ► ajustar · Play pausar/reanudar · Enter guardar · Volver salir</p></div>';
    marco.appendChild(capa);
    const etiqueta = capa.querySelector<HTMLElement>('[data-valor]')!;
    const pintarValor = () => {
      const segundos = Math.abs(retardoSubs / 1000);
      const texto = retardoSubs % 1000 === 0 ? segundos.toFixed(1) : segundos.toFixed(2);
      etiqueta.textContent = (retardoSubs >= 0 ? '+' : '−') + texto.replace('.', ',') + ' s';
    };
    pintarValor();

    const refrescarSubEnPausa = () => {
      if (cuesExternos.length > 0) {
        const txt = fraseEn(cuesExternos, reproductor.tiempo(), retardoSubs);
        textoSubExtActual = txt;
        capaSubs.innerHTML = txt
          ? '<span>' + esc(txt).replace(/\n/g, '<br>') + '</span>'
          : '';
      }
    };
    refrescarSubEnPausa();

    const mover = (paso: number) => {
      retardoSubs = Math.max(-10000, Math.min(10000, retardoSubs + paso));
      pintarValor();
      refrescarSubEnPausa();
      desfasarIncrustada();
    };
    const cerrar = () => {
      if (capa.parentElement) capa.parentElement.removeChild(capa);
      refrescarPlay();
      alPulsar(manejarTeclas);
      if (estabaReproduciendo && !reproductor.reproduciendo()) {
        reproductor.reproducir();
        refrescarPlay();
      }
    };

    alPulsar((tecla) => {
      if (tecla === TECLA.DERECHA) { mover(250); return true; }
      if (tecla === TECLA.IZQUIERDA) { mover(-250); return true; }
      if (tecla === TECLA.REPRODUCIR || tecla === TECLA.PAUSA || tecla === TECLA.PLAY_PAUSA) {
        reproductor.alternarPausa();
        refrescarPlay();
        return true;
      }
      if (tecla === TECLA.ENTRAR) {
        let pistaId: string | null = null;
        if (subOrdinal <= -10 && infoServidor) {
          const extTracks = infoServidor.subtitles.filter((s) => s.source === 'external');
          pistaId = extTracks[-(subOrdinal + 10)]?.id ?? null;
        } else if (subOrdinal >= 0 && infoServidor) {
          const delServidor = infoServidor.subtitles.filter((x) => x.source === 'embedded');
          pistaId = delServidor[subOrdinal]?.id ?? null;
        }
        if (pistaId) {
          const guardada = infoServidor!.subtitles.filter((s) => s.id === pistaId)[0];
          if (guardada) guardada.offsetMs = retardoSubs;
          api.guardarOffsetSubtitulo(fileId, pistaId, retardoSubs).catch(() => {});
        }
        aviso('Desfase guardado para esta pista');
        cerrar();
        return true;
      }
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) { cerrar(); return true; }
      return true;
    });
  }

  /*
   * Las fotos de los capítulos, de una en una y empezando por las cercanas a donde se está. El servidor tarda 1-3 s en sacar cada
   * una la primera vez: por eso se van pidiendo ya con el vídeo en marcha (`adelantarCapitulos`), y al abrir la lista están.
   */
  const fotosCapitulos = (() => {
    const estado: Record<number, 'pedida' | 'lista' | 'no'> = {};
    let centro = 0;
    let ocupadas = 0;
    const o = {
      alLlegar: null as ((n: number, url: string) => void) | null,
      lista: (n: number) => estado[n] === 'lista',
      pedir: (n: number) => {
        centro = n;
        siguiente();
      },
    };
    const siguiente = () => {
      const caps = (infoServidor && infoServidor.chapters) || [];
      while (!cerrado && ocupadas < 2) {
        let n = -1;
        for (let k = 0; k < caps.length; k++) if (!estado[k] && (n < 0 || Math.abs(k - centro) < Math.abs(n - centro))) n = k;
        if (n < 0) return;
        const elegida = n;
        const url = imagen.capitulo(fileId, caps[elegida].start);
        const foto = new Image();
        const acabar = (bien: boolean) => {
          estado[elegida] = bien ? 'lista' : 'no';
          ocupadas--;
          if (bien && o.alLlegar) o.alLlegar(elegida, url);
          siguiente();
        };
        estado[elegida] = 'pedida';
        ocupadas++;
        foto.onload = () => acabar(true);
        foto.onerror = () => acabar(false);
        foto.src = url;
      }
    };
    return o;
  })();
  let capitulosAdelantados = false;
  const adelantarCapitulos = (segundos: number) => {
    const caps = (infoServidor && infoServidor.chapters) || [];
    if (capitulosAdelantados || caps.length < 2) return;
    capitulosAdelantados = true;
    let n = 0;
    for (let k = 0; k < caps.length; k++) if (segundos >= caps[k].start) n = k;
    fotosCapitulos.pedir(n);
  };

  const menuCapitulos = () => {
    const caps = infoServidor && infoServidor.chapters ? infoServidor.chapters : [];
    if (caps.length < 2) {
      aviso('Este fichero no trae capítulos');
      return;
    }
    const ahora = reproductor.tiempo();
    let actualN = 0;
    for (let n = 0; n < caps.length; n++) if (ahora >= caps[n].start) actualN = n;

    // Ocultar controles OSD (barra, botones, disco) para despejar completamente la pantalla
    osd.classList.remove('visible');
    enBotones = false;
    pintarFocoBotones();

    const capa = document.createElement('div');
    capa.className = 'capa capa-capitulos';

    let tarjetasHtml = '';
    for (let n = 0; n < caps.length; n++) {
      const c = caps[n];
      const esActual = n === actualN;
      const dur = Math.max(0, c.end - c.start);
      const transcurrido = Math.max(0, ahora - c.start);
      const pct = dur > 0 ? Math.min(100, Math.max(0, Math.round((transcurrido / dur) * 100))) : 0;

      tarjetasHtml +=
        '<div class="tarjeta-capitulo' + (esActual ? ' activa' : '') + '" data-idx="' + n + '">' +
        '<div class="thumb-capitulo"><canvas width="160" height="90"></canvas><img alt="" />' +
        (esActual ? '<span class="badge-reproduciendo">EN REPRODUCCIÓN</span>' : '') +
        (dur > 0 ? '<span class="dur-cap">' + reloj(dur) + '</span>' : '') +
        '<span class="tiempo-cap">' + reloj(c.start) + '</span>' +
        (esActual ? '<div class="barra-cap"><i style="width:' + pct + '%"></i></div>' : '') +
        '</div>' +
        '<div class="meta-capitulo">' +
        '<div class="tit-cap">' + esc(c.title || 'Capítulo ' + (n + 1)) + '</div>' +
        '<div class="rango-cap">' + reloj(c.start) + ' – ' + reloj(c.end) + '</div>' +
        '</div>' +
        '</div>';
    }

    capa.innerHTML =
      '<div class="panel-capitulos">' +
      '<div class="cabecera-capitulos">' +
      '<div class="tit-seccion-cap">' +
      '<h3>Capítulos</h3>' +
      '<span class="sub-cabecera-capitulos">' + esc(ficha.title) + ' · ' + caps.length + ' escenas</span>' +
      '</div>' +
      '<div class="ayuda-capitulos">' +
      '<span>◄ ▶ Seleccionar</span>' +
      '<span>Enter Ir a escena</span>' +
      '<span>Play Pausa</span>' +
      '<span>▲ Controles</span>' +
      '<span>Volver Salir</span>' +
      '</div>' +
      '</div>' +
      '<div class="carrusel-capitulos"><div class="pista-capitulos">' +
      tarjetasHtml +
      '</div></div>' +
      '</div>';

    marco.appendChild(capa);

    const tarjetas: HTMLElement[] = [];
    capa.querySelectorAll<HTMLElement>('.tarjeta-capitulo').forEach((el) => tarjetas.push(el));
    let i = actualN;

    /*
     * La pista se mueve con `transform` y solo se dibujan las tarjetas de alrededor: con el desplazamiento de la página y una
     * hoja de 100 miniaturas ampliada a 3000 px detrás de cada tarjeta, cada pulsación iba a tirones (23/12/2026).
     */
    const pista = capa.querySelector<HTMLElement>('.pista-capitulos')!;
    const PASO = 464;
    const VISTA = 1760;
    const tope = Math.max(0, caps.length * PASO - 24 - VISTA);
    let enfocada = -1;
    const pintarFoco = () => {
      if (enfocada >= 0) tarjetas[enfocada].classList.remove('enfocado');
      tarjetas[i].classList.add('enfocado');
      enfocada = i;
      const x = Math.max(0, Math.min(tope, i * PASO + 220 - VISTA / 2));
      pista.style.transform = 'translate3d(' + -Math.round(x) + 'px,0,0)';
      for (let n = 0; n < tarjetas.length; n++) {
        const cerca = n * PASO > x - PASO * 3 && n * PASO < x + VISTA + PASO * 2;
        tarjetas[n].style.visibility = cerca ? '' : 'hidden';
        if (cerca) ponerBorrosa(n);
      }
      fotosCapitulos.pedir(i);
    };

    /** Mientras llega la foto buena, la miniatura de la barra (si la hay), recortada a 16:9 y sin deformar. */
    const hojas: Record<number, HTMLImageElement> = {};
    const puestas: Record<number, boolean> = {};
    const ponerBorrosa = (n: number) => {
      if (puestas[n] || !tira || fotosCapitulos.lista(n)) return;
      puestas[n] = true;
      const t = tira;
      const nTile = miniaturaPara(caps[n].start);
      const porHoja = t.columns * t.rows;
      const hoja = Math.floor(nTile / porHoja);
      const dentro = nTile % porHoja;
      const alto = Math.min(t.tileHeight, (t.tileWidth * 9) / 16);
      const ancho = Math.min(t.tileWidth, (alto * 16) / 9);
      const sx = (dentro % t.columns) * t.tileWidth + (t.tileWidth - ancho) / 2;
      const sy = Math.floor(dentro / t.columns) * t.tileHeight + (t.tileHeight - alto) / 2;
      const lienzoCap = tarjetas[n].querySelector('canvas') as HTMLCanvasElement;
      const dibujar = () => {
        const g = lienzoCap.getContext('2d');
        if (g) g.drawImage(hojas[hoja], sx, sy, ancho, alto, 0, 0, 160, 90);
      };
      if (!hojas[hoja]) {
        hojas[hoja] = new Image();
        hojas[hoja].src = imagen.tira(fileId, hoja);
      }
      if (hojas[hoja].complete && hojas[hoja].naturalWidth) dibujar();
      else hojas[hoja].addEventListener('load', dibujar);
    };
    fotosCapitulos.alLlegar = (n, url) => {
      const img = tarjetas[n] && tarjetas[n].querySelector('img');
      if (img && !img.classList.contains('puesta')) {
        img.src = url;
        img.classList.add('puesta');
      }
    };
    for (let n = 0; n < caps.length; n++) if (fotosCapitulos.lista(n)) fotosCapitulos.alLlegar(n, imagen.capitulo(fileId, caps[n].start));

    pintarFoco();

    const cerrar = (mostrarOsd = false) => {
      fotosCapitulos.alLlegar = null;
      if (capa.parentElement) capa.parentElement.removeChild(capa);
      if (mostrarOsd) {
        mostrar();
      } else {
        osd.classList.remove('visible');
        enBotones = false;
        pintarFocoBotones();
      }
      alPulsar(manejarTeclas);
    };

    tarjetas.forEach((el, idx) => {
      el.addEventListener('click', () => {
        cerrar(false);
        llevarA(caps[idx].start);
      });
    });

    alPulsar((tecla) => {
      if (tecla === TECLA.IZQUIERDA) {
        if (i > 0) {
          i--;
          pintarFoco();
        }
        return true;
      }
      if (tecla === TECLA.DERECHA) {
        if (i < caps.length - 1) {
          i++;
          pintarFoco();
        }
        return true;
      }
      if (tecla === TECLA.ARRIBA) {
        cerrar(true);
        return true;
      }
      if (tecla === TECLA.ABAJO) {
        return true;
      }
      if (tecla === TECLA.REPRODUCIR || tecla === TECLA.PAUSA || tecla === TECLA.PLAY_PAUSA) {
        reproductor.alternarPausa();
        refrescarPlay();
        return true;
      }
      if (tecla === TECLA.ENTRAR) {
        cerrar(false);
        llevarA(caps[i].start);
        return true;
      }
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === 461) {
        cerrar(false);
        return true;
      }
      return true;
    });
  };


  /** Temporizador de apagado para quedarse dormido viendo la tele. */
  const menuTemporizadorDormir = () => {
    const opciones: OpcionLista[] = [
      { valor: 0, texto: tr('Desactivado', 'Off') },
      { valor: 15, texto: '15 ' + tr('minutos', 'minutes') },
      { valor: 30, texto: '30 ' + tr('minutos', 'minutes') },
      { valor: 45, texto: '45 ' + tr('minutos', 'minutes') },
      { valor: 60, texto: '60 ' + tr('minutos', 'minutes') },
      { valor: 90, texto: '90 ' + tr('minutos', 'minutes') },
      { valor: -1, texto: tr('Al terminar este vídeo', 'At end of this video') },
    ];

    menuLista(tr('Temporizador de apagado', 'Sleep timer'), opciones, minutosApagado, (val: number) => {
      window.clearTimeout(timerApagado);
      minutosApagado = val;
      if (val === 0) {
        avisoRapido(tr('Temporizador desactivado', 'Sleep timer disabled'));
      } else if (val === -1) {
        avisoRapido(tr('Se apagará al terminar la reproducción', 'Will stop at end of video'));
      } else {
        avisoRapido(tr('Apagado en ' + val + ' minutos', 'Sleep in ' + val + ' minutes'));
        timerApagado = window.setTimeout(() => {
          aviso(tr('Temporizador de apagado: pausando reproducción', 'Sleep timer: pausing playback'));
          reproductor.pausar();
        }, val * 60 * 1000);
      }
      construirBotones();
    }, () => alPulsar(manejarTeclas), anclaMenu());
  };

  /** Menú de marcado rápido de tramos (cabecera, créditos y post-créditos); solo administrador. */
  const menuMarcarTramos = () => {
    const ahora = Math.round(reproductor.tiempo());
    const tiempoTxt = reloj(ahora);
    const esSerie = episodeId !== null;
    const skips = infoServidor?.skip || [];
    const introCompleta = skips.some((s) => s.kind === 'intro' && s.confidence >= 100);
    const creditosCompletos = skips.some((s) => s.kind === 'credits' && s.confidence >= 100);

    const opciones: OpcionLista[] = [];
    const TIPOS_MAP: Record<number, string> = {
      1: 'intro_inicio',
      2: 'intro_fin',
      3: 'creditos_inicio',
      4: 'creditos_fin',
      5: 'post_creditos',
      6: 'borrar',
    };

    if (esSerie && !introCompleta) {
      opciones.push({ valor: 1, texto: 'Marcar inicio de cabecera', nota: 'en ' + tiempoTxt });
      opciones.push({ valor: 2, texto: 'Marcar fin de cabecera', nota: 'en ' + tiempoTxt });
    }
    if (!creditosCompletos) {
      opciones.push({ valor: 3, texto: 'Marcar inicio de créditos', nota: 'en ' + tiempoTxt });
      opciones.push({ valor: 4, texto: 'Marcar fin de créditos', nota: 'en ' + tiempoTxt });
    }
    // La escena post-créditos solo se marca en películas: el servidor la rechaza en episodios.
    if (!esSerie) opciones.push({ valor: 5, texto: 'Marcar escena post-créditos', nota: 'en ' + tiempoTxt });
    if (skips.length > 0) {
      opciones.push({ valor: 6, texto: 'Borrar marcas de este título', nota: 'eliminar saltos guardados' });
    }

    if (opciones.length === 0) {
      aviso('Este título ya tiene todos sus tramos confirmados al 100 %');
      return;
    }

    menuLista('Marcar saltos (Administrador)', opciones, -1, async (val: number) => {
      const tipo = TIPOS_MAP[val];
      if (!tipo) return;
      try {
        const res = await api.marcarTramo(fileId, tipo, ahora);
        if (res && res.ok) {
          const nombre = tipo === 'intro_inicio' ? 'Inicio de cabecera'
            : tipo === 'intro_fin' ? 'Fin de cabecera'
            : tipo === 'creditos_inicio' ? 'Inicio de créditos'
            : tipo === 'creditos_fin' ? 'Fin de créditos'
            : tipo === 'post_creditos' ? 'Escena post-créditos' : 'Marcas';
          aviso(tipo === 'borrar' ? 'Marcas eliminadas' : nombre + ' fijado en ' + tiempoTxt);
          api.pistas(fileId).then((p) => {
            if (p) {
              infoServidor = p;
              construirBotones();
            }
          }).catch(() => undefined);
        } else {
          aviso('No se pudo guardar la marca');
        }
      } catch (e) {
        aviso('Error al marcar: ' + (e as Error).message);
      }
    }, () => alPulsar(manejarTeclas));
  };

  /* -------------------------------------------------------------- teclado */

  const accionar = (accion: string | null) => {
    if (accion === 'atras') saltar(-aj.saltoCorto);
    else if (accion === 'alante') saltar(aj.saltoLargo);
    else if (accion === 'play') { reproductor.alternarPausa(); refrescarPlay(); mostrar(); }
    else if (accion === 'audio') menuAudio();
    else if (accion === 'escucha') menuEscucha();
    else if (accion === 'subs') menuSubtitulos();
    else if (accion === 'capitulos') menuCapitulos();
    else if (accion === 'marcar') menuMarcarTramos();
    else if (accion === 'dormir') menuTemporizadorDormir();
    else if (accion === 'info') alternarInfo();
    else if (accion === 'siguiente') {
      alTerminar(true);
    }
  };

  /** Cualquier flecha aparta el botón de saltar: quien navega no quiere saltar. */
  const soltarTramo = () => {
    if (!enTramo) return;
    enTramo = false;
    botonTramo.classList.remove('enfocado');
  };

  function manejarTeclas(tecla: number): boolean {
    // Las teclas propias del mando funcionan siempre, con los controles a la
    // vista o sin ellos.
    if (tecla === TECLA.PARAR) { salir(); return true; }
    if (tecla === TECLA.REPRODUCIR) { reproductor.reproducir(); refrescarPlay(); mostrar(); return true; }
    if (tecla === TECLA.PAUSA) { reproductor.pausar(); refrescarPlay(); mostrar(); return true; }
    if (tecla === TECLA.PLAY_PAUSA) { reproductor.alternarPausa(); refrescarPlay(); mostrar(); return true; }
    if (tecla === TECLA.AVANZAR) { soltarTramo(); saltar(aj.saltoLargo); return true; }
    if (tecla === TECLA.RETROCEDER) { soltarTramo(); saltar(-aj.saltoCorto); return true; }
    if (tecla === TECLA.INFO) { alternarInfo(); mostrar(); return true; }

    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      if (temporizadorWatchNext) {
        watchNextCancelado = true;
        cerrarWatchNext();
        return true;
      }
      if (infoVisible) { alternarInfo(); return true; }
      if (enTramo) { soltarTramo(); return true; }
      /*
       * Un Atrás para ocultar los controles, otro para salir de la película.
       * Antes, con los controles enfocados, Atrás solo les quitaba el foco y
       * volvía a armar el temporizador de 5 s: el menú se quedaba en pantalla
       * igual, así que parecía que Atrás no hacía nada y la siguiente
       * pulsación sacaba de la película sin aviso. Y viendo la película sin
       * los controles enfocados, Atrás salía a la primera, sin poder
       * arrepentirse de una pulsación accidental.
       */
      if (osd.classList.contains('visible')) {
        enBotones = false;
        pintarFocoBotones();
        osd.classList.remove('visible');
        return true;
      }
      salir();
      return true;
    }

    // Navegación en la tarjeta Watch Next
    if (temporizadorWatchNext) {
      if (tecla === TECLA.IZQUIERDA || tecla === TECLA.DERECHA) {
        watchNextFocoPrimario = !watchNextFocoPrimario;
        pintarFocoWatchNext();
        return true;
      }
      if (tecla === TECLA.ENTRAR) {
        if (watchNextFocoPrimario) {
          cerrarWatchNext();
          saltarTramo();
        } else {
          watchNextCancelado = true;
          cerrarWatchNext();
        }
        return true;
      }
      return true;
    }

    // El botón de saltar cabecera tiene prioridad mientras esté enfocado.
    if (enTramo && tecla === TECLA.ENTRAR) { saltarTramo(); return true; }

    if (enBotones) {
      if (tecla === TECLA.DERECHA) { iBoton = Math.min(botones.length - 1, iBoton + 1); pintarFocoBotones(); mostrar(); return true; }
      if (tecla === TECLA.IZQUIERDA) { iBoton = Math.max(0, iBoton - 1); pintarFocoBotones(); mostrar(); return true; }
      if (tecla === TECLA.ARRIBA) {
        enBotones = false;
        pintarFocoBotones();
        if (tramoActivo && botonTramo.classList.contains('visible')) {
          enTramo = true;
          botonTramo.classList.add('enfocado');
        }
        mostrar();
        return true;
      }
      if (tecla === TECLA.ABAJO) {
        if (infoServidor && infoServidor.chapters && infoServidor.chapters.length >= 2) {
          menuCapitulos();
          return true;
        }
        mostrar();
        return true;
      }
      if (tecla === TECLA.ENTRAR) { accionar(botones[iBoton].getAttribute('data-accion')); return true; }
      mostrar();
      return true;
    }

    if (tecla === TECLA.ARRIBA && tramoActivo && botonTramo.classList.contains('visible')) {
      enTramo = true;
      botonTramo.classList.add('enfocado');
      mostrar();
      return true;
    }

    if (tecla === TECLA.DERECHA) { soltarTramo(); saltar(aj.saltoLargo); return true; }
    if (tecla === TECLA.IZQUIERDA) { soltarTramo(); saltar(-aj.saltoCorto); return true; }
    if (tecla === TECLA.ABAJO) { soltarTramo(); enBotones = true; pintarFocoBotones(); mostrar(); return true; }
    if (tecla === TECLA.ENTRAR) { reproductor.alternarPausa(); refrescarPlay(); mostrar(); return true; }
    mostrar();
    return true;
  }

  /* --------------------------------------------------------------- arranque */

  botonTramo.addEventListener('click', saltarTramo);
  pedirTira();
  construirBotones();
  pintarTiempos(desde);
  mostrar();
  alPulsar(manejarTeclas);

  /*
   * Si hay elección manual para este fichero, se respeta. Si no, se consultan
   * las pistas y se decide la inicial con la preferencia de idioma y Atmos. En
   * ambos casos: si la pista no la lee la tele, el servidor convierte solo el
   * audio y en ese flujo la pista es la única, la primera.
   */
  api
    .pistas(fileId)
    .then((info) => {
      infoServidor = info;
      if (info.duration && !duracionFichero) duracionFichero = info.duration;
      if (seleccion.fileId === fileId) {
        audioOrdinal = seleccion.audio;
        subOrdinal = seleccion.subtitulo;
        audioId = seleccion.audioId;
        convertir = seleccion.convertir;
      } else {
        audioOrdinal = pistaInicial(info.audio);
        subOrdinal = -1;
        const guardadas = pistasGuardadas(info);
        if (guardadas.audio !== null) audioOrdinal = guardadas.audio;
        if (guardadas.subtitulo !== null) subOrdinal = guardadas.subtitulo;
        const deLaSerie = !extra && seleccionSerie && seleccionSerie.itemId === ficha.id ? resolverSerie(info, seleccionSerie) : null;
        if (deLaSerie && info.savedAudio == null) {
          audioOrdinal = deLaSerie.audio;
          subOrdinal = deLaSerie.subtitulo;
        }
        const pista = info.audio[audioOrdinal];
        audioId = pista ? pista.id : undefined;
        convertir = !!pista && pista.compatible === false;
        seleccion.fileId = fileId;
        seleccion.audio = audioOrdinal;
        seleccion.subtitulo = subOrdinal;
        seleccion.audioId = audioId;
        seleccion.convertir = convertir;
      }
      construirBotones();
      pintarCapitulos();
      if (subOrdinal <= -10) {
        const extTracks = info.subtitles.filter((s) => s.source === 'external');
        const tr = extTracks[-(subOrdinal + 10)];
        if (tr) {
          cargarSubExterno(tr.id);
          // Externa: la pinta la app y el desfase lo aplica ella (`fraseEn`). Se pide el VTT con
          // `retardo=0`, así que el servidor no lo suma otra vez.
          if (tr.offsetMs) retardoSubs = tr.offsetMs;
        }
      } else if (subOrdinal >= 0) {
        const delServidor = info.subtitles.filter((s) => s.source === 'embedded');
        const tr = delServidor[subOrdinal];
        if (tr && tr.codec === 'hdmv_pgs_subtitle') {
          cargarSubExterno(tr.id);
          if (tr.offsetMs) retardoSubs = tr.offsetMs;
        } else if (tr && tr.offsetMs) {
          // Pista de texto: `abrirFlujoEn` la releva a los 1,5 s (`desfasarIncrustada`).
          retardoSubs = tr.offsetMs;
        }
      }
      abrirFlujo(desde);
    })
    .catch(() => {
      // Sin la lista de pistas se reproduce igual: la tele coge la primera.
      abrirFlujo(desde);
    });
}

/* -------------------------------------------------------------- ajustes */

function grupo(titulo: string, ayuda: string, cuerpo: string): string {
  return (
    '<div class="grupo" data-bloque><h2>' + esc(titulo) + '</h2>' +
    (ayuda ? '<p class="pista-ayuda">' + esc(ayuda) + '</p>' : '') +
    cuerpo + '</div>'
  );
}

type Opcion = { valor: string | number; texto: string };

function elecciones(campo: string, opciones: Opcion[], valorActual: string | number): string {
  return (
    '<div class="opciones">' +
    opciones
      .map(function (o: Opcion) {
        return (
          '<button class="eleccion' + (o.valor === valorActual ? ' activa' : '') + '" data-nav ' +
          'data-campo="' + campo + '" data-valor="' + o.valor + '">' + esc(o.texto) + '</button>'
        );
      })
      .join('') +
    '</div>'
  );
}

/** Qué campo se acaba de tocar, para reenfocarlo si hiciera falta. */
let focoAjustesDespues: string | null = null;

function pantallaAjustes(pestanaInicial?: string) {
  const a = ajustes();

  const siNo = (campo: string, activo: boolean, es: string, en: string) =>
    elecciones(campo, [
      { valor: 'si', texto: tr(es + ': sí', en + ': on') },
      { valor: 'no', texto: tr(es + ': no', en + ': off') },
    ], activo ? 'si' : 'no');

  const pestanas = [
    { id: 'reproduccion', titulo: tr('Reproducción', 'Playback') },
    { id: 'audio-subs', titulo: tr('Audio y subtítulos', 'Audio & subtitles') },
    { id: 'pantalla', titulo: tr('Pantalla e interfaz', 'Display & interface') },
  ];
  if (soyAdmin) {
    pestanas.push({ id: 'mantenimiento', titulo: tr('Mantenimiento', 'Maintenance') });
  }
  pestanas.push({ id: 'sistema', titulo: tr('Sistema', 'System') });

  let pestanaActivaId = pestanas[0].id;
  if (pestanaInicial && pestanas.some((p) => p.id === pestanaInicial)) {
    pestanaActivaId = pestanaInicial;
  } else if (focoAjustesDespues) {
    if (['reanudar', 'saltoCorto', 'saltoLargo', 'horaDeFin', 'modoMaraton', 'saltarCabecera'].indexOf(focoAjustesDespues) >= 0) {
      pestanaActivaId = 'reproduccion';
    } else if (['modoAudio', 'passthroughAvanzado', 'tamanoSubtitulos', 'fondoSubtitulos'].indexOf(focoAjustesDespues) >= 0) {
      pestanaActivaId = 'audio-subs';
    } else if (['heroeRotar', 'heroeSegundos', 'sintoniaFicha', 'estuche3D', 'salvaMenu', 'salvaPausa', 'rendimiento', 'idiomaInterfaz'].indexOf(focoAjustesDespues) >= 0) {
      pestanaActivaId = 'pantalla';
    } else if (focoAjustesDespues === 'informes') {
      pestanaActivaId = 'sistema';
    }
  }

  const cabeceraTabs =
    '<div class="ajustes-cabecera">' +
    '<h1 class="titulo-pantalla">' + esc(t('settings')) + '</h1>' +
    '<div class="ajustes-pestanas" role="tablist">' +
    pestanas
      .map(function (p) {
        return (
          '<button class="pestana-ajustes' + (p.id === pestanaActivaId ? ' activa' : '') + '" data-nav data-pestana="' + p.id + '">' +
          esc(p.titulo) +
          '</button>'
        );
      })
      .join('') +
    '</div></div>';

  const panelReproduccion =
    '<div class="panel-ajustes' + (pestanaActivaId === 'reproduccion' ? '' : ' oculto') + '" data-panel="reproduccion">' +
    grupo(tr('Reproducción', 'Playback'), tr('Dónde empieza, cuánto salta cada flecha y si encadena episodios.', 'Where it starts, how far each arrow jumps and whether episodes chain.'),
      elecciones('reanudar', [{ valor: 'si', texto: tr('Reanudar donde lo dejé', 'Resume where I left off') }, { valor: 'no', texto: tr('Empezar de cero', 'Start over') }], a.reanudar ? 'si' : 'no') +
      elecciones('saltoCorto', [10, 15, 30].map(function (n: number) { return { valor: n, texto: tr('Atrás ', 'Back ') + n + ' s' }; }), a.saltoCorto) +
      elecciones('saltoLargo', [30, 60, 120].map(function (n: number) { return { valor: n, texto: tr('Adelante ', 'Forward ') + n + ' s' }; }), a.saltoLargo) +
      elecciones('horaDeFin', [{ valor: 'si', texto: tr('Mostrar «termina a las…»', 'Show «ends at…»') }, { valor: 'no', texto: tr('Solo lo que queda', 'Time left only') }], a.horaDeFin ? 'si' : 'no') +
      siNo('modoMaraton', a.modoMaraton, 'Modo maratón (salta cabecera y resumen al encadenar episodios)', 'Binge mode (skips intro and recap when chaining episodes)'),
    ) +
    grupo(tr('Saltar cabecera y créditos', 'Skip intro and credits'), tr('Muestra el botón para saltar la cabecera de las series y los créditos finales.', 'Shows the button to skip series intros and end credits.'),
      elecciones('saltarCabecera', [{ valor: 'si', texto: tr('Ofrecer saltar', 'Offer to skip') }, { valor: 'no', texto: tr('No ofrecer', "Don't offer") }], a.saltarCabecera ? 'si' : 'no'),
    ) +
    '</div>';

  const panelAudioSubs =
    '<div class="panel-ajustes' + (pestanaActivaId === 'audio-subs' ? '' : ' oculto') + '" data-panel="audio-subs">' +
    grupo(
      tr('Audio', 'Audio'),
      tr('Lo normal deja la pista intacta y la barra recibe el Atmos tal cual. Los otros dos modos obligan a recodificar el audio a DD+, así que se pierde el Atmos: úsalos solo cuando hagan falta.',
        'Original keeps the track untouched and the soundbar gets Atmos as is. The other two modes re-encode the audio to DD+, so Atmos is lost: use them only when needed.'),
      elecciones('modoAudio', [
        { valor: 'normal', texto: tr('Original', 'Original') },
        { valor: 'night', texto: tr('Volumen nocturno', 'Night mode') },
        { valor: 'dialogue', texto: tr('Voces claras', 'Clear voice') },
      ], a.modoAudio) +
      siNo('passthroughAvanzado', a.passthroughAvanzado, 'Passthrough avanzado (DTS / TrueHD)', 'Advanced passthrough (DTS / TrueHD)') +
      '<p class="dato">' + tr('Paso directo a la barra de sonido por eARC sin transcodificar a DD+. Requiere que la barra/receptor decodifique DTS/TrueHD o habrá silencio.', 'Direct passthrough to soundbar via eARC without transcoding to DD+. Requires soundbar/receiver to decode DTS/TrueHD or there will be silence.') + '</p>',
    ) +
    grupo(tr('Subtítulos', 'Subtitles'), tr('Los pinta la aplicación a partir de los que van dentro del vídeo: nunca se queman.', 'Drawn by the app from the tracks inside the video: never burned in.'),
      elecciones('tamanoSubtitulos', [
        { valor: 80, texto: tr('Pequeños', 'Small') }, { valor: 100, texto: tr('Normales', 'Normal') },
        { valor: 125, texto: tr('Grandes', 'Large') }, { valor: 150, texto: tr('Enormes', 'Huge') },
      ], a.tamanoSubtitulos) +
      elecciones('fondoSubtitulos', [
        { valor: 'sombra', texto: tr('Con sombra', 'Shadow') }, { valor: 'caja', texto: tr('Sobre caja negra', 'Black box') },
      ], a.fondoSubtitulos) +
      '<button class="boton" data-nav data-posicion-subs>' + tr('Ajustar la altura…', 'Adjust height…') + '</button>',
    ) +
    '</div>';

  const panelPantalla =
    '<div class="panel-ajustes' + (pestanaActivaId === 'pantalla' ? '' : ' oculto') + '" data-panel="pantalla">' +
    grupo(tr('Portada', 'Home screen'), tr('Rotación y tiempo de las carátulas destacadas de la portada.', 'Rotation and delay of featured items on the home screen.'),
      elecciones('heroeRotar', [{ valor: 'si', texto: tr('Portada: va cambiando', 'Home: rotates') }, { valor: 'no', texto: tr('Portada: fija', 'Home: fixed') }], a.heroeRotar ? 'si' : 'no') +
      elecciones('heroeSegundos', [6, 9, 12, 20].map(function (n: number) { return { valor: n, texto: tr('Cada ', 'Every ') + n + ' s' }; }), a.heroeSegundos),
    ) +
    grupo(tr('Aspecto y rendimiento', 'Appearance and performance'), tr('Música de las fichas, estuche 3D coleccionista y fluidez visual.', 'Theme music, 3D collector case and visual smoothness.'),
      siNo('sintoniaFicha', a.sintoniaFicha, 'Música de cabecera', 'Theme music') +
      siNo('estuche3D', a.estuche3D, 'Estuche 3D', '3D case') +
      elecciones('rendimiento', [
        { valor: 'completo', texto: tr('Todos los efectos', 'All effects') },
        { valor: 'medio', texto: tr('Equilibrado', 'Balanced') },
        { valor: 'rapido', texto: tr('Máxima fluidez', 'Smoothest') },
      ], a.rendimiento),
    ) +
    grupo(tr('Salvapantallas', 'Screensaver'), tr('Cuándo sale el salvapantallas de fondos. En pausa el margen es mayor a propósito: seguramente te has levantado un momento.', 'When the backdrop screensaver kicks in. Paused, the delay is longer on purpose: you probably just stepped away.'),
      elecciones('salvaMenu', [
        { valor: 0, texto: tr('Salvapantallas en el menú: no', 'Screensaver in menus: off') }, { valor: 1, texto: '1 min' },
        { valor: 2, texto: '2 min' }, { valor: 5, texto: '5 min' },
      ], a.salvaMenu) +
      elecciones('salvaPausa', [
        { valor: 0, texto: tr('Salvapantallas en pausa: no', 'Screensaver when paused: off') }, { valor: 3, texto: '3 min' },
        { valor: 5, texto: '5 min' }, { valor: 10, texto: '10 min' },
      ], a.salvaPausa),
    ) +
    grupo(tr('Idioma y menú', 'Language and menu'), tr('Idioma de la interfaz y orden de las secciones del menú.', 'Interface language and the order of menu sections.'),
      elecciones('idiomaInterfaz', [
        { valor: 'en', texto: 'English' },
        { valor: 'es', texto: 'Español' },
      ], a.idiomaInterfaz) +
      '<button class="boton" data-nav data-reordenar>' + tr('Reordenar o esconder secciones', 'Reorder or hide sections') + '</button>',
    ) +
    '</div>';

  const panelMantenimiento = soyAdmin
    ? '<div class="panel-ajustes' + (pestanaActivaId === 'mantenimiento' ? '' : ' oculto') + '" data-panel="mantenimiento">' +
      grupo(
        tr('Mantenimiento', 'Maintenance'),
        tr('Tareas de la biblioteca que corren en el servidor y se pausan solas si alguien está viendo algo. Las miniaturas de la barra se hacen una vez por película (solo fotogramas clave); hacerlas todas son días de máquina.',
          'Library tasks that run on the server and pause by themselves while someone is watching. Seek-bar thumbnails are made once per movie (keyframes only); doing them all takes days.'),
        '<button class="boton" data-nav data-escanear>' + tr('Actualizar biblioteca ahora', 'Scan library now') + '</button>' +
        '<p class="dato" data-estado-miniaturas>…</p>' +
        '<button class="boton" data-nav data-miniaturas>' + tr('Miniaturas: las que voy a ver', 'Thumbnails: what I will watch') + '</button>' +
        '<button class="boton" data-nav data-miniaturas-todo>' + tr('Miniaturas: toda la biblioteca', 'Thumbnails: whole library') + '</button>' +
        '<button class="boton" data-nav data-parar-miniaturas>' + tr('Parar miniaturas', 'Stop thumbnails') + '</button>' +
        '<p class="dato" data-estado-cabeceras>…</p>' +
        '<button class="boton" data-nav data-cabeceras>' + tr('Buscar cabeceras en las series nuevas', 'Find intros in new series') + '</button>' +
        '<button class="boton" data-nav data-parar-cabeceras>' + tr('Parar la búsqueda', 'Stop search') + '</button>' +
        '<p class="dato" data-estado-creditos-pelis>…</p>' +
        '<button class="boton" data-nav data-creditos-pelis>' + tr('Buscar créditos en las películas', 'Find credits in movies') + '</button>' +
        '<button class="boton" data-nav data-parar-creditos-pelis>' + tr('Parar la búsqueda', 'Stop search') + '</button>' +
        '<p class="dato" data-estado-notas>…</p>' +
        '<button class="boton" data-nav data-notas>' + tr('Rellenar notas que faltan (OMDb)', 'Fill missing ratings (OMDb)') + '</button>' +
        '<button class="boton" data-nav data-parar-notas>' + tr('Parar notas', 'Stop ratings') + '</button>' +
        '<p class="dato" data-estado-capitulos>…</p>' +
        '<button class="boton" data-nav data-capitulos>' + tr('Buscar capítulos de películas en internet', 'Find movie chapters online') + '</button>' +
        '<button class="boton" data-nav data-parar-capitulos>' + tr('Parar capítulos', 'Stop chapters') + '</button>' +
        '<button class="boton" data-nav data-identificar-extras>' + tr('Identificar extras', 'Identify extras') + '</button>',
      ) +
      '</div>'
    : '';

  const panelSistema =
    '<div class="panel-ajustes' + (pestanaActivaId === 'sistema' ? '' : ' oculto') + '" data-panel="sistema">' +
    grupo(tr('Servidor y esta tele', 'Server and this TV'), '',
      '<p class="dato">' + esc(servidor()) + '</p>' +
      '<button class="boton" data-nav data-servidor>' + tr('Cambiar servidor', 'Change server') + '</button>' +
      '<button class="boton" data-nav data-desemparejar>' + tr('Desemparejar esta tele', 'Unpair this TV') + '</button>' +
      siNo('informes', a.informes, 'Enviar informes técnicos', 'Send technical reports') +
      '<p class="dato">' + tr('Arranque, fallos y peticiones que fallan o tardan, para poder mirar qué pasó. Solo a tu servidor.', 'Startup, errors and failed or slow requests, to see what happened. Only to your server.') + '</p>') +
    grupo(tr('Acerca de', 'About'), '',
      '<p class="dato">Media Watch para Smart TV · Creado por Paco Gamiz</p>' +
      '<p class="dato">App ' + VERSION_APP + ' · ' + esc(infoPlataforma()) + ' · ' + bibliotecas.length + ' ' + tr('bibliotecas', 'libraries') + '</p>') +
    '</div>';

  const cuerpo =
    '<div class="ajustes" data-bloque>' +
    cabeceraTabs +
    panelReproduccion +
    panelAudioSubs +
    panelPantalla +
    panelMantenimiento +
    panelSistema +
    '</div>';

  pintar('ajustes', cuerpo);

  const activarPestana = (id: string) => {
    pestanaActivaId = id;
    marco.querySelectorAll<HTMLElement>('.pestana-ajustes').forEach((btn) => {
      if (btn.getAttribute('data-pestana') === id) btn.classList.add('activa');
      else btn.classList.remove('activa');
    });
    marco.querySelectorAll<HTMLElement>('.panel-ajustes').forEach((p) => {
      if (p.getAttribute('data-panel') === id) p.classList.remove('oculto');
      else p.classList.add('oculto');
    });
    const lienzo = document.querySelector<HTMLElement>('[data-lienzo]');
    if (lienzo) lienzo.style.transform = '';
    indexar();
  };

  marco.querySelectorAll<HTMLElement>('.pestana-ajustes').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-pestana');
      if (!id) return;
      if (pestanaActivaId !== id) {
        activarPestana(id);
      } else {
        const panelActivo = marco.querySelector<HTMLElement>('.panel-ajustes[data-panel="' + id + '"]');
        const primerElem = panelActivo ? panelActivo.querySelector<HTMLElement>('[data-nav]') : null;
        if (primerElem) enfocar(primerElem);
      }
    });
  });

  alEnfocar((el: HTMLElement) => {
    const pestana = el.getAttribute('data-pestana');
    if (pestana && pestana !== pestanaActivaId) {
      activarPestana(pestana);
    }
  });

  marco.querySelectorAll<HTMLElement>('[data-campo]').forEach(function (el: HTMLElement) {
    el.addEventListener('click', function () {
      const campo = el.getAttribute('data-campo') || '';
      const valor = el.getAttribute('data-valor') || '';
      if (campo === 'rendimiento') guardarAjustes({ rendimiento: valor as Rendimiento });
      else if (campo === 'heroeRotar') guardarAjustes({ heroeRotar: valor === 'si' });
      else if (campo === 'reanudar') guardarAjustes({ reanudar: valor === 'si' });
      else if (campo === 'heroeSegundos') guardarAjustes({ heroeSegundos: Number(valor) });
      else if (campo === 'saltoCorto') guardarAjustes({ saltoCorto: Number(valor) });
      else if (campo === 'saltoLargo') guardarAjustes({ saltoLargo: Number(valor) });
      else if (campo === 'salvaMenu') guardarAjustes({ salvaMenu: Number(valor) });
      else if (campo === 'salvaPausa') guardarAjustes({ salvaPausa: Number(valor) });
      else if (campo === 'tamanoSubtitulos') guardarAjustes({ tamanoSubtitulos: Number(valor) });
      else if (campo === 'fondoSubtitulos') guardarAjustes({ fondoSubtitulos: valor === 'caja' ? 'caja' : 'sombra' });
      else if (campo === 'modoAudio') guardarAjustes({ modoAudio: valor as 'normal' | 'night' | 'dialogue' });
      else if (campo === 'passthroughAvanzado') guardarAjustes({ passthroughAvanzado: valor === 'si' });
      else if (campo === 'saltarCabecera') guardarAjustes({ saltarCabecera: valor === 'si' });
      else if (campo === 'sintoniaFicha') guardarAjustes({ sintoniaFicha: valor === 'si' });
      else if (campo === 'estuche3D') guardarAjustes({ estuche3D: valor === 'si' });
      else if (campo === 'informes') guardarAjustes({ informes: valor === 'si' });
      else if (campo === 'horaDeFin') guardarAjustes({ horaDeFin: valor === 'si' });
      else if (campo === 'modoMaraton') guardarAjustes({ modoMaraton: valor === 'si' });
      else if (campo === 'idiomaInterfaz') {
        guardarAjustes({ idiomaInterfaz: valor as 'en' | 'es' });
        pantallaAjustes('pantalla');
        return;
      }

      const padre = el.closest('.opciones');
      if (padre) {
        padre.querySelectorAll('.eleccion').forEach(function (b) {
          b.classList.remove('activa');
        });
        el.classList.add('activa');
      }
    });
  });

  /*
   * Estado de la busqueda de cabeceras. Se refresca solo mientras se mire esta
   * pantalla: es un trabajo de horas y hay que poder ver por donde va.
   */
  const estadoCabeceras = marco.querySelector<HTMLElement>('[data-estado-cabeceras]');
  const mirarCabeceras = () => {
    if (!estadoCabeceras || !estadoCabeceras.parentElement) return;
    api
      .estadoCabeceras()
      .then((r) => {
        if (!estadoCabeceras.parentElement) return;
        const j = r.job;
        // `total` solo lo rellena el recorrido de toda la biblioteca; analizar
        // una serie suelta deja «0 de 0», que no dice nada.
        const cuantas = j.total ? ' · ' + j.hechas + ' de ' + j.total + ' series' : '';
        estadoCabeceras.textContent = j.running
          ? 'Analizando ' + j.showTitle + (j.season ? ' · temporada ' + j.season : '') + cuantas +
            ' · ' + j.found + ' tramos encontrados'
          : j.found
            ? 'Última pasada: ' + j.found + ' tramos' + (j.total ? ' en ' + j.hechas + ' series' : '')
            : 'Parada';
        if (j.running) window.setTimeout(mirarCabeceras, 5000);
      })
      .catch(() => {
        if (estadoCabeceras.parentElement) estadoCabeceras.textContent = 'No se pudo consultar';
      });
  };
  mirarCabeceras();

  // Estado del detector de créditos de películas: mismo patrón que cabeceras, otro trabajo de horas.
  const estadoCreditosPelis = marco.querySelector<HTMLElement>('[data-estado-creditos-pelis]');
  const mirarCreditosPelis = () => {
    if (!estadoCreditosPelis || !estadoCreditosPelis.parentElement) return;
    api
      .estadoCreditosPeliculas()
      .then((r) => {
        if (!estadoCreditosPelis.parentElement) return;
        const j = r.job;
        estadoCreditosPelis.textContent = j.running
          ? 'Analizando ' + j.actual + ' · ' + j.hechas + ' de ' + j.total + ' · ' + j.conCreditos + ' con créditos'
          : r.analizadas
            ? 'Última pasada: ' + r.conCreditos + ' con créditos en ' + r.analizadas + ' películas'
            : 'Parada';
        if (j.running) window.setTimeout(mirarCreditosPelis, 5000);
      })
      .catch(() => {
        if (estadoCreditosPelis.parentElement) estadoCreditosPelis.textContent = 'No se pudo consultar';
      });
  };
  mirarCreditosPelis();

  const estadoNotas = marco.querySelector<HTMLElement>('[data-estado-notas]');
  const mirarNotas = () => {
    if (!estadoNotas || !estadoNotas.parentElement) return;
    api
      .estadoOmdb()
      .then((r) => {
        if (!estadoNotas.parentElement) return;
        const l = r.lote;
        estadoNotas.textContent = !r.configurada
          ? 'Falta la clave de OMDb'
          : l.running
            ? 'Consultando ' + l.actual + ' · ' + l.hechos + ' de ' + l.total + ' · ' + l.anadidas + ' notas nuevas'
            : l.total
              ? 'Última tanda: ' + l.anadidas + ' notas nuevas en ' + l.hechos + ' títulos' + (l.error ? ' · ' + l.error : '')
              : 'Parada';
        if (l.running) window.setTimeout(mirarNotas, 5000);
      })
      .catch(() => {
        if (estadoNotas.parentElement) estadoNotas.textContent = 'No se pudo consultar';
      });
  };
  mirarNotas();

  const bNotas = marco.querySelector<HTMLElement>('[data-notas]');
  if (bNotas) bNotas.addEventListener('click', () => {
    api.notasOmdb()
      .then((r) => { aviso(r.total ? 'Consultando ' + r.total + ' títulos…' : 'No falta ninguna'); mirarNotas(); })
      .catch((e) => aviso((e as Error).message || 'No se pudo lanzar'));
  });
  const bPararNotas = marco.querySelector<HTMLElement>('[data-parar-notas]');
  if (bPararNotas) bPararNotas.addEventListener('click', () => {
    api.pararOmdb()
      .then((r) => { aviso(r.parando ? 'Parando…' : 'No había nada en marcha'); mirarNotas(); })
      .catch(() => aviso('No se pudo parar'));
  });

  const estadoCapitulos = marco.querySelector<HTMLElement>('[data-estado-capitulos]');
  const mirarCapitulos = () => {
    if (!estadoCapitulos || !estadoCapitulos.parentElement) return;
    api
      .capitulosEstado()
      .then((r) => {
        if (!estadoCapitulos.parentElement) return;
        estadoCapitulos.textContent = r.enCurso
          ? 'Buscando capítulos · ' + r.revisadas + ' revisadas · ' + r.guardadas + ' nuevas'
          : (r.fin ? 'Última búsqueda: ' + r.guardadas + ' nuevas de ' + r.revisadas + ' revisadas' + (r.codigo ? ' · terminó con error' : '') + ' · ' : '') +
            r.conCapitulos + ' películas con capítulos de internet';
        if (r.enCurso) window.setTimeout(mirarCapitulos, 5000);
      })
      .catch(() => {
        if (estadoCapitulos.parentElement) estadoCapitulos.textContent = 'No se pudo consultar';
      });
  };
  mirarCapitulos();
  const bCapitulos = marco.querySelector<HTMLElement>('[data-capitulos]');
  if (bCapitulos) bCapitulos.addEventListener('click', () => {
    api.capitulosLanzar()
      .then(() => { aviso('Buscando capítulos…'); mirarCapitulos(); })
      .catch((e) => aviso((e as Error).message || 'No se pudo lanzar'));
  });
  const bPararCapitulos = marco.querySelector<HTMLElement>('[data-parar-capitulos]');
  if (bPararCapitulos) bPararCapitulos.addEventListener('click', () => {
    api.capitulosParar()
      .then((r) => { aviso(r.parando ? 'Parando…' : 'No había nada en marcha'); mirarCapitulos(); })
      .catch(() => aviso('No se pudo parar'));
  });

  const estadoMiniaturas = marco.querySelector<HTMLElement>('[data-estado-miniaturas]');
  const mirarMiniaturas = () => {
    if (!estadoMiniaturas || !estadoMiniaturas.parentElement) return;
    api
      .estadoMiniaturas()
      .then((r) => {
        if (!estadoMiniaturas.parentElement) return;
        const l = r.lote;
        estadoMiniaturas.textContent = l.running
          ? 'Preparando ' + l.actual + ' · ' + (l.hechas + l.fallos) + ' de ' + l.total
          : l.total
            ? 'Última tanda: ' + l.hechas + ' hechas' + (l.fallos ? ', ' + l.fallos + ' fallidas' : '')
            : 'Parada';
        if (l.running) window.setTimeout(mirarMiniaturas, 5000);
      })
      .catch(() => {
        if (estadoMiniaturas.parentElement) estadoMiniaturas.textContent = 'No se pudo consultar';
      });
  };
  mirarMiniaturas();

  const lanzarMiniaturas = (todo: boolean) => {
    api
      .miniaturas(todo)
      .then((r) => {
        aviso(r.total ? 'Preparando ' + r.total + ' películas…' : 'No falta ninguna');
        mirarMiniaturas();
      })
      .catch((e) => aviso((e as Error).message || 'No se pudo lanzar'));
  };
  const bMini = marco.querySelector<HTMLElement>('[data-miniaturas]');
  if (bMini) bMini.addEventListener('click', () => lanzarMiniaturas(false));
  const bMiniTodo = marco.querySelector<HTMLElement>('[data-miniaturas-todo]');
  if (bMiniTodo) bMiniTodo.addEventListener('click', () => lanzarMiniaturas(true));
  const bMiniParar = marco.querySelector<HTMLElement>('[data-parar-miniaturas]');
  if (bMiniParar) bMiniParar.addEventListener('click', () => {
    api.pararMiniaturas()
      .then((r) => { aviso(r.parando ? 'Se para al acabar la que está en curso' : 'No había nada en marcha'); mirarMiniaturas(); })
      .catch(() => aviso('No se pudo parar'));
  });

  const bCabeceras = marco.querySelector<HTMLElement>('[data-cabeceras]');
  if (bCabeceras) bCabeceras.addEventListener('click', () => {
    api
      .detectarCabeceras()
      .then((r) => { aviso('Analizando ' + r.total + ' series… puede tardar horas'); mirarCabeceras(); })
      .catch((e) => aviso((e as Error).message || 'No se pudo lanzar'));
  });
  const bParar = marco.querySelector<HTMLElement>('[data-parar-cabeceras]');
  if (bParar) bParar.addEventListener('click', () => {
    api
      .pararCabeceras()
      .then((r) => { aviso(r.parando ? 'Se parará al acabar la temporada en curso' : 'No había nada en marcha'); mirarCabeceras(); })
      .catch(() => aviso('No se pudo parar'));
  });

  const bCreditosPelis = marco.querySelector<HTMLElement>('[data-creditos-pelis]');
  if (bCreditosPelis) bCreditosPelis.addEventListener('click', () => {
    api
      .detectarCreditosPeliculas()
      .then((r) => { aviso(r.total ? 'Analizando ' + r.total + ' películas… puede tardar horas' : 'No falta ninguna'); mirarCreditosPelis(); })
      .catch((e) => aviso((e as Error).message || 'No se pudo lanzar'));
  });
  const bPararCreditosPelis = marco.querySelector<HTMLElement>('[data-parar-creditos-pelis]');
  if (bPararCreditosPelis) bPararCreditosPelis.addEventListener('click', () => {
    api
      .pararCreditosPeliculas()
      .then((r) => { aviso(r.parando ? 'Se parará al acabar la película en curso' : 'No había nada en marcha'); mirarCreditosPelis(); })
      .catch(() => aviso('No se pudo parar'));
  });

  const bIdentificarExtras = marco.querySelector<HTMLElement>('[data-identificar-extras]');
  if (bIdentificarExtras) bIdentificarExtras.addEventListener('click', () => {
    aviso(tr('Identificando extras en la biblioteca…', 'Identifying extras in library…'));
    api
      .identificarExtras()
      .then((r) => aviso(tr('Extras: ' + r.identificados + ' identificados de ' + r.totalGenericos, 'Extras: ' + r.identificados + ' identified of ' + r.totalGenericos)))
      .catch((e) => aviso((e as Error).message || 'No se pudo lanzar'));
  });

  const bEscanear = marco.querySelector<HTMLElement>('[data-escanear]');
  if (bEscanear) bEscanear.addEventListener('click', () => panelEscaneo());
  const ps = marco.querySelector<HTMLElement>('[data-posicion-subs]');
  if (ps) ps.addEventListener('click', function () { panelAlturaSubtitulos(); });
  const r = marco.querySelector<HTMLElement>('[data-reordenar]');
  if (r) r.addEventListener('click', function () { pantallaOrdenMenu(); });
  const sv = marco.querySelector<HTMLElement>('[data-servidor]');
  if (sv) sv.addEventListener('click', function () { pantallaServidor(); });
  const de = marco.querySelector<HTMLElement>('[data-desemparejar]');
  if (de) {
    de.addEventListener('click', function () {
      olvidarToken();
      void pantallaConexion();
    });
  }

  const volver = focoAjustesDespues
    ? marco.querySelector<HTMLElement>('[data-campo="' + focoAjustesDespues + '"].activa')
    : null;
  focoAjustesDespues = null;
  enfocar(volver || marco.querySelector<HTMLElement>('.pestana-ajustes.activa') || marco.querySelector<HTMLElement>('.ajustes [data-nav]'));
  alPulsar(function (tecla: number) {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      const act = actual();
      if (act && !act.classList.contains('pestana-ajustes')) {
        const pestanaActiva = marco.querySelector<HTMLElement>('.pestana-ajustes.activa');
        if (pestanaActiva) {
          enfocar(pestanaActiva);
          return true;
        }
      }
      return atrasHaciaMenu();
    }
    return false;
  });
}

/**
 * Actualizar la biblioteca, enseñando por dónde va.
 *
 * El servidor ya publicaba el progreso en `/api/scan/stream` (un SSE con
 * biblioteca, hechos, total y la carpeta que está leyendo) y la tele no lo
 * usaba: llamaba a `POST /api/scan`, que contesta al instante, y lo único que
 * se veía era un «tarda medio minuto». Ojo: el stream ARRANCA el escaneo, no
 * se limita a mirarlo, así que aquí no se llama a las dos cosas.
 *
 * `EventSource` no puede mandar cabeceras, así que el token va en la URL, igual
 * que en las carátulas y el vídeo.
 */
function panelEscaneo() {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML =
    '<div class="panel"><h3>Actualizando la biblioteca</h3>' +
    '<p class="dato" data-donde>Empezando…</p>' +
    '<div class="barra-escaneo"><i data-avance></i></div>' +
    '<p class="dato" data-cuenta></p>' +
    '<p class="pista-ayuda">Volver cierra esto; la actualización sigue en el servidor.</p></div>';
  marco.appendChild(capa);
  const donde = capa.querySelector<HTMLElement>('[data-donde]')!;
  const avance = capa.querySelector<HTMLElement>('[data-avance]')!;
  const cuenta = capa.querySelector<HTMLElement>('[data-cuenta]')!;

  let fuente: EventSource | null = null;
  const cerrar = () => {
    if (fuente) fuente.close();
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    enfocar(focoAntes);
  };
  alPulsar((tecla) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.ENTRAR) { cerrar(); return true; }
    return true;
  });

  // Una tele sin EventSource se queda como estaba: pide el escaneo y avisa.
  if (typeof EventSource === 'undefined') {
    cerrar();
    api.escanear()
      .then((r) => aviso(r.started ? 'Actualizando la biblioteca… tarda medio minuto' : r.reason || 'Ya está en marcha'))
      .catch(() => aviso('No se pudo pedir la actualización'));
    return;
  }

  const t = token();
  fuente = new EventSource(servidor() + '/api/scan/stream' + (t ? '?token=' + encodeURIComponent(t) : ''));
  fuente.addEventListener('progress', (e) => {
    const p = JSON.parse((e as MessageEvent).data) as { library: string; done: number; total: number; current: string };
    donde.textContent = p.library + (p.current ? ' · ' + p.current : '');
    avance.style.width = p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) + '%' : '0%';
    cuenta.textContent = p.done + ' de ' + p.total;
  });
  fuente.addEventListener('done', (e) => {
    const d = JSON.parse((e as MessageEvent).data) as {
      results: { name: string; count: number }[];
      // Desde el 29/10/2026: lo que entró y salió. Un servidor anterior no lo manda.
      cambios?: { titulosAnadidos: number; titulosRetirados: number; ficherosAnadidos: number; ficherosRetirados: number; nuevos: string[]; retirados: string[] };
    };
    if (fuente) fuente.close();
    fuente = null;
    /*
     * La portada guardada es de antes del escaneo. Sin esto, el panel decía «Nuevos: Tal» y al volver salía la misma
     * lista de antes hasta que caducaba la caché (5 min) o se cerraba la aplicación: `pantallaPortada(true)` la
     * reutiliza mientras esté vigente. Tirarla aquí no cuesta nada —al volver se pide una vez— y es justo cuando se
     * sabe que ya no vale.
     */
    portadaGuardada = null;
    donde.textContent = 'Listo';
    avance.style.width = '100%';
    const c = d.cambios;
    if (!c) {
      cuenta.textContent = (d.results || []).map((r) => r.name + ': ' + r.count).join(' · ');
      return;
    }
    const lineas = [
      'Títulos: +' + c.titulosAnadidos + ' / −' + c.titulosRetirados + ' · Ficheros: +' + c.ficherosAnadidos + ' / −' + c.ficherosRetirados,
    ];
    const mas = (lista: string[], total: number) => lista.join(', ') + (total > lista.length ? ' y ' + (total - lista.length) + ' más' : '');
    if (c.nuevos.length) lineas.push('Nuevos: ' + mas(c.nuevos, c.titulosAnadidos));
    if (c.retirados.length) lineas.push('Retirados: ' + mas(c.retirados, c.titulosRetirados));
    if (!c.titulosAnadidos && !c.titulosRetirados && !c.ficherosAnadidos && !c.ficherosRetirados) lineas[0] = 'Sin cambios';
    cuenta.innerHTML = lineas.map((l) => esc(l)).join('<br>');
  });
  fuente.addEventListener('error', (e) => {
    // Dos cosas llegan por aquí: el aviso del servidor («ya hay un escaneo en
    // curso»), que trae datos, y un corte de conexión, que no.
    let mensaje = 'Se ha cortado la conexión con el servidor';
    const datos = (e as MessageEvent).data;
    if (datos) {
      try {
        mensaje = (JSON.parse(datos) as { message?: string }).message || mensaje;
      } catch (err) {
        /* el corte no trae cuerpo */
      }
    }
    if (fuente) fuente.close();
    fuente = null;
    donde.textContent = mensaje;
  });
}

/**
 * Altura de los subtítulos, sobre un fotograma de verdad.
 *
 * Se mueve en cada pulsación y no al aceptar, y encima de una imagen de la
 * biblioteca con una frase de dos líneas: un número de píxeles no dice nada, y
 * lo que se quiere saber es si tapa la cara del actor o los rótulos quemados.
 * Se usa la misma clase que el reproductor, con el tamaño y el fondo elegidos,
 * así que lo que se ve aquí es exactamente lo que se verá luego.
 */
function panelAlturaSubtitulos() {
  const a = ajustes();
  let subir = a.subirSubtitulos;
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  const heroe = portadaGuardada && portadaGuardada.datos.hero.length ? portadaGuardada.datos.hero[0] : null;
  const capa = document.createElement('div');
  capa.className = 'capa capa-ejemplo';
  capa.innerHTML =
    (heroe ? '<img class="ejemplo-fondo" alt="" src="' + esc(imagen.fondo(heroe.id, 1280)) + '">' : '') +
    '<div class="ejemplo-ayuda">Arriba y abajo mueven los subtítulos · Enter los deja así · Volver lo cancela' +
    '<b data-valor></b></div>' +
    '<div class="subtitulos-tv sub-' + a.tamanoSubtitulos + (a.fondoSubtitulos === 'caja' ? ' con-caja' : '') +
    '" data-muestra><span>Así van a quedar los subtítulos.</span>' +
    '<span>Una frase larga parte en dos líneas, como esta.</span></div>';
  marco.appendChild(capa);

  const muestra = capa.querySelector<HTMLElement>('[data-muestra]')!;
  const etiqueta = capa.querySelector<HTMLElement>('[data-valor]')!;
  const pintar2 = () => {
    muestra.style.setProperty('--subir', subir + 'px');
    etiqueta.textContent = subir === 0 ? 'Donde siempre' : (subir > 0 ? subir + ' px más arriba' : -subir + ' px más abajo');
  };
  pintar2();

  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    enfocar(focoAntes);
  };

  alPulsar((tecla) => {
    // Los topes no son de adorno: pasando de 360 el subtítulo se va al centro
    // de la pantalla, y por debajo de −60 se sale por el borde de abajo.
    if (tecla === TECLA.ARRIBA) { subir = Math.min(360, subir + 20); pintar2(); return true; }
    if (tecla === TECLA.ABAJO) { subir = Math.max(-60, subir - 20); pintar2(); return true; }
    if (tecla === TECLA.ENTRAR) {
      guardarAjustes({ subirSubtitulos: subir });
      cerrar();
      aviso(subir === 0 ? 'Subtítulos donde siempre' : 'Altura de los subtítulos guardada');
      return true;
    }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) { cerrar(); return true; }
    return true;
  });
}

/** Reordenar y esconder secciones del menú con interacción Grab & Drop. */
function pantallaOrdenMenu() {
  let enganchado: string | null = null;

  const dibujar = function (focoClave?: string): void {
    const a = ajustes();
    const todas = destinosBase();
    const orden = a.ordenMenu.length ? a.ordenMenu : todas.map((d) => d.clave);
    const ordenadas = todas.slice().sort((x, y) => {
      const ix = orden.indexOf(x.clave);
      const iy = orden.indexOf(y.clave);
      return (ix < 0 ? 999 : ix) - (iy < 0 ? 999 : iy);
    });

    const mover = function (clave: string, paso: number) {
      const claves = ordenadas.map((d) => d.clave);
      const i = claves.indexOf(clave);
      const j = i + paso;
      if (i < 0 || j < 0 || j >= claves.length) return;
      claves[i] = claves[j];
      claves[j] = clave;
      guardarAjustes({ ordenMenu: claves });
      dibujar(clave);
    };

    const alternarOculto = function (clave: string) {
      if (clave === 'ajustes') {
        avisoRapido('Ajustes no se puede ocultar');
        return;
      }
      const ocultos = a.ocultos.slice();
      const i = ocultos.indexOf(clave);
      if (i >= 0) ocultos.splice(i, 1);
      else ocultos.push(clave);
      guardarAjustes({ ocultos });
      dibujar(clave);
    };

    const filas = ordenadas
      .map((d, i) => {
        const oculta = a.ocultos.indexOf(d.clave) >= 0;
        const estaEnganchado = enganchado === d.clave;
        let badge = '';
        if (estaEnganchado) {
          badge = '<span class="badge-reordenar badge-moviendo">▲ ▼ Mover · OK Soltar</span>';
        } else if (oculta) {
          badge = '<span class="badge-reordenar badge-oculto">Oculto</span>';
        } else {
          badge = '<span class="badge-reordenar badge-visible">Visible</span>';
        }

        return (
          '<div class="item-reordenar' +
          (estaEnganchado ? ' enganchado' : '') +
          (oculta ? ' oculta' : '') +
          '" data-nav data-item-reordenar="' +
          d.clave +
          '">' +
          '<span class="reordenar-pos">' +
          (i + 1) +
          '</span>' +
          '<span class="reordenar-icono">' +
          icono(d.icono) +
          '</span>' +
          '<span class="reordenar-etiqueta">' +
          esc(d.etiqueta) +
          '</span>' +
          '<div class="reordenar-estado">' +
          badge +
          '</div>' +
          '</div>'
        );
      })
      .join('');

    pintar(
      'ajustes',
      '<div class="ajustes" data-bloque>' +
        '<h1 class="titulo-pantalla">Personalizar menú</h1>' +
        '<p class="pista-ayuda" style="margin-bottom:24px">Organiza o esconde cualquier sección a tu gusto. Pulsa OK para mover arriba o abajo.</p>' +
        '<div class="reordenar-contenedor">' +
        '<div class="reordenar-lista">' +
        filas +
        '<div class="reordenar-acciones-pie">' +
        '<button class="boton" data-nav data-restablecer>Restablecer orden</button>' +
        '<button class="boton primario" data-nav data-listo>Listo</button>' +
        '</div>' +
        '</div>' +
        '<div class="reordenar-panel-ayuda">' +
        '<h3>Controles</h3>' +
        '<div class="ayuda-item"><span class="k">[ OK ]</span><span><strong>Seleccionar</strong> para mover / <strong>Soltar</strong></span></div>' +
        '<div class="ayuda-item"><span class="k">[ ▲ / ▼ ]</span><span><strong>Subir o bajar</strong> la sección seleccionada</span></div>' +
        '<div class="ayuda-item"><span class="k">[ ► ]</span><span><strong>Mostrar / Ocultar</strong> sección</span></div>' +
        '<div class="ayuda-item"><span class="k">[ ATRÁS ]</span><span>Soltar selección o volver a Ajustes</span></div>' +
        '</div>' +
        '</div>' +
        '</div>',
    );

    marco.querySelectorAll<HTMLElement>('[data-item-reordenar]').forEach((el) => {
      const clave = el.getAttribute('data-item-reordenar') || '';
      el.addEventListener('click', () => {
        if (enganchado === clave) {
          enganchado = null;
        } else {
          enganchado = clave;
        }
        dibujar(clave);
      });
    });

    const rest = marco.querySelector<HTMLElement>('[data-restablecer]');
    if (rest) {
      rest.addEventListener('click', () => {
        enganchado = null;
        guardarAjustes({ ordenMenu: [], ocultos: [] });
        dibujar();
      });
    }

    const listo = marco.querySelector<HTMLElement>('[data-listo]');
    if (listo) {
      listo.addEventListener('click', () => {
        pantallaAjustes('pantalla');
      });
    }

    const objetivoFoco = focoClave
      ? marco.querySelector<HTMLElement>('[data-item-reordenar="' + focoClave + '"]')
      : marco.querySelector<HTMLElement>('.reordenar-lista [data-nav]');
    enfocar(objetivoFoco);

    alPulsar((tecla: number) => {
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
        if (enganchado) {
          const clave = enganchado;
          enganchado = null;
          dibujar(clave);
          return true;
        }
        pantallaAjustes('pantalla');
        return true;
      }

      if (enganchado) {
        if (tecla === TECLA.ARRIBA) {
          mover(enganchado, -1);
          return true;
        }
        if (tecla === TECLA.ABAJO) {
          mover(enganchado, 1);
          return true;
        }
        if (tecla === TECLA.ENTRAR) {
          const clave = enganchado;
          enganchado = null;
          dibujar(clave);
          return true;
        }
        if (tecla === TECLA.IZQUIERDA || tecla === TECLA.DERECHA) {
          return true;
        }
        return true;
      }

      const focoActual = actual();
      const claveFoco = focoActual?.getAttribute('data-item-reordenar');
      if (claveFoco) {
        if (tecla === TECLA.DERECHA) {
          alternarOculto(claveFoco);
          return true;
        }
      }

      return false;
    });
  };

  dibujar();
}

/* ------------------------------------------------------------- conexión */

function pantallaSimple(contenido: string) {
  window.clearTimeout(esperaCargando);
  vistaPintada = '';
  window.clearInterval(temporizadorHeroe);
  marco.innerHTML = '<div class="marco"><div class="centrado"><div class="interior">' + contenido + '</div></div></div>';
  indexar();
}

/*
 * Cada vez que se abre esta pantalla se invalida el sondeo de la anterior: si
 * no, «Reintentar» o volver atrás dejaban sondeos vivos que podían cambiar de
 * usuario a destiempo.
 */
let generacionEmparejado = 0;

async function pantallaConexion() {
  const gen = ++generacionEmparejado;
  // Con sesión abierta es que se viene de «Cambiar de usuario»: la sesión no
  // se suelta hasta entrar con otro perfil, y Atrás vuelve a la app.
  const cambiando = !!token();
  let perfiles: { id: number; name: string; has_pin: number; pin_len?: number | null }[] = [];
  let codigoActual = '';
  const dibujar = (codigo: string | null, estado: string, url?: string) => {
    pantallaSimple(
      '<h1 class="marca">Media Watch</h1>' +
        (codigo
          ? '<p class="sub">Apunta con la cámara del móvil a este código.<br>Se empareja solo, no hay que escribir nada.</p>' +
            (url ? '<div class="qr"><img src="' + esc(imagen.qr(url)) + '" alt=""></div>' : '') +
            '<p class="sub" style="margin-top:22px;font-size:22px">O escribe <b>' + codigo + '</b> en Ajustes → Biblioteca → Emparejar televisión</p>'
          : '<p class="sub">' + esc(estado) + '</p>') +
        (codigo && perfiles.length
          ? '<div class="perfiles">' +
            perfiles.map((p) => '<button class="boton" data-nav data-perfil="' + p.id + '">' + esc(p.name) + (p.has_pin ? ' (PIN)' : '') + '</button>').join('') +
            '</div>'
          : '') +
        '<div><button class="boton primario" data-nav data-reintentar>Reintentar</button>' +
        '<button class="boton" data-nav data-cambiar>Cambiar servidor</button></div>' +
        '<p class="pie">Servidor: ' + esc(servidor()) + '</p>',
    );
    const r = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (r) r.addEventListener('click', () => void pantallaConexion());
    marco.querySelectorAll<HTMLElement>('[data-perfil]').forEach((el) => {
      el.addEventListener('click', () => {
        const p = perfiles.find((x) => String(x.id) === el.getAttribute('data-perfil'));
        if (p) pantallaPinEmparejar(p, codigoActual);
      });
    });
    const c = marco.querySelector<HTMLElement>('[data-cambiar]');
    if (c) c.addEventListener('click', () => pantallaServidor());
    enfocar(enfocables()[0]);
    alPulsar((t) => {
      if (cambiando && (t === TECLA.ATRAS || t === TECLA.ESCAPE)) {
        generacionEmparejado++;
        void pantallaPortada();
        return true;
      }
      return false;
    });
  };

  dibujar(null, 'Conectando…');

  try {
    // 24 bytes al azar, solo en memoria de esta pantalla: es lo que impide que otro recoja el token de esta tele.
    const bytes = new Uint8Array(24);
    window.crypto.getRandomValues(bytes);
    const secreto = Array.prototype.map.call(bytes, (b: number) => ('0' + b.toString(16)).slice(-2)).join('');
    const inicio = await api.iniciarEmparejado(secreto);
    codigoActual = inicio.code;
    perfiles = await api.perfiles().then((r) => r.users).catch(() => []);
    dibujar(inicio.code, '', inicio.url);

    const desde = Date.now();
    const sondear = async () => {
      if (gen !== generacionEmparejado) return;
      if (Date.now() - desde > inicio.expiresInSeconds * 1000) {
        dibujar(null, 'El código ha caducado. Pulsa Reintentar para generar otro.');
        return;
      }
      try {
        const estado = await api.comprobarEmparejado(inicio.code, secreto);
        if (estado.paired && estado.token) {
          guardarToken(estado.token);
          void arrancar();
          return;
        }
      } catch (e) {
        /* aún sin emparejar */
      }
      setTimeout(() => void sondear(), 2000);
    };
    setTimeout(() => void sondear(), 2000);
  } catch (e) {
    dibujar(null, 'No se encuentra el servidor. Comprueba que el HTPC está encendido.');
  }
}

/*
 * PIN con teclado en pantalla: los mandos de ahora no traen números. Si el
 * servidor sabe cuántas cifras tiene (`pin_len`, se aprende la primera vez que
 * se acierta), se entra solo al teclear la última: un único intento, así que
 * el freno de cinco fallos no se resiente. Si no lo sabe, con «Entrar».
 *
 * Se pinta una vez y al teclear solo se cambian los puntos: repintar entero
 * movía el foco a la primera tecla en cada cifra.
 */
function pantallaPinEmparejar(perfil: { id: number; name: string; has_pin: number; pin_len?: number | null }, codigo: string) {
  let valor = '';
  let enviando = false;
  const largo = perfil.pin_len && perfil.pin_len > 0 ? perfil.pin_len : 0;

  const puntos = () => {
    const caja = marco.querySelector<HTMLElement>('[data-puntos-pin]');
    if (!caja) return;
    const total = largo || valor.length;
    let html = '';
    for (let i = 0; i < total; i++) html += '<i' + (i < valor.length ? ' class="lleno"' : '') + '></i>';
    caja.innerHTML = html;
  };

  const aviso = (texto: string) => {
    const p = marco.querySelector<HTMLElement>('[data-aviso-pin]');
    if (p) p.textContent = texto;
  };

  const enviar = () => {
    if (enviando) return;
    enviando = true;
    api
      .emparejarConPin(codigo, perfil.id, valor)
      .then(() => pantallaSimple('<h1 class="marca">Media Watch</h1><p class="sub">Entrando como ' + esc(perfil.name) + '…</p>'))
      .catch((e) => {
        enviando = false;
        valor = '';
        puntos();
        const m = e && (e as Error).message ? (e as Error).message : '';
        aviso(/intentos/i.test(m) ? m : 'PIN incorrecto o código caducado. Vuelve a intentarlo.');
      });
  };

  const anadir = (cifra: string) => {
    if (enviando || valor.length >= 12) return;
    valor += cifra;
    aviso('');
    puntos();
    if (largo && valor.length === largo) enviar();
  };

  const borrar = () => {
    if (enviando) return;
    valor = valor.slice(0, -1);
    puntos();
  };

  if (!perfil.has_pin) {
    enviar();
    return;
  }

  const tecla = (atributo: string, texto: string, clase = '') =>
    '<button class="tecla' + clase + '" data-nav ' + atributo + '>' + texto + '</button>';
  pantallaSimple(
    '<h1 class="marca">' + esc(perfil.name) + '</h1>' +
      '<p class="sub">' + (largo ? 'Escribe tu PIN.' : 'Escribe tu PIN y pulsa «Entrar».') + '</p>' +
      '<div class="puntos-pin" data-puntos-pin></div>' +
      '<div class="teclado-pin">' +
      ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((c) => tecla('data-cifra="' + c + '"', c)).join('') +
      tecla('data-borrar', 'Borrar', ' texto') +
      tecla('data-cifra="0"', '0') +
      tecla('data-entrar', 'Entrar', ' texto') +
      '</div>' +
      '<p class="sub" data-aviso-pin></p>' +
      '<div><button class="boton" data-nav data-volver>Volver</button></div>',
  );
  puntos();
  marco.querySelectorAll<HTMLElement>('[data-cifra]').forEach((el) => {
    el.addEventListener('click', () => anadir(el.getAttribute('data-cifra') || ''));
  });
  const b = marco.querySelector<HTMLElement>('[data-borrar]');
  if (b) b.addEventListener('click', borrar);
  const en = marco.querySelector<HTMLElement>('[data-entrar]');
  if (en) en.addEventListener('click', () => { if (valor.length > 0) enviar(); });
  const v = marco.querySelector<HTMLElement>('[data-volver]');
  if (v) v.addEventListener('click', () => void pantallaConexion());
  enfocar(marco.querySelector<HTMLElement>('[data-cifra="1"]'));

  alPulsar((t) => {
    // Los números del mando, en los que los tengan, siguen valiendo.
    if (t >= 48 && t <= 57) {
      anadir(String(t - 48));
      return true;
    }
    if (t === TECLA.ATRAS || t === TECLA.ESCAPE) {
      if (valor.length === 0) void pantallaConexion();
      else borrar();
      return true;
    }
    return false;
  });
}

function pantallaServidor() {
  let valor = quitarEsquema(servidor());
  const volverA = () => (token() ? pantallaAjustes('sistema') : void pantallaConexion());
  const CARACTERES = 'abcdefghijklmnopqrstuvwxyz0123456789.-:'.split('');

  // Se pinta una vez y al teclear solo cambia la caja: repintar entero devolvía el foco a la primera tecla.
  const caja = () => {
    const c = marco.querySelector<HTMLElement>('[data-entrada-servidor]');
    if (c) c.textContent = (urlServidor(valor || 'a').indexOf('http://') === 0 ? 'http://' : 'https://') + valor;
  };
  const anadir = (c: string) => { if (valor.length < 80) { valor += c; caja(); } };
  const borrar = () => { valor = valor.slice(0, -1); caja(); };

  pantallaSimple(
    '<h1 class="marca">Dirección del servidor</h1>' +
      '<p class="sub">Una IP va por http; un nombre con letras, por https.</p>' +
      '<div class="entrada" data-entrada-servidor></div>' +
      '<div class="teclado">' +
      CARACTERES.map((c) => '<button class="tecla" data-nav data-car="' + c + '">' + c + '</button>').join('') +
      '<button class="tecla ancha" data-nav data-borrar>borrar</button>' +
      '</div>' +
      '<div><button class="boton primario" data-nav data-guardar>Guardar</button>' +
      '<button class="boton" data-nav data-volver>Volver</button></div>',
  );
  caja();
  marco.querySelectorAll<HTMLElement>('[data-car]').forEach((el) => {
    el.addEventListener('click', () => anadir(el.getAttribute('data-car') || ''));
  });
  const bo = marco.querySelector<HTMLElement>('[data-borrar]');
  if (bo) bo.addEventListener('click', borrar);
  const g = marco.querySelector<HTMLElement>('[data-guardar]');
  if (g) {
    g.addEventListener('click', () => {
      if (!valor) return;
      guardarServidor(urlServidor(valor));
      void arrancar();
    });
  }
  const v = marco.querySelector<HTMLElement>('[data-volver]');
  if (v) v.addEventListener('click', volverA);
  enfocar(marco.querySelector<HTMLElement>('[data-car="a"]'));

  alPulsar((tecla) => {
    if (tecla >= 48 && tecla <= 57) { anadir(String(tecla - 48)); return true; }
    if (tecla >= 65 && tecla <= 90) { anadir(String.fromCharCode(tecla + 32)); return true; }
    if (tecla === 190 || tecla === 110) { anadir('.'); return true; }
    if (tecla === 189 || tecla === 109) { anadir('-'); return true; }
    if (tecla === 186 || tecla === 59) { anadir(':'); return true; }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      if (valor.length === 0) {
        volverA();
        return true;
      }
      borrar();
      return true;
    }
    return false;
  });
}

/* -------------------------------------------------------------- arranque */

/*
 * El móvil como mando.
 *
 * Cada dos segundos se pregunta al servidor si el móvil ha mandado algo, desde
 * cualquier pantalla: un texto para buscar —escribir «El halcón maltés» con
 * las flechas son cuarenta pulsaciones— o «ver esto en la tele», que arranca
 * el reproductor donde el móvil lo dejó. Es lo que hace Chromecast, pero con
 * esta aplicación de receptor, que es lo que tiene una Samsung sin Google Cast.
 *
 * Mientras se ve algo no se pregunta: el servidor guarda la orden dos minutos
 * y se recoge al salir del reproductor. Si el servidor no contesta no pasa
 * nada y no se avisa: esto es un añadido.
 */
function despacharTeclaVirtual(tecla: string) {
  const mapa: Record<string, number> = {
    arriba: TECLA.ARRIBA,
    abajo: TECLA.ABAJO,
    izquierda: TECLA.IZQUIERDA,
    derecha: TECLA.DERECHA,
    ok: TECLA.ENTRAR,
    atras: TECLA.ATRAS,
    play_pause: TECLA.PLAY_PAUSA,
  };
  const codigo = mapa[tecla];
  if (!codigo) return;
  const evt = new KeyboardEvent('keydown', { keyCode: codigo, which: codigo, bubbles: true, cancelable: true });
  Object.defineProperty(evt, 'keyCode', { get: () => codigo });
  Object.defineProperty(evt, 'which', { get: () => codigo });
  document.dispatchEvent(evt);
}

/*
 * El servidor entrega cada aviso UNA vez a quien pregunte. Había un segundo sondeo dentro del reproductor y este se los
 * llevaba sin enseñarlos (mensajes, «para» y el aviso de reinicio casi nunca se veían): ahora solo pregunta este.
 */
let alPararDesdeAviso: ((motivo: string | null) => void) | null = null;

let escuchandoAlMovil = false;
function escucharAlMovil() {
  // `arrancar` se repite al emparejar o cambiar de servidor: sin esto, cada vez quedaba otro sondeo más.
  if (escuchandoAlMovil) return;
  escuchandoAlMovil = true;
  /*
   * Consulta en espera (`espera=1`): el servidor la sostiene hasta 8 s y contesta en cuanto hay algo, y aquí se vuelve
   * a preguntar enseguida. Antes se preguntaba cada 1,2 s y cada tecla del mando del móvil tardaba eso en notarse.
   * Una sola consulta a la vez: con el servidor caído no se amontonan, se espera 3 s entre intentos.
   */
  let ordenDelMovil: { orden: { itemId: number; fileId: number; episodeId: number | null; position: number }; cuando: number } | null = null;
  let busquedaDelMovil: string | null = null;
  const consultar = () => {
    if (!token()) { window.setTimeout(consultar, 2000); return; }
    let siguiente = 150;
    api
      .mando()
      .then((r) => {
        // Con el límite diario agotado el servidor manda «parar» en CADA consulta y sin esperar: fuera del reproductor no
        // hay nada que parar, y enseñarlo repetiría el aviso sin parar.
        if (r.parar) {
          siguiente = 1200;
          if (alPararDesdeAviso) alPararDesdeAviso(r.mensaje);
        } else if (r.mensaje) {
          aviso('Mensaje: ' + r.mensaje);
        }
        const teclas = r.teclas && r.teclas.length ? r.teclas : r.tecla ? [r.tecla] : [];
        // Un respiro entre una y otra: un «ok» abre una pantalla y la siguiente flecha ya debe caer en ella.
        teclas.forEach((t, i) => window.setTimeout(() => despacharTeclaVirtual(t), i * 120));
        /*
         * El servidor entrega la orden UNA vez: si llega viendo otra cosa (o junto a teclas) se guarda aquí y se abre al
         * salir del reproductor. Antes se tiraba y el móvil decía «lo recoge al salir» (03/12/2026). Caduca a 30 min.
         */
        if (r.reproducir) {
          ordenDelMovil = { orden: r.reproducir, cuando: Date.now() };
          if (document.body.classList.contains('viendo')) aviso('Desde el móvil: se abrirá al salir del vídeo');
        }
        if (r.buscar) busquedaDelMovil = r.buscar;
        if (teclas.length || document.body.classList.contains('viendo')) return;
        if (ordenDelMovil && Date.now() - ordenDelMovil.cuando > 30 * 60_000) ordenDelMovil = null;
        if (ordenDelMovil) {
          const o = ordenDelMovil.orden;
          ordenDelMovil = null;
          busquedaDelMovil = null;
          aviso('Desde el móvil: reproduciendo…');
          api
            .ficha(o.itemId)
            .then((ficha) => pantallaReproductor(ficha, o.fileId, o.episodeId, o.position))
            .catch(() => aviso('No se pudo abrir lo que mandó el móvil'));
          return;
        }
        if (busquedaDelMovil) {
          const texto = busquedaDelMovil;
          busquedaDelMovil = null;
          aviso('Desde el móvil: «' + texto + '»');
          pantallaBuscar(texto);
        }
      })
      .catch(() => { siguiente = 3000; })
      .then(() => { window.setTimeout(consultar, siguiente); });
  };
  consultar();
}

/*
 * Pantalla de arranque (#arranque en index.html): se queda al menos 0,9 s para que el logo llegue a verse entero y se
 * funde al tener la primera pantalla. Con tope de 10 s por si algo no llega a contestar.
 */
const inicioArranque = Date.now();
function quitarArranque() {
  const capa = document.getElementById('arranque');
  if (!capa || capa.classList.contains('fuera')) return;
  window.setTimeout(() => {
    capa.classList.add('fuera');
    window.setTimeout(() => { if (capa.parentElement) capa.parentElement.removeChild(capa); }, 500);
  }, Math.max(0, 900 - (Date.now() - inicioArranque)));
}
window.setTimeout(quitarArranque, 10_000);

/**
 * Trae la portada de verdad después de pintar la guardada. Si nadie ha tocado el mando se cambia en el sitio; si ya se está
 * moviendo, se deja lista para la próxima vez que se vuelva al inicio. Sin servidor, lo dice una vez y sigue intentándolo.
 */
async function refrescarPortada(avisado = false): Promise<void> {
  const turno = turnoPantalla;
  const tecla = ultimaTecla;
  try {
    const [b, datos] = await Promise.all([api.bibliotecas(), api.portada()]);
    bibliotecas = b;
    portadaGuardada = { datos, cuando: Date.now() };
    guardarPortada(localStorage, datos, b);
    publicarVistaPrevia(datos.rows);
    if (turno === turnoPantalla && tecla === ultimaTecla) void pantallaPortada(true);
    if (avisado) aviso(tr('Ya hay conexión con el servidor', 'Connected to the server'));
  } catch (e) {
    if ((e as { status?: number }).status === 401) {
      olvidarToken();
      void pantallaConexion();
      return;
    }
    if (!avisado) aviso(tr('El servidor no contesta. Reintentando…', 'The server is not responding. Retrying…'));
    window.setTimeout(() => void refrescarPortada(true), 6000);
  }
}

async function arrancar() {
  if (!token()) {
    quitarArranque();
    void pantallaConexion();
    return;
  }
  // Con una portada guardada se pinta al momento y se refresca por detrás; sin ella, como siempre.
  const deAntes = leerPortada<DatosPortada, typeof bibliotecas>(localStorage);
  if (deAntes) {
    bibliotecas = deAntes.bibliotecas;
    portadaGuardada = { datos: deAntes.datos, cuando: Date.now() };
  } else {
    try {
      bibliotecas = await api.bibliotecas();
    } catch (e) {
      bibliotecas = [];
    }
  }
  // Solo el administrador borra: a los demás no se les enseña el botón.
  api.yo().then((u) => {
    soyAdmin = u.is_admin === 1;
    perfilInfantil = Boolean(u.kid_ratings && u.kid_ratings.length > 0);
  }).catch(() => undefined);
  pantallaPortada(Boolean(deAntes)).then(() => {
    quitarArranque();
    if (deAntes) void refrescarPortada();
    // Filas en el menú de la tele (ver vista-previa.ts) con lo que ya trajo la portada.
    if (portadaGuardada) publicarVistaPrevia(portadaGuardada.datos.rows);
    // Abierta desde una carátula del menú de la tele: a su ficha.
    const desdeMenu = itemDeLaVistaPrevia();
    if (desdeMenu) void pantallaFicha(desdeMenu);
  }, quitarArranque);
  // Con la app ya abierta, la carátula llega por este evento (eden_resume en config.xml).
  window.addEventListener('appcontrol', () => {
    const id = itemDeLaVistaPrevia();
    if (id && !document.body.classList.contains('viendo')) void pantallaFicha(id);
  });
  escucharAlMovil();
}

/* ------------------------------------------------------- salvapantallas */

/*
 * Fondos de la biblioteca, en pausa o en el menú, con tiempos distintos a
 * propósito: en pausa alguien se ha levantado un momento, así que el margen
 * por defecto es mayor (5 min) que en el menú (2 min), donde no hay nada que
 * perder por entrar antes. Vale cualquier pantalla que no sea el reproductor
 * —portada, rejilla, ficha, buscar, ajustes—: si llevas dos minutos sin tocar
 * el mando, ya no estás leyendo nada.
 *
 * Los fondos son los que ya trajo la portada (`portadaGuardada`): no hace
 * falta pedirle nada nuevo al servidor, y con 1.802 títulos con fanart en la
 * biblioteca, lo que ya está cargado en memoria (héroe + todas las filas) da
 * de sobra para no repetir en una sesión larga.
 */
let capaSalva: HTMLElement | null = null;
let cicloSalva = 0;
let ultimaActividad = Date.now();
let fondosSalva: { id: number; title: string; usePoster?: boolean }[] = [];
let indiceSalva = -1;
let ladoASalva = true;
const INTERVALO_SALVA_MS = 14_000;

function fondosParaSalva(): { id: number; title: string; usePoster?: boolean }[] {
  if (!portadaGuardada) return [];
  const vistos = new Set<number>();
  const salida: { id: number; title: string; usePoster?: boolean }[] = [];
  const candidatos = portadaGuardada.datos.hero.concat(...portadaGuardada.datos.rows.map((r) => r.items));
  for (const t of candidatos) {
    if (perfilInfantil && t.kind !== 'movie') continue;
    if (t.has_fanart && !vistos.has(t.id)) {
      vistos.add(t.id);
      salida.push({ id: t.id, title: t.title });
    } else if (perfilInfantil && t.has_poster && !vistos.has(t.id)) {
      vistos.add(t.id);
      salida.push({ id: t.id, title: t.title, usePoster: true });
    }
  }
  // Al azar, no el orden de la portada: si no, cada sesión larga ve la misma secuencia.
  for (let i = salida.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [salida[i], salida[j]] = [salida[j], salida[i]];
  }
  return salida;
}

/** Cambia al siguiente fondo con un cruce suave; el que entra hace un zoom lento. */
function avanzarSalva() {
  if (!capaSalva || !fondosSalva.length) return;
  indiceSalva = (indiceSalva + 1) % fondosSalva.length;
  const t = fondosSalva[indiceSalva];
  const entra = capaSalva.querySelector<HTMLImageElement>(ladoASalva ? '[data-salva-a]' : '[data-salva-b]')!;
  const sale = capaSalva.querySelector<HTMLImageElement>(ladoASalva ? '[data-salva-b]' : '[data-salva-a]')!;
  const titulo = capaSalva.querySelector<HTMLElement>('[data-salva-titulo]')!;
  ladoASalva = !ladoASalva;
  entra.classList.remove('activa');
  entra.onload = () => {
    void entra.offsetWidth; // reinicia la animación de zoom del CSS
    entra.classList.add('activa');
    sale.classList.remove('activa');
    titulo.textContent = t.title;
  };
  entra.src = t.usePoster ? imagen.poster(t.id, 600) : imagen.fondo(t.id, 1920);
}

function mostrarSalvapantallas() {
  if (capaSalva) return;
  fondosSalva = fondosParaSalva();
  if (fondosSalva.length < 2) return; // recién arrancado, sin portada cargada todavía
  indiceSalva = -1;
  ladoASalva = true;
  const div = document.createElement('div');
  div.className = 'salva';
  div.innerHTML =
    '<img class="salva-img" data-salva-a alt="">' +
    '<img class="salva-img" data-salva-b alt="">' +
    '<div class="salva-velo"></div>' +
    '<div class="salva-titulo" data-salva-titulo></div>';
  document.body.appendChild(div);
  capaSalva = div;
  avanzarSalva();
  cicloSalva = window.setInterval(avanzarSalva, INTERVALO_SALVA_MS);
}

function ocultarSalvapantallas() {
  if (!capaSalva) return;
  window.clearInterval(cicloSalva);
  capaSalva.remove();
  capaSalva = null;
}

// Captura, no burbuja: así se adelanta a cualquier pantalla y, si el
// salvapantallas está encendido, se traga la tecla entera — la que lo quita
// no debe además activar el botón que tuviera el foco debajo.
document.addEventListener('keydown', (e) => {
  ultimaActividad = Date.now();
  if (capaSalva) {
    e.preventDefault();
    e.stopImmediatePropagation();
    ocultarSalvapantallas();
  }
}, true);

window.setInterval(() => {
  if (capaSalva) return;
  const aj = ajustes();
  const inactivoMin = (Date.now() - ultimaActividad) / 60_000;
  const enPausa = reproductorActivo !== null && reproductorActivo.estado() === 'PAUSED';
  const enMenu = !enPausa && !document.body.classList.contains('viendo');
  if (enPausa && aj.salvaPausa > 0 && inactivoMin >= aj.salvaPausa) mostrarSalvapantallas();
  else if (enMenu && aj.salvaMenu > 0 && inactivoMin >= aj.salvaMenu) mostrarSalvapantallas();
}, 5_000);

cargarAjustes();
iniciarNavegacion();
// Qué apps hay instaladas: hace falta para ofrecer «abrir Movistar+» solo
// cuando esa app existe de verdad. La tele tarda un momento en contestar.
cargarAppsInstaladas();

/*
 * En una tele no hay consola que abrir. Un fallo suelto se traduce en que algo
 * deja de responder sin decir nada, y desde el sofa no hay manera de saber si
 * se ha roto la aplicacion, el servidor o la red. Estos dos avisos convierten
 * ese silencio en una linea en pantalla, que es lo unico que hace falta para
 * saber por donde mirar.
 */
avisarDeFallos((mensaje) => { apuntar('fallo al pulsar: ' + mensaje); aviso('Fallo al pulsar: ' + mensaje); });
window.addEventListener('error', (e) => {
  const donde = e.filename ? ' (' + String(e.filename).split('/').pop() + ':' + e.lineno + ')' : '';
  apuntar('fallo: ' + (e.message || 'desconocido') + donde);
  aviso('Fallo: ' + (e.message || 'desconocido') + donde);
});
window.addEventListener('unhandledrejection', (e) => {
  const razon = (e as PromiseRejectionEvent).reason;
  apuntar('fallo sin atender: ' + ((razon && (razon as Error).message) || String(razon)));
  aviso('Fallo sin atender: ' + ((razon && (razon as Error).message) || String(razon)));
});

/*
 * Registro técnico hacia el servidor (ver registro.ts): una línea de arranque y envío cada minuto, a los 20 s de
 * arrancar y al volver a primer plano. Con «Enviar informes técnicos» apagado se sigue apuntando en la tele, pero no sale.
 */
function modeloTele(): string {
  try {
    const w = window as unknown as { webapis?: { productinfo?: { getRealModel?: () => string; getFirmware?: () => string } } };
    const pi = w.webapis && w.webapis.productinfo;
    if (pi && pi.getRealModel) return pi.getRealModel() + (pi.getFirmware ? ' fw ' + pi.getFirmware() : '');
  } catch (e) { /* sin productinfo */ }
  return navigator.userAgent.slice(0, 60);
}
const dispositivoTele = infoPlataforma() + ' · ' + modeloTele();
const enviarSiToca = () => { if (ajustes().informes) void enviarRegistro(VERSION_APP, dispositivoTele); };
apuntar('arranque ' + VERSION_APP + ' · ' + dispositivoTele + ' · ' + window.innerWidth + 'x' + window.innerHeight + ' · servidor ' + servidor());
window.setTimeout(enviarSiToca, 20_000);
window.setInterval(enviarSiToca, 60_000);
document.addEventListener('visibilitychange', () => {
  apuntar(document.visibilityState === 'hidden' ? 'a segundo plano' : 'vuelve a primer plano');
  // La música de la ficha no debe seguir sonando encima de otra app; al volver, sigue si la ficha sigue ahí.
  if (audioTema) {
    if (document.visibilityState === 'hidden') audioTema.pause();
    else audioTema.play().catch(() => undefined);
  }
  if (document.visibilityState === 'visible') window.setTimeout(enviarSiToca, 3000);
});

// El menú se abre y cierra según dónde esté el foco; la navegación ya lo ha
// movido cuando llega este manejador, porque se registró antes.
document.addEventListener('keydown', () => setTimeout(ajustarMenu, 0));

void arrancar();
