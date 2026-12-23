/* Reproductor: abrir el vídeo en un punto, saltar y volver de segundo plano. */
import { teleLeeAv1, corteLimpio, urlReproduccion } from './api.ts';
import { ajustes } from './ajustes.ts';
import { calcularRectDisplay } from './player.ts';
import { apuntar } from './registro.ts';
import { aviso, horaDeFin, reloj } from './comun.ts';
import { ultimaTecla } from './menu.ts';
import type { PiezasFlujo, Video } from './video-tipos.ts';

export function piezasFlujo(vid: Video): PiezasFlujo {
  const { cargando, fileId, lienzo, capaSubs, fichero, desde, marca, tSalto, botonTramo, tActual, tFin } = vid;

  /** El audio se está reprocesando: el flujo va por tubería de ffmpeg. */
  /*
   * Cuándo la película llega por tubería (ffmpeg) en vez de como fichero:
   * si hay que convertir el audio, si se pide modo noche o voces claras, y
   * también si la pista elegida no es la primera del contenedor: AVPlay
   * cambia de pista con `setSelectTrack` pero deja el audio descuadrado del
   * vídeo, así que el servidor manda la película con esa pista sola, copiada.
   */
  const porTuberia = () => vid.convertir || vid.modoAudio !== 'normal' || vid.audioOrdinal > 0;

  /*
   * Saltar volviendo a pedir la película cortada, en vez de buscar dentro.
   *
   * Medido en la tele: AVPlay no sabe buscar en un MKV servido por HTTP
   * progresivo —`seekTo` contesta `InvalidValuesError` y encima deja la
   * reproducción clavada—, así que en AVPlay todo salto es una reapertura.
   * En el navegador (para desarrollar) sí se puede buscar dentro y se hace,
   * que es instantáneo.
   */
  const saltaReabriendo = () => porTuberia() || vid.reproductor.usaNativo;

  /** Lleva a un punto, por el camino que funcione en este aparato. */
  const llevarA = (segundos: number, modo: 'salto' | 'exacto' = 'exacto') => {
    if (saltaReabriendo()) {
      abrirFlujo(segundos, modo);
      return;
    }
    if (!vid.reproductor.irA(segundos)) {
      aviso('No se pudo saltar: ' + (vid.reproductor.fallo || 'la tele lo rechaza'));
    }
  };

  const total = () => vid.reproductor.duracion() || vid.duracionFichero;

  /* ------------------------------------------------------------- el flujo */

  /*
   * El vídeo copiado solo se puede cortar en un fotograma clave. Pidiendo otro segundo llegaban hasta 10 s de imagen de más y
   * el audio no, y la tele tardaba en juntarlos (con AV1, directamente se cuelga). Por eso se pregunta antes dónde cortar y se
   * abre desde ahí, con el reloj puesto en ese segundo (22/12/2026; en AV1, desde el 14/12). No hace falta desde el principio
   * ni cuando el vídeo se recodifica. `pedidoClave` descarta respuestas viejas si se pulsa otra vez mientras tanto.
   */
  let pedidoClave = 0;
  const abrirFlujo = (desdeSegundos: number, modo: 'reanudar' | 'salto' | 'exacto' = 'reanudar') => {
    const mio = ++pedidoClave;
    const esAv1 = Boolean(vid.infoServidor && vid.infoServidor.video && vid.infoServidor.video.codec === 'av1');
    const seRecodifica = esAv1 && !teleLeeAv1();
    if (saltaReabriendo() && !seRecodifica && desdeSegundos > 1) {
      cargando.style.display = 'block';
      const iba = vid.reproductor.reproduciendo() ? vid.reproductor.tiempo() : undefined;
      void corteLimpio(fileId, desdeSegundos, modo, modo === 'salto' ? iba : undefined).then((corte) => {
        if (mio === pedidoClave && !vid.cerrado) abrirFlujoEn(corte.t, corte.t, corte.colchon);
      });
      return;
    }
    abrirFlujoEn(desdeSegundos, saltaReabriendo() && desdeSegundos > 1 ? Math.floor(desdeSegundos) : 0);
  };

  const abrirFlujoEn = (desdeSegundos: number, desfase: number, colchon = 0) => {
    // El servidor recorta con `-ss` y copia las pistas: el flujo empieza en ese
    // segundo y su reloj interno vuelve a cero, de ahí el desfase.
    apuntar('abre fichero ' + fileId + ' desde ' + Math.round(desdeSegundos) + ' s' + (vid.convertir ? ' convertido' : porTuberia() ? ' por tuberia' : ' directo') + (vid.audioOrdinal ? ' audio ' + vid.audioOrdinal : '') + (vid.modoAudio !== 'normal' ? ' ' + vid.modoAudio : '') + ' · tecla hace ' + Math.round((Date.now() - ultimaTecla) / 1000) + ' s · iba por ' + Math.round(vid.reproductor.tiempo()) + ' s ' + vid.reproductor.estado());
    vid.abiertoA = Date.now();
    vid.reproductor.cerrar();
    lienzo.innerHTML = '';
    cargando.style.display = 'block';
    capaSubs.innerHTML = '';
    const v = vid.infoServidor ? vid.infoServidor.video : null;
    const rect = v
      ? calcularRectDisplay(v.width, v.height, v.dar, v.sar)
      : (fichero && fichero.width && fichero.height ? calcularRectDisplay(fichero.width, fichero.height) : undefined);
    vid.reproductor.abrir(
      urlReproduccion(fileId, porTuberia() ? vid.audioId : undefined, desfase, vid.modoAudio, vid.convertir, colchon > 0),
      lienzo,
      desdeSegundos,
      vid.duracionFichero,
      {
        audio: porTuberia() ? 0 : vid.audioOrdinal,
        subtitulo: vid.subNativo(),
      },
      desfase - colchon,
      rect,
    );
    window.setTimeout(() => {
      vid.refrescarPlay();
      vid.desfasarIncrustada();
    }, 1500);
  };

  // AVPlay pierde el decodificador cuando la app pasa a segundo plano (cambiar
  // de app en la tele). Al volver, dispara onerror y sale "Error de reproducción".
  // Pausar al irse y reabrir al volver lo evita.
  var posAlSuspender = -1;
  var suspendido = false;
  var pausadoAlSuspender = false;
  var manejarVisibilidad = function () {
    if (vid.cerrado) return;
    if (document.visibilityState === 'hidden') {
      var est = vid.reproductor.estado();
      if (est === 'PLAYING' || est === 'PAUSED') {
        pausadoAlSuspender = est === 'PAUSED';
        posAlSuspender = vid.reproductor.tiempo();
        // Cerrar, no pausar: en pausa AVPlay mantenía abierta la conexión con el servidor y el decodificador
        // durante todo el reposo de la tele, y al encender costaba arrancar. Al volver se reabre en la misma posición.
        try { vid.reproductor.cerrar(); } catch (e) { /* ya parado */ }
        suspendido = true;
      }
    } else if (suspendido) {
      suspendido = false;
      var pos = posAlSuspender > 0 ? posAlSuspender : desde;
      window.setTimeout(function () {
        if (vid.cerrado) return;
        // Se dejó en pausa: vuelve en pausa (antes arrancaba sola al regresar de YouTube).
        vid.reproductor.pausarAlEmpezar = pausadoAlSuspender;
        abrirFlujo(pos);
      }, 300);
    }
  };

  /* --------------------------------------------------------------- saltos */

  const aplicarSalto = () => {
    if (vid.destinoSalto === null) return;
    const objetivo = vid.destinoSalto;
    vid.destinoSalto = null;
    marca.style.display = 'none';
    tSalto.textContent = '';
    vid.esconderPrevia();
    llevarA(objetivo, 'salto');
    if (!vid.enBotones && vid.tramoActivo && objetivo >= vid.tramoActivo.start_s && objetivo < vid.tramoActivo.end_s - 1) {
      vid.enTramo = true;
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
    const base = vid.destinoSalto === null ? vid.reproductor.tiempo() : vid.destinoSalto;
    // Si el salto se hace reabriendo, se puede ir a cualquier punto del fichero.
    // Solo cuando se busca DENTRO del flujo hay suelo: el trozo que se está
    // recibiendo empieza donde empieza. Con el suelo puesto siempre, rebobinar
    // después de un salto no pasaba del punto de corte: de 2:43 se iba a 2:36
    // en vez de a 2:13.
    const suelo = saltaReabriendo() ? 0 : vid.reproductor.inicioDelFlujo;
    vid.destinoSalto = Math.max(suelo, Math.min(t > 3 ? t - 3 : t, base + delta));

    const diferencia = vid.destinoSalto - vid.reproductor.tiempo();
    tSalto.textContent = (diferencia >= 0 ? '+' : '−') + reloj(Math.abs(diferencia));
    tActual.textContent = reloj(vid.destinoSalto);
    // La hora de fin también, mientras se elige el salto: saltar diez minutos
    // adelante y ver que se termina diez minutos antes es media gracia de esto.
    if (t && ajustes().horaDeFin) tFin.textContent = 'Termina a las ' + horaDeFin(Math.max(0, t - vid.destinoSalto));
    if (t) {
      marca.style.left = Math.min(100, (vid.destinoSalto / t) * 100) + '%';
      marca.style.display = 'block';
    }
    if (t) vid.mostrarPrevia(vid.destinoSalto, (vid.destinoSalto / t) * 100);
    vid.mostrar();
    window.clearTimeout(vid.temporizadorSalto);
    vid.temporizadorSalto = window.setTimeout(aplicarSalto, 600);
  };

  return { porTuberia, llevarA, total, abrirFlujo, manejarVisibilidad, saltar };
}
