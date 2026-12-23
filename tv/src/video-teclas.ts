/* Reproductor: qué hace cada tecla del mando. */
import { TECLA } from './nav.ts';
import type { PiezasTeclas, Video } from './video-tipos.ts';

export function piezasTeclas(vid: Video): PiezasTeclas {
  const { aj, botonTramo, osd } = vid;

  /* -------------------------------------------------------------- teclado */

  const accionar = (accion: string | null) => {
    if (accion === 'atras') vid.saltar(-aj.saltoCorto);
    else if (accion === 'alante') vid.saltar(aj.saltoLargo);
    else if (accion === 'play') { vid.reproductor.alternarPausa(); vid.refrescarPlay(); vid.mostrar(); }
    else if (accion === 'audio') vid.menuAudio();
    else if (accion === 'escucha') vid.menuEscucha();
    else if (accion === 'subs') vid.menuSubtitulos();
    else if (accion === 'capitulos') vid.menuCapitulos();
    else if (accion === 'marcar') vid.menuMarcarTramos();
    else if (accion === 'dormir') vid.menuTemporizadorDormir();
    else if (accion === 'info') vid.alternarInfo();
    else if (accion === 'siguiente') {
      vid.alTerminar(true);
    }
  };

  /** Cualquier flecha aparta el botón de saltar: quien navega no quiere saltar. */
  const soltarTramo = () => {
    if (!vid.enTramo) return;
    vid.enTramo = false;
    botonTramo.classList.remove('enfocado');
  };

  function manejarTeclas(tecla: number): boolean {
    // Las teclas propias del mando funcionan siempre, con los controles a la
    // vista o sin ellos.
    if (tecla === TECLA.PARAR) { vid.salir(); return true; }
    if (tecla === TECLA.REPRODUCIR) { vid.reproductor.reproducir(); vid.refrescarPlay(); vid.mostrar(); return true; }
    if (tecla === TECLA.PAUSA) { vid.reproductor.pausar(); vid.refrescarPlay(); vid.mostrar(); return true; }
    if (tecla === TECLA.PLAY_PAUSA) { vid.reproductor.alternarPausa(); vid.refrescarPlay(); vid.mostrar(); return true; }
    if (tecla === TECLA.AVANZAR) { soltarTramo(); vid.saltar(aj.saltoLargo); return true; }
    if (tecla === TECLA.RETROCEDER) { soltarTramo(); vid.saltar(-aj.saltoCorto); return true; }
    if (tecla === TECLA.INFO) { vid.alternarInfo(); vid.mostrar(); return true; }

    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      if (vid.temporizadorWatchNext) {
        vid.watchNextCancelado = true;
        vid.cerrarWatchNext();
        return true;
      }
      if (vid.infoVisible) { vid.alternarInfo(); return true; }
      if (vid.enTramo) { soltarTramo(); return true; }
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
        vid.enBotones = false;
        vid.pintarFocoBotones();
        osd.classList.remove('visible');
        return true;
      }
      vid.salir();
      return true;
    }

    // Navegación en la tarjeta Watch Next
    if (vid.temporizadorWatchNext) {
      if (tecla === TECLA.IZQUIERDA || tecla === TECLA.DERECHA) {
        vid.watchNextFocoPrimario = !vid.watchNextFocoPrimario;
        vid.pintarFocoWatchNext();
        return true;
      }
      if (tecla === TECLA.ENTRAR) {
        if (vid.watchNextFocoPrimario) {
          vid.cerrarWatchNext();
          vid.saltarTramo();
        } else {
          vid.watchNextCancelado = true;
          vid.cerrarWatchNext();
        }
        return true;
      }
      return true;
    }

    // El botón de saltar cabecera tiene prioridad mientras esté enfocado.
    if (vid.enTramo && tecla === TECLA.ENTRAR) { vid.saltarTramo(); return true; }

    if (vid.enBotones) {
      if (tecla === TECLA.DERECHA) { vid.iBoton = Math.min(vid.botones.length - 1, vid.iBoton + 1); vid.pintarFocoBotones(); vid.mostrar(); return true; }
      if (tecla === TECLA.IZQUIERDA) { vid.iBoton = Math.max(0, vid.iBoton - 1); vid.pintarFocoBotones(); vid.mostrar(); return true; }
      if (tecla === TECLA.ARRIBA) {
        vid.enBotones = false;
        vid.pintarFocoBotones();
        if (vid.tramoActivo && botonTramo.classList.contains('visible')) {
          vid.enTramo = true;
          botonTramo.classList.add('enfocado');
        }
        vid.mostrar();
        return true;
      }
      if (tecla === TECLA.ABAJO) {
        if (vid.infoServidor && vid.infoServidor.chapters && vid.infoServidor.chapters.length >= 2) {
          vid.menuCapitulos();
          return true;
        }
        vid.mostrar();
        return true;
      }
      if (tecla === TECLA.ENTRAR) { accionar(vid.botones[vid.iBoton].getAttribute('data-accion')); return true; }
      vid.mostrar();
      return true;
    }

    if (tecla === TECLA.ARRIBA && vid.tramoActivo && botonTramo.classList.contains('visible')) {
      vid.enTramo = true;
      botonTramo.classList.add('enfocado');
      vid.mostrar();
      return true;
    }

    if (tecla === TECLA.DERECHA) { soltarTramo(); vid.saltar(aj.saltoLargo); return true; }
    if (tecla === TECLA.IZQUIERDA) { soltarTramo(); vid.saltar(-aj.saltoCorto); return true; }
    if (tecla === TECLA.ABAJO) { soltarTramo(); vid.enBotones = true; vid.pintarFocoBotones(); vid.mostrar(); return true; }
    if (tecla === TECLA.ENTRAR) { vid.reproductor.alternarPausa(); vid.refrescarPlay(); vid.mostrar(); return true; }
    vid.mostrar();
    return true;
  }

  return { accionar, manejarTeclas };
}
