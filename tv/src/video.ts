/* Reproductor: montar la pantalla y ponerla en marcha. El resto, en `video-*.ts`. */
import { api, type Extra, type Ficha, type InfoReproduccion } from './api.ts';
import { ajustes } from './ajustes.ts';
import { alPulsar } from './nav.ts';
import { apuntar } from './registro.ts';
import { aviso, marco } from './comun.ts';
import { conMovimiento, esperaCargando, ponerReproductorActivo, temporizadorHeroe } from './menu.ts';
import { pararTemaMusical } from './volver.ts';
import { soltarPrecarga } from './imagenes.ts';
import { pistaInicial, pistasGuardadas, resolverSerie, seleccion, seleccionSerie } from './pistas.ts';
import { ponerAlPararDesdeAviso } from './main.ts';
import { crearReproductor } from './video-eventos.ts';
import { montarPantalla } from './video-pantalla.ts';
import type { EstadoVideo, PiezasVideo, Video } from './video-tipos.ts';
import { piezasSubtitulos } from './video-subtitulos.ts';
import { piezasFlujo } from './video-flujo.ts';
import { piezasFin } from './video-fin.ts';
import { piezasControles } from './video-controles.ts';
import { piezasPrevia } from './video-previa.ts';
import { piezasTramos } from './video-tramos.ts';
import { piezasErrores } from './video-errores.ts';
import { piezasInfo } from './video-info.ts';
import { piezasAudio } from './video-audio.ts';
import { piezasCapitulos } from './video-capitulos.ts';
import { piezasTeclas } from './video-teclas.ts';

/*
 * Si hay elección manual para este fichero, se respeta. Si no, se consultan
 * las pistas y se decide la inicial con la preferencia de idioma y Atmos. En
 * ambos casos: si la pista no la lee la tele, el servidor convierte solo el
 * audio y en ese flujo la pista es la única, la primera.
 */
function elegirPistasIniciales(vid: Video, info: InfoReproduccion) {
  const { ficha, fileId, extra } = vid;
  if (seleccion.fileId === fileId) {
    vid.audioOrdinal = seleccion.audio;
    vid.subOrdinal = seleccion.subtitulo;
    vid.audioId = seleccion.audioId;
    vid.convertir = seleccion.convertir;
  } else {
    vid.audioOrdinal = pistaInicial(info.audio);
    vid.subOrdinal = -1;
    const guardadas = pistasGuardadas(info);
    if (guardadas.audio !== null) vid.audioOrdinal = guardadas.audio;
    if (guardadas.subtitulo !== null) vid.subOrdinal = guardadas.subtitulo;
    const deLaSerie = !extra && seleccionSerie && seleccionSerie.itemId === ficha.id ? resolverSerie(info, seleccionSerie) : null;
    if (deLaSerie && info.savedAudio == null) {
      vid.audioOrdinal = deLaSerie.audio;
      vid.subOrdinal = deLaSerie.subtitulo;
    }
    const pista = info.audio[vid.audioOrdinal];
    vid.audioId = pista ? pista.id : undefined;
    vid.convertir = !!pista && pista.compatible === false;
    seleccion.fileId = fileId;
    seleccion.audio = vid.audioOrdinal;
    seleccion.subtitulo = vid.subOrdinal;
    seleccion.audioId = vid.audioId;
    seleccion.convertir = vid.convertir;
  }
}

/**
 * La pantalla del reproductor. Aquí solo se monta y se arranca; cada cosa que hace está en su pieza (`video-*.ts`).
 * `encadenado`: llega del episodio anterior (cuenta atrás o «Siguiente episodio»); es lo que activa el modo maratón.
 */
export function pantallaReproductor(ficha: Ficha, fileId: number, episodeId: number | null, desde: number, alVolver?: (() => void) | null, encadenado = false, extra: Extra | null = null) {
  pararTemaMusical();
  window.clearInterval(temporizadorHeroe);
  alPulsar(null);
  // Deja pasar el plano de vídeo, que está por debajo de la página.
  document.body.classList.add('viendo');
  soltarPrecarga();

  const aj = ajustes();
  const fichero = ficha.files.filter((f) => f.id === fileId)[0];
  const ep = episodeId !== null && ficha.episodes ? ficha.episodes.filter((e) => e.id === episodeId)[0] : undefined;
  const cabeceraEp = extra ? extra.titulo : ep ? 'T' + ep.season + 'E' + ep.episode + (ep.title ? ' · ' + ep.title : '') : '';

  window.clearTimeout(esperaCargando);
  const pantalla = montarPantalla(ficha, cabeceraEp, extra);
  const quitarPortadaArranque = (fundida: boolean) => {
    const el = vid.portadaArranque;
    if (!el) return;
    vid.portadaArranque = null;
    const fuera = () => { if (el.parentElement) el.parentElement.removeChild(el); };
    if (!fundida || !conMovimiento()) { fuera(); return; }
    el.classList.add('fuera');
    window.setTimeout(fuera, 550);
  };
  // Nunca puede quedarse tapando el vídeo si el reloj no llegara a avanzar.
  window.setTimeout(() => quitarPortadaArranque(true), 20000);

  pantalla.capaSubs.className = 'subtitulos-tv sub-' + aj.tamanoSubtitulos + (aj.fondoSubtitulos === 'caja' ? ' con-caja' : '');
  // La altura elegida en Ajustes. El CSS la suma a las dos alturas que tiene el
  // subtitulo (la normal y la de cuando estan los controles a la vista).
  pantalla.capaSubs.style.setProperty('--subir', aj.subirSubtitulos + 'px');

  const estado: EstadoVideo = {
    ficha, fileId, episodeId, desde, alVolver, encadenado, extra, aj, fichero, ep, quitarPortadaArranque,
    ...pantalla,
    duracionFichero: (fichero && fichero.duration) || (extra && extra.duration) || 0,
    portadaArranque: marco.querySelector<HTMLElement>('[data-arranque]'),
    botones: [],
    enBotones: false,
    iBoton: 1,
    minutosApagado: 0,
    ocultarEn: 0,
    ultimaPosBuena: desde,
    destinoSalto: null,
    temporizadorSalto: 0,
    temporizadorSub: 0,
    infoServidor: null,
    infoVisible: false,
    audioOrdinal: 0,
    subOrdinal: -1,
    cuesExternos: [],
    audioId: undefined,
    convertir: false,
    modoAudio: aj.modoAudio,
    retardoSubs: 0,
    cerrado: false,
    marcadoVisto: false,
    saga: null,
    tira: null,
    reintentos: 0,
    ultimoReintento: 0,
    temporizadorReintento: 0,
    capaError: null,
    tramoActivo: null,
    enTramo: false,
    abiertoA: 0,
    temporizadorWatchNext: 0,
    watchNextCancelado: false,
    watchNextFocoPrimario: true,
  };
  // Las piezas se necesitan unas a otras: se crean todas y se cuelgan de `vid`, y solo se llaman a través de él.
  const vid = estado as Video;
  const piezas: PiezasVideo = {
    ...piezasSubtitulos(vid),
    ...piezasFlujo(vid),
    ...piezasFin(vid),
    ...piezasControles(vid),
    ...piezasPrevia(vid),
    ...piezasTramos(vid),
    ...piezasErrores(vid),
    ...piezasInfo(vid),
    ...piezasAudio(vid),
    ...piezasCapitulos(vid),
    ...piezasTeclas(vid),
  };
  Object.assign(vid, piezas);
  vid.reproductor = crearReproductor(vid);

  if (!ep && !extra && ficha.kind === 'movie') {
    const lista = ficha.collectionItems || [];
    for (let n = 0; n < lista.length - 1; n++) {
      if (lista[n].id !== ficha.id) continue;
      api.ficha(lista[n + 1].id).then((f) => {
        const fich = f.files.filter((x) => !x.episode_id)[0];
        const p = f.progress.filter((x) => !x.episode_id)[0];
        if (fich) vid.saga = { ficha: f, fileId: fich.id, desde: aj.reanudar && p && !p.watched && p.position >= 45 ? p.position : 0 };
      }, () => undefined);
      break;
    }
  }

  // Para el salvapantallas: necesita saber si hay algo en pausa ahora mismo,
  // y esta es la única instancia viva mientras dura la película.
  ponerReproductorActivo(vid.reproductor);

  // Solo AVPlay: el <video> del navegador vuelve a pedir su trozo y sigue donde iba.
  if (vid.reproductor.usaNativo) {
    vid.reproductor.alReanudarTarde = (segundos) => {
      apuntar('reanuda tras pausa larga: reabre');
      vid.abrirFlujo(segundos > 0 ? segundos : vid.ultimaPosBuena);
    };
  }
  document.addEventListener('visibilitychange', vid.manejarVisibilidad);

  /* ------------------------------------------------------------- pantalla */

  // «Para» del administrador o del límite diario: lo recoge el sondeo general (escucharAlMovil) y llama aquí.
  ponerAlPararDesdeAviso((motivo) => {
    aviso(motivo || 'El administrador ha parado la reproducción');
    vid.salir();
  });

  /*
   * AVPlay solo avisa del tiempo cada ~0,5 s (medido en la QN93A: saltos de 0,503 s), así que los subtítulos que pinta
   * la app entraban y salían hasta medio segundo tarde. Se pregunta la hora cada 100 ms mientras haya frases cargadas.
   * Se apaga solo al cerrar el reproductor, salga por donde salga.
   */
  const relojSubs = window.setInterval(() => {
    if (vid.cerrado) { window.clearInterval(relojSubs); vid.quitarPgs(); return; }
    if (vid.cuesExternos.length > 0 && vid.reproductor.reproduciendo()) vid.pintarSubExt(vid.reproductor.tiempo());
  }, 100);

  /* --------------------------------------------------------------- arranque */

  pantalla.botonTramo.addEventListener('click', vid.saltarTramo);
  vid.pedirTira();
  vid.construirBotones();
  vid.pintarTiempos(desde);
  vid.mostrar();
  alPulsar(vid.manejarTeclas);

  api
    .pistas(fileId)
    .then((info) => {
      vid.infoServidor = info;
      if (info.duration && !vid.duracionFichero) vid.duracionFichero = info.duration;
      elegirPistasIniciales(vid, info);
      vid.construirBotones();
      vid.pintarCapitulos();
      if (vid.subOrdinal <= -10) {
        const extTracks = info.subtitles.filter((s) => s.source === 'external');
        const tr = extTracks[-(vid.subOrdinal + 10)];
        if (tr) {
          vid.cargarSubExterno(tr.id);
          // Externa: la pinta la app y el desfase lo aplica ella (`fraseEn`). Se pide el VTT con
          // `retardo=0`, así que el servidor no lo suma otra vez.
          if (tr.offsetMs) vid.retardoSubs = tr.offsetMs;
        }
      } else if (vid.subOrdinal >= 0) {
        const delServidor = info.subtitles.filter((s) => s.source === 'embedded');
        const tr = delServidor[vid.subOrdinal];
        if (tr && tr.codec === 'hdmv_pgs_subtitle') {
          vid.cargarSubExterno(tr.id);
          if (tr.offsetMs) vid.retardoSubs = tr.offsetMs;
        } else if (tr && tr.offsetMs) {
          // Pista de texto: `abrirFlujoEn` la releva a los 1,5 s (`desfasarIncrustada`).
          vid.retardoSubs = tr.offsetMs;
        }
      }
      vid.abrirFlujo(desde);
    })
    .catch(() => {
      // Sin la lista de pistas se reproduce igual: la tele coge la primera.
      vid.abrirFlujo(desde);
    });
}
