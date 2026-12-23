/* Reproductor: reintentos y panel de error. */
import { alPulsar, TECLA } from './nav.ts';
import { apuntar } from './registro.ts';
import { posicionDeReintento, pasarAConvertir } from './reintento.ts';
import { marco } from './comun.ts';
import { seleccion } from './pistas.ts';
import type { PiezasErrores, Video } from './video-tipos.ts';

export function piezasErrores(vid: Video): PiezasErrores {
  const { cargando, quitarPortadaArranque } = vid;

  function tratarError(mensaje: string) {
    cargando.style.display = 'none';
    quitarPortadaArranque(false);
    if (vid.cerrado) return;
    vid.reproductor.cerrar();
    const donde = posicionDeReintento(vid.destinoSalto, vid.reproductor.tiempo(), vid.ultimaPosBuena);

    const quitarCapaError = () => {
      window.clearTimeout(vid.temporizadorReintento);
      if (vid.capaError && vid.capaError.parentElement) {
        vid.capaError.parentElement.removeChild(vid.capaError);
        vid.capaError = null;
      }
      alPulsar(vid.manejarTeclas);
    };

    const reintentarYa = (convertirAhora = true) => {
      quitarCapaError();
      cargando.style.display = 'block';
      cargando.textContent = 'Cargando…';
      // Si falló en crudo, reintentar por tubería (ffmpeg convierte el audio):
      // AVPlay puede rechazar ficheros con cabeceras AAC no estándar (44.1 kHz,
      // codec_private inflado) que ffmpeg lee sin problema.
      if (!vid.convertir && convertirAhora) {
        vid.convertir = true;
        seleccion.convertir = true;
      }
      vid.abrirFlujo(donde);
    };

    const mostrarPanelError = (motivoError: string, intento: number, maxIntentos: number, sEspera: number, aConvertir = true) => {
      if (!vid.capaError) {
        vid.capaError = document.createElement('div');
        vid.capaError.className = 'capa';
        vid.capaError.innerHTML =
          '<div class="panel"><h3>Error de reproducción</h3>' +
          '<p class="dato" style="color:#f87171;font-size:18px;margin-bottom:14px" data-motivo></p>' +
          '<p class="dato" data-estado></p>' +
          '<button class="linea enfocado" data-reintentar>Reintentar (modo compatibilidad)</button>' +
          '<button class="linea" data-salir>Volver a la ficha</button></div>';
        marco.appendChild(vid.capaError);

        const txtMotivo = vid.capaError.querySelector<HTMLElement>('[data-motivo]');
        if (txtMotivo) txtMotivo.textContent = motivoError;
        const btnReintentar = vid.capaError.querySelector<HTMLElement>('[data-reintentar]');
        if (btnReintentar) btnReintentar.addEventListener('click', () => reintentarYa());
        const btnSalir = vid.capaError.querySelector<HTMLElement>('[data-salir]');
        if (btnSalir) btnSalir.addEventListener('click', () => { quitarCapaError(); vid.salir(); });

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
            else { quitarCapaError(); vid.salir(); }
            return true;
          }
          if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.PARAR) {
            quitarCapaError();
            vid.salir();
            return true;
          }
          return true;
        });
      }
      const txt = vid.capaError.querySelector<HTMLElement>('[data-estado]');
      if (intento <= maxIntentos) {
        if (txt) txt.textContent = `Reintentando${aConvertir ? ' en modo compatibilidad' : ''} (${intento}/${maxIntentos}) en ${sEspera} s…`;
      } else {
        if (txt) txt.textContent = 'No se pudo reproducir tras 4 intentos. Elige una opción:';
      }
    };

    if (vid.reintentos < 4) {
      vid.reintentos++;
      vid.ultimoReintento = Date.now();
      const pausas = [3000, 8000, 15000, 22000];
      const espera = pausas[vid.reintentos - 1] || 10000;
      // Un corte de red se reintenta en el mismo modo; solo un fallo del fichero (o la red que no vuelve) pasa a convertido.
      const aConvertir = pasarAConvertir(mensaje, vid.reintentos);
      apuntar('reintento ' + vid.reintentos + (aConvertir ? ' en modo compatibilidad' : ' en el mismo modo') + ': ' + mensaje);
      mostrarPanelError(mensaje, vid.reintentos, 4, Math.round(espera / 1000), aConvertir);
      window.clearTimeout(vid.temporizadorReintento);
      vid.temporizadorReintento = window.setTimeout(() => reintentarYa(aConvertir), espera);
      return;
    }
    mostrarPanelError(mensaje, 5, 4, 0);
  }

  return { tratarError };
}
