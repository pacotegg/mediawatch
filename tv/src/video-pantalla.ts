/* Reproductor: el armazón de la pantalla. */
import { imagen, type Extra, type Ficha } from './api.ts';
import { esc, marco } from './comun.ts';
import type { PantallaVideo } from './video-tipos.ts';

export function montarPantalla(ficha: Ficha, cabeceraEp: string, extra: Extra | null): PantallaVideo {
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

  return {
    lienzo: marco.querySelector<HTMLElement>('[data-video]')!,
    osd: marco.querySelector<HTMLElement>('[data-osd]')!,
    cargando: marco.querySelector<HTMLElement>('[data-cargando]')!,
    barraCaja: marco.querySelector<HTMLElement>('[data-barra]')!,
    barra: marco.querySelector<HTMLElement>('[data-progreso]')!,
    marca: marco.querySelector<HTMLElement>('[data-marca]')!,
    tActual: marco.querySelector<HTMLElement>('[data-actual]')!,
    tTotal: marco.querySelector<HTMLElement>('[data-total]')!,
    tSalto: marco.querySelector<HTMLElement>('[data-salto]')!,
    tFin: marco.querySelector<HTMLElement>('[data-fin]')!,
    capaSubs: marco.querySelector<HTMLElement>('[data-subtitulos]')!,
    panelInfo: marco.querySelector<HTMLElement>('[data-info]')!,
    cajaBotones: marco.querySelector<HTMLElement>('[data-botones]')!,
    previa: marco.querySelector<HTMLElement>('[data-previa]')!,
    previaFoto: marco.querySelector<HTMLElement>('[data-previa-foto]')!,
    previaHora: marco.querySelector<HTMLElement>('[data-previa-hora]')!,
    botonTramo: marco.querySelector<HTMLElement>('[data-tramo]')!,
  };
}
