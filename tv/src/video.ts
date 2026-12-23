/** El reproductor: pantalla de vídeo, controles, subtítulos y siguiente episodio. */
import {
  idioma, type Ficha, type Extra, imagen, type InfoReproduccion, api, type Tira, type RangoSalto, teleLeeAv1,
  corteLimpio, urlReproduccion, servidor, type CandidatoSubtitulo,
} from './api.ts';
import { ajustes, guardarAjustes } from './ajustes.ts';
import { tr, t } from './i18n.ts';
import { alPulsar, TECLA } from './nav.ts';
import { calcularRectDisplay, Reproductor } from './player.ts';
import { apuntar } from './registro.ts';
import { posicionDeReintento, pasarAConvertir } from './reintento.ts';
// El formato es el mismo en la web y en la tele: un solo descodificador.
import { fraseEn } from './frase';
import { PintorPgs } from '../../web/src/lib/pgs.ts';
import { aviso, avisoRapido, esc, horaDeFin, iconoAccion, marco, reloj } from './comun.ts';
import {
  conMovimiento, esperaCargando, ponerPortadaGuardada, ponerReproductorActivo, soyAdmin, temporizadorHeroe, ultimaTecla,
} from './menu.ts';
import { pararTemaMusical } from './volver.ts';
import { soltarPrecarga } from './imagenes.ts';
import { pantallaFicha } from './ficha.ts';
import {
  disposicionCanales, esAtmos, nombreCodecAudio, pistaInicial, pistasGuardadas, recordarSerie, resolverSerie, seleccion,
  seleccionSerie, type PistaInfo,
} from './pistas.ts';
import { menuLista, type OpcionLista } from './dialogos.ts';
import { ponerAlPararDesdeAviso } from './main.ts';

/** Peso legible, para la pantalla de información. */
function peso(bytes: number): string {
  if (!bytes) return '—';
  const gb = bytes / 1073741824;
  return gb >= 1 ? gb.toFixed(2) + ' GB' : Math.round(bytes / 1048576) + ' MB';
}

/** ffprobe devuelve «matroska,webm»; en pantalla basta con «MKV». */
function nombreContenedor(c: string | undefined): string {
  const primero = (c || '').split(',')[0];
  if (primero === 'matroska') return 'MKV';
  if (primero === 'mov' || primero === 'mp4') return 'MP4';
  return primero.toUpperCase();
}

export function nombreAudio(a: PistaInfo): string {
  const canales = a.channels ? ' ' + disposicionCanales(a.channels) : '';
  return idioma(a.language) + ' · ' + nombreCodecAudio(a.codec, esAtmos(a)) + canales;
}

type Cue = { start: number; end: number; text: string };

function parseVttSimple(text: string): Cue[] {
  const parseTime = (raw: string) => {
    const parts = raw.trim().split(':');
    const sec = Number((parts.pop() || '0').replace(',', '.'));
    const min = Number(parts.pop() || '0');
    const hr = Number(parts.pop() || '0');
    return hr * 3600 + min * 60 + sec;
  };
  const cues: Cue[] = [];
  const blocks = text.replace(/\r\n/g, '\n').split(/\n{2,}/);
  for (const b of blocks) {
    const lines = b.split('\n').filter(Boolean);
    const arrowIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowIdx < 0) continue;
    const [startRaw, endRaw] = lines[arrowIdx].split('-->');
    if (!startRaw || !endRaw) continue;
    const body = lines.slice(arrowIdx + 1).join('\n').replace(/<[^>]*>/g, '').trim();
    if (!body) continue;
    cues.push({
      start: parseTime(startRaw),
      end: parseTime(endRaw.trim().split(' ')[0]),
      text: body,
    });
  }
  return cues;
}

/** Lo que el panel de controles deja libre a cada lado; igual que su `padding`. */
const MARGEN_OSD = 110;
/** Las miniaturas son de 160 px: en una pantalla de 1920 hay que agrandarlas. */
const ESCALA_PREVIA = 2;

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

export function generarAvisoEdad(ficha: Ficha): { badge: string; motivos: string[] } {
  const m = (ficha.mpaa || '').toUpperCase();
  const es = ajustes().idiomaInterfaz === 'es';
  let badge = '12';
  let cat = '12';

  if (m.indexOf('18') >= 0 || m.indexOf('NC-17') >= 0 || m.indexOf('TV-MA') >= 0 || m.indexOf('R ') >= 0 || m.endsWith(' R') || m.indexOf('ADULTO') >= 0) {
    cat = '18';
    badge = es ? '18' : (m.indexOf('TV-MA') >= 0 ? 'TV-MA' : m.indexOf('NC-17') >= 0 ? 'NC-17' : '18+');
  } else if (m.indexOf('16') >= 0 || m.indexOf('TV-14') >= 0) {
    cat = '16';
    badge = es ? '16' : (m.indexOf('TV-14') >= 0 ? 'TV-14' : '16+');
  } else if (m.indexOf('12') >= 0 || m.indexOf('13') >= 0 || m.indexOf('PG-13') >= 0) {
    cat = '12';
    badge = es ? '12' : (m.indexOf('PG-13') >= 0 ? 'PG-13' : '12+');
  } else if (m.indexOf('7') >= 0 || m.indexOf('PG') >= 0 || m.indexOf('TV-PG') >= 0 || m.indexOf('TV-Y7') >= 0) {
    cat = '7';
    badge = es ? '7' : (m.indexOf('TV-PG') >= 0 ? 'TV-PG' : 'PG');
  } else if (m.indexOf('TP') >= 0 || m.indexOf('APTA') >= 0 || m.indexOf(':A') >= 0 || m.startsWith('G') || m.indexOf('TV-G') >= 0 || m.indexOf('TV-Y') >= 0) {
    cat = 'TP';
    badge = es ? 'TP' : (m.indexOf('TV-G') >= 0 ? 'TV-G' : 'G');
  } else {
    const g = (ficha.genres || []).map((x) => x.toLowerCase());
    if (g.some((x) => x.indexOf('terror') >= 0 || x.indexOf('crimen') >= 0)) {
      cat = '16';
      badge = es ? '16' : '16+';
    } else {
      cat = '12';
      badge = es ? '12' : '12+';
    }
  }

  const generos = (ficha.genres || []).map((x) => x.toLowerCase());
  const motivos: string[] = [];

  if (cat === '18') {
    if (generos.some((g) => g.indexOf('terror') >= 0 || g.indexOf('misterio') >= 0)) {
      motivos.push(es ? 'Terror y escenas perturbadoras' : 'Horror and intense fear');
    }
    if (generos.some((g) => g.indexOf('acci') >= 0 || g.indexOf('bélic') >= 0 || g.indexOf('belic') >= 0)) {
      motivos.push(es ? 'Violencia gráfica y explícita' : 'Graphic violence');
    } else {
      motivos.push(es ? 'Violencia y tensión intensa' : 'Intense violence and gore');
    }
    motivos.push(es ? 'Lenguaje inapropiado fuerte' : 'Strong language');
    if (motivos.length < 3) motivos.push(es ? 'Temas sugerentes para adultos' : 'Mature thematic content');
  } else if (cat === '16') {
    if (generos.some((g) => g.indexOf('terror') >= 0)) {
      motivos.push(es ? 'Terror y suspense psicológico' : 'Horror and psychological suspense');
    } else if (generos.some((g) => g.indexOf('acci') >= 0 || g.indexOf('crimen') >= 0)) {
      motivos.push(es ? 'Violencia y acción continuada' : 'Action violence');
    } else {
      motivos.push(es ? 'Violencia moderada' : 'Moderate violence');
    }
    if (generos.some((x) => x.indexOf('comedia') >= 0 || x.indexOf('humor') >= 0)) motivos.splice(0, 1, es ? 'Humor adulto' : 'Adult humour');
    motivos.push(es ? 'Lenguaje soez' : 'Coarse language');
    if (motivos.length < 3) motivos.push(es ? 'Situaciones de conflicto y tensión' : 'Suggestive material');
  } else if (cat === '12') {
    if (generos.some((g) => g.indexOf('acci') >= 0 || g.indexOf('aventur') >= 0)) {
      motivos.push(es ? 'Violencia fantástica y acción' : 'Action and fantasy violence');
    } else {
      motivos.push(es ? 'Tensión dramática moderada' : 'Moderate thematic elements');
    }
    if (generos.some((x) => x.indexOf('comedia') >= 0 || x.indexOf('humor') >= 0)) motivos.splice(0, 1, es ? 'Humor y situaciones cómicas' : 'Comedic situations');
    motivos.push(es ? 'Lenguaje moderado' : 'Mild coarse language');
  } else if (cat === '7') {
    motivos.push(es ? 'Violencia fantástica leve' : 'Mild fantasy action');
    motivos.push(es ? 'Situaciones de leve inquietud' : 'Mild peril and mischief');
  } else {
    motivos.push(es ? 'Apto para todos los públicos' : 'General audiences');
    motivos.push(es ? 'Entretenimiento para toda la familia' : 'Family friendly entertainment');
  }
  return { badge, motivos: motivos.slice(0, 3) };
}

function mostrarAvisoEdad(ficha: Ficha, cont: HTMLElement) {
  // Sin calificación real no hay aviso: antes se inventaba un «12» con «Tensión dramática moderada» (visto en monólogos de humor).
  if (!ficha.mpaa || !String(ficha.mpaa).trim()) return;
  const { badge, motivos } = generarAvisoEdad(ficha);
  const div = document.createElement('div');
  div.className = 'aviso-edad-reproductor';
  div.innerHTML =
    '<div class="aviso-edad-icono">' + esc(badge) + '</div>' +
    '<div class="aviso-edad-separador"></div>' +
    '<div class="aviso-edad-textos">' +
    motivos.map((m) => '<span class="aviso-edad-motivo">' + esc(m) + '</span>').join('') +
    '</div>';
  cont.appendChild(div);
  window.setTimeout(() => {
    if (div.parentElement) div.parentElement.removeChild(div);
  }, 5500);
}

/** `encadenado`: llega del episodio anterior (cuenta atrás o «Siguiente episodio»); es lo que activa el modo maratón. */
export function pantallaReproductor(ficha: Ficha, fileId: number, episodeId: number | null, desde: number, alVolver?: (() => void) | null, encadenado = false, extra: Extra | null = null) {
  pararTemaMusical();
  window.clearInterval(temporizadorHeroe);
  alPulsar(null);
  // Deja pasar el plano de vídeo, que está por debajo de la página.
  document.body.classList.add('viendo');
  soltarPrecarga();

  const aj = ajustes();
  const fichero = ficha.files.filter((f) => f.id === fileId)[0];
  let duracionFichero = (fichero && fichero.duration) || (extra && extra.duration) || 0;
  const ep = episodeId !== null && ficha.episodes ? ficha.episodes.filter((e) => e.id === episodeId)[0] : undefined;
  const cabeceraEp = extra ? extra.titulo : ep ? 'T' + ep.season + 'E' + ep.episode + (ep.title ? ' · ' + ep.title : '') : '';

  window.clearTimeout(esperaCargando);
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

  const lienzo = marco.querySelector<HTMLElement>('[data-video]')!;
  const osd = marco.querySelector<HTMLElement>('[data-osd]')!;
  const cargando = marco.querySelector<HTMLElement>('[data-cargando]')!;
  /** Quita la portada de arranque: fundida cuando ya hay imagen, de golpe si hay que enseñar un error. */
  let portadaArranque = marco.querySelector<HTMLElement>('[data-arranque]');
  const quitarPortadaArranque = (fundida: boolean) => {
    const el = portadaArranque;
    if (!el) return;
    portadaArranque = null;
    const fuera = () => { if (el.parentElement) el.parentElement.removeChild(el); };
    if (!fundida || !conMovimiento()) { fuera(); return; }
    el.classList.add('fuera');
    window.setTimeout(fuera, 550);
  };
  // Nunca puede quedarse tapando el vídeo si el reloj no llegara a avanzar.
  window.setTimeout(() => quitarPortadaArranque(true), 20000);
  const barraCaja = marco.querySelector<HTMLElement>('[data-barra]')!;
  const barra = marco.querySelector<HTMLElement>('[data-progreso]')!;
  const marca = marco.querySelector<HTMLElement>('[data-marca]')!;
  const tActual = marco.querySelector<HTMLElement>('[data-actual]')!;
  const tTotal = marco.querySelector<HTMLElement>('[data-total]')!;
  const tSalto = marco.querySelector<HTMLElement>('[data-salto]')!;
  const tFin = marco.querySelector<HTMLElement>('[data-fin]')!;
  const capaSubs = marco.querySelector<HTMLElement>('[data-subtitulos]')!;
  const panelInfo = marco.querySelector<HTMLElement>('[data-info]')!;
  const cajaBotones = marco.querySelector<HTMLElement>('[data-botones]')!;
  const previa = marco.querySelector<HTMLElement>('[data-previa]')!;
  const previaFoto = marco.querySelector<HTMLElement>('[data-previa-foto]')!;
  const previaHora = marco.querySelector<HTMLElement>('[data-previa-hora]')!;
  const botonTramo = marco.querySelector<HTMLElement>('[data-tramo]')!;
  let botones: HTMLElement[] = [];
  let avisoEdadMostrado = false;

  capaSubs.className = 'subtitulos-tv sub-' + aj.tamanoSubtitulos + (aj.fondoSubtitulos === 'caja' ? ' con-caja' : '');
  // La altura elegida en Ajustes. El CSS la suma a las dos alturas que tiene el
  // subtitulo (la normal y la de cuando estan los controles a la vista).
  capaSubs.style.setProperty('--subir', aj.subirSubtitulos + 'px');

  let enBotones = false;
  let iBoton = 1;
  let minutosApagado = 0;
  let timerApagado = 0;
  let ocultarEn = 0;
  let ultimoGuardado = 0;
  // Última posición que el reproductor dio por buena: si AVPlay pierde la conexión su reloj cae a 0.
  // Empieza en el punto pedido: si falla antes de arrancar, el reintento sigue ahí y no en 0 (que luego pisaba lo guardado).
  let ultimaPosBuena = desde;
  let ultimaMuestraPos = 0;
  let destinoSalto: number | null = null;
  let temporizadorSalto = 0;
  let temporizadorSub = 0;
  let infoServidor: InfoReproduccion | null = null;
  let infoVisible = false;
  let ultimaInfo = 0;
  let audioOrdinal = 0;
  let subOrdinal = -1;
  let cuesExternos: Cue[] = [];
  let textoSubExtActual = '';
  /** Sube con cada pista elegida: una descarga que llega tarde de la pista ANTERIOR no pinta encima de la nueva. */
  let pedidoSub = 0;
  let pintorPgs: PintorPgs | null = null;
  const quitarPgs = () => {
    if (pintorPgs) pintorPgs.cerrar();
    pintorPgs = null;
  };
  /** La pista incrustada de texto la está pintando la app y no AVPlay (tiene desfase). */
  let incrustadaPropia = false;
  /** ¿La pinta AVPlay? Las externas, los PGS y las incrustadas con desfase las pinta la app. */
  const subNativo = () => {
    const tr = subOrdinal >= 0 && infoServidor ? infoServidor.subtitles.filter((s) => s.source === 'embedded')[subOrdinal] : undefined;
    return subOrdinal >= 0 && !incrustadaPropia && !(tr && tr.codec === 'hdmv_pgs_subtitle') ? subOrdinal : -1;
  };
  /**
   * El desfase de una pista incrustada lo pone la app. `setSubtitlePosition` de AVPlay contesta «success» y no mueve nada
   * (QN93A, 23/12/2026: pedidos +2, -2 y +5 s, salían a 0,02 s). La de AVPlay sigue puesta hasta que llega el texto.
   */
  const desfasarIncrustada = () => {
    if (!retardoSubs || subNativo() < 0 || !infoServidor) return;
    const tr = infoServidor.subtitles.filter((s) => s.source === 'embedded')[subOrdinal];
    if (!tr || pidiendoPropia === tr.id) return;
    pidiendoPropia = tr.id;
    cargarSubExterno(tr.id, true);
  };
  let pidiendoPropia = '';
  const cargarSubExterno = (trackId: string, relevo = false) => {
    if (!relevo) {
      pidiendoPropia = '';
      incrustadaPropia = false;
      cuesExternos = [];
      textoSubExtActual = '';
      capaSubs.innerHTML = '';
      quitarPgs();
      reproductor.elegirSubtitulo(-1);
    }
    const pedido = ++pedidoSub;
    const pista = infoServidor ? infoServidor.subtitles.filter((s) => s.id === trackId)[0] : undefined;
    if (pista && pista.codec === 'hdmv_pgs_subtitle') {
      // La imagen original, sin OCR. `reproductor.tiempo()` y no el reloj de AVPlay, que vuelve a cero en cada salto.
      pintorPgs = new PintorPgs(
        marco.querySelector<HTMLCanvasElement>('[data-pgs]')!,
        () => {
          const estado = reproductor.estado();
          return estado === 'PLAYING' || estado === 'PAUSED' ? reproductor.tiempo() - retardoSubs / 1000 : null;
        },
        (ventana) => api.subtituloPgs(fileId, trackId, ventana),
        () => avisoRapido('No se pudieron cargar los subtítulos; se reintenta'),
      );
      return;
    }
    let intentos = 0;
    const pedir = () => {
      api.subtituloVtt(fileId, trackId)
        .then((vtt) => {
          if (pedido !== pedidoSub || cerrado) return;
          const frases = parseVttSimple(vtt);
          if (relevo) {
            pidiendoPropia = '';
            if (!frases.length) return;
            incrustadaPropia = true;
            reproductor.elegirSubtitulo(-1);
            textoSubExtActual = '';
          }
          cuesExternos = frases;
          if (relevo) pintarSubExt(reproductor.tiempo());
        })
        .catch((e: Error) => {
          /*
           * Un PGS sin caché obliga al servidor a leer la película entera y pasarle OCR: puede pasar de los 45 s del
           * tope y antes se quedaba sin subtítulos toda la sesión. El servidor sigue y lo guarda, y la petición
           * repetida se une al mismo OCR, así que se vuelve a pedir. Un error HTTP (el OCR falló) no se repite:
           * relanzaría la lectura entera cada vez.
           */
          if (pedido !== pedidoSub || cerrado) return;
          if (/No se pudo descargar/.test(String(e && e.message)) || ++intentos > 20) {
            if (relevo) { pidiendoPropia = ''; avisoRapido('No se ha podido mover este subtítulo'); }
            return;
          }
          if (intentos === 1) avisoRapido('Preparando los subtítulos (la primera vez tarda unos minutos)…');
          window.setTimeout(pedir, 5000);
        });
    };
    pedir();
  };
  let audioId: number | undefined;
  let convertir = false;
  let modoAudio = aj.modoAudio;
  /*
   * El desfase de subtítulos es POR PISTA y lo guarda el servidor (`offsetMs`). Antes arrancaba con el valor GLOBAL de
   * Ajustes, que cada «Enter» del panel de sincronía sobrescribía: lo que se ajustaba en una película se aplicaba a
   * todas las siguientes (11/11/2026). Ahora empieza en 0 y se toma de la pista elegida.
   */
  let retardoSubs = 0;
  let cerrado = false;
  let marcadoVisto = false;

  // La película que va detrás en la saga (el servidor ya las manda por orden de estreno). Se pide al empezar para que
  // esté lista en los créditos. No arranca sola: son dos horas y se ofrece.
  let saga: { ficha: Ficha; fileId: number; desde: number } | null = null;
  if (!ep && !extra && ficha.kind === 'movie') {
    const lista = ficha.collectionItems || [];
    for (let n = 0; n < lista.length - 1; n++) {
      if (lista[n].id !== ficha.id) continue;
      api.ficha(lista[n + 1].id).then((f) => {
        const fich = f.files.filter((x) => !x.episode_id)[0];
        const p = f.progress.filter((x) => !x.episode_id)[0];
        if (fich) saga = { ficha: f, fileId: fich.id, desde: aj.reanudar && p && !p.watched && p.position >= 45 ? p.position : 0 };
      }, () => undefined);
      break;
    }
  }
  let tira: Tira | null = null;
  /** Cortes del flujo que se han intentado recuperar, y cuándo fue el último. */
  let reintentos = 0;
  let ultimoReintento = 0;
  let temporizadorReintento = 0;
  let capaError: HTMLElement | null = null;
  /** Tramo que se está ofreciendo saltar ahora mismo, y si tiene el foco. */
  let tramoActivo: RangoSalto | null = null;
  let enTramo = false;
  const tramosSaltados: Record<string, boolean> = {};

  /** El audio se está reprocesando: el flujo va por tubería de ffmpeg. */
  /*
   * Cuándo la película llega por tubería (ffmpeg) en vez de como fichero:
   * si hay que convertir el audio, si se pide modo noche o voces claras, y
   * también si la pista elegida no es la primera del contenedor: AVPlay
   * cambia de pista con `setSelectTrack` pero deja el audio descuadrado del
   * vídeo, así que el servidor manda la película con esa pista sola, copiada.
   */
  const porTuberia = () => convertir || modoAudio !== 'normal' || audioOrdinal > 0;

  /*
   * Saltar volviendo a pedir la película cortada, en vez de buscar dentro.
   *
   * Medido en la tele: AVPlay no sabe buscar en un MKV servido por HTTP
   * progresivo —`seekTo` contesta `InvalidValuesError` y encima deja la
   * reproducción clavada—, así que en AVPlay todo salto es una reapertura.
   * En el navegador (para desarrollar) sí se puede buscar dentro y se hace,
   * que es instantáneo.
   */
  const saltaReabriendo = () => porTuberia() || reproductor.usaNativo;

  /** Lleva a un punto, por el camino que funcione en este aparato. */
  const llevarA = (segundos: number, modo: 'salto' | 'exacto' = 'exacto') => {
    if (saltaReabriendo()) {
      abrirFlujo(segundos, modo);
      return;
    }
    if (!reproductor.irA(segundos)) {
      aviso('No se pudo saltar: ' + (reproductor.fallo || 'la tele lo rechaza'));
    }
  };

  const total = () => reproductor.duracion() || duracionFichero;

  /** Guarda por dónde va: el de un extra es suyo y no toca el de la película. */
  const guardarPunto = (cuerpo: Parameters<typeof api.progreso>[0]) =>
    extra ? api.progresoExtra(extra.id, cuerpo) : api.progreso(cuerpo);

  const pintarTiempos = (segundos: number) => {
    const t = total();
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
    pintarTiempos(destinoSalto !== null ? destinoSalto : reproductor.tiempo());
    osd.classList.add('visible');
    // Cinco segundos y se va todo, disco incluido; en pausa se queda (el
    // reloj del reproductor no avisa y esto no se vuelve a evaluar).
    ocultarEn = Date.now() + 5000;
  };

  const pintarFocoBotones = () => {
    for (let n = 0; n < botones.length; n++) {
      if (enBotones && n === iBoton) botones[n].classList.add('enfocado');
      else botones[n].classList.remove('enfocado');
    }
  };

  // Icono y rótulo del botón: el rótulo solo se ve en el enfocado (como en la ficha) y es el que dice el estado.
  const contenidoBotonOsd = (icono: string, texto: string) =>
    iconoAccion(icono) + '<span class="rotulo">' + esc(texto) + '</span>';
  const refrescarPlay = () => {
    const b = cajaBotones.querySelector<HTMLElement>('[data-accion="play"]');
    if (!b) return;
    const enMarcha = reproductor.reproduciendo();
    const texto = enMarcha ? tr('Pausa', 'Pause') : t('play');
    b.innerHTML = contenidoBotonOsd(enMarcha ? 'pausa' : 'play', texto);
    b.setAttribute('aria-label', texto);
  };

  /** «Capítulos» solo aparece si el fichero los trae; por eso se reconstruye. */
  const construirBotones = () => {
    const enMarcha = reproductor.reproduciendo();
    const lista = [
      { accion: 'atras', icono: 'atras', texto: tr('Retroceder', 'Rewind') },
      { accion: 'play', icono: enMarcha ? 'pausa' : 'play', texto: enMarcha ? tr('Pausa', 'Pause') : t('play') },
      { accion: 'alante', icono: 'alante', texto: tr('Avanzar', 'Forward') },
      { accion: 'audio', icono: 'audio', texto: t('audio') },
      { accion: 'subs', icono: 'subtitulos', texto: t('subtitles') },
      { accion: 'escucha', icono: 'escucha', texto: modoAudio === 'normal' ? tr('Escucha: normal', 'Sound: original') : modoAudio === 'night' ? tr('Escucha: noche', 'Sound: night') : tr('Escucha: voces', 'Sound: voices') },
    ];
    if (infoServidor && infoServidor.chapters && infoServidor.chapters.length > 1) {
      lista.push({ accion: 'capitulos', icono: 'capitulos', texto: tr('Capítulos', 'Chapters') });
    }
    // En series, pasar al siguiente sin esperar a que acabe (con la misma cuenta atrás de siempre).
    if (siguienteEpisodio()) lista.push({ accion: 'siguiente', icono: 'siguiente', texto: tr('Siguiente episodio', 'Next episode') });
    const esSerie = episodeId !== null;
    const skips = infoServidor?.skip || [];
    const introCompleta = skips.some((s) => s.kind === 'intro' && s.confidence >= 100);
    const creditosCompletos = skips.some((s) => s.kind === 'credits' && s.confidence >= 100);
    const todoAl100 = esSerie ? (introCompleta && creditosCompletos) : creditosCompletos;
    if (soyAdmin && !todoAl100 && !extra) lista.push({ accion: 'marcar', icono: 'marcar', texto: tr('Marcar tramo', 'Set markers') });
    const txtDormir = minutosApagado > 0 ? tr('Dormir: ' + minutosApagado + ' min', 'Sleep: ' + minutosApagado + ' min') : tr('Temporizador', 'Sleep timer');
    lista.push({ accion: 'dormir', icono: 'dormir', texto: txtDormir });
    lista.push({ accion: 'info', icono: 'info', texto: tr('Información', 'Info') });

    cajaBotones.innerHTML = lista
      .map((b) => '<button class="boton-osd' + (b.accion === 'play' ? ' principal' : '') + (b.accion === 'dormir' && minutosApagado > 0 ? ' activo' : '') +
        '" data-accion="' + b.accion + '" aria-label="' + esc(b.texto) + '">' + contenidoBotonOsd(b.icono, b.texto) + '</button>')
      .join('');
    botones = [];
    cajaBotones.querySelectorAll<HTMLElement>('[data-accion]').forEach((el) => {
      botones.push(el);
      el.addEventListener('click', () => accionar(el.getAttribute('data-accion')));
    });
    if (iBoton >= botones.length) iBoton = botones.length - 1;
    pintarFocoBotones();
  };

  /** Rayitas en la barra donde empieza cada capítulo, como en un disco. */
  const pintarCapitulos = () => {
    const t = total() || duracionFichero;
    if (!infoServidor || !infoServidor.chapters || infoServidor.chapters.length < 2 || !t) return;
    barraCaja.querySelectorAll('u').forEach((u) => u.parentElement && u.parentElement.removeChild(u));
    let html = '';
    for (const c of infoServidor.chapters) {
      if (c.start <= 0 || c.start >= t) continue;
      html += '<u style="left:' + ((c.start / t) * 100).toFixed(3) + '%"></u>';
    }
    barraCaja.insertAdjacentHTML('beforeend', html);
  };

  /* --------------------------------------------------- vista previa del salto */

  /**
   * Miniatura del punto al que vas a caer.
   *
   * La tira la fabrica el lote del servidor (solo fotogramas clave, hojas de
   * 10x10 miniaturas de 160 px). Pedirla NO la fabrica, y el lote se aparta
   * mientras alguien ve algo: si no está al abrir, no va a aparecer durante la
   * película, así que se pregunta una sola vez (antes, cada 30 s hasta 20 veces).
   */
  const pedirTira = () => {
    if (cerrado || tira) return;
    api
      .tira(fileId)
      .then((r) => {
        if ((r as Tira).times && (r as Tira).times.length) tira = r as Tira;
      })
      .catch(() => undefined);
  };

  /** La miniatura más cercana a ese segundo; los tiempos no vienen ordenados. */
  const miniaturaPara = (segundos: number): number => {
    const t = tira as Tira;
    let mejor = 0;
    let distancia = Infinity;
    for (let n = 0; n < t.times.length; n++) {
      const d = t.times[n] > segundos ? t.times[n] - segundos : segundos - t.times[n];
      if (d < distancia) {
        distancia = d;
        mejor = n;
      }
    }
    return mejor;
  };

  const mostrarPrevia = (segundos: number, porcentaje: number) => {
    if (!tira) return;
    const t = tira;
    const n = miniaturaPara(segundos);
    const porHoja = t.columns * t.rows;
    const hoja = Math.floor(n / porHoja);
    const dentro = n % porHoja;
    const columna = dentro % t.columns;
    const fila = Math.floor(dentro / t.columns);

    const ancho = t.tileWidth * ESCALA_PREVIA;
    const alto = t.tileHeight * ESCALA_PREVIA;
    previaFoto.style.width = ancho + 'px';
    previaFoto.style.height = alto + 'px';
    previaFoto.style.backgroundImage = 'url(' + imagen.tira(fileId, hoja) + ')';
    previaFoto.style.backgroundSize = t.columns * ancho + 'px ' + t.rows * alto + 'px';
    previaFoto.style.backgroundPosition = -columna * ancho + 'px ' + -fila * alto + 'px';
    previaHora.textContent = reloj(segundos);

    // El centro de la miniatura sigue a la marca, sin salirse de los márgenes
    // del panel: pegada al borde se veía cortada.
    const anchoUtil = 1920 - MARGEN_OSD * 2;
    const centro = MARGEN_OSD + (porcentaje / 100) * anchoUtil;
    const media = (t.tileWidth * ESCALA_PREVIA) / 2;
    previa.style.left = Math.round(Math.max(MARGEN_OSD, Math.min(1920 - MARGEN_OSD - media * 2, centro - media))) + 'px';
    previa.style.display = 'block';
  };

  const esconderPrevia = () => {
    previa.style.display = 'none';
  };

  /* ------------------------------------------------------------- el flujo */

  /*
   * El vídeo copiado solo se puede cortar en un fotograma clave. Pidiendo otro segundo llegaban hasta 10 s de imagen de más y
   * el audio no, y la tele tardaba en juntarlos (con AV1, directamente se cuelga). Por eso se pregunta antes dónde cortar y se
   * abre desde ahí, con el reloj puesto en ese segundo (22/12/2026; en AV1, desde el 14/12). No hace falta desde el principio
   * ni cuando el vídeo se recodifica. `pedidoClave` descarta respuestas viejas si se pulsa otra vez mientras tanto.
   */
  let pedidoClave = 0;
  let abiertoA = 0;
  let enMarchaDesde = 0;
  const abrirFlujo = (desdeSegundos: number, modo: 'reanudar' | 'salto' | 'exacto' = 'reanudar') => {
    const mio = ++pedidoClave;
    const esAv1 = Boolean(infoServidor && infoServidor.video && infoServidor.video.codec === 'av1');
    const seRecodifica = esAv1 && !teleLeeAv1();
    if (saltaReabriendo() && !seRecodifica && desdeSegundos > 1) {
      cargando.style.display = 'block';
      const iba = reproductor.reproduciendo() ? reproductor.tiempo() : undefined;
      void corteLimpio(fileId, desdeSegundos, modo, modo === 'salto' ? iba : undefined).then((corte) => {
        if (mio === pedidoClave && !cerrado) abrirFlujoEn(corte.t, corte.t, corte.colchon);
      });
      return;
    }
    abrirFlujoEn(desdeSegundos, saltaReabriendo() && desdeSegundos > 1 ? Math.floor(desdeSegundos) : 0);
  };

  const abrirFlujoEn = (desdeSegundos: number, desfase: number, colchon = 0) => {
    // El servidor recorta con `-ss` y copia las pistas: el flujo empieza en ese
    // segundo y su reloj interno vuelve a cero, de ahí el desfase.
    apuntar('abre fichero ' + fileId + ' desde ' + Math.round(desdeSegundos) + ' s' + (convertir ? ' convertido' : porTuberia() ? ' por tuberia' : ' directo') + (audioOrdinal ? ' audio ' + audioOrdinal : '') + (modoAudio !== 'normal' ? ' ' + modoAudio : '') + ' · tecla hace ' + Math.round((Date.now() - ultimaTecla) / 1000) + ' s · iba por ' + Math.round(reproductor.tiempo()) + ' s ' + reproductor.estado());
    abiertoA = Date.now();
    reproductor.cerrar();
    lienzo.innerHTML = '';
    cargando.style.display = 'block';
    capaSubs.innerHTML = '';
    const v = infoServidor ? infoServidor.video : null;
    const rect = v
      ? calcularRectDisplay(v.width, v.height, v.dar, v.sar)
      : (fichero && fichero.width && fichero.height ? calcularRectDisplay(fichero.width, fichero.height) : undefined);
    reproductor.abrir(
      urlReproduccion(fileId, porTuberia() ? audioId : undefined, desfase, modoAudio, convertir, colchon > 0),
      lienzo,
      desdeSegundos,
      duracionFichero,
      {
        audio: porTuberia() ? 0 : audioOrdinal,
        subtitulo: subNativo(),
      },
      desfase - colchon,
      rect,
    );
    window.setTimeout(() => {
      refrescarPlay();
      desfasarIncrustada();
    }, 1500);
  };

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
  let temporizadorWatchNext = 0;
  let watchNextCancelado = false;
  let watchNextFocoPrimario = true;
  let creditosDeRespaldo: RangoSalto | null = null;

  const cerrarWatchNext = () => {
    window.clearInterval(temporizadorWatchNext);
    temporizadorWatchNext = 0;
    tarjetaWatchNext.classList.remove('visible');
    tarjetaWatchNext.innerHTML = '';
  };

  const pintarFocoWatchNext = () => {
    const bVer = tarjetaWatchNext.querySelector<HTMLElement>('[data-wn-ver]');
    const bCred = tarjetaWatchNext.querySelector<HTMLElement>('[data-wn-cred]');
    if (bVer && bCred) {
      bVer.className = 'boton-watch-next primario' + (watchNextFocoPrimario ? ' enfocado' : '');
      bCred.className = 'boton-watch-next secundario' + (!watchNextFocoPrimario ? ' enfocado' : '');
    }
  };

  const mostrarWatchNext = (sig: NonNullable<Ficha['episodes']>[number]) => {
    if (watchNextCancelado || temporizadorWatchNext) return;
    cuentaAtrasWatchNext = 12;
    watchNextFocoPrimario = true;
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
        watchNextCancelado = true;
        cerrarWatchNext();
      });
    }

    temporizadorWatchNext = window.setInterval(() => {
      cuentaAtrasWatchNext--;
      if (elCuenta) elCuenta.textContent = String(cuentaAtrasWatchNext);
      if (cuentaAtrasWatchNext <= 0) {
        cerrarWatchNext();
        saltarTramo();
      }
    }, 1000);
  };

  const revisarTramo = (segundos: number) => {
    if (!infoServidor) return;
    const haySiguiente = !!siguienteEpisodio();
    let rangos: RangoSalto[] = infoServidor.skip || [];
    if (haySiguiente && total() > 300 && !rangos.some((r) => r.kind === 'credits')) {
      if (!creditosDeRespaldo) creditosDeRespaldo = { kind: 'credits', start_s: total() - 40, end_s: total(), confidence: 0 };
      rangos = rangos.concat([creditosDeRespaldo]);
    }
    if (!rangos.length) return;
    let dentro: RangoSalto | null = null;
    for (const r of rangos) {
      // «Siguiente episodio» no depende del ajuste de saltar cabecera: se ofrece siempre.
      const maraton = encadenado && aj.modoMaraton && (r.kind === 'intro' || r.kind === 'recap');
      const ofrecer = aj.saltarCabecera || maraton || (r.kind === 'credits' && (haySiguiente || !!saga));
      if (ofrecer && segundos >= r.start_s && segundos < r.end_s - 1 && !tramosSaltados[r.kind + r.start_s]) dentro = r;
    }
    if (dentro === tramoActivo) return;
    tramoActivo = dentro;
    if (!dentro) {
      botonTramo.classList.remove('visible', 'enfocado');
      enTramo = false;
      cerrarWatchNext();
      return;
    }

    // Modo maratón: solo en un episodio encadenado, ni al abrirlo a mano ni al reanudar (ver ajustes.ts).
    if (encadenado && aj.modoMaraton && (dentro.kind === 'intro' || dentro.kind === 'recap')) {
      saltarTramo();
      return;
    }

    const sig = siguienteEpisodio();
    if (dentro.kind === 'credits' && sig && !watchNextCancelado) {
      mostrarWatchNext(sig);
      enTramo = true;
      return;
    }

    botonTramo.textContent = hayEscenaFinal(dentro)
      ? 'Ver escena final'
      : dentro.kind === 'credits' && haySiguiente ? 'Siguiente episodio'
      : dentro.kind === 'credits' && saga ? 'Siguiente de la saga: ' + saga.ficha.title : NOMBRE_TRAMO[dentro.kind] || 'Saltar';
    botonTramo.classList.add('visible', 'enfocado');
    enTramo = true;
  };

  /** ¿Queda película después de este tramo? Solo tiene sentido en los créditos. */
  const hayEscenaFinal = (tramo: RangoSalto) =>
    tramo.kind === 'credits' && !siguienteEpisodio() && total() > 0 && total() - tramo.end_s > MINIMO_POSTCREDITOS;

  const saltarTramo = () => {
    if (!tramoActivo) return;
    const tramo = tramoActivo;
    tramosSaltados[tramo.kind + tramo.start_s] = true;
    tramoActivo = null;
    enTramo = false;
    botonTramo.classList.remove('visible', 'enfocado');

    // Créditos sin nada detrás: saltarlos es terminar, no ir a los últimos
    // segundos de rótulos para que el vídeo acabe solo dos segundos después.
    if (tramo.kind === 'credits' && !hayEscenaFinal(tramo)) {
      // Con episodio siguiente, el botón dice «Siguiente episodio»: va directo, sin la cuenta atrás de cuando acaba solo.
      alTerminar(true);
      return;
    }
    llevarA(tramo.end_s);
  };

  function tratarError(mensaje: string) {
    cargando.style.display = 'none';
    quitarPortadaArranque(false);
    if (cerrado) return;
    reproductor.cerrar();
    const donde = posicionDeReintento(destinoSalto, reproductor.tiempo(), ultimaPosBuena);

    const quitarCapaError = () => {
      window.clearTimeout(temporizadorReintento);
      if (capaError && capaError.parentElement) {
        capaError.parentElement.removeChild(capaError);
        capaError = null;
      }
      alPulsar(manejarTeclas);
    };

    const reintentarYa = (convertirAhora = true) => {
      quitarCapaError();
      cargando.style.display = 'block';
      cargando.textContent = 'Cargando…';
      // Si falló en crudo, reintentar por tubería (ffmpeg convierte el audio):
      // AVPlay puede rechazar ficheros con cabeceras AAC no estándar (44.1 kHz,
      // codec_private inflado) que ffmpeg lee sin problema.
      if (!convertir && convertirAhora) {
        convertir = true;
        seleccion.convertir = true;
      }
      abrirFlujo(donde);
    };

    const mostrarPanelError = (motivoError: string, intento: number, maxIntentos: number, sEspera: number, aConvertir = true) => {
      if (!capaError) {
        capaError = document.createElement('div');
        capaError.className = 'capa';
        capaError.innerHTML =
          '<div class="panel"><h3>Error de reproducción</h3>' +
          '<p class="dato" style="color:#f87171;font-size:18px;margin-bottom:14px" data-motivo></p>' +
          '<p class="dato" data-estado></p>' +
          '<button class="linea enfocado" data-reintentar>Reintentar (modo compatibilidad)</button>' +
          '<button class="linea" data-salir>Volver a la ficha</button></div>';
        marco.appendChild(capaError);

        const txtMotivo = capaError.querySelector<HTMLElement>('[data-motivo]');
        if (txtMotivo) txtMotivo.textContent = motivoError;
        const btnReintentar = capaError.querySelector<HTMLElement>('[data-reintentar]');
        if (btnReintentar) btnReintentar.addEventListener('click', () => reintentarYa());
        const btnSalir = capaError.querySelector<HTMLElement>('[data-salir]');
        if (btnSalir) btnSalir.addEventListener('click', () => { quitarCapaError(); salir(); });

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
            else { quitarCapaError(); salir(); }
            return true;
          }
          if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.PARAR) {
            quitarCapaError();
            salir();
            return true;
          }
          return true;
        });
      }
      const txt = capaError.querySelector<HTMLElement>('[data-estado]');
      if (intento <= maxIntentos) {
        if (txt) txt.textContent = `Reintentando${aConvertir ? ' en modo compatibilidad' : ''} (${intento}/${maxIntentos}) en ${sEspera} s…`;
      } else {
        if (txt) txt.textContent = 'No se pudo reproducir tras 4 intentos. Elige una opción:';
      }
    };

    if (reintentos < 4) {
      reintentos++;
      ultimoReintento = Date.now();
      const pausas = [3000, 8000, 15000, 22000];
      const espera = pausas[reintentos - 1] || 10000;
      // Un corte de red se reintenta en el mismo modo; solo un fallo del fichero (o la red que no vuelve) pasa a convertido.
      const aConvertir = pasarAConvertir(mensaje, reintentos);
      apuntar('reintento ' + reintentos + (aConvertir ? ' en modo compatibilidad' : ' en el mismo modo') + ': ' + mensaje);
      mostrarPanelError(mensaje, reintentos, 4, Math.round(espera / 1000), aConvertir);
      window.clearTimeout(temporizadorReintento);
      temporizadorReintento = window.setTimeout(() => reintentarYa(aConvertir), espera);
      return;
    }
    mostrarPanelError(mensaje, 5, 4, 0);
  }
  /** Pinta la frase de un subtítulo de texto que dibuja la app (externo) para ese segundo de la película. */
  const pintarSubExt = (segundos: number) => {
    if (cuesExternos.length === 0) return;
    const txt = fraseEn(cuesExternos, segundos, retardoSubs);
    if (txt !== textoSubExtActual) {
      textoSubExtActual = txt;
      capaSubs.innerHTML = txt
        ? txt.split('\n').map((l) => '<span>' + esc(l) + '</span>').join('')
        : '';
    }
  };
  const reproductor = new Reproductor({
    onTiempo: (segundos, duracion) => {
      if (segundos > 0) ultimaPosBuena = segundos;
      if (portadaArranque && reproductor.tiempo() > reproductor.inicioDelFlujo + 0.3) quitarPortadaArranque(true);
      if (abiertoA && reproductor.tiempo() > reproductor.inicioDelFlujo + 0.3) {
        apuntar('en marcha a los ' + (Date.now() - abiertoA) + ' ms, en ' + segundos.toFixed(1) + ' s');
        abiertoA = 0;
        enMarchaDesde = Date.now();
      }
      // Con el vídeo ya asentado, para no quitarle disco al arrancar.
      if (enMarchaDesde && Date.now() - enMarchaDesde > 20000) adelantarCapitulos(segundos);
      // Una muestra por minuto: si la película vuelve al principio sola, se ve en qué segundo iba justo antes.
      if (Date.now() - ultimaMuestraPos > 60000) {
        ultimaMuestraPos = Date.now();
        apuntar('posicion ' + Math.round(segundos) + ' s fichero ' + fileId);
      }
      if (capaError && capaError.parentElement) {
        window.clearTimeout(temporizadorReintento);
        capaError.parentElement.removeChild(capaError);
        capaError = null;
        alPulsar(manejarTeclas);
      }
      if (destinoSalto === null) pintarTiempos(segundos);
      if (!avisoEdadMostrado && segundos >= 0) {
        avisoEdadMostrado = true;
        mostrarAvisoEdad(ficha, marco.querySelector<HTMLElement>('.reproductor') || marco);
      }
      pintarSubExt(segundos);
      const t = duracion || duracionFichero;
      revisarTramo(segundos);

      // Si lleva un minuto largo yendo bien, los cortes de antes ya no cuentan.
      if (reintentos && Date.now() - ultimoReintento > 60000) reintentos = 0;

      if (Date.now() - ultimoGuardado > 15000 && segundos > 5) {
        ultimoGuardado = Date.now();
        const trSub = subOrdinal >= 0 ? infoServidor?.subtitles.filter((s) => s.source === 'embedded')[subOrdinal] : subOrdinal <= -10 ? infoServidor?.subtitles.filter((s) => s.source === 'external')[-(subOrdinal + 10)] : null;
        void guardarPunto({
          itemId: ficha.id, episodeId, position: segundos, duration: t || undefined,
          audio: audioId, subtitle: subOrdinal === -1 ? 'off' : trSub ? trSub.id : 'off'
        }).catch(() => undefined);
      }
      // La pantalla de informacion se repinta cada dos segundos, no cada uno:
      // rehacerla obliga a preguntarle las pistas a AVPlay, y es una llamada
      // nativa que no hace falta repetir mientras solo cambia el reloj.
      if (infoVisible && Date.now() - ultimaInfo > 2000) {
        ultimaInfo = Date.now();
        pintarInfo();
      }
      if (osd.classList.contains('visible') && !enBotones && Date.now() > ocultarEn) osd.classList.remove('visible');
    },
    onBuffer: (esperando) => {
      if (esperando) apuntar('buffer en ' + Math.round(reproductor.tiempo()) + ' s');
      cargando.style.display = esperando ? 'block' : 'none';
    },
    onFin: () => {
      apuntar('fin del flujo en ' + Math.round(reproductor.tiempo()) + ' s de ' + Math.round(duracionFichero) + ' s');
      alTerminar();
    },
    onError: (mensaje) => {
      cargando.style.display = 'none';
      if (cerrado) return;
      apuntar('error de reproduccion fichero ' + fileId + ' a los ' + Math.round(reproductor.tiempo()) + ' s: ' + mensaje);
      // Un 403 (perfil sin permiso o tiempo de hoy agotado) no se arregla reintentando: se pregunta al
      // servidor por qué y, si es eso, se dice y se vuelve a la ficha.
      api.pistas(fileId).then(
        () => tratarError(mensaje),
        (e: Error & { status?: number }) => {
          if (cerrado) return;
          if (e.status === 403) { reproductor.cerrar(); avisoRapido(e.message); salir(); }
          else tratarError(mensaje);
        },
      );
    },
    onSubtitulo: (texto, milisegundos) => {
      window.clearTimeout(temporizadorSub);
      if (subOrdinal < 0) {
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
      temporizadorSub = window.setTimeout(() => { capaSubs.innerHTML = ''; }, dura);
    },
  });
  // Para el salvapantallas: necesita saber si hay algo en pausa ahora mismo,
  // y esta es la única instancia viva mientras dura la película.
  ponerReproductorActivo(reproductor);

  // Solo AVPlay: el <video> del navegador vuelve a pedir su trozo y sigue donde iba.
  if (reproductor.usaNativo) {
    reproductor.alReanudarTarde = (segundos) => {
      apuntar('reanuda tras pausa larga: reabre');
      abrirFlujo(segundos > 0 ? segundos : ultimaPosBuena);
    };
  }

  // AVPlay pierde el decodificador cuando la app pasa a segundo plano (cambiar
  // de app en la tele). Al volver, dispara onerror y sale "Error de reproducción".
  // Pausar al irse y reabrir al volver lo evita.
  var posAlSuspender = -1;
  var suspendido = false;
  var pausadoAlSuspender = false;
  var manejarVisibilidad = function () {
    if (cerrado) return;
    if (document.visibilityState === 'hidden') {
      var est = reproductor.estado();
      if (est === 'PLAYING' || est === 'PAUSED') {
        pausadoAlSuspender = est === 'PAUSED';
        posAlSuspender = reproductor.tiempo();
        // Cerrar, no pausar: en pausa AVPlay mantenía abierta la conexión con el servidor y el decodificador
        // durante todo el reposo de la tele, y al encender costaba arrancar. Al volver se reabre en la misma posición.
        try { reproductor.cerrar(); } catch (e) { /* ya parado */ }
        suspendido = true;
      }
    } else if (suspendido) {
      suspendido = false;
      var pos = posAlSuspender > 0 ? posAlSuspender : desde;
      window.setTimeout(function () {
        if (cerrado) return;
        // Se dejó en pausa: vuelve en pausa (antes arrancaba sola al regresar de YouTube).
        reproductor.pausarAlEmpezar = pausadoAlSuspender;
        abrirFlujo(pos);
      }, 300);
    }
  };
  document.addEventListener('visibilitychange', manejarVisibilidad);

  /* --------------------------------------------------------------- saltos */

  const aplicarSalto = () => {
    if (destinoSalto === null) return;
    const objetivo = destinoSalto;
    destinoSalto = null;
    marca.style.display = 'none';
    tSalto.textContent = '';
    esconderPrevia();
    llevarA(objetivo, 'salto');
    if (!enBotones && tramoActivo && objetivo >= tramoActivo.start_s && objetivo < tramoActivo.end_s - 1) {
      enTramo = true;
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
    const base = destinoSalto === null ? reproductor.tiempo() : destinoSalto;
    // Si el salto se hace reabriendo, se puede ir a cualquier punto del fichero.
    // Solo cuando se busca DENTRO del flujo hay suelo: el trozo que se está
    // recibiendo empieza donde empieza. Con el suelo puesto siempre, rebobinar
    // después de un salto no pasaba del punto de corte: de 2:43 se iba a 2:36
    // en vez de a 2:13.
    const suelo = saltaReabriendo() ? 0 : reproductor.inicioDelFlujo;
    destinoSalto = Math.max(suelo, Math.min(t > 3 ? t - 3 : t, base + delta));

    const diferencia = destinoSalto - reproductor.tiempo();
    tSalto.textContent = (diferencia >= 0 ? '+' : '−') + reloj(Math.abs(diferencia));
    tActual.textContent = reloj(destinoSalto);
    // La hora de fin también, mientras se elige el salto: saltar diez minutos
    // adelante y ver que se termina diez minutos antes es media gracia de esto.
    if (t && ajustes().horaDeFin) tFin.textContent = 'Termina a las ' + horaDeFin(Math.max(0, t - destinoSalto));
    if (t) {
      marca.style.left = Math.min(100, (destinoSalto / t) * 100) + '%';
      marca.style.display = 'block';
    }
    if (t) mostrarPrevia(destinoSalto, (destinoSalto / t) * 100);
    mostrar();
    window.clearTimeout(temporizadorSalto);
    temporizadorSalto = window.setTimeout(aplicarSalto, 600);
  };

  /* ------------------------------------------------------------- pantalla */

  // «Para» del administrador o del límite diario: lo recoge el sondeo general (escucharAlMovil) y llama aquí.
  ponerAlPararDesdeAviso((motivo) => {
    aviso(motivo || 'El administrador ha parado la reproducción');
    salir();
  });

  /*
   * AVPlay solo avisa del tiempo cada ~0,5 s (medido en la QN93A: saltos de 0,503 s), así que los subtítulos que pinta
   * la app entraban y salían hasta medio segundo tarde. Se pregunta la hora cada 100 ms mientras haya frases cargadas.
   * Se apaga solo al cerrar el reproductor, salga por donde salga.
   */
  const relojSubs = window.setInterval(() => {
    if (cerrado) { window.clearInterval(relojSubs); quitarPgs(); return; }
    if (cuesExternos.length > 0 && reproductor.reproduciendo()) pintarSubExt(reproductor.tiempo());
  }, 100);

  const salir = () => {
    if (cerrado) return;
    cerrado = true;
    ponerAlPararDesdeAviso(null);
    // La cuenta atrás de «Siguiente episodio» seguía tras salir por «parar», el límite diario o Stop, y al llegar a
    // cero arrancaba el episodio siguiente desde una pantalla que ya no existía.
    window.clearInterval(temporizadorWatchNext);
    temporizadorWatchNext = 0;
    document.removeEventListener('visibilitychange', manejarVisibilidad);
    ponerReproductorActivo(null);
    ponerPortadaGuardada(null);
    window.clearTimeout(temporizadorReintento);
    if (capaError && capaError.parentElement) {
      capaError.parentElement.removeChild(capaError);
      capaError = null;
    }
    window.clearTimeout(temporizadorSalto);
    window.clearTimeout(temporizadorSub);
    const t = reproductor.tiempo();
    reproductor.cerrar();
    const navegar = () => {
      if (alVolver) alVolver();
      else void pantallaFicha(ficha.id);
    };
    if (!marcadoVisto && t > 5) {
      const trSub = subOrdinal >= 0 ? infoServidor?.subtitles.filter((s) => s.source === 'embedded')[subOrdinal] : subOrdinal <= -10 ? infoServidor?.subtitles.filter((s) => s.source === 'external')[-(subOrdinal + 10)] : null;
      let navegado = false;
      const irUnaVez = () => { if (!navegado) { navegado = true; navegar(); } };
      window.setTimeout(irUnaVez, 3000);
      guardarPunto({
        itemId: ficha.id, episodeId, position: t, duration: total() || undefined,
        audio: audioId, subtitle: subOrdinal === -1 ? 'off' : trSub ? trSub.id : 'off'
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
    if (cerrado) return;
    cerrado = true;
    window.clearInterval(temporizadorWatchNext);
    temporizadorWatchNext = 0;
    document.removeEventListener('visibilitychange', manejarVisibilidad);
    ponerReproductorActivo(null);
    marcadoVisto = true;
    ponerPortadaGuardada(null);
    const durTerminar = total() || duracionFichero;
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
      reproductor.cerrar();
      pantallaReproductor(ficha, sig.file_id, sig.id, 0, alVolver, true);
      return;
    }
    const otra = sig ? null : saga;
    const verOtra = () => pantallaReproductor((otra as { ficha: Ficha }).ficha, otra!.fileId, null, otra!.desde, null);
    if (directo && otra) {
      reproductor.cerrar();
      verOtra();
      return;
    }
    if ((!sig || !sig.file_id) && !otra) {
      reproductor.cerrar();
      if (alVolver) alVolver();
      else void pantallaFicha(ficha.id);
      return;
    }
    reproductor.cerrar();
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

  /* ---------------------------------------------------------- información */

  const filaInfo = (etiqueta: string, valor: string) =>
    '<div class="fila-info"><span>' + esc(etiqueta) + '</span><b>' + esc(valor) + '</b></div>';

  const NOMBRE_MODO: Record<string, string> = {
    normal: 'Normal (la pista original, intacta)',
    night: 'Nocturno: menos golpes, voces al mismo nivel',
    dialogue: 'Voces claras: mezcla a estéreo subiendo el centro',
  };

  function pintarInfo() {
    const inf = infoServidor;
    const v = inf && inf.video ? inf.video : null;
    const pistaAudio = inf && inf.audio[audioOrdinal] ? inf.audio[audioOrdinal] : undefined;
    const subs = reproductor.pistasNativas('TEXT');

    panelInfo.innerHTML =
      '<h3>Reproducción</h3>' +
      filaInfo(
        'Modo',
        modoAudio !== 'normal'
          ? 'Audio reprocesado a DD+ · vídeo sin tocar'
          : convertir
            ? 'Audio convertido a DD+ 5.1 · vídeo sin tocar'
            : 'Directo: el fichero original, sin transcodificar',
      ) +
      filaInfo(
        'Fichero',
        (inf ? nombreContenedor(inf.container) : '') +
          (inf && inf.size ? ' · ' + peso(inf.size) : '') +
          (inf && inf.bitrate ? ' · ' + Math.round(inf.bitrate / 1000000) + ' Mb/s' : ''),
      ) +
      filaInfo(
        'Vídeo',
        v
          ? (v.codec || '').toUpperCase() + ' · ' + v.width + '×' + v.height +
            ' · ' + (Math.round(v.fps * 1000) / 1000) + ' fps' + (v.hdr ? ' · ' + v.hdr : '')
          : '—',
      ) +
      filaInfo(
        'Audio',
        pistaAudio
          ? nombreAudio(pistaAudio) + (porTuberia() ? ' → reprocesado' : ' → tal cual a la barra')
          : '—',
      ) +
      filaInfo('Escucha', NOMBRE_MODO[modoAudio]) +
      filaInfo(
        'Subtítulos',
        subOrdinal < 0
          ? 'Apagados'
          : (subs[subOrdinal] && subs[subOrdinal].idioma ? idioma(subs[subOrdinal].idioma) : 'Pista ' + (subOrdinal + 1)) +
            ' · del propio fichero, sin quemar' +
            (retardoSubs ? ' · desfase ' + (retardoSubs / 1000).toFixed(1) + ' s' : ''),
      ) +
      (inf && inf.chapters && inf.chapters.length > 1 ? filaInfo('Capítulos', String(inf.chapters.length)) : '') +
      filaInfo('Estado', reproductor.estado() + ' · ' + reloj(reproductor.tiempo()) + ' de ' + reloj(total())) +
      filaInfo('Servidor', servidor().replace(/^https?:\/\//, '')) +
      (reproductor.fallo ? filaInfo('Último aviso', reproductor.fallo) : '');
  }

  const alternarInfo = () => {
    infoVisible = !infoVisible;
    panelInfo.style.display = infoVisible ? 'block' : 'none';
    if (infoVisible) pintarInfo();
  };

  /* ------------------------------------------------------------ las pistas */

  /** Dónde abrir el menú pequeño: sobre el botón del OSD que tiene el foco. */
  const anclaMenu = (): number => {
    // offsetLeft y no getBoundingClientRect: este da píxeles de pantalla, que con escala no son los del diseño (1920).
    let x = 0;
    for (let e = enBotones ? botones[iBoton] as HTMLElement | null : null; e; e = e.offsetParent as HTMLElement | null) x += e.offsetLeft;
    return x || 110;
  };

  // Antes, este botón pasaba al modo siguiente a ciegas; ahora se elige en un menú (los mismos tres del de audio).
  const menuEscucha = () => {
    const opciones: OpcionLista[] = [
      { valor: -10, texto: 'Normal', nota: 'la pista llega intacta; el Atmos sigue siendo Atmos' },
      { valor: -11, texto: 'Volumen nocturno', nota: 'comprime los golpes; recodifica a DD+ y se pierde el Atmos' },
      { valor: -12, texto: 'Voces claras', nota: 'estéreo con el canal central subido; se pierde el multicanal' },
    ];
    const actualModo = modoAudio === 'night' ? -11 : modoAudio === 'dialogue' ? -12 : -10;
    menuLista('Escucha', opciones, actualModo, (v) => { cambiarAudio(v); construirBotones(); }, () => alPulsar(manejarTeclas), anclaMenu());
  };

  const menuAudio = () => {
    if (!infoServidor || !infoServidor.audio.length) {
      aviso('Todavía no se han leído las pistas');
      return;
    }
    const opciones: OpcionLista[] = infoServidor.audio.map((a, n) => ({
      valor: n,
      texto: nombreAudio(a),
      nota: a.compatible === false ? 'la tele no la lee: el servidor la convierte a DD+ 5.1' : undefined,
    }));
    // Los modos de escucha tienen su propio botón y menú (menuEscucha) desde el 03/12/2026: aquí solo las pistas.

    menuLista('Pista de audio', opciones, audioOrdinal, cambiarAudio, () => alPulsar(manejarTeclas), anclaMenu());
  };

  function cambiarAudio(n: number) {
    const inf = infoServidor;
    if (!inf) return;

    if (n <= -10) {
      const nuevo = n === -11 ? 'night' : n === -12 ? 'dialogue' : 'normal';
      if (nuevo === modoAudio) return;
      modoAudio = nuevo as 'normal' | 'night' | 'dialogue';
      guardarAjustes({ modoAudio: modoAudio });
      abrirFlujo(reproductor.tiempo());
      avisoRapido(modoAudio === 'normal' ? 'Audio original' : modoAudio === 'night' ? 'Volumen nocturno' : 'Voces claras');
      return;
    }

    const pista = inf.audio[n];
    const necesitaConvertir = !!pista && pista.compatible === false;
    const antes = porTuberia();
    audioOrdinal = n;
    audioId = pista ? pista.id : undefined;
    convertir = necesitaConvertir;
    seleccion.fileId = fileId;
    seleccion.audio = n;
    seleccion.audioId = audioId;
    seleccion.convertir = necesitaConvertir;
    if (ficha.kind === 'show' && !extra) recordarSerie(ficha.id, 'audio', inf, n);

    // Volver a la primera pista es el fichero en crudo; cualquier otra, o una
    // que hay que convertir, es otro flujo del servidor (ver `porTuberia`).
    if (porTuberia() || antes) {
      abrirFlujo(reproductor.tiempo());
      aviso(necesitaConvertir ? 'Convirtiendo el audio a DD+ 5.1…' : 'Cambiando de pista…');
      return;
    }
    if (reproductor.elegirAudio(n)) avisoRapido('Audio: ' + nombreAudio(pista));
    else abrirFlujo(reproductor.tiempo());
  }

  const menuSubtitulos = () => {
    const nativas = reproductor.pistasNativas('TEXT');
    const delServidor = infoServidor ? infoServidor.subtitles.filter((x) => x.source === 'embedded') : [];
    const externos = infoServidor ? infoServidor.subtitles.filter((x) => x.source === 'external') : [];

    const opciones: OpcionLista[] = [{ valor: -1, texto: 'Desactivados' }];
    delServidor.forEach((info, idx) => {
      const lang = info.language || (nativas[idx] && nativas[idx].idioma) || '';
      const pgsTag = info.codec === 'hdmv_pgs_subtitle' ? ' [PGS]' : '';
      opciones.push({
        valor: idx,
        texto: info.title
          ? 'Incrustado: ' + info.title + (lang ? ' (' + idioma(lang) + ')' : '') + pgsTag
          : (idioma(lang) ? 'Incrustado: ' + idioma(lang) + (info.forced ? ' (forzados)' : '') : 'Incrustado ' + (idx + 1)) + pgsTag,
      });
    });
    externos.forEach((ext, idx) => {
      opciones.push({
        valor: -(10 + idx),
        texto: 'Externo (SRT): ' + (ext.title ? ext.title : idioma(ext.language) + (ext.forced ? ' (forzados)' : '')),
      });
    });
    if (soyAdmin && !extra) {
      opciones.push({
        valor: -5,
        texto: '🔍 Buscar subtítulos en internet…',
        nota: 'SubSource / OpenSubtitles',
      });
    }
    opciones.push({
      valor: -3,
      texto: 'Ajustar el desfase…',
      nota: retardoSubs ? 'ahora: ' + (retardoSubs / 1000).toFixed(1) + ' s' : 'ahora: sincronizados',
    });
    menuLista('Subtítulos', opciones, subOrdinal, cambiarSubtitulo, () => alPulsar(manejarTeclas), anclaMenu());
  };

  const buscarSubtitulosInternet = async () => {
    aviso('Buscando subtítulos (ES e EN)…');
    try {
      const res = await api.buscarCandidatosSubtitulos(fileId, 'es,en');
      if (!res.ok || !res.candidates || res.candidates.length === 0) {
        aviso('No se encontraron subtítulos en internet');
        return;
      }
      mostrarSelectorCandidatos(res.candidates);
    } catch (e) {
      aviso('Error buscando subtítulos: ' + (e as Error).message);
    }
  };

  const mostrarSelectorCandidatos = (candidatos: CandidatoSubtitulo[]) => {
    const opciones: OpcionLista[] = candidatos.map((c, i) => {
      const flag = c.language === 'es' ? '🇪🇸' : '🇬🇧';
      const forz = c.forced ? ' (forzados)' : '';
      const sdh = c.hearingImpaired ? ' [SDH]' : '';
      const notaPartes: string[] = [`[${c.provider}]`];
      if (c.rating > 0) notaPartes.push(`⭐ ${c.rating}`);
      if (c.downloads > 0) notaPartes.push(`${c.downloads} descargas`);
      if (c.comment) notaPartes.push(c.comment);

      return {
        valor: i,
        texto: `${flag} ${c.language.toUpperCase()}${forz}${sdh}: ${c.release}`,
        nota: notaPartes.join(' · '),
      };
    });

    menuLista('Elegir subtítulo para descargar', opciones, 0, async (idx) => {
      const elegido = candidatos[idx];
      if (!elegido) return;
      aviso('Descargando subtítulo…');
      try {
        const dlRes = await api.descargarCandidatoSubtitulo(fileId, elegido);
        if (dlRes.ok) {
          aviso('¡Subtítulo descargado!');
          infoServidor = await api.pistas(fileId);
          const extTracks = infoServidor.subtitles.filter((s) => s.source === 'external');
          const extIdx = extTracks.findIndex((s) => dlRes.trackId ? s.id === dlRes.trackId : (dlRes.fileName ? s.title === dlRes.fileName : false));
          if (extIdx >= 0) {
            cambiarSubtitulo(-(10 + extIdx));
          } else if (extTracks.length > 0) {
            cambiarSubtitulo(-10);
          }
        } else {
          aviso('Fallo al descargar el subtítulo');
        }
      } catch (err) {
        aviso('Error al descargar: ' + (err as Error).message);
      }
    }, () => alPulsar(manejarTeclas));
  };

  function cambiarSubtitulo(n: number) {
    if (n === -4) return;
    if (n === -5) {
      void buscarSubtitulosInternet();
      return;
    }
    if (n === -3) {
      panelDesfase();
      return;
    }
    subOrdinal = n;
    seleccion.fileId = fileId;
    seleccion.subtitulo = n;
    if (ficha.kind === 'show' && !extra && infoServidor) recordarSerie(ficha.id, 'subs', infoServidor, n);
    capaSubs.innerHTML = '';
    if (n === -1) {
      pedidoSub++;
      quitarPgs();
      pidiendoPropia = '';
      incrustadaPropia = false;
      cuesExternos = [];
      textoSubExtActual = '';
      reproductor.elegirSubtitulo(-1);
      avisoRapido('Subtítulos apagados');
    } else if (n <= -10 && infoServidor) {
      const extTracks = infoServidor.subtitles.filter((s) => s.source === 'external');
      const tr = extTracks[-(n + 10)];
      if (tr) {
        if (tr.offsetMs !== undefined) retardoSubs = tr.offsetMs;
        reproductor.elegirSubtitulo(-1);
        cargarSubExterno(tr.id);
        avisoRapido('Subtítulo externo puesto');
      }
    } else if (infoServidor) {
      const delServidor = infoServidor.subtitles.filter((x) => x.source === 'embedded');
      const tr = delServidor[n];
      if (tr && tr.offsetMs !== undefined) retardoSubs = tr.offsetMs;
      if (tr && tr.codec === 'hdmv_pgs_subtitle') {
        reproductor.elegirSubtitulo(-1);
        cargarSubExterno(tr.id);
        avisoRapido('Subtítulo PGS puesto');
      } else {
        pedidoSub++;
        quitarPgs();
        pidiendoPropia = '';
        incrustadaPropia = false;
        cuesExternos = [];
        textoSubExtActual = '';
        if (reproductor.elegirSubtitulo(n)) {
          avisoRapido('Subtítulos puestos');
          desfasarIncrustada();
        } else if (tr) {
          cargarSubExterno(tr.id);
          avisoRapido('Subtítulos puestos (servidor)');
        } else {
          aviso('No se pudo cambiar: ' + (reproductor.fallo || 'la tele lo rechaza'));
        }
      }
    }
  }

  /**
   * Desfase de los subtítulos en vivo (HUD translúcido en cabecera sin tapar vídeo ni texto).
   */
  function panelDesfase() {
    const estabaReproduciendo = reproductor.reproduciendo();
    if (estabaReproduciendo) {
      reproductor.pausar();
      refrescarPlay();
    }
    // Ocultar barra, tiempos y OSD para dejar la imagen completamente limpia
    osd.classList.remove('visible');
    enBotones = false;
    pintarFocoBotones();

    const capa = document.createElement('div');
    capa.className = 'capa capa-desfase-hud';
    capa.innerHTML =
      '<div class="panel-desfase-hud">' +
      '<div class="desfase-titulo">Sincronía de subtítulos</div>' +
      '<div class="desfase">◀ <b data-valor>0,0 s</b> ▶</div>' +
      '<p class="pista-ayuda">◄ / ► ajustar · Play pausar/reanudar · Enter guardar · Volver salir</p></div>';
    marco.appendChild(capa);
    const etiqueta = capa.querySelector<HTMLElement>('[data-valor]')!;
    const pintarValor = () => {
      const segundos = Math.abs(retardoSubs / 1000);
      const texto = retardoSubs % 1000 === 0 ? segundos.toFixed(1) : segundos.toFixed(2);
      etiqueta.textContent = (retardoSubs >= 0 ? '+' : '−') + texto.replace('.', ',') + ' s';
    };
    pintarValor();

    const refrescarSubEnPausa = () => {
      if (cuesExternos.length > 0) {
        const txt = fraseEn(cuesExternos, reproductor.tiempo(), retardoSubs);
        textoSubExtActual = txt;
        capaSubs.innerHTML = txt
          ? '<span>' + esc(txt).replace(/\n/g, '<br>') + '</span>'
          : '';
      }
    };
    refrescarSubEnPausa();

    const mover = (paso: number) => {
      retardoSubs = Math.max(-10000, Math.min(10000, retardoSubs + paso));
      pintarValor();
      refrescarSubEnPausa();
      desfasarIncrustada();
    };
    const cerrar = () => {
      if (capa.parentElement) capa.parentElement.removeChild(capa);
      refrescarPlay();
      alPulsar(manejarTeclas);
      if (estabaReproduciendo && !reproductor.reproduciendo()) {
        reproductor.reproducir();
        refrescarPlay();
      }
    };

    alPulsar((tecla) => {
      if (tecla === TECLA.DERECHA) { mover(250); return true; }
      if (tecla === TECLA.IZQUIERDA) { mover(-250); return true; }
      if (tecla === TECLA.REPRODUCIR || tecla === TECLA.PAUSA || tecla === TECLA.PLAY_PAUSA) {
        reproductor.alternarPausa();
        refrescarPlay();
        return true;
      }
      if (tecla === TECLA.ENTRAR) {
        let pistaId: string | null = null;
        if (subOrdinal <= -10 && infoServidor) {
          const extTracks = infoServidor.subtitles.filter((s) => s.source === 'external');
          pistaId = extTracks[-(subOrdinal + 10)]?.id ?? null;
        } else if (subOrdinal >= 0 && infoServidor) {
          const delServidor = infoServidor.subtitles.filter((x) => x.source === 'embedded');
          pistaId = delServidor[subOrdinal]?.id ?? null;
        }
        if (pistaId) {
          const guardada = infoServidor!.subtitles.filter((s) => s.id === pistaId)[0];
          if (guardada) guardada.offsetMs = retardoSubs;
          api.guardarOffsetSubtitulo(fileId, pistaId, retardoSubs).catch(() => {});
        }
        aviso('Desfase guardado para esta pista');
        cerrar();
        return true;
      }
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) { cerrar(); return true; }
      return true;
    });
  }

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
      const caps = (infoServidor && infoServidor.chapters) || [];
      while (!cerrado && ocupadas < 2) {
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
    const caps = (infoServidor && infoServidor.chapters) || [];
    if (capitulosAdelantados || caps.length < 2) return;
    capitulosAdelantados = true;
    let n = 0;
    for (let k = 0; k < caps.length; k++) if (segundos >= caps[k].start) n = k;
    fotosCapitulos.pedir(n);
  };

  const menuCapitulos = () => {
    const caps = infoServidor && infoServidor.chapters ? infoServidor.chapters : [];
    if (caps.length < 2) {
      aviso('Este fichero no trae capítulos');
      return;
    }
    const ahora = reproductor.tiempo();
    let actualN = 0;
    for (let n = 0; n < caps.length; n++) if (ahora >= caps[n].start) actualN = n;

    // Ocultar controles OSD (barra, botones, disco) para despejar completamente la pantalla
    osd.classList.remove('visible');
    enBotones = false;
    pintarFocoBotones();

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
      if (puestas[n] || !tira || fotosCapitulos.lista(n)) return;
      puestas[n] = true;
      const t = tira;
      const nTile = miniaturaPara(caps[n].start);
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
        mostrar();
      } else {
        osd.classList.remove('visible');
        enBotones = false;
        pintarFocoBotones();
      }
      alPulsar(manejarTeclas);
    };

    tarjetas.forEach((el, idx) => {
      el.addEventListener('click', () => {
        cerrar(false);
        llevarA(caps[idx].start);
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
        reproductor.alternarPausa();
        refrescarPlay();
        return true;
      }
      if (tecla === TECLA.ENTRAR) {
        cerrar(false);
        llevarA(caps[i].start);
        return true;
      }
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === 461) {
        cerrar(false);
        return true;
      }
      return true;
    });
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

    menuLista(tr('Temporizador de apagado', 'Sleep timer'), opciones, minutosApagado, (val: number) => {
      window.clearTimeout(timerApagado);
      minutosApagado = val;
      if (val === 0) {
        avisoRapido(tr('Temporizador desactivado', 'Sleep timer disabled'));
      } else if (val === -1) {
        avisoRapido(tr('Se apagará al terminar la reproducción', 'Will stop at end of video'));
      } else {
        avisoRapido(tr('Apagado en ' + val + ' minutos', 'Sleep in ' + val + ' minutes'));
        timerApagado = window.setTimeout(() => {
          aviso(tr('Temporizador de apagado: pausando reproducción', 'Sleep timer: pausing playback'));
          reproductor.pausar();
        }, val * 60 * 1000);
      }
      construirBotones();
    }, () => alPulsar(manejarTeclas), anclaMenu());
  };

  /** Menú de marcado rápido de tramos (cabecera, créditos y post-créditos); solo administrador. */
  const menuMarcarTramos = () => {
    const ahora = Math.round(reproductor.tiempo());
    const tiempoTxt = reloj(ahora);
    const esSerie = episodeId !== null;
    const skips = infoServidor?.skip || [];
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
              infoServidor = p;
              construirBotones();
            }
          }).catch(() => undefined);
        } else {
          aviso('No se pudo guardar la marca');
        }
      } catch (e) {
        aviso('Error al marcar: ' + (e as Error).message);
      }
    }, () => alPulsar(manejarTeclas));
  };

  /* -------------------------------------------------------------- teclado */

  const accionar = (accion: string | null) => {
    if (accion === 'atras') saltar(-aj.saltoCorto);
    else if (accion === 'alante') saltar(aj.saltoLargo);
    else if (accion === 'play') { reproductor.alternarPausa(); refrescarPlay(); mostrar(); }
    else if (accion === 'audio') menuAudio();
    else if (accion === 'escucha') menuEscucha();
    else if (accion === 'subs') menuSubtitulos();
    else if (accion === 'capitulos') menuCapitulos();
    else if (accion === 'marcar') menuMarcarTramos();
    else if (accion === 'dormir') menuTemporizadorDormir();
    else if (accion === 'info') alternarInfo();
    else if (accion === 'siguiente') {
      alTerminar(true);
    }
  };

  /** Cualquier flecha aparta el botón de saltar: quien navega no quiere saltar. */
  const soltarTramo = () => {
    if (!enTramo) return;
    enTramo = false;
    botonTramo.classList.remove('enfocado');
  };

  function manejarTeclas(tecla: number): boolean {
    // Las teclas propias del mando funcionan siempre, con los controles a la
    // vista o sin ellos.
    if (tecla === TECLA.PARAR) { salir(); return true; }
    if (tecla === TECLA.REPRODUCIR) { reproductor.reproducir(); refrescarPlay(); mostrar(); return true; }
    if (tecla === TECLA.PAUSA) { reproductor.pausar(); refrescarPlay(); mostrar(); return true; }
    if (tecla === TECLA.PLAY_PAUSA) { reproductor.alternarPausa(); refrescarPlay(); mostrar(); return true; }
    if (tecla === TECLA.AVANZAR) { soltarTramo(); saltar(aj.saltoLargo); return true; }
    if (tecla === TECLA.RETROCEDER) { soltarTramo(); saltar(-aj.saltoCorto); return true; }
    if (tecla === TECLA.INFO) { alternarInfo(); mostrar(); return true; }

    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      if (temporizadorWatchNext) {
        watchNextCancelado = true;
        cerrarWatchNext();
        return true;
      }
      if (infoVisible) { alternarInfo(); return true; }
      if (enTramo) { soltarTramo(); return true; }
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
        enBotones = false;
        pintarFocoBotones();
        osd.classList.remove('visible');
        return true;
      }
      salir();
      return true;
    }

    // Navegación en la tarjeta Watch Next
    if (temporizadorWatchNext) {
      if (tecla === TECLA.IZQUIERDA || tecla === TECLA.DERECHA) {
        watchNextFocoPrimario = !watchNextFocoPrimario;
        pintarFocoWatchNext();
        return true;
      }
      if (tecla === TECLA.ENTRAR) {
        if (watchNextFocoPrimario) {
          cerrarWatchNext();
          saltarTramo();
        } else {
          watchNextCancelado = true;
          cerrarWatchNext();
        }
        return true;
      }
      return true;
    }

    // El botón de saltar cabecera tiene prioridad mientras esté enfocado.
    if (enTramo && tecla === TECLA.ENTRAR) { saltarTramo(); return true; }

    if (enBotones) {
      if (tecla === TECLA.DERECHA) { iBoton = Math.min(botones.length - 1, iBoton + 1); pintarFocoBotones(); mostrar(); return true; }
      if (tecla === TECLA.IZQUIERDA) { iBoton = Math.max(0, iBoton - 1); pintarFocoBotones(); mostrar(); return true; }
      if (tecla === TECLA.ARRIBA) {
        enBotones = false;
        pintarFocoBotones();
        if (tramoActivo && botonTramo.classList.contains('visible')) {
          enTramo = true;
          botonTramo.classList.add('enfocado');
        }
        mostrar();
        return true;
      }
      if (tecla === TECLA.ABAJO) {
        if (infoServidor && infoServidor.chapters && infoServidor.chapters.length >= 2) {
          menuCapitulos();
          return true;
        }
        mostrar();
        return true;
      }
      if (tecla === TECLA.ENTRAR) { accionar(botones[iBoton].getAttribute('data-accion')); return true; }
      mostrar();
      return true;
    }

    if (tecla === TECLA.ARRIBA && tramoActivo && botonTramo.classList.contains('visible')) {
      enTramo = true;
      botonTramo.classList.add('enfocado');
      mostrar();
      return true;
    }

    if (tecla === TECLA.DERECHA) { soltarTramo(); saltar(aj.saltoLargo); return true; }
    if (tecla === TECLA.IZQUIERDA) { soltarTramo(); saltar(-aj.saltoCorto); return true; }
    if (tecla === TECLA.ABAJO) { soltarTramo(); enBotones = true; pintarFocoBotones(); mostrar(); return true; }
    if (tecla === TECLA.ENTRAR) { reproductor.alternarPausa(); refrescarPlay(); mostrar(); return true; }
    mostrar();
    return true;
  }

  /* --------------------------------------------------------------- arranque */

  botonTramo.addEventListener('click', saltarTramo);
  pedirTira();
  construirBotones();
  pintarTiempos(desde);
  mostrar();
  alPulsar(manejarTeclas);

  /*
   * Si hay elección manual para este fichero, se respeta. Si no, se consultan
   * las pistas y se decide la inicial con la preferencia de idioma y Atmos. En
   * ambos casos: si la pista no la lee la tele, el servidor convierte solo el
   * audio y en ese flujo la pista es la única, la primera.
   */
  api
    .pistas(fileId)
    .then((info) => {
      infoServidor = info;
      if (info.duration && !duracionFichero) duracionFichero = info.duration;
      if (seleccion.fileId === fileId) {
        audioOrdinal = seleccion.audio;
        subOrdinal = seleccion.subtitulo;
        audioId = seleccion.audioId;
        convertir = seleccion.convertir;
      } else {
        audioOrdinal = pistaInicial(info.audio);
        subOrdinal = -1;
        const guardadas = pistasGuardadas(info);
        if (guardadas.audio !== null) audioOrdinal = guardadas.audio;
        if (guardadas.subtitulo !== null) subOrdinal = guardadas.subtitulo;
        const deLaSerie = !extra && seleccionSerie && seleccionSerie.itemId === ficha.id ? resolverSerie(info, seleccionSerie) : null;
        if (deLaSerie && info.savedAudio == null) {
          audioOrdinal = deLaSerie.audio;
          subOrdinal = deLaSerie.subtitulo;
        }
        const pista = info.audio[audioOrdinal];
        audioId = pista ? pista.id : undefined;
        convertir = !!pista && pista.compatible === false;
        seleccion.fileId = fileId;
        seleccion.audio = audioOrdinal;
        seleccion.subtitulo = subOrdinal;
        seleccion.audioId = audioId;
        seleccion.convertir = convertir;
      }
      construirBotones();
      pintarCapitulos();
      if (subOrdinal <= -10) {
        const extTracks = info.subtitles.filter((s) => s.source === 'external');
        const tr = extTracks[-(subOrdinal + 10)];
        if (tr) {
          cargarSubExterno(tr.id);
          // Externa: la pinta la app y el desfase lo aplica ella (`fraseEn`). Se pide el VTT con
          // `retardo=0`, así que el servidor no lo suma otra vez.
          if (tr.offsetMs) retardoSubs = tr.offsetMs;
        }
      } else if (subOrdinal >= 0) {
        const delServidor = info.subtitles.filter((s) => s.source === 'embedded');
        const tr = delServidor[subOrdinal];
        if (tr && tr.codec === 'hdmv_pgs_subtitle') {
          cargarSubExterno(tr.id);
          if (tr.offsetMs) retardoSubs = tr.offsetMs;
        } else if (tr && tr.offsetMs) {
          // Pista de texto: `abrirFlujoEn` la releva a los 1,5 s (`desfasarIncrustada`).
          retardoSubs = tr.offsetMs;
        }
      }
      abrirFlujo(desde);
    })
    .catch(() => {
      // Sin la lista de pistas se reproduce igual: la tele coge la primera.
      abrirFlujo(desde);
    });
}
