/** Corregir los datos, el arte y la saga de un título. */
import { type Ficha, imagen, api, token, servidor } from './api.ts';
import { manejadorActual, actual, alPulsar, enfocar, TECLA } from './nav.ts';
import { aviso, esc, marco } from './comun.ts';
import { menuLista, type OpcionLista } from './dialogos.ts';

/** Cómo se nombra cada fuente en el diálogo de una reseña. */
export const NOMBRE_FUENTE: Record<string, string> = {
  sensacine: 'SensaCine · espectador',
  'sensacine-prensa': 'Prensa · vía SensaCine',
  tmdb: 'TMDb',
};

/**
 * Diálogo interactivo para revisar la propuesta de TMDb y seleccionar qué campos
 * sobrescribir con el mando a distancia (sin sobreescribir a ciegas ni botones engañosos).
 */
function dialogoRevisarMetadatos(
  ficha: Ficha,
  propuesta: { tmdbId: number; title: string; year?: number | null; overview?: string; posterUrl?: string },
  alTerminar: () => void,
  alCancelar: () => void,
) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  const capa = document.createElement('div');
  capa.className = 'capa';

  const campos = [
    { clave: 'plot', nombre: 'Sinopsis', activo: true },
    { clave: 'genres', nombre: 'Géneros', activo: true },
    { clave: 'rating', nombre: 'Puntuación', activo: true },
    { clave: 'poster', nombre: 'Póster', activo: true },
    { clave: 'fanart', nombre: 'Fondo', activo: true },
    { clave: 'logo', nombre: 'Logotipo', activo: true },
  ];

  capa.innerHTML =
    '<div class="panel" style="width:800px;margin-left:-400px">' +
    '<h3>Revisar y aplicar metadatos</h3>' +
    '<div class="propuesta-tmdb">' +
    (propuesta.posterUrl ? '<img src="' + esc(imagen.externa(propuesta.posterUrl)) + '" alt="" />' : '') +
    '<div class="info">' +
    '<div class="titulo-propuesta">' + esc(propuesta.title) + (propuesta.year ? ' (' + propuesta.year + ')' : '') + '</div>' +
    (propuesta.overview ? '<div class="sinopsis-propuesta">' + esc(propuesta.overview) + '</div>' : '') +
    '</div></div>' +
    '<p class="dato" style="margin-top:12px;margin-bottom:8px">Elige qué datos quieres actualizar (pulsa OK para conmutar):</p>' +
    '<div class="campos-meta">' +
    campos
      .map(
        (c, idx) =>
          '<button class="campo-meta' + (c.activo ? ' activo' : '') + '" data-campo="' + idx + '">' +
          (c.activo ? '✓ ' : '✗ ') + esc(c.nombre) +
          '</button>',
      )
      .join('') +
    '</div>' +
    '<button class="linea enfocado" style="margin-top:16px" data-aplicar>Aplicar campos seleccionados</button>' +
    '<button class="linea" data-cancelar>Cancelar</button>' +
    '</div>';
  marco.appendChild(capa);

  const botonesCampos = capa.querySelectorAll<HTMLElement>('.campo-meta');
  const btnAplicar = capa.querySelector<HTMLElement>('[data-aplicar]')!;
  const btnCancelar = capa.querySelector<HTMLElement>('[data-cancelar]')!;

  const todosControles: HTMLElement[] = [...Array.from(botonesCampos), btnAplicar, btnCancelar];
  let i = 0;

  const pintarFoco = () => {
    todosControles.forEach((el, n) => {
      if (n === i) el.classList.add('enfocado');
      else el.classList.remove('enfocado');
    });
    if (todosControles[i]) todosControles[i].scrollIntoView({ block: 'nearest' });
  };
  pintarFoco();

  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };

  const conmutarCampo = (idxCampo: number) => {
    campos[idxCampo].activo = !campos[idxCampo].activo;
    const btn = botonesCampos[idxCampo];
    if (btn) {
      if (campos[idxCampo].activo) {
        btn.classList.add('activo');
        btn.textContent = '✓ ' + campos[idxCampo].nombre;
      } else {
        btn.classList.remove('activo');
        btn.textContent = '✗ ' + campos[idxCampo].nombre;
      }
    }
  };

  const aplicar = () => {
    const camposActivos = campos.filter((c) => c.activo).map((c) => c.clave);
    if (camposActivos.length === 0) {
      aviso('Selecciona al menos un campo para actualizar');
      return;
    }
    cerrar();
    aviso('Descargando metadatos de TMDb…');
    api.enrichApply({
      itemId: ficha.id,
      tmdbId: propuesta.tmdbId,
      kind: ficha.kind === 'show' ? 'show' : 'movie',
      fields: camposActivos,
      overwrite: true,
    })
      .then(() => {
        aviso('Metadatos actualizados');
        alTerminar();
      })
      .catch((e) => aviso((e as Error).message || 'No se pudieron aplicar'));
  };

  alPulsar((tecla) => {
    if (tecla === TECLA.ABAJO) {
      i = Math.min(todosControles.length - 1, i + 1);
      pintarFoco();
      return true;
    }
    if (tecla === TECLA.ARRIBA) {
      i = Math.max(0, i - 1);
      pintarFoco();
      return true;
    }
    if (tecla === TECLA.IZQUIERDA) {
      if (i < campos.length && i > 0) {
        i--;
        pintarFoco();
        return true;
      }
    }
    if (tecla === TECLA.DERECHA) {
      if (i < campos.length - 1) {
        i++;
        pintarFoco();
        return true;
      }
    }
    if (tecla === TECLA.ENTRAR) {
      if (i < campos.length) {
        conmutarCampo(i);
        return true;
      }
      if (i === campos.length) {
        aplicar();
        return true;
      }
      if (i === campos.length + 1) {
        cerrar();
        alCancelar();
        return true;
      }
      return true;
    }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      cerrar();
      alCancelar();
      return true;
    }
    return true;
  });
}

/**
 * Selector visual de arte en cuadrícula con miniaturas reales navegables por D-pad.
 */
function selectorVisualArte(
  ficha: Ficha,
  papel: { papel: string; nombre: string },
  listaTmdb: { url: string; vista: string; idioma?: string; ancho?: number; alto?: number }[],
  listaBuzon: { nombre: string; bytes: number }[],
  alTerminar: () => void,
  alCancelar: () => void,
) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  const capa = document.createElement('div');
  capa.className = 'capa';

  type ElementoArte =
    | { tipo: 'restaurar' }
    | { tipo: 'tmdb'; url: string; vista: string; idioma?: string; ancho?: number; alto?: number }
    | { tipo: 'buzon'; nombre: string; bytes: number };

  const items: ElementoArte[] = [
    { tipo: 'restaurar' },
    ...listaTmdb.slice(0, 20).map((t): ElementoArte => ({ tipo: 'tmdb', ...t })),
    ...listaBuzon.map((b): ElementoArte => ({ tipo: 'buzon', ...b })),
  ];

  const cols = papel.papel === 'poster' ? 5 : papel.papel === 'discart' ? 4 : 4;

  let htmlCards = '';
  items.forEach((item, idx) => {
    if (item.tipo === 'restaurar') {
      htmlCards +=
        '<div class="tarjeta-arte" data-idx="' + idx + '">' +
        '<div class="miniatura-arte ' + papel.papel + '" style="display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.08);font-size:36px;color:#cbd5e1">↺</div>' +
        '<div class="pie-arte">Restaurar original</div>' +
        '</div>';
    } else if (item.tipo === 'tmdb') {
      const dim = item.ancho && item.alto ? item.ancho + '×' + item.alto : '';
      const lang = item.idioma ? '[' + item.idioma + ']' : '';
      htmlCards +=
        '<div class="tarjeta-arte" data-idx="' + idx + '">' +
        '<img src="' + esc(imagen.externa(item.vista || item.url)) + '" class="miniatura-arte ' + papel.papel + '" alt="" />' +
        '<div class="pie-arte">' + esc([lang, dim].filter(Boolean).join(' ') || 'TMDb') + '</div>' +
        '</div>';
    } else {
      const tk = token();
      const urlBuzon = servidor() + '/api/enrich/arte/buzon/' + encodeURIComponent(item.nombre) + (tk ? '?token=' + encodeURIComponent(tk) : '');
      htmlCards +=
        '<div class="tarjeta-arte" data-idx="' + idx + '">' +
        '<img src="' + esc(urlBuzon) + '" class="miniatura-arte ' + papel.papel + '" alt="" loading="lazy" />' +
        '<div class="pie-arte">📁 ' + esc(item.nombre) + '</div>' +
        '</div>';
    }
  });

  capa.innerHTML =
    '<div class="panel" style="width:1050px;max-height:820px;margin-left:-525px">' +
    '<h3>Elige imagen para ' + esc(papel.nombre) + '</h3>' +
    '<div class="grid-arte ' + papel.papel + '">' +
    htmlCards +
    '</div>' +
    '</div>';
  marco.appendChild(capa);

  const tarjetas = capa.querySelectorAll<HTMLElement>('.tarjeta-arte');
  let i = 0;

  const pintarFoco = () => {
    tarjetas.forEach((el, n) => {
      if (n === i) el.classList.add('enfocado');
      else el.classList.remove('enfocado');
    });
    if (tarjetas[i]) tarjetas[i].scrollIntoView({ block: 'nearest' });
  };
  pintarFoco();

  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };

  const aplicarItem = (item: ElementoArte) => {
    cerrar();
    if (item.tipo === 'restaurar') {
      api.enrichArte({ itemId: ficha.id, papel: papel.papel, url: null })
        .then(() => { aviso('Imagen restaurada a la original'); alTerminar(); })
        .catch((e) => aviso((e as Error).message || 'Error al restaurar'));
    } else if (item.tipo === 'tmdb') {
      api.enrichArte({ itemId: ficha.id, papel: papel.papel, url: item.url })
        .then(() => { aviso('Imagen actualizada'); alTerminar(); })
        .catch((e) => aviso((e as Error).message || 'Error al guardar imagen'));
    } else {
      api.enrichArteBuzon({ itemId: ficha.id, papel: papel.papel, nombre: item.nombre })
        .then(() => { aviso('Imagen actualizada desde buzón'); alTerminar(); })
        .catch((e) => aviso((e as Error).message || 'Error al guardar imagen'));
    }
  };

  alPulsar((tecla) => {
    if (tecla === TECLA.DERECHA) {
      if (i < items.length - 1) { i++; pintarFoco(); return true; }
    }
    if (tecla === TECLA.IZQUIERDA) {
      if (i > 0) { i--; pintarFoco(); return true; }
    }
    if (tecla === TECLA.ABAJO) {
      if (i + cols < items.length) { i += cols; pintarFoco(); return true; }
      else if (i < items.length - 1) { i = items.length - 1; pintarFoco(); return true; }
    }
    if (tecla === TECLA.ARRIBA) {
      if (i - cols >= 0) { i -= cols; pintarFoco(); return true; }
      else if (i > 0) { i = 0; pintarFoco(); return true; }
    }
    if (tecla === TECLA.ENTRAR) {
      if (items[i]) aplicarItem(items[i]);
      return true;
    }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      cerrar();
      alCancelar();
      return true;
    }
    return true;
  });
}

/**
 * Menú de edición y escrapeo de metadatos desde TMDb para el mando a distancia.
 */
export function menuEditarMetadatos(ficha: Ficha, alTerminar: () => void) {
  const opciones: OpcionLista[] = [
    { valor: 1, texto: '⚡ Actualizar metadatos desde TMDb', nota: 'Revisar y elegir qué datos o arte sustituir' },
    { valor: 2, texto: '🎨 Cambiar imágenes con selector visual', nota: 'Póster, fondo, logotipo, disco con miniaturas' },
    { valor: 3, texto: '📚 Cambiar saga / colección', nota: ficha.collection ? 'Ahora: ' + ficha.collection : 'Sin saga' },
  ];
  menuLista('Editar metadatos / Arte', opciones, -1, (v) => {
    if (v === 1) {
      aviso('Buscando en TMDb…');
      api.enrichSearch(ficha.title, ficha.kind === 'show' ? 'show' : 'movie', ficha.year)
        .then((res) => {
          if (!res.results || res.results.length === 0) {
            aviso('No se encontró nada en TMDb con ese título');
            return;
          }
          if (res.results.length === 1) {
            dialogoRevisarMetadatos(
              ficha,
              res.results[0],
              alTerminar,
              () => menuEditarMetadatos(ficha, alTerminar),
            );
          } else {
            const propuestas: OpcionLista[] = res.results.slice(0, 8).map((p, idx) => ({
              valor: idx,
              texto: p.title + (p.year ? ' (' + p.year + ')' : ''),
              nota: p.overview ? p.overview.slice(0, 50) + '…' : '',
            }));
            menuLista('Elige la coincidencia en TMDb', propuestas, 0, (idx) => {
              dialogoRevisarMetadatos(
                ficha,
                res.results[idx],
                alTerminar,
                () => menuEditarMetadatos(ficha, alTerminar),
              );
            }, () => menuEditarMetadatos(ficha, alTerminar));
          }
        })
        .catch((e) => aviso((e as Error).message || 'Error al buscar en TMDb'));
    } else if (v === 2) {
      menuSeleccionarArte(ficha, alTerminar);
    } else if (v === 3) {
      menuCambiarSaga(ficha, alTerminar);
    }
  }, () => alTerminar());
}

/*
 * Cambiar o quitar la saga de un título. Arriba: quitarla, la actual y las sugeridas (las que comparten una palabra con el
 * título: «Alien - Colección» para «Alien: Romulus»); después el resto por orden alfabético. Una saga NUEVA se crea desde la
 * web: aquí no hay teclado.
 */
function menuCambiarSaga(ficha: Ficha, alTerminar: () => void) {
  aviso('Buscando sagas…');
  api.colecciones().then((todas) => {
    const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const actual = ficha.collection || '';
    const palabra = (norm(ficha.title).match(/[a-z0-9]{4,}/) || [''])[0];
    const nombres = todas.map((s) => s.name).filter((n) => n && n !== actual);
    const sugeridas = palabra ? nombres.filter((n) => norm(n).indexOf(palabra) >= 0) : [];
    const resto = nombres.filter((n) => sugeridas.indexOf(n) < 0).sort((a, b) => (norm(a) < norm(b) ? -1 : norm(a) > norm(b) ? 1 : 0));
    const opciones: OpcionLista[] = [{ valor: 0, texto: '✕ Quitar de la saga', nota: actual ? 'Ahora: ' + actual : 'Ahora no tiene saga' }];
    const elegida: string[] = ['']; // elegida[valor] = nombre de la saga; la 0 es «quitar»
    if (actual) { opciones.push({ valor: elegida.length, texto: actual, nota: 'Actual' }); elegida.push(actual); }
    sugeridas.forEach((n) => { opciones.push({ valor: elegida.length, texto: n, nota: 'Sugerida' }); elegida.push(n); });
    resto.forEach((n) => { opciones.push({ valor: elegida.length, texto: n }); elegida.push(n); });
    menuLista('Saga de «' + ficha.title + '»', opciones, actual ? 1 : 0, (v) => {
      const nueva = v === 0 ? null : elegida[v];
      if ((nueva || '') === actual) { menuEditarMetadatos(ficha, alTerminar); return; }
      aviso(nueva ? 'Guardando saga…' : 'Quitando de la saga…');
      api.ponerColeccion(ficha.id, nueva)
        .then(() => { aviso(nueva ? 'Saga: ' + nueva : 'Ya no tiene saga'); alTerminar(); })
        .catch((e) => aviso((e as Error).message || 'No se pudo cambiar la saga'));
    }, () => menuEditarMetadatos(ficha, alTerminar));
  }).catch((e) => aviso((e as Error).message || 'No se pudieron leer las sagas'));
}

function menuSeleccionarArte(ficha: Ficha, alTerminar: () => void) {
  const papeles: { papel: string; nombre: string }[] = [
    { papel: 'poster', nombre: 'Carátula (Póster)' },
    { papel: 'fanart', nombre: 'Fondo' },
    { papel: 'clearlogo', nombre: 'Logotipo' },
    { papel: 'discart', nombre: 'Disco (CD/Blu-ray)' },
    { papel: 'landscape', nombre: 'Miniatura' },
  ];
  const opcionesPapel: OpcionLista[] = papeles.map((p, idx) => ({
    valor: idx,
    texto: p.nombre,
  }));
  menuLista('Selecciona tipo de imagen', opcionesPapel, 0, (idxPapel) => {
    const papelElegido = papeles[idxPapel];
    aviso('Buscando imágenes disponibles…');
    Promise.all([
      api.enrichSearch(ficha.title, ficha.kind === 'show' ? 'show' : 'movie', ficha.year)
        .then((r) => (r.results && r.results[0] ? r.results[0].tmdbId : null))
        .then((tmdbId) => (tmdbId ? api.enrichImagenes(ficha.kind === 'show' ? 'show' : 'movie', tmdbId) : null))
        .catch(() => null),
      api.buzonArte().catch(() => ({ imagenes: [] as { nombre: string; bytes: number }[] })),
    ]).then(([imgsTmdb, buzon]) => {
      const listaTmdb = imgsTmdb && imgsTmdb[papelElegido.papel] ? imgsTmdb[papelElegido.papel] : [];
      const listaBuzon = buzon && buzon.imagenes ? buzon.imagenes : [];

      if (listaTmdb.length === 0 && listaBuzon.length === 0) {
        aviso('No hay ' + papelElegido.nombre.toLowerCase() + ' en TMDb ni en buzón');
        menuSeleccionarArte(ficha, alTerminar);
        return;
      }

      selectorVisualArte(
        ficha,
        papelElegido,
        listaTmdb,
        listaBuzon,
        alTerminar,
        () => menuSeleccionarArte(ficha, alTerminar),
      );
    });
  }, () => menuEditarMetadatos(ficha, alTerminar));
}
