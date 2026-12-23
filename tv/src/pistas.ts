/** Elegir audio y subtítulos, y recordar la elección. */
import { type InfoReproduccion, api, idioma } from './api.ts';
import { indexar, actual, manejadorActual, enfocar, alPulsar, TECLA } from './nav.ts';
import { aviso, esc, marco } from './comun.ts';
import { soyAdmin } from './menu.ts';
import { menuLista, type OpcionLista } from './dialogos.ts';

/**
 * Selección de audio y subtítulos. Se guarda por fichero y el reproductor la
 * aplica sobre AVPlay, que enumera sus propias pistas en el orden del fichero.
 */
export const seleccion: { fileId: number; audio: number; subtitulo: number; audioId?: number; convertir: boolean } =
  { fileId: 0, audio: 0, subtitulo: -1, convertir: false };

export type PistaInfo = { id: number; codec: string; language: string | null; channels: number | null; default?: boolean; compatible?: boolean; atmos?: boolean };

export const esAtmos = (a: PistaInfo) => a.atmos === true || /atmos|joc/i.test(a.codec);

/** Nombre limpio de un códec de audio («Dolby Digital Plus Atmos», «Dolby TrueHD Atmos», «DTS-HD Master Audio»…): nunca el identificador interno. */
export function nombreCodecAudio(codec: string | null | undefined, atmos: boolean): string {
  const c = (codec || '').toLowerCase().replace(/[\s/.:-]+/g, '_');
  const conAtmos = atmos || c.indexOf('atmos') >= 0 || c.indexOf('joc') >= 0;
  if (c.indexOf('truehd') === 0 || c.indexOf('mlp') === 0) return conAtmos ? 'Dolby TrueHD Atmos' : 'Dolby TrueHD';
  if (c.indexOf('eac3') === 0 || c === 'ddp') return conAtmos ? 'Dolby Digital Plus Atmos' : 'Dolby Digital Plus';
  if (c.indexOf('ac3') === 0 || c === 'dd') return 'Dolby Digital';
  if (c.indexOf('dts') === 0) {
    if (c.indexOf('_x') >= 0) return 'DTS:X';
    if (c.indexOf('ma') >= 0 && c.indexOf('hd') >= 0) return 'DTS-HD Master Audio';
    if (c.indexOf('hra') >= 0) return 'DTS-HD High Resolution';
    if (c.indexOf('hd') >= 0) return 'DTS-HD';
    return 'DTS';
  }
  const otros: { [k: string]: string } = { aac: 'AAC', flac: 'FLAC', mp3: 'MP3', mp2: 'MP2', opus: 'Opus', vorbis: 'Vorbis', alac: 'ALAC' };
  if (otros[c]) return otros[c];
  if (c.indexOf('pcm') === 0) return 'PCM';
  return c ? c.replace(/_/g, ' ').toUpperCase() : '';
}

export function disposicionCanales(canales: number | null | undefined): string {
  const mapa: { [k: number]: string } = { 1: '1.0', 2: '2.0', 3: '2.1', 4: '4.0', 5: '5.0', 6: '5.1', 7: '6.1', 8: '7.1' };
  return canales ? (mapa[canales] || canales + 'ch') : '';
}

/**
 * Que pista de audio se pone al empezar, si nadie ha elegido a mano.
 *
 * AVPlay reproduce la primera del contenedor y no mira la marca `default`
 * (Samsung no documenta que la respete). En 81 peliculas de la biblioteca la
 * pista Atmos es la inglesa, en segunda posicion, asi que hay que decidirlo
 * aqui: idioma preferido primero; dentro del idioma, Atmos antes que 5.1 a
 * secas; y si asi se prefiere, Atmos aunque sea en otro idioma. Las pistas que
 * la tele no decodifica solo se cogen si no hay otra.
 */
export function pistaInicial(audios: PistaInfo[]): number {
  if (audios.length === 0) return 0;
  const def = audios.findIndex((a) => a.default && a.compatible !== false);
  if (def >= 0) return def;
  const comp = audios.findIndex((a) => a.compatible !== false);
  return comp >= 0 ? comp : 0;
}

/** `1 h 28 min` / `24 min`: lo que falta de una película. Vacío si no se sabe el total. */
export function textoQueFalta(posicion: number, total: number): string {
  const min = Math.round((total - posicion) / 60);
  if (!total || min < 1) return '';
  return ' · faltan ' + (min >= 60 ? Math.floor(min / 60) + ' h ' + (min % 60) + ' min' : min + ' min');
}

/**
 * Lo elegido en una serie, por IDIOMA y no por número de pista: cada episodio es
 * otro fichero con sus propias pistas. Vale para todos los episodios de ese título
 * mientras la app siga abierta (mismo criterio que la app del móvil).
 */
type SeleccionSerie = { itemId: number; audioIdioma: string | null; sub: { language: string | null; forced: boolean } | null };
export let seleccionSerie: SeleccionSerie | null = null;

function mismoIdioma(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const base = (x: string) => x.toLowerCase().trim().split(/[-_]/)[0];
  const es = (x: string) => ['spa', 'es', 'esp', 'spanish', 'castellano'].indexOf(base(x)) >= 0;
  return (es(a) && es(b)) || base(a) === base(b);
}

/** Qué pista de audio y de subtítulos de ESTE fichero corresponden a lo elegido para la serie. */
export function resolverSerie(info: InfoReproduccion, s: SeleccionSerie): { audio: number; subtitulo: number } {
  let audio = pistaInicial(info.audio);
  if (s.audioIdioma) {
    const i = info.audio.findIndex((a) => mismoIdioma(a.language, s.audioIdioma));
    if (i >= 0) audio = i;
  }
  let subtitulo = -1;
  if (s.sub) {
    const q = s.sub;
    const inc = info.subtitles.filter((x) => x.source === 'embedded');
    const ext = info.subtitles.filter((x) => x.source === 'external');
    let i = inc.findIndex((x) => mismoIdioma(x.language, q.language) && !!x.forced === q.forced);
    if (i < 0) i = inc.findIndex((x) => mismoIdioma(x.language, q.language));
    if (i >= 0) subtitulo = i;
    else {
      const j = ext.findIndex((x) => mismoIdioma(x.language, q.language));
      if (j >= 0) subtitulo = -(10 + j);
    }
  }
  return { audio, subtitulo };
}

/** Anota en la serie lo que se acaba de elegir (audio u ordinal de subtítulo). */
export function recordarSerie(itemId: number, tipo: 'audio' | 'subs', info: InfoReproduccion, v: number) {
  const s: SeleccionSerie = seleccionSerie && seleccionSerie.itemId === itemId ? seleccionSerie : { itemId, audioIdioma: null, sub: null };
  if (tipo === 'audio') {
    s.audioIdioma = info.audio[v] ? info.audio[v].language : null;
  } else if (v === -1) {
    s.sub = null;
  } else {
    const inc = info.subtitles.filter((x) => x.source === 'embedded');
    const ext = info.subtitles.filter((x) => x.source === 'external');
    const pista = v >= 0 ? inc[v] : ext[-(v + 10)];
    s.sub = pista ? { language: pista.language, forced: !!pista.forced } : null;
  }
  seleccionSerie = s;
}

/** Las etiquetas de la ficha que hablan de pistas, para pintarlas aparte. */
export function esEtiquetaDePista(t: string): boolean {
  return t.indexOf('Subs:') === 0 || /^(Dolby|DTS|AAC|FLAC|MP3|Opus|PCM|TRUEHD|EAC3|AC3)/i.test(t);
}

/**
 * Lo que este perfil dejó elegido en este fichero (audio y subtítulos), como ordinales de la lista de pistas, o null si
 * no hay nada guardado. Una sola función para la ficha, el menú y el reproductor: la ficha la ignoraba y enseñaba
 * «Español» y «Desactivados» aunque estuviera guardado el inglés con subtítulos (visto el 19/10/2026; el servidor sí lo
 * guardaba, por perfil, en `progress.audio_track` y `subtitle_track`).
 */
export function pistasGuardadas(info: InfoReproduccion): { audio: number | null; subtitulo: number | null } {
  let audio: number | null = null;
  let subtitulo: number | null = null;
  if (info.savedAudio != null) {
    const idx = info.audio.findIndex((a) => String(a.id) === String(info.savedAudio));
    if (idx >= 0) audio = idx;
  }
  if (info.savedSubtitle === 'off') {
    subtitulo = -1;
  } else if (info.savedSubtitle) {
    const subsInc = info.subtitles.filter((x) => x.source === 'embedded');
    const subsExt = info.subtitles.filter((x) => x.source === 'external');
    const iInc = subsInc.findIndex((x) => x.id === info.savedSubtitle);
    const iExt = subsExt.findIndex((x) => x.id === info.savedSubtitle);
    if (iInc >= 0) subtitulo = iInc;
    else if (iExt >= 0) subtitulo = -(10 + iExt);
  }
  return { audio: audio, subtitulo: subtitulo };
}

export async function menuPistas(fileId: number, tipo: 'audio' | 'subs', alCambiar?: (info: InfoReproduccion) => void, serieId?: number) {
  let info: InfoReproduccion;
  try {
    info = await api.pistas(fileId);
  } catch (e) {
    // El servidor explica por que (p. ej. el fichero ya no esta); si no, generico.
    const mensaje = e && (e as Error).message && (e as Error).message.indexOf('Error ') !== 0 ? (e as Error).message : 'No se pudieron leer las pistas';
    aviso(mensaje);
    return;
  }

  if (seleccion.fileId !== fileId) {
    seleccion.fileId = fileId;
    seleccion.audio = 0;
    seleccion.subtitulo = -1;
    const guardadas = pistasGuardadas(info);
    if (guardadas.audio !== null) {
      seleccion.audio = guardadas.audio;
      seleccion.audioId = info.audio[guardadas.audio].id;
      seleccion.convertir = info.audio[guardadas.audio].compatible === false;
    }
    if (guardadas.subtitulo !== null) seleccion.subtitulo = guardadas.subtitulo;
    // En una serie, si no había pista guardada para este episodio, partir de lo ya elegido para ella (por idioma)
    if (serieId !== undefined && seleccionSerie && seleccionSerie.itemId === serieId && info.savedAudio == null) {
      const r = resolverSerie(info, seleccionSerie);
      seleccion.audio = r.audio;
      seleccion.subtitulo = r.subtitulo;
      const p = info.audio[r.audio];
      seleccion.audioId = p ? p.id : undefined;
      seleccion.convertir = !!p && p.compatible === false;
    }
  }

  const subsIncrustados = info.subtitles.filter((s) => s.source === 'embedded');
  const subsExternos = info.subtitles.filter((s) => s.source === 'external');

  const opcionesSubs: { i: number; texto: string }[] = [{ i: -1, texto: 'Desactivados' }];
  subsIncrustados.forEach((sb, idx) => {
    const pgsTag = sb.codec === 'hdmv_pgs_subtitle' ? ' [PGS]' : '';
    opcionesSubs.push({
      i: idx,
      texto: 'Incrustado: ' + (sb.title ? sb.title + ' (' + idioma(sb.language) + ')' : idioma(sb.language) + (sb.forced ? ' (forzados)' : '')) + pgsTag,
    });
  });
  subsExternos.forEach((sb, idx) => {
    opcionesSubs.push({
      i: -(10 + idx),
      texto: 'Externo (SRT): ' + (sb.title ? sb.title : idioma(sb.language) + (sb.forced ? ' (forzados)' : '')),
    });
  });
  if (tipo === 'subs' && soyAdmin) {
    opcionesSubs.push({
      i: -99,
      texto: '🔍 Buscar subtítulos en internet…',
    });
  }

  const opciones =
    tipo === 'audio'
      ? info.audio.map((a, i) => ({
          i,
          texto:
            idioma(a.language) + ' · ' +
            nombreCodecAudio(a.codec, esAtmos(a)) +
            (a.channels ? ' ' + disposicionCanales(a.channels) : '') +
            (a.compatible === false ? ' · la tele no la lee: se convertirá a DD+' : ''),
        }))
      : opcionesSubs;

  const elegida = tipo === 'audio' ? seleccion.audio : seleccion.subtitulo;

  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML =
    '<div class="panel"><h3>' + (tipo === 'audio' ? 'Pista de audio' : 'Subtítulos') + '</h3>' +
    opciones
      .map(
        (o) =>
          '<button class="linea' + (o.i === elegida ? ' elegida' : '') + '" data-nav data-elegir="' + o.i + '">' +
          esc(o.texto) + '</button>',
      )
      .join('') +
    '</div>';
  marco.appendChild(capa);
  indexar();

  const anterior = actual();
  const teclasAntes = manejadorActual();
  let cancelado = false;
  const cerrar = () => {
    cancelado = true;
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    indexar();
    enfocar(anterior);
    alPulsar(teclasAntes);
  };

  const buscarSubtitulosFicha = async () => {
    capa.innerHTML =
      '<div class="panel"><h3>Buscar subtítulos</h3>' +
      '<p class="vacio" style="font-size:22px;padding:30px 0;">Buscando subtítulos (ES y EN) en internet…</p>' +
      '</div>';
    indexar();
    try {
      const res = await api.buscarCandidatosSubtitulos(fileId, 'es,en');
      if (cancelado) return;
      if (!res.ok || !res.candidates || res.candidates.length === 0) {
        capa.innerHTML =
          '<div class="panel"><h3>Buscar subtítulos</h3>' +
          '<p class="vacio" style="font-size:22px;padding:30px 0;">No se encontraron subtítulos en internet</p>' +
          '<button class="linea" data-nav data-volver>Volver</button>' +
          '</div>';
        indexar();
        const bVolver = capa.querySelector<HTMLElement>('[data-volver]');
        if (bVolver) {
          bVolver.addEventListener('click', () => {
            cerrar();
            void menuPistas(fileId, 'subs', alCambiar, serieId);
          });
          enfocar(bVolver);
        }
        return;
      }

      const opciones: OpcionLista[] = res.candidates.map((c, i) => {
        const flag = c.language === 'es' ? '🇪🇸' : '🇬🇧';
        const forz = c.forced ? ' [Forz.]' : '';
        const sdh = c.hearingImpaired ? ' [SDH]' : '';
        const notaPartes: string[] = [`[${c.provider}]`];
        if (c.rating > 0) notaPartes.push(`⭐ ${c.rating}`);
        if (c.downloads > 0) notaPartes.push(`${c.downloads} desc.`);
        if (c.comment) notaPartes.push(c.comment);

        return {
          valor: i,
          texto: `${flag} ${c.language.toUpperCase()}${forz}${sdh}: ${c.release}`,
          nota: notaPartes.join(' · '),
        };
      });

      cerrar();
      menuLista(
        'Descargar subtítulo',
        opciones,
        0,
        async (idx) => {
          const elegido = res.candidates[idx];
          if (!elegido) return;
          aviso('Descargando subtítulo…');
          try {
            const dlRes = await api.descargarCandidatoSubtitulo(fileId, elegido);
            if (dlRes.ok) {
              aviso('¡Subtítulo descargado!');
              const nuevaInfo = await api.pistas(fileId);
              const extTracks = nuevaInfo.subtitles.filter((s) => s.source === 'external');
              const extIdx = extTracks.findIndex((s) => dlRes.trackId ? s.id === dlRes.trackId : (dlRes.fileName ? s.title === dlRes.fileName : false));
              seleccion.fileId = fileId;
              if (extIdx >= 0) seleccion.subtitulo = -(10 + extIdx);
              else if (extTracks.length > 0) seleccion.subtitulo = -(10 + extTracks.length - 1);
              if (serieId !== undefined) recordarSerie(serieId, 'subs', nuevaInfo, seleccion.subtitulo);
              if (alCambiar) alCambiar(nuevaInfo);
            } else {
              aviso('Fallo al descargar el subtítulo');
            }
          } catch (err) {
            aviso('Error al descargar: ' + (err as Error).message);
          }
        },
        () => {
          void menuPistas(fileId, 'subs', alCambiar, serieId);
        },
      );
    } catch (e) {
      aviso('Error buscando subtítulos: ' + (e as Error).message);
      cerrar();
    }
  };

  capa.querySelectorAll<HTMLElement>('[data-elegir]').forEach((el) => {
    el.addEventListener('click', () => {
      const v = Number(el.getAttribute('data-elegir'));
      if (tipo === 'subs' && v === -99) {
        void buscarSubtitulosFicha();
        return;
      }
      if (tipo === 'audio') {
        seleccion.audio = v;
        const pista = info.audio[v];
        seleccion.audioId = pista ? pista.id : undefined;
        seleccion.convertir = !!pista && pista.compatible === false;
      } else seleccion.subtitulo = v;
      if (serieId !== undefined) recordarSerie(serieId, tipo, info, v);
      cerrar();
      // Sin cartel: la línea elegida ya se queda marcada en amarillo, y el
      // aviso tapaba la pantalla 4,5 s para decir lo que ya se ve.
      if (alCambiar) alCambiar(info);
    });
  });

  enfocar(capa.querySelector<HTMLElement>('[data-nav]'));
  alPulsar((tecla) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      cerrar();
      return true;
    }
    return false;
  });
}
