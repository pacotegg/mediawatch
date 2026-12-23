/* Reproductor: saltar cabecera y créditos, tarjeta de siguiente episodio y marcado de tramos. */
import { type Ficha, imagen, api, type RangoSalto } from './api.ts';
import { alPulsar } from './nav.ts';
import { aviso, esc, marco, reloj } from './comun.ts';
import { menuLista, type OpcionLista } from './dialogos.ts';
import type { PiezasTramos, Video } from './video-tipos.ts';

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

export function piezasTramos(vid: Video): PiezasTramos {
  const { encadenado, aj, botonTramo, episodeId, fileId } = vid;

  const tramosSaltados: Record<string, boolean> = {};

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
  let creditosDeRespaldo: RangoSalto | null = null;

  const cerrarWatchNext = () => {
    window.clearInterval(vid.temporizadorWatchNext);
    vid.temporizadorWatchNext = 0;
    tarjetaWatchNext.classList.remove('visible');
    tarjetaWatchNext.innerHTML = '';
  };

  const pintarFocoWatchNext = () => {
    const bVer = tarjetaWatchNext.querySelector<HTMLElement>('[data-wn-ver]');
    const bCred = tarjetaWatchNext.querySelector<HTMLElement>('[data-wn-cred]');
    if (bVer && bCred) {
      bVer.className = 'boton-watch-next primario' + (vid.watchNextFocoPrimario ? ' enfocado' : '');
      bCred.className = 'boton-watch-next secundario' + (!vid.watchNextFocoPrimario ? ' enfocado' : '');
    }
  };

  const mostrarWatchNext = (sig: NonNullable<Ficha['episodes']>[number]) => {
    if (vid.watchNextCancelado || vid.temporizadorWatchNext) return;
    cuentaAtrasWatchNext = 12;
    vid.watchNextFocoPrimario = true;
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
        vid.watchNextCancelado = true;
        cerrarWatchNext();
      });
    }

    vid.temporizadorWatchNext = window.setInterval(() => {
      cuentaAtrasWatchNext--;
      if (elCuenta) elCuenta.textContent = String(cuentaAtrasWatchNext);
      if (cuentaAtrasWatchNext <= 0) {
        cerrarWatchNext();
        saltarTramo();
      }
    }, 1000);
  };

  const revisarTramo = (segundos: number) => {
    if (!vid.infoServidor) return;
    const haySiguiente = !!vid.siguienteEpisodio();
    let rangos: RangoSalto[] = vid.infoServidor.skip || [];
    if (haySiguiente && vid.total() > 300 && !rangos.some((r) => r.kind === 'credits')) {
      if (!creditosDeRespaldo) creditosDeRespaldo = { kind: 'credits', start_s: vid.total() - 40, end_s: vid.total(), confidence: 0 };
      rangos = rangos.concat([creditosDeRespaldo]);
    }
    if (!rangos.length) return;
    let dentro: RangoSalto | null = null;
    for (const r of rangos) {
      // «Siguiente episodio» no depende del ajuste de saltar cabecera: se ofrece siempre.
      const maraton = encadenado && aj.modoMaraton && (r.kind === 'intro' || r.kind === 'recap');
      const ofrecer = aj.saltarCabecera || maraton || (r.kind === 'credits' && (haySiguiente || !!vid.saga));
      if (ofrecer && segundos >= r.start_s && segundos < r.end_s - 1 && !tramosSaltados[r.kind + r.start_s]) dentro = r;
    }
    if (dentro === vid.tramoActivo) return;
    vid.tramoActivo = dentro;
    if (!dentro) {
      botonTramo.classList.remove('visible', 'enfocado');
      vid.enTramo = false;
      cerrarWatchNext();
      return;
    }

    // Modo maratón: solo en un episodio encadenado, ni al abrirlo a mano ni al reanudar (ver ajustes.ts).
    if (encadenado && aj.modoMaraton && (dentro.kind === 'intro' || dentro.kind === 'recap')) {
      saltarTramo();
      return;
    }

    const sig = vid.siguienteEpisodio();
    if (dentro.kind === 'credits' && sig && !vid.watchNextCancelado) {
      mostrarWatchNext(sig);
      vid.enTramo = true;
      return;
    }

    botonTramo.textContent = hayEscenaFinal(dentro)
      ? 'Ver escena final'
      : dentro.kind === 'credits' && haySiguiente ? 'Siguiente episodio'
      : dentro.kind === 'credits' && vid.saga ? 'Siguiente de la saga: ' + vid.saga.ficha.title : NOMBRE_TRAMO[dentro.kind] || 'Saltar';
    botonTramo.classList.add('visible', 'enfocado');
    vid.enTramo = true;
  };

  /** ¿Queda película después de este tramo? Solo tiene sentido en los créditos. */
  const hayEscenaFinal = (tramo: RangoSalto) =>
    tramo.kind === 'credits' && !vid.siguienteEpisodio() && vid.total() > 0 && vid.total() - tramo.end_s > MINIMO_POSTCREDITOS;

  const saltarTramo = () => {
    if (!vid.tramoActivo) return;
    const tramo = vid.tramoActivo;
    tramosSaltados[tramo.kind + tramo.start_s] = true;
    vid.tramoActivo = null;
    vid.enTramo = false;
    botonTramo.classList.remove('visible', 'enfocado');

    // Créditos sin nada detrás: saltarlos es terminar, no ir a los últimos
    // segundos de rótulos para que el vídeo acabe solo dos segundos después.
    if (tramo.kind === 'credits' && !hayEscenaFinal(tramo)) {
      // Con episodio siguiente, el botón dice «Siguiente episodio»: va directo, sin la cuenta atrás de cuando acaba solo.
      vid.alTerminar(true);
      return;
    }
    vid.llevarA(tramo.end_s);
  };

  /** Menú de marcado rápido de tramos (cabecera, créditos y post-créditos); solo administrador. */
  const menuMarcarTramos = () => {
    const ahora = Math.round(vid.reproductor.tiempo());
    const tiempoTxt = reloj(ahora);
    const esSerie = episodeId !== null;
    const skips = vid.infoServidor?.skip || [];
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
              vid.infoServidor = p;
              vid.construirBotones();
            }
          }).catch(() => undefined);
        } else {
          aviso('No se pudo guardar la marca');
        }
      } catch (e) {
        aviso('Error al marcar: ' + (e as Error).message);
      }
    }, () => alPulsar(vid.manejarTeclas));
  };

  return { cerrarWatchNext, pintarFocoWatchNext, revisarTramo, saltarTramo, menuMarcarTramos };
}
