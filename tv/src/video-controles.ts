/* Reproductor: la barra, los botones y sus menús pequeños. */
import { ajustes } from './ajustes.ts';
import { tr, t } from './i18n.ts';
import { alPulsar } from './nav.ts';
import { aviso, avisoRapido, esc, horaDeFin, iconoAccion, reloj } from './comun.ts';
import { soyAdmin } from './menu.ts';
import { menuLista, type OpcionLista } from './dialogos.ts';
import type { PiezasControles, Video } from './video-tipos.ts';

export function piezasControles(vid: Video): PiezasControles {
  const { barra, tActual, tTotal, tFin, osd, cajaBotones, episodeId, extra, barraCaja } = vid;

  let timerApagado = 0;

  const pintarTiempos = (segundos: number) => {
    const t = vid.total();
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
    pintarTiempos(vid.destinoSalto !== null ? vid.destinoSalto : vid.reproductor.tiempo());
    osd.classList.add('visible');
    // Cinco segundos y se va todo, disco incluido; en pausa se queda (el
    // reloj del reproductor no avisa y esto no se vuelve a evaluar).
    vid.ocultarEn = Date.now() + 5000;
  };

  const pintarFocoBotones = () => {
    for (let n = 0; n < vid.botones.length; n++) {
      if (vid.enBotones && n === vid.iBoton) vid.botones[n].classList.add('enfocado');
      else vid.botones[n].classList.remove('enfocado');
    }
  };

  // Icono y rótulo del botón: el rótulo solo se ve en el enfocado (como en la ficha) y es el que dice el estado.
  const contenidoBotonOsd = (icono: string, texto: string) =>
    iconoAccion(icono) + '<span class="rotulo">' + esc(texto) + '</span>';
  const refrescarPlay = () => {
    const b = cajaBotones.querySelector<HTMLElement>('[data-accion="play"]');
    if (!b) return;
    const enMarcha = vid.reproductor.reproduciendo();
    const texto = enMarcha ? tr('Pausa', 'Pause') : t('play');
    b.innerHTML = contenidoBotonOsd(enMarcha ? 'pausa' : 'play', texto);
    b.setAttribute('aria-label', texto);
  };

  /** «Capítulos» solo aparece si el fichero los trae; por eso se reconstruye. */
  const construirBotones = () => {
    const enMarcha = vid.reproductor.reproduciendo();
    const lista = [
      { accion: 'atras', icono: 'atras', texto: tr('Retroceder', 'Rewind') },
      { accion: 'play', icono: enMarcha ? 'pausa' : 'play', texto: enMarcha ? tr('Pausa', 'Pause') : t('play') },
      { accion: 'alante', icono: 'alante', texto: tr('Avanzar', 'Forward') },
      { accion: 'audio', icono: 'audio', texto: t('audio') },
      { accion: 'subs', icono: 'subtitulos', texto: t('subtitles') },
      { accion: 'escucha', icono: 'escucha', texto: vid.modoAudio === 'normal' ? tr('Escucha: normal', 'Sound: original') : vid.modoAudio === 'night' ? tr('Escucha: noche', 'Sound: night') : tr('Escucha: voces', 'Sound: voices') },
    ];
    if (vid.infoServidor && vid.infoServidor.chapters && vid.infoServidor.chapters.length > 1) {
      lista.push({ accion: 'capitulos', icono: 'capitulos', texto: tr('Capítulos', 'Chapters') });
    }
    // En series, pasar al siguiente sin esperar a que acabe (con la misma cuenta atrás de siempre).
    if (vid.siguienteEpisodio()) lista.push({ accion: 'siguiente', icono: 'siguiente', texto: tr('Siguiente episodio', 'Next episode') });
    const esSerie = episodeId !== null;
    const skips = vid.infoServidor?.skip || [];
    const introCompleta = skips.some((s) => s.kind === 'intro' && s.confidence >= 100);
    const creditosCompletos = skips.some((s) => s.kind === 'credits' && s.confidence >= 100);
    const todoAl100 = esSerie ? (introCompleta && creditosCompletos) : creditosCompletos;
    if (soyAdmin && !todoAl100 && !extra) lista.push({ accion: 'marcar', icono: 'marcar', texto: tr('Marcar tramo', 'Set markers') });
    const txtDormir = vid.minutosApagado > 0 ? tr('Dormir: ' + vid.minutosApagado + ' min', 'Sleep: ' + vid.minutosApagado + ' min') : tr('Temporizador', 'Sleep timer');
    lista.push({ accion: 'dormir', icono: 'dormir', texto: txtDormir });
    lista.push({ accion: 'info', icono: 'info', texto: tr('Información', 'Info') });

    cajaBotones.innerHTML = lista
      .map((b) => '<button class="boton-osd' + (b.accion === 'play' ? ' principal' : '') + (b.accion === 'dormir' && vid.minutosApagado > 0 ? ' activo' : '') +
        '" data-accion="' + b.accion + '" aria-label="' + esc(b.texto) + '">' + contenidoBotonOsd(b.icono, b.texto) + '</button>')
      .join('');
    vid.botones = [];
    cajaBotones.querySelectorAll<HTMLElement>('[data-accion]').forEach((el) => {
      vid.botones.push(el);
      el.addEventListener('click', () => vid.accionar(el.getAttribute('data-accion')));
    });
    if (vid.iBoton >= vid.botones.length) vid.iBoton = vid.botones.length - 1;
    pintarFocoBotones();
  };

  /** Rayitas en la barra donde empieza cada capítulo, como en un disco. */
  const pintarCapitulos = () => {
    const t = vid.total() || vid.duracionFichero;
    if (!vid.infoServidor || !vid.infoServidor.chapters || vid.infoServidor.chapters.length < 2 || !t) return;
    barraCaja.querySelectorAll('u').forEach((u) => u.parentElement && u.parentElement.removeChild(u));
    let html = '';
    for (const c of vid.infoServidor.chapters) {
      if (c.start <= 0 || c.start >= t) continue;
      html += '<u style="left:' + ((c.start / t) * 100).toFixed(3) + '%"></u>';
    }
    barraCaja.insertAdjacentHTML('beforeend', html);
  };

  /* ------------------------------------------------------------ las pistas */

  /** Dónde abrir el menú pequeño: sobre el botón del OSD que tiene el foco. */
  const anclaMenu = (): number => {
    // offsetLeft y no getBoundingClientRect: este da píxeles de pantalla, que con escala no son los del diseño (1920).
    let x = 0;
    for (let e = vid.enBotones ? vid.botones[vid.iBoton] as HTMLElement | null : null; e; e = e.offsetParent as HTMLElement | null) x += e.offsetLeft;
    return x || 110;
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

    menuLista(tr('Temporizador de apagado', 'Sleep timer'), opciones, vid.minutosApagado, (val: number) => {
      window.clearTimeout(timerApagado);
      vid.minutosApagado = val;
      if (val === 0) {
        avisoRapido(tr('Temporizador desactivado', 'Sleep timer disabled'));
      } else if (val === -1) {
        avisoRapido(tr('Se apagará al terminar la reproducción', 'Will stop at end of video'));
      } else {
        avisoRapido(tr('Apagado en ' + val + ' minutos', 'Sleep in ' + val + ' minutes'));
        timerApagado = window.setTimeout(() => {
          aviso(tr('Temporizador de apagado: pausando reproducción', 'Sleep timer: pausing playback'));
          vid.reproductor.pausar();
        }, val * 60 * 1000);
      }
      construirBotones();
    }, () => alPulsar(vid.manejarTeclas), anclaMenu());
  };

  return { pintarTiempos, mostrar, pintarFocoBotones, refrescarPlay, construirBotones, pintarCapitulos, anclaMenu, menuTemporizadorDormir };
}
