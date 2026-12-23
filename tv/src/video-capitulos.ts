/* Reproductor: lista de capítulos y sus fotos. */
import { imagen } from './api.ts';
import { alPulsar, TECLA } from './nav.ts';
import { aviso, esc, marco, reloj } from './comun.ts';
import type { PiezasCapitulos, Video } from './video-tipos.ts';

export function piezasCapitulos(vid: Video): PiezasCapitulos {
  const { fileId, osd, ficha } = vid;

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
      const caps = (vid.infoServidor && vid.infoServidor.chapters) || [];
      while (!vid.cerrado && ocupadas < 2) {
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
    const caps = (vid.infoServidor && vid.infoServidor.chapters) || [];
    if (capitulosAdelantados || caps.length < 2) return;
    capitulosAdelantados = true;
    let n = 0;
    for (let k = 0; k < caps.length; k++) if (segundos >= caps[k].start) n = k;
    fotosCapitulos.pedir(n);
  };

  const menuCapitulos = () => {
    const caps = vid.infoServidor && vid.infoServidor.chapters ? vid.infoServidor.chapters : [];
    if (caps.length < 2) {
      aviso('Este fichero no trae capítulos');
      return;
    }
    const ahora = vid.reproductor.tiempo();
    let actualN = 0;
    for (let n = 0; n < caps.length; n++) if (ahora >= caps[n].start) actualN = n;

    // Ocultar controles OSD (barra, botones, disco) para despejar completamente la pantalla
    osd.classList.remove('visible');
    vid.enBotones = false;
    vid.pintarFocoBotones();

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
      if (puestas[n] || !vid.tira || fotosCapitulos.lista(n)) return;
      puestas[n] = true;
      const t = vid.tira;
      const nTile = vid.miniaturaPara(caps[n].start);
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
        vid.mostrar();
      } else {
        osd.classList.remove('visible');
        vid.enBotones = false;
        vid.pintarFocoBotones();
      }
      alPulsar(vid.manejarTeclas);
    };

    tarjetas.forEach((el, idx) => {
      el.addEventListener('click', () => {
        cerrar(false);
        vid.llevarA(caps[idx].start);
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
        vid.reproductor.alternarPausa();
        vid.refrescarPlay();
        return true;
      }
      if (tecla === TECLA.ENTRAR) {
        cerrar(false);
        vid.llevarA(caps[i].start);
        return true;
      }
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === 461) {
        cerrar(false);
        return true;
      }
      return true;
    });
  };

  return { adelantarCapitulos, menuCapitulos };
}
