/* Reproductor: qué se hace cuando AVPlay avisa (tiempo, espera, fin, error, subtítulo). */
import { api } from './api.ts';
import { alPulsar } from './nav.ts';
import { Reproductor } from './player.ts';
import { apuntar } from './registro.ts';
import { avisoRapido, esc, marco } from './comun.ts';
import { mostrarAvisoEdad } from './video-aviso-edad.ts';
import type { Video } from './video-tipos.ts';

export function crearReproductor(vid: Video): Reproductor {
  const { quitarPortadaArranque, fileId, ficha, episodeId, osd, cargando, capaSubs } = vid;

  let avisoEdadMostrado = false;
  let ultimoGuardado = 0;
  let ultimaMuestraPos = 0;
  let ultimaInfo = 0;
  let enMarchaDesde = 0;
  return new Reproductor({
    onTiempo: (segundos, duracion) => {
      if (segundos > 0) vid.ultimaPosBuena = segundos;
      if (vid.portadaArranque && vid.reproductor.tiempo() > vid.reproductor.inicioDelFlujo + 0.3) quitarPortadaArranque(true);
      if (vid.abiertoA && vid.reproductor.tiempo() > vid.reproductor.inicioDelFlujo + 0.3) {
        apuntar('en marcha a los ' + (Date.now() - vid.abiertoA) + ' ms, en ' + segundos.toFixed(1) + ' s');
        vid.abiertoA = 0;
        enMarchaDesde = Date.now();
      }
      // Con el vídeo ya asentado, para no quitarle disco al arrancar.
      if (enMarchaDesde && Date.now() - enMarchaDesde > 20000) vid.adelantarCapitulos(segundos);
      // Una muestra por minuto: si la película vuelve al principio sola, se ve en qué segundo iba justo antes.
      if (Date.now() - ultimaMuestraPos > 60000) {
        ultimaMuestraPos = Date.now();
        apuntar('posicion ' + Math.round(segundos) + ' s fichero ' + fileId);
      }
      if (vid.capaError && vid.capaError.parentElement) {
        window.clearTimeout(vid.temporizadorReintento);
        vid.capaError.parentElement.removeChild(vid.capaError);
        vid.capaError = null;
        alPulsar(vid.manejarTeclas);
      }
      if (vid.destinoSalto === null) vid.pintarTiempos(segundos);
      if (!avisoEdadMostrado && segundos >= 0) {
        avisoEdadMostrado = true;
        mostrarAvisoEdad(ficha, marco.querySelector<HTMLElement>('.reproductor') || marco);
      }
      vid.pintarSubExt(segundos);
      const t = duracion || vid.duracionFichero;
      vid.revisarTramo(segundos);

      // Si lleva un minuto largo yendo bien, los cortes de antes ya no cuentan.
      if (vid.reintentos && Date.now() - vid.ultimoReintento > 60000) vid.reintentos = 0;

      if (Date.now() - ultimoGuardado > 15000 && segundos > 5) {
        ultimoGuardado = Date.now();
        const trSub = vid.subOrdinal >= 0 ? vid.infoServidor?.subtitles.filter((s) => s.source === 'embedded')[vid.subOrdinal] : vid.subOrdinal <= -10 ? vid.infoServidor?.subtitles.filter((s) => s.source === 'external')[-(vid.subOrdinal + 10)] : null;
        void vid.guardarPunto({
          itemId: ficha.id, episodeId, position: segundos, duration: t || undefined,
          audio: vid.audioId, subtitle: vid.subOrdinal === -1 ? 'off' : trSub ? trSub.id : 'off'
        }).catch(() => undefined);
      }
      // La pantalla de informacion se repinta cada dos segundos, no cada uno:
      // rehacerla obliga a preguntarle las pistas a AVPlay, y es una llamada
      // nativa que no hace falta repetir mientras solo cambia el reloj.
      if (vid.infoVisible && Date.now() - ultimaInfo > 2000) {
        ultimaInfo = Date.now();
        vid.pintarInfo();
      }
      if (osd.classList.contains('visible') && !vid.enBotones && Date.now() > vid.ocultarEn) osd.classList.remove('visible');
    },
    onBuffer: (esperando) => {
      if (esperando) apuntar('buffer en ' + Math.round(vid.reproductor.tiempo()) + ' s');
      cargando.style.display = esperando ? 'block' : 'none';
    },
    onFin: () => {
      apuntar('fin del flujo en ' + Math.round(vid.reproductor.tiempo()) + ' s de ' + Math.round(vid.duracionFichero) + ' s');
      vid.alTerminar();
    },
    onError: (mensaje) => {
      cargando.style.display = 'none';
      if (vid.cerrado) return;
      apuntar('error de reproduccion fichero ' + fileId + ' a los ' + Math.round(vid.reproductor.tiempo()) + ' s: ' + mensaje);
      // Un 403 (perfil sin permiso o tiempo de hoy agotado) no se arregla reintentando: se pregunta al
      // servidor por qué y, si es eso, se dice y se vuelve a la ficha.
      api.pistas(fileId).then(
        () => vid.tratarError(mensaje),
        (e: Error & { status?: number }) => {
          if (vid.cerrado) return;
          if (e.status === 403) { vid.reproductor.cerrar(); avisoRapido(e.message); vid.salir(); }
          else vid.tratarError(mensaje);
        },
      );
    },
    onSubtitulo: (texto, milisegundos) => {
      window.clearTimeout(vid.temporizadorSub);
      if (vid.subOrdinal < 0) {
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
      vid.temporizadorSub = window.setTimeout(() => { capaSubs.innerHTML = ''; }, dura);
    },
  });
}
