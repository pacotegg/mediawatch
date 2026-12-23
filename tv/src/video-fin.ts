/* Reproductor: salir, acabar y encadenar con lo siguiente. */
import { type Ficha, api } from './api.ts';
import { alPulsar, TECLA } from './nav.ts';
import { esc, marco } from './comun.ts';
import { ponerPortadaGuardada, ponerReproductorActivo } from './menu.ts';
import { pantallaFicha } from './ficha.ts';
import { ponerAlPararDesdeAviso } from './main.ts';
import type { PiezasFin, Video } from './video-tipos.ts';
import { pantallaReproductor } from './video.ts';

export function piezasFin(vid: Video): PiezasFin {
  const { extra, alVolver, ficha, episodeId, ep, lienzo, osd } = vid;

  /** Guarda por dónde va: el de un extra es suyo y no toca el de la película. */
  const guardarPunto = (cuerpo: Parameters<typeof api.progreso>[0]) =>
    extra ? api.progresoExtra(extra.id, cuerpo) : api.progreso(cuerpo);

  const salir = () => {
    if (vid.cerrado) return;
    vid.cerrado = true;
    ponerAlPararDesdeAviso(null);
    // La cuenta atrás de «Siguiente episodio» seguía tras salir por «parar», el límite diario o Stop, y al llegar a
    // cero arrancaba el episodio siguiente desde una pantalla que ya no existía.
    window.clearInterval(vid.temporizadorWatchNext);
    vid.temporizadorWatchNext = 0;
    document.removeEventListener('visibilitychange', vid.manejarVisibilidad);
    ponerReproductorActivo(null);
    ponerPortadaGuardada(null);
    window.clearTimeout(vid.temporizadorReintento);
    if (vid.capaError && vid.capaError.parentElement) {
      vid.capaError.parentElement.removeChild(vid.capaError);
      vid.capaError = null;
    }
    window.clearTimeout(vid.temporizadorSalto);
    window.clearTimeout(vid.temporizadorSub);
    const t = vid.reproductor.tiempo();
    vid.reproductor.cerrar();
    const navegar = () => {
      if (alVolver) alVolver();
      else void pantallaFicha(ficha.id);
    };
    if (!vid.marcadoVisto && t > 5) {
      const trSub = vid.subOrdinal >= 0 ? vid.infoServidor?.subtitles.filter((s) => s.source === 'embedded')[vid.subOrdinal] : vid.subOrdinal <= -10 ? vid.infoServidor?.subtitles.filter((s) => s.source === 'external')[-(vid.subOrdinal + 10)] : null;
      let navegado = false;
      const irUnaVez = () => { if (!navegado) { navegado = true; navegar(); } };
      window.setTimeout(irUnaVez, 3000);
      guardarPunto({
        itemId: ficha.id, episodeId, position: t, duration: vid.total() || undefined,
        audio: vid.audioId, subtitle: vid.subOrdinal === -1 ? 'off' : trSub ? trSub.id : 'off'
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
    if (vid.cerrado) return;
    vid.cerrado = true;
    window.clearInterval(vid.temporizadorWatchNext);
    vid.temporizadorWatchNext = 0;
    document.removeEventListener('visibilitychange', vid.manejarVisibilidad);
    ponerReproductorActivo(null);
    vid.marcadoVisto = true;
    ponerPortadaGuardada(null);
    const durTerminar = vid.total() || vid.duracionFichero;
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
      vid.reproductor.cerrar();
      pantallaReproductor(ficha, sig.file_id, sig.id, 0, alVolver, true);
      return;
    }
    const otra = sig ? null : vid.saga;
    const verOtra = () => pantallaReproductor((otra as { ficha: Ficha }).ficha, otra!.fileId, null, otra!.desde, null);
    if (directo && otra) {
      vid.reproductor.cerrar();
      verOtra();
      return;
    }
    if ((!sig || !sig.file_id) && !otra) {
      vid.reproductor.cerrar();
      if (alVolver) alVolver();
      else void pantallaFicha(ficha.id);
      return;
    }
    vid.reproductor.cerrar();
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

  return { guardarPunto, salir, siguienteEpisodio, alTerminar };
}
