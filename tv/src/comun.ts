/** Lo que usan todas las pantallas: dónde se pinta y utilidades de texto, avisos y formato. */
import { plataformaTV } from './api.ts';

/** Donde se pinta la pantalla de ahora. Cambia al abrir una ficha: la lista de la que se viene se queda debajo (`apartar`). */
export let marco = document.getElementById('app') as HTMLElement;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerMarco = (v: typeof marco) => { marco = v; };
marco.className = 'raiz';

export function reloj(segundos: number): string {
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
export function horaDeFin(segundos: number): string {
  const fin = new Date(Date.now() + segundos * 1000);
  const dos = (n: number) => (n < 10 ? '0' + n : String(n));
  return dos(fin.getHours()) + ':' + dos(fin.getMinutes());
}

/** Los títulos vienen de ficheros del disco: pueden traer comillas o < >. */
export function esc(texto: string | null | undefined): string {
  if (!texto) return '';
  return String(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Los premios llegan de OMDb en inglés («Won 1 Oscar. 19 wins & 22 nominations total»): solo se traducen las palabras fijas. */
export function premiosEnEspanol(texto: string | null | undefined): string {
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

function versionTizen(): string {
  try {
    const sis = (window as unknown as { tizen?: { systeminfo: { getCapability(n: string): string } } }).tizen?.systeminfo;
    return sis ? sis.getCapability('http://tizen.org/feature/platform.version') : '?';
  } catch (e) {
    return '?';
  }
}

export function infoPlataforma(): string {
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

export const iconoAccion = (nombre: string) =>
  '<svg class="icono-accion" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round">' + ACCIONES[nombre] + '</svg>';

/**
 * Botón redondo solo con icono; el nombre sale debajo al enfocarlo. Ocupan un
 * tercio del ancho de los de texto y se siguen leyendo a la distancia del sofá.
 */
export const botonIcono = (atributos: string, nombre: string, rotulo: string, clase = '') =>
  '<button class="boton boton-icono' + clase + '" data-nav ' + atributos + ' aria-label="' + esc(rotulo) + '">' +
  iconoAccion(nombre) + '<span class="rotulo">' + esc(rotulo) + '</span></button>';

export const icono = (nombre: string) =>
  '<svg class="icono" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round"><path d="' + ICONOS[nombre] + '"/></svg>';

export function aviso(mensaje: string) {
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
export function avisoRapido(mensaje: string) {
  const el = document.createElement('div');
  el.className = 'aviso rapido';
  el.textContent = mensaje;
  marco.appendChild(el);
  setTimeout(() => {
    if (el.parentElement) el.parentElement.removeChild(el);
  }, 1800);
}
