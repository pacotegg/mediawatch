/* Reproductor: subtítulos (elegirlos, pintarlos, desfase y búsqueda en internet). */
import { idioma, api, type CandidatoSubtitulo } from './api.ts';
import { alPulsar, TECLA } from './nav.ts';
import { fraseEn } from './frase';
// El formato es el mismo en la web y en la tele: un solo descodificador.
import { PintorPgs } from '../../web/src/lib/pgs.ts';
import { ajustes, guardarAjustes } from './ajustes.ts';
import { colocarPgs } from './colocar-pgs.ts';
import { juntarLineas } from './lineas-sub.ts';
import { aviso, avisoRapido, esc, marco } from './comun.ts';
import { soyAdmin } from './menu.ts';
import { recordarSerie, seleccion } from './pistas.ts';
import { menuLista, type OpcionLista } from './dialogos.ts';
import type { Cue, PiezasSubtitulos, Video } from './video-tipos.ts';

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

export function piezasSubtitulos(vid: Video): PiezasSubtitulos {
  const { capaSubs, fileId, extra, ficha, osd } = vid;

  let textoSubExtActual = '';
  /** Sube con cada pista elegida: una descarga que llega tarde de la pista ANTERIOR no pinta encima de la nueva. */
  let pedidoSub = 0;
  let pintorPgs: PintorPgs | null = null;
  const lienzoPgs = marco.querySelector<HTMLCanvasElement>('[data-pgs]')!;
  /** Lo que ocupa el subtítulo de imagen que hay puesto ahora, o null si no hay ninguno. */
  let cajaPgs: [number, number, number, number] | null = null;
  const colocarImagen = () => {
    const a = ajustes();
    lienzoPgs.style.transform = colocarPgs(cajaPgs, lienzoPgs.width, lienzoPgs.height, a.tamanoSubtitulos, a.subirSubtitulos);
  };
  /** La frase de texto que hay puesta, con sus cortes originales: al cambiar el tamaño se vuelve a repartir. */
  let textoPuesto = '';
  const ponerTextoSub = (texto: string) => {
    textoPuesto = texto;
    const lineas = juntarLineas(texto ? texto.split('\n') : [], (junta) => {
      capaSubs.innerHTML = '<span style="display:inline-block;white-space:nowrap">' + esc(junta) + '</span>';
      const hueco = getComputedStyle(capaSubs);
      return (capaSubs.firstChild as HTMLElement).offsetWidth <= capaSubs.clientWidth - parseFloat(hueco.paddingLeft) - parseFloat(hueco.paddingRight);
    });
    capaSubs.innerHTML = lineas.map((l) => '<span>' + esc(l) + '</span>').join('');
  };
  /**
   * Tamaño, fondo y altura elegidos. En los de texto, el CSS suma la altura a las dos que tienen (la normal y la de
   * cuando están los controles a la vista); en los de imagen se mueve y agranda el lienzo.
   */
  const aplicarAspectoSubs = () => {
    const a = ajustes();
    capaSubs.className = 'subtitulos-tv sub-' + a.tamanoSubtitulos + (a.fondoSubtitulos === 'caja' ? ' con-caja' : '');
    capaSubs.style.setProperty('--subir', a.subirSubtitulos + 'px');
    if (capaSubs.innerHTML) ponerTextoSub(textoPuesto);
    colocarImagen();
  };
  const quitarPgs = () => {
    if (pintorPgs) pintorPgs.cerrar();
    pintorPgs = null;
  };
  /** La pista incrustada de texto la está pintando la app y no AVPlay (tiene desfase). */
  let incrustadaPropia = false;
  /** ¿La pinta AVPlay? Las externas, los PGS y las incrustadas con desfase las pinta la app. */
  const subNativo = () => {
    const tr = vid.subOrdinal >= 0 && vid.infoServidor ? vid.infoServidor.subtitles.filter((s) => s.source === 'embedded')[vid.subOrdinal] : undefined;
    return vid.subOrdinal >= 0 && !incrustadaPropia && !(tr && tr.codec === 'hdmv_pgs_subtitle') ? vid.subOrdinal : -1;
  };
  /**
   * El desfase de una pista incrustada lo pone la app. `setSubtitlePosition` de AVPlay contesta «success» y no mueve nada
   * (QN93A, 23/12/2026: pedidos +2, -2 y +5 s, salían a 0,02 s). La de AVPlay sigue puesta hasta que llega el texto.
   */
  const desfasarIncrustada = () => {
    if (!vid.retardoSubs || subNativo() < 0 || !vid.infoServidor) return;
    const tr = vid.infoServidor.subtitles.filter((s) => s.source === 'embedded')[vid.subOrdinal];
    if (!tr || pidiendoPropia === tr.id) return;
    pidiendoPropia = tr.id;
    cargarSubExterno(tr.id, true);
  };
  let pidiendoPropia = '';
  const cargarSubExterno = (trackId: string, relevo = false) => {
    if (!relevo) {
      pidiendoPropia = '';
      incrustadaPropia = false;
      vid.cuesExternos = [];
      textoSubExtActual = '';
      capaSubs.innerHTML = '';
      quitarPgs();
      vid.reproductor.elegirSubtitulo(-1);
    }
    const pedido = ++pedidoSub;
    const pista = vid.infoServidor ? vid.infoServidor.subtitles.filter((s) => s.id === trackId)[0] : undefined;
    if (pista && pista.codec === 'hdmv_pgs_subtitle') {
      // La imagen original, sin OCR. `reproductor.tiempo()` y no el reloj de AVPlay, que vuelve a cero en cada salto.
      pintorPgs = new PintorPgs(
        lienzoPgs,
        () => {
          const estado = vid.reproductor.estado();
          return estado === 'PLAYING' || estado === 'PAUSED' ? vid.reproductor.tiempo() - vid.retardoSubs / 1000 : null;
        },
        (ventana) => api.subtituloPgs(fileId, trackId, ventana),
        () => avisoRapido('No se pudieron cargar los subtítulos; se reintenta'),
        (caja) => { cajaPgs = caja; colocarImagen(); },
      );
      return;
    }
    let intentos = 0;
    const pedir = () => {
      api.subtituloVtt(fileId, trackId)
        .then((vtt) => {
          if (pedido !== pedidoSub || vid.cerrado) return;
          const frases = parseVttSimple(vtt);
          if (relevo) {
            pidiendoPropia = '';
            if (!frases.length) return;
            incrustadaPropia = true;
            vid.reproductor.elegirSubtitulo(-1);
            textoSubExtActual = '';
          }
          vid.cuesExternos = frases;
          if (relevo) pintarSubExt(vid.reproductor.tiempo());
        })
        .catch((e: Error) => {
          /*
           * Un PGS sin caché obliga al servidor a leer la película entera y pasarle OCR: puede pasar de los 45 s del
           * tope y antes se quedaba sin subtítulos toda la sesión. El servidor sigue y lo guarda, y la petición
           * repetida se une al mismo OCR, así que se vuelve a pedir. Un error HTTP (el OCR falló) no se repite:
           * relanzaría la lectura entera cada vez.
           */
          if (pedido !== pedidoSub || vid.cerrado) return;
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
  /** Pinta la frase de un subtítulo de texto que dibuja la app (externo) para ese segundo de la película. */
  const pintarSubExt = (segundos: number) => {
    if (vid.cuesExternos.length === 0) return;
    const txt = fraseEn(vid.cuesExternos, segundos, vid.retardoSubs);
    if (txt !== textoSubExtActual) {
      textoSubExtActual = txt;
      ponerTextoSub(txt);
    }
  };

  const TAMANOS = [80, 100, 125, 150];
  const NOMBRES = ['Pequeños', 'Normales', 'Grandes', 'Enormes'];
  const describirAspecto = () => {
    const a = ajustes();
    const n = a.subirSubtitulos;
    return (NOMBRES[TAMANOS.indexOf(a.tamanoSubtitulos)] || a.tamanoSubtitulos + ' %') + ' · ' +
      (n === 0 ? 'altura de siempre' : Math.abs(n) + ' px más ' + (n > 0 ? 'arriba' : 'abajo'));
  };

  const menuSubtitulos = () => {
    const nativas = vid.reproductor.pistasNativas('TEXT');
    const delServidor = vid.infoServidor ? vid.infoServidor.subtitles.filter((x) => x.source === 'embedded') : [];
    const externos = vid.infoServidor ? vid.infoServidor.subtitles.filter((x) => x.source === 'external') : [];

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
      nota: vid.retardoSubs ? 'ahora: ' + (vid.retardoSubs / 1000).toFixed(1) + ' s' : 'ahora: sincronizados',
    });
    opciones.push({ valor: -6, texto: 'Tamaño y posición…', nota: describirAspecto() });
    menuLista('Subtítulos', opciones, vid.subOrdinal, cambiarSubtitulo, () => alPulsar(vid.manejarTeclas), vid.anclaMenu());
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
          vid.infoServidor = await api.pistas(fileId);
          const extTracks = vid.infoServidor.subtitles.filter((s) => s.source === 'external');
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
    }, () => alPulsar(vid.manejarTeclas));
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
    if (n === -6) {
      panelAspecto();
      return;
    }
    vid.subOrdinal = n;
    seleccion.fileId = fileId;
    seleccion.subtitulo = n;
    if (ficha.kind === 'show' && !extra && vid.infoServidor) recordarSerie(ficha.id, 'subs', vid.infoServidor, n);
    capaSubs.innerHTML = '';
    if (n === -1) {
      pedidoSub++;
      quitarPgs();
      pidiendoPropia = '';
      incrustadaPropia = false;
      vid.cuesExternos = [];
      textoSubExtActual = '';
      vid.reproductor.elegirSubtitulo(-1);
      avisoRapido('Subtítulos apagados');
    } else if (n <= -10 && vid.infoServidor) {
      const extTracks = vid.infoServidor.subtitles.filter((s) => s.source === 'external');
      const tr = extTracks[-(n + 10)];
      if (tr) {
        if (tr.offsetMs !== undefined) vid.retardoSubs = tr.offsetMs;
        vid.reproductor.elegirSubtitulo(-1);
        cargarSubExterno(tr.id);
        avisoRapido('Subtítulo externo puesto');
      }
    } else if (vid.infoServidor) {
      const delServidor = vid.infoServidor.subtitles.filter((x) => x.source === 'embedded');
      const tr = delServidor[n];
      if (tr && tr.offsetMs !== undefined) vid.retardoSubs = tr.offsetMs;
      if (tr && tr.codec === 'hdmv_pgs_subtitle') {
        vid.reproductor.elegirSubtitulo(-1);
        cargarSubExterno(tr.id);
        avisoRapido('Subtítulo PGS puesto');
      } else {
        pedidoSub++;
        quitarPgs();
        pidiendoPropia = '';
        incrustadaPropia = false;
        vid.cuesExternos = [];
        textoSubExtActual = '';
        if (vid.reproductor.elegirSubtitulo(n)) {
          avisoRapido('Subtítulos puestos');
          desfasarIncrustada();
        } else if (tr) {
          cargarSubExterno(tr.id);
          avisoRapido('Subtítulos puestos (servidor)');
        } else {
          aviso('No se pudo cambiar: ' + (vid.reproductor.fallo || 'la tele lo rechaza'));
        }
      }
    }
  }

  /**
   * Desfase de los subtítulos en vivo (HUD translúcido en cabecera sin tapar vídeo ni texto).
   */
  function panelDesfase() {
    const estabaReproduciendo = vid.reproductor.reproduciendo();
    if (estabaReproduciendo) {
      vid.reproductor.pausar();
      vid.refrescarPlay();
    }
    // Ocultar barra, tiempos y OSD para dejar la imagen completamente limpia
    osd.classList.remove('visible');
    vid.enBotones = false;
    vid.pintarFocoBotones();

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
      const segundos = Math.abs(vid.retardoSubs / 1000);
      const texto = vid.retardoSubs % 1000 === 0 ? segundos.toFixed(1) : segundos.toFixed(2);
      etiqueta.textContent = (vid.retardoSubs >= 0 ? '+' : '−') + texto.replace('.', ',') + ' s';
    };
    pintarValor();

    const refrescarSubEnPausa = () => {
      if (vid.cuesExternos.length > 0) {
        const txt = fraseEn(vid.cuesExternos, vid.reproductor.tiempo(), vid.retardoSubs);
        textoSubExtActual = txt;
        ponerTextoSub(txt);
      }
    };
    refrescarSubEnPausa();

    const mover = (paso: number) => {
      vid.retardoSubs = Math.max(-10000, Math.min(10000, vid.retardoSubs + paso));
      pintarValor();
      refrescarSubEnPausa();
      desfasarIncrustada();
    };
    const cerrar = () => {
      if (capa.parentElement) capa.parentElement.removeChild(capa);
      vid.refrescarPlay();
      alPulsar(vid.manejarTeclas);
      if (estabaReproduciendo && !vid.reproductor.reproduciendo()) {
        vid.reproductor.reproducir();
        vid.refrescarPlay();
      }
    };

    alPulsar((tecla) => {
      if (tecla === TECLA.DERECHA) { mover(250); return true; }
      if (tecla === TECLA.IZQUIERDA) { mover(-250); return true; }
      if (tecla === TECLA.REPRODUCIR || tecla === TECLA.PAUSA || tecla === TECLA.PLAY_PAUSA) {
        vid.reproductor.alternarPausa();
        vid.refrescarPlay();
        return true;
      }
      if (tecla === TECLA.ENTRAR) {
        let pistaId: string | null = null;
        if (vid.subOrdinal <= -10 && vid.infoServidor) {
          const extTracks = vid.infoServidor.subtitles.filter((s) => s.source === 'external');
          pistaId = extTracks[-(vid.subOrdinal + 10)]?.id ?? null;
        } else if (vid.subOrdinal >= 0 && vid.infoServidor) {
          const delServidor = vid.infoServidor.subtitles.filter((x) => x.source === 'embedded');
          pistaId = delServidor[vid.subOrdinal]?.id ?? null;
        }
        if (pistaId) {
          const guardada = vid.infoServidor!.subtitles.filter((s) => s.id === pistaId)[0];
          if (guardada) guardada.offsetMs = vid.retardoSubs;
          api.guardarOffsetSubtitulo(fileId, pistaId, vid.retardoSubs).catch(() => {});
        }
        aviso('Desfase guardado para esta pista');
        cerrar();
        return true;
      }
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) { cerrar(); return true; }
      return true;
    });
  }

  /** Tamaño y altura en vivo, sobre la imagen en pausa. Cada cambio queda guardado (es el mismo ajuste que en Ajustes). */
  function panelAspecto() {
    const estabaReproduciendo = vid.reproductor.reproduciendo();
    if (estabaReproduciendo) {
      vid.reproductor.pausar();
      vid.refrescarPlay();
    }
    osd.classList.remove('visible');
    vid.enBotones = false;
    vid.pintarFocoBotones();

    const capa = document.createElement('div');
    capa.className = 'capa capa-desfase-hud';
    capa.innerHTML =
      '<div class="panel-desfase-hud">' +
      '<div class="desfase-titulo">Tamaño y posición de los subtítulos</div>' +
      '<div class="desfase"><b data-valor></b></div>' +
      '<p class="pista-ayuda">▲ / ▼ altura · ◄ / ► tamaño · Play pausar/reanudar · Volver, listo</p></div>';
    marco.appendChild(capa);
    const etiqueta = capa.querySelector<HTMLElement>('[data-valor]')!;

    // Si justo ahora no hay ninguna frase en pantalla, una de muestra. Se quita al reanudar para no pisar las de verdad.
    const MUESTRA = 'Una frase larga viene partida en dos,\ny con la letra pequeña cabe en una.';
    // La frase de AVPlay se borra sola con un reloj que no se entera de la pausa: se para, para que no desaparezca
    // mientras se ajusta, y al reanudar se le da un momento (la siguiente frase la sustituye antes si llega).
    window.clearTimeout(vid.temporizadorSub);
    const soltarFrase = () => {
      if (capaSubs.innerHTML && !vid.cuesExternos.length) {
        window.clearTimeout(vid.temporizadorSub);
        const quitar = () => {
          if (vid.reproductor.estado() === 'PAUSED') vid.temporizadorSub = window.setTimeout(quitar, 500);
          else capaSubs.innerHTML = '';
        };
        vid.temporizadorSub = window.setTimeout(quitar, 1500);
      }
    };
    const quitarMuestra = () => { if (textoPuesto === MUESTRA) ponerTextoSub(''); };
    const pintar = () => {
      aplicarAspectoSubs();
      etiqueta.textContent = describirAspecto();
      if (!vid.reproductor.reproduciendo() && !capaSubs.innerHTML && !cajaPgs) {
        ponerTextoSub(MUESTRA);
      }
    };
    pintar();

    const cerrar = () => {
      quitarMuestra();
      if (capa.parentElement) capa.parentElement.removeChild(capa);
      alPulsar(vid.manejarTeclas);
      if (estabaReproduciendo && !vid.reproductor.reproduciendo()) vid.reproductor.reproducir();
      soltarFrase();
      vid.refrescarPlay();
    };
    const tamano = (paso: number) => {
      const i = Math.max(0, TAMANOS.indexOf(ajustes().tamanoSubtitulos));
      guardarAjustes({ tamanoSubtitulos: TAMANOS[Math.max(0, Math.min(TAMANOS.length - 1, i + paso))] });
      pintar();
    };
    // Los mismos topes que en Ajustes: más arriba llega al centro de la pantalla y más abajo se sale.
    const altura = (paso: number) => {
      guardarAjustes({ subirSubtitulos: Math.max(-60, Math.min(360, ajustes().subirSubtitulos + paso)) });
      pintar();
    };

    alPulsar((tecla) => {
      if (tecla === TECLA.ARRIBA) altura(20);
      else if (tecla === TECLA.ABAJO) altura(-20);
      else if (tecla === TECLA.DERECHA) tamano(1);
      else if (tecla === TECLA.IZQUIERDA) tamano(-1);
      else if (tecla === TECLA.REPRODUCIR || tecla === TECLA.PAUSA || tecla === TECLA.PLAY_PAUSA) {
        quitarMuestra();
        vid.reproductor.alternarPausa();
        if (vid.reproductor.reproduciendo()) soltarFrase();
        else window.clearTimeout(vid.temporizadorSub);
        vid.refrescarPlay();
      } else if (tecla === TECLA.ENTRAR || tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) cerrar();
      return true;
    });
  }

  return { aplicarAspectoSubs, ponerTextoSub, quitarPgs, subNativo, desfasarIncrustada, cargarSubExterno, pintarSubExt, menuSubtitulos };
}
