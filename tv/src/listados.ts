/** Los listados en rejilla: bibliotecas, sagas, favoritos, lista y demás. */
import { type Titulo, api, imagen } from './api.ts';
import { tr } from './i18n.ts';
import {
  ajustarVentanaRejilla, indexar, alEnfocar, actual, situarEnVentana, enfocar, alturaEnVentana, alPulsar, TECLA,
  indexarAdemas, anadirPorArriba, situarFila,
} from './nav.ts';
import { trozoDeArriba, trozoAlVolver } from './rejilla.ts';
import { esc, marco } from './comun.ts';
import { atrasHaciaMenu, focoSaga, pintar, pintarCargando, ponerFocoSaga } from './menu.ts';
import {
  adelantado, adelantar, entrarEn, ponerPrepararVuelta, ponerRefrescarLista, posiciones, repasarTarjeta, turnoPantalla,
} from './volver.ts';
import { conectarTarjetas, tarjeta } from './tarjetas.ts';
import { observarImagenes, observarNuevas, pedirCaratula } from './imagenes.ts';
import { pantallaPortada } from './portada.ts';
import {
  ETIQUETAS_CALIDAD, ETIQUETAS_DECADA, ETIQUETAS_DURACION, ETIQUETAS_SORT, FILTROS_DEFECTO, abrirDialogoFiltro,
  filtrosPorLib, getFiltrosLib, hayFiltrosActivos,
} from './filtros.ts';

/** Pasa a la rejilla puesta lo que haya cambiado de estos títulos; `false` si la lista ya no es la misma. */
let repasarRejilla: ((nuevos: Titulo[], desde: number, total: number) => boolean) | null = null;

/** Cuantos titulos se piden de una vez. Peliculas tiene 1372. */
const PAGINA = 120;

type Letra = { letra: string; offset: number };

/**
 * `base` es el offset de la primera tarjeta pintada: 0 salvo tras saltar a una
 * letra, que la lista empieza ahi. `letras` es el abecedario del borde derecho.
 */
type MasTitulos = { total: number; traer: (offset: number) => Promise<Titulo[]>; base?: number; letras?: Letra[] };

function pantallaRejilla(
  activa: string,
  titulo: string,
  subtitulo: string,
  items: Titulo[],
  mas?: MasTitulos,
  barraHtml?: string,
  alMontarBarra?: (el: HTMLElement) => void,
) {
  const letras = mas && mas.letras && mas.letras.length > 1 ? mas.letras : [];
  const conLetras = letras.length > 0;
  // De entrada, hasta unas filas por debajo de la tarjeta a la que se vuelve; el resto se añade con la pantalla ya puesta.
  const deEntrada = mas ? (posiciones[activa] ? Math.max(0, posiciones[activa].indice - (mas.base || 0)) : 0) + 48 : items.length;
  /*
   * Cabecera FIJA arriba, y debajo la ventana de la rejilla que ocupa todo el
   * espacio vertical restante. «Seguir viendo» solo queda en la portada.
   */
  const cuerpo =
    '<div class="cabecera compacta" data-bloque><h1 class="cat-titulo">' + esc(titulo) + '</h1><span class="cat-sep">—</span><p data-subtitulo>' + esc(subtitulo) + '</p></div>' +
    (barraHtml || '') +
    (items.length
      ? '<div class="rejilla-ventana" data-ventana><div class="rejilla' + (conLetras ? ' con-alfabeto' : '') + '" data-bloque>' +
        items.slice(0, deEntrada).map(tarjeta).join('') + '</div></div>'
      : '<div class="vacio">No hay títulos que coincidan con estos filtros.</div>');

  pintar(activa, cuerpo);
  conectarTarjetas();
  if (alMontarBarra) {
    const barra = marco.querySelector<HTMLElement>('.barra-filtros');
    if (barra) alMontarBarra(barra);
  }

  const ventanaRejilla = marco.querySelector<HTMLElement>('[data-ventana]');
  if (ventanaRejilla) {
    const lienzoFijo = marco.querySelector<HTMLElement>('[data-lienzo]');
    if (lienzoFijo) lienzoFijo.setAttribute('data-fijo', '');
    ajustarVentanaRejilla(ventanaRejilla);
    indexar();
  }

  // Con las tarjetas pequenas el titulo no cabe: el de la enfocada sale entero en
  // la cabecera, con su ano. Vuelve a la cuenta cuando el foco sale de la rejilla.
  const subtituloEl = marco.querySelector<HTMLElement>('[data-subtitulo]');
  if (subtituloEl) {
    alEnfocar((el) => {
      const t = el.classList.contains('tarjeta') ? el : null;
      if (!t) { subtituloEl.textContent = subtitulo; return; }
      const tit = t.getAttribute('data-title') || t.querySelector('.nombre')?.textContent || '';
      const anyo = t.getAttribute('data-year') || t.querySelector('.anyo')?.textContent || '';
      subtituloEl.innerHTML = esc(tit) + (anyo ? ' <span class="sub-anyo">(' + esc(anyo) + ')</span>' : '');
    });
  }

  /*
   * El abecedario va en `.contenido`, no en el lienzo: el lienzo se desplaza y
   * la franja tiene que quedarse quieta en el borde. Solo salen las letras que
   * existen, que en una biblioteca de 55 series son 18 y no 27.
   */
  const base0 = mas && mas.base ? mas.base : 0;
  const enTitulo = posiciones[activa] ? posiciones[activa].indice : base0;
  const letraActiva = letras.filter((l) => l.offset <= enTitulo).pop() || letras[0];
  if (conLetras) {
    const contenido = marco.querySelector<HTMLElement>('.contenido');
    if (contenido) {
      contenido.insertAdjacentHTML(
        'beforeend',
        '<div class="alfabeto" data-alfabeto>' +
          letras
            .map((l) => '<div class="letra' + (l === letraActiva ? ' activa' : '') + '" data-nav data-letra="' + esc(l.letra) + '">' + esc(l.letra) + '</div>')
            .join('') +
          '</div>',
      );
      indexar();
    }
  }

  // Si ya se había estado aquí, se vuelve a la misma tarjeta.
  const guardado = posiciones[activa];
  const volverA = guardado
    ? marco.querySelector<HTMLElement>('.rejilla .tarjeta[data-id="' + guardado.foco + '"]') ||
      // Ese título ya no está (borrado, o visto con el filtro de no vistos): el que ocupa su sitio.
      (mas ? marco.querySelectorAll<HTMLElement>('.rejilla .tarjeta')[guardado.indice - base0] || null : null)
    : null;
  const enBarra = actual() && actual()!.closest('.barra-filtros');
  if (!enBarra) {
    if (guardado && volverA && ventanaRejilla) situarEnVentana(ventanaRejilla, volverA, guardado.altura);
    enfocar(volverA || marco.querySelector<HTMLElement>('.rejilla [data-nav]') || marco.querySelector<HTMLElement>('.barra-filtros [data-nav]') || marco.querySelector<HTMLElement>('.opcion.activa'));
  }

  /*
   * Carga por paginas.
   *
   * Antes se pedian 120 titulos y ahi se acababa la rejilla: «Peques» tiene 188
   * y «Películas» 1372, asi que la mitad de la biblioteca no existia para la
   * tele —de ahi que Peques terminase en «Merlín el encantado»—. Ahora, cuando
   * el foco se acerca al final de lo cargado, se pide el trozo siguiente y se
   * anade. Pintar los 1372 de golpe llenaria la pantalla de nodos que la tele
   * no mueve bien; asi el DOM crece solo hasta donde se ha llegado mirando.
   */
  const rejilla = marco.querySelector<HTMLElement>('.rejilla');
  let base = base0;
  let columnas = 0;

  /*
   * Solo se dibujan las tarjetas de alrededor del foco (siete filas por cada lado); las demás dejan su hueco, del mismo
   * tamaño. Con mil carátulas puestas, cada pulsación al fondo de Películas repintaba la lista entera: medido el 22/12/2026
   * en el PC con el procesador frenado, fotogramas de 100 ms. Así cuesta lo mismo en la fila 5 que en la 200.
   */
  let verDesde = -1;
  let verHasta = -1;
  const dibujarCerca = (todas = false) => {
    if (!rejilla || !ventanaRejilla) return;
    const foco = actual();
    const i = foco ? Array.prototype.indexOf.call(rejilla.children, foco) : -1;
    if (i < 0) return;
    const desde = Math.max(0, i - 42);
    const hasta = i + 42;
    const poner = (a: number, b: number) => {
      for (let n = Math.max(0, a); n <= b && n < rejilla.children.length; n++) {
        const lejos = n < desde || n > hasta;
        const el = rejilla.children[n] as HTMLElement;
        if (el.classList.contains('lejos') !== lejos) el.classList.toggle('lejos', lejos);
        // Las tres filas de cada lado se piden ya. El observador no las ve hasta que asoman: el margen no cuenta dentro de
        // una ventana que recorta. (La precarga suele llegar antes: a los 0,25 s no se midió ninguna vacía ni antes ni ahora.)
        if (Math.abs(n - i) <= 24) {
          const img = el.querySelector<HTMLImageElement>('img[data-src]');
          if (img) pedirCaratula(img);
        }
      }
    };
    if (todas || verDesde < 0) poner(0, rejilla.children.length - 1);
    else if (desde !== verDesde || hasta !== verHasta) { poner(verDesde, verHasta); poner(desde, hasta); }
    verDesde = desde;
    verHasta = hasta;
  };
  dibujarCerca(true);

  const miRaiz = marco;
  repasarRejilla = (nuevos, desde, total) => {
    if (!rejilla || total !== (mas ? mas.total : items.length)) return false;
    for (let n = 0; n < nuevos.length; n++) {
      const el = rejilla.children[desde + n - base] as HTMLElement | undefined;
      if (!el) continue;
      if (Number(el.getAttribute('data-id')) !== nuevos[n].id) return false;
      repasarTarjeta(el, nuevos[n]);
    }
    return true;
  };

  const apuntarSitio = () => {
    dibujarCerca();
    const foco = actual();
    if (!foco || !rejilla || !rejilla.contains(foco)) return;
    const id = Number(foco.getAttribute('data-id'));
    if (!id) return;
    if (!columnas) {
      const arriba = (rejilla.children[0] as HTMLElement).offsetTop;
      while (columnas < rejilla.children.length && (rejilla.children[columnas] as HTMLElement).offsetTop === arriba) columnas++;
    }
    const indice = base + Array.prototype.indexOf.call(rejilla.children, foco);
    posiciones[activa] = { foco: id, base, indice, columnas, altura: alturaEnVentana(rejilla, foco) };
  };

  if (!mas || !rejilla) {
    alPulsar((tecla) => {
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) return atrasHaciaMenu();
      // Favoritos, «Ver más tarde» y las sagas también vuelven a su tarjeta.
      window.setTimeout(apuntarSitio, 0);
      return false;
    });
    return;
  }

  let cargados = base + Math.min(items.length, deEntrada);
  let cargando = false;
  let porAnadir = items.slice(deEntrada);

  // De 24 en 24 y no las 120 de golpe: crear, medir y observar una página entera caía en un solo fotograma.
  const anadirTrozo = () => {
    // Con una ficha encima se espera: aquí todo se mide y se conecta en la pantalla de ahora.
    if (marco !== miRaiz) { if (rejilla.isConnected) window.setTimeout(anadirTrozo, 400); return; }
    const trozo = porAnadir.splice(0, 24);
    if (!trozo.length || !rejilla.isConnected) return;
    const desde = rejilla.children.length;
    cargados += trozo.length;
    rejilla.insertAdjacentHTML('beforeend', trozo.map(tarjeta).join(''));
    conectarTarjetas();
    // Solo se miden las tarjetas nuevas: volver a medir las 600 anteriores
    // costaba 53 ms y se notaba como un tironcito al bajar.
    const recien: HTMLElement[] = [];
    for (let n = desde; n < rejilla.children.length; n++) recien.push(rejilla.children[n] as HTMLElement);
    indexarAdemas(recien);
    dibujarCerca(true);
    observarNuevas(recien);
    window.setTimeout(anadirTrozo, 40);
  };
  if (porAnadir.length) window.setTimeout(anadirTrozo, 500);

  const traerMas = () => {
    if (cargando || porAnadir.length || cargados >= mas.total) return;
    cargando = true;
    mas
      .traer(cargados)
      .then((nuevos) => {
        cargando = false;
        porAnadir = nuevos;
        anadirTrozo();
      })
      .catch(() => {
        cargando = false;
      });
  };

  /*
   * Saltar a una letra: la lista se rehace desde el offset de esa letra. Pintar
   * desde el principio hasta ahi seria pintar 1.000 tarjetas para llegar a la M,
   * y la tele no las mueve bien; asi el DOM sigue siendo de una pagina. Para ir
   * a lo anterior se vuelve a usar el abecedario.
   */
  const marcarLetra = (l: Letra) => {
    marco.querySelectorAll<HTMLElement>('[data-alfabeto] .letra').forEach((el) => {
      if (el.getAttribute('data-letra') === l.letra) el.classList.add('activa');
      else el.classList.remove('activa');
    });
  };

  /*
   * Hacia arriba tambien se pagina: tras saltar a la M hay que poder subir a la L.
   * Se carga la pagina anterior y se ANADE por encima compensando el
   * desplazamiento, para que la tarjeta enfocada no se mueva. Sin esto, subir
   * desde la primera fila iba a «Seguir viendo», que es lo unico que habia encima.
   */
  const traerAnteriores = () => {
    if (cargando || base <= 0) return;
    cargando = true;
    if (!columnas) apuntarSitio();
    const cuantos = trozoDeArriba(base, columnas, PAGINA);
    const inicio = base - cuantos;
    mas
      .traer(inicio)
      .then((nuevos) => {
        cargando = false;
        const previos = nuevos.slice(0, cuantos);
        // Con una ficha encima, nada: se volverá a pedir al subir.
        if (!previos.length || !rejilla.isConnected || marco !== miRaiz) return;
        anadirPorArriba(rejilla, previos.map(tarjeta).join(''));
        base = inicio;
        dibujarCerca(true);
        conectarTarjetas();
        observarImagenes();
        // Todo lo de debajo ha cambiado de sitio: hay que medir otra vez.
        indexar();
        apuntarSitio();
      })
      .catch(() => {
        cargando = false;
      });
  };

  marco.querySelectorAll<HTMLElement>('[data-alfabeto] .letra').forEach((el) => {
    el.addEventListener('click', () => {
      const l = letras.filter((x) => x.letra === el.getAttribute('data-letra'))[0];
      if (!l || cargando) return;
      cargando = true;
      porAnadir = [];
      // La letra y la pagina anterior a ella: la fila de la letra queda arriba,
      // pero por encima hay titulos a los que subir.
      const inicioPrevia = Math.max(0, l.offset - PAGINA);
      Promise.all([
        mas.traer(l.offset),
        l.offset > 0 ? mas.traer(inicioPrevia) : Promise.resolve([] as Titulo[]),
      ])
        .then(([nuevos, anterior]) => {
          cargando = false;
          if (!nuevos.length || !rejilla.isConnected || marco !== miRaiz) return;
          const previos = anterior.slice(0, l.offset - inicioPrevia);
          base = l.offset - previos.length;
          cargados = l.offset + nuevos.length;
          rejilla.style.transform = '';
          rejilla.innerHTML = previos.concat(nuevos).map(tarjeta).join('');
          conectarTarjetas();
          observarImagenes();
          indexar();
          marcarLetra(l);
          const primera = rejilla.children[previos.length] as HTMLElement | undefined;
          enfocar(primera);
          if (primera && ventanaRejilla) situarFila(ventanaRejilla, primera);
          dibujarCerca(true);
          apuntarSitio();
        })
        .catch(() => {
          cargando = false;
        });
    });
  });

  // Media pagina de margen: pedir con 30 de antelacion llegaba justo y se veia
  // el hueco; con 60, la peticion (113 ms) termina antes de que se llegue.
  const MARGEN_PAGINA = 60;
  const cercaDelFinal = () => {
    const foco = actual();
    if (!foco || !rejilla.contains(foco)) return;
    const tarjetas = rejilla.children;
    for (let i = Math.max(0, tarjetas.length - MARGEN_PAGINA); i < tarjetas.length; i++) {
      if (tarjetas[i] === foco) {
        traerMas();
        return;
      }
    }
  };

  const cercaDelPrincipio = () => {
    const foco = actual();
    if (!foco || !rejilla.contains(foco) || base <= 0) return;
    const tarjetas = rejilla.children;
    for (let i = 0; i < Math.min(tarjetas.length, MARGEN_PAGINA); i++) {
      if (tarjetas[i] === foco) {
        traerAnteriores();
        return;
      }
    }
  };

  alPulsar((tecla) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) return atrasHaciaMenu();
    // El foco lo mueve la navegacion despues de este manejador, asi que la
    // comprobacion se hace cuando ya se ha movido.
    window.setTimeout(() => {
      cercaDelFinal();
      cercaDelPrincipio();
      apuntarSitio();
    }, 0);
    return false;
  });
}

export async function pantallaBiblioteca(id: number, nombre: string, enfocarFiltro?: string) {
  entrarEn('lib-' + id, () => void pantallaBiblioteca(id, nombre));
  const turno = turnoPantalla;
  pintarCargando('lib-' + id);
  try {
    const f = getFiltrosLib(id);
    const activos = hayFiltrosActivos(f);
    /** Qué trozo toca según dónde se esté, y cómo se pide: títulos y abecedario a la vez. */
    const peticion = () => {
      const trozo = trozoAlVolver(posiciones['lib-' + id] || null, PAGINA);
      return {
        base: trozo.base,
        clave: 'lib-' + id + JSON.stringify([trozo, f]),
        traer: () => Promise.all([
          api.titulos(id, trozo.base, trozo.cuantos, f),
          f.sort === 'title' ? api.letras(id, f).then((r) => r.letras).catch(() => [] as Letra[]) : Promise.resolve([] as Letra[]),
        ]),
      };
    };
    const p = peticion();
    const base = p.base;
    const [datos, letras] = await (adelantado<[Awaited<ReturnType<typeof api.titulos>>, Letra[]]>(p.clave) || p.traer());
    if (turno !== turnoPantalla) return;
    ponerPrepararVuelta(() => { const v = peticion(); adelantar(v.clave, v.traer); });

    const barraHtml =
      '<div class="barra-filtros" data-bloque>' +
      '<button class="chip-filtro' + (f.sort !== 'title' ? ' activo' : '') + '" data-nav data-filtro="sort">' +
        '<span class="chip-k">⇅</span> <span class="chip-v">' + esc(ETIQUETAS_SORT[f.sort] || f.sort) + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.genre ? ' activo' : '') + '" data-nav data-filtro="genre">' +
        '<span class="chip-k">Género:</span> <span class="chip-v">' + esc(f.genre || 'Todos') + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.decade ? ' activo' : '') + '" data-nav data-filtro="decade">' +
        '<span class="chip-k">Año:</span> <span class="chip-v">' + esc(ETIQUETAS_DECADA[f.decade] || f.decade || 'Todos') + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.quality ? ' activo' : '') + '" data-nav data-filtro="quality">' +
        '<span class="chip-k">Calidad:</span> <span class="chip-v">' + esc(ETIQUETAS_CALIDAD[f.quality] || 'Todas') + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.runtime ? ' activo' : '') + '" data-nav data-filtro="runtime">' +
        '<span class="chip-k">Duración:</span> <span class="chip-v">' + esc(ETIQUETAS_DURACION[f.runtime] || 'Todas') + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.studio ? ' activo' : '') + '" data-nav data-filtro="studio">' +
        '<span class="chip-k">Estudio:</span> <span class="chip-v">' + esc(f.studio || 'Todos') + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.person ? ' activo' : '') + '" data-nav data-filtro="person">' +
        '<span class="chip-k">Actor:</span> <span class="chip-v">' + esc(f.personName || 'Todos') + '</span>' +
      '</button>' +
      '<button class="chip-filtro' + (f.unwatched ? ' activo' : '') + '" data-nav data-filtro="unwatched">' +
        '<span class="chip-k">Vistos:</span> <span class="chip-v">' + (f.unwatched ? 'Solo no vistos' : 'Todos') + '</span>' +
      '</button>' +
      (activos ? '<button class="chip-filtro chip-limpiar" data-nav data-filtro="limpiar">✕ Limpiar</button>' : '') +
      '</div>';

    pantallaRejilla(
      'lib-' + id,
      nombre,
      datos.total + ' títulos' + (activos ? ' (filtrados)' : ''),
      datos.items,
      {
        total: datos.total,
        traer: (offset) => api.titulos(id, offset, PAGINA, f).then((d) => d.items),
        base,
        letras,
      },
      barraHtml,
      (barra) => {
        const reanudar = (nuevoFoco: string) => {
          delete posiciones['lib-' + id];
          void pantallaBiblioteca(id, nombre, nuevoFoco);
        };

        barra.querySelectorAll<HTMLElement>('.chip-filtro[data-nav]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const tipo = btn.getAttribute('data-filtro');
            if (tipo === 'limpiar') {
              filtrosPorLib[id] = Object.assign({}, FILTROS_DEFECTO);
              reanudar('sort');
              return;
            }
            if (tipo === 'sort') {
              const ops = Object.entries(ETIQUETAS_SORT).map(([clave, etiqueta]) => ({ clave, etiqueta }));
              abrirDialogoFiltro('Ordenar por', ops, f.sort, (clave) => {
                f.sort = String(clave);
                // Elegir «Aleatorio» otra vez vuelve a barajar.
                if (f.sort === 'random') f.seed = 1 + Math.floor(Math.random() * 2000000000);
                reanudar('sort');
              });
              return;
            }
            if (tipo === 'genre') {
              let generos: { id: number; name: string; count: number }[] = [];
              try { generos = await api.generos(id); } catch {}
              const ops = [{ clave: '', etiqueta: 'Todos los géneros' }].concat(
                generos.map((g) => ({ clave: g.name, etiqueta: g.name, count: g.count })),
              );
              abrirDialogoFiltro('Filtrar por género', ops, f.genre, (clave) => {
                f.genre = String(clave);
                reanudar('genre');
              });
              return;
            }
            if (tipo === 'decade') {
              const ops = Object.entries(ETIQUETAS_DECADA).map(([clave, etiqueta]) => ({ clave, etiqueta }));
              abrirDialogoFiltro('Filtrar por año / década', ops, f.decade, (clave) => {
                f.decade = String(clave);
                reanudar('decade');
              });
              return;
            }
            if (tipo === 'quality') {
              const ops = Object.entries(ETIQUETAS_CALIDAD).map(([clave, etiqueta]) => ({ clave, etiqueta }));
              abrirDialogoFiltro('Filtrar por calidad', ops, f.quality, (clave) => {
                f.quality = String(clave);
                reanudar('quality');
              });
              return;
            }
            if (tipo === 'runtime') {
              const ops = Object.entries(ETIQUETAS_DURACION).map(([clave, etiqueta]) => ({ clave, etiqueta }));
              abrirDialogoFiltro('Filtrar por duración', ops, f.runtime, (clave) => {
                f.runtime = String(clave);
                reanudar('runtime');
              });
              return;
            }
            if (tipo === 'studio') {
              let estudios: { name: string; count: number }[] = [];
              try { estudios = await api.estudios(id); } catch {}
              const ops = [{ clave: '', etiqueta: 'Todos los estudios' }].concat(
                estudios.map((e) => ({ clave: e.name, etiqueta: e.name, count: e.count })),
              );
              abrirDialogoFiltro('Filtrar por estudio', ops, f.studio, (clave) => {
                f.studio = String(clave);
                reanudar('studio');
              });
              return;
            }
            if (tipo === 'person') {
              let actores: { id: number; name: string; count: number }[] = [];
              try { actores = await api.actores(id); } catch {}
              const ops = [{ clave: 0, etiqueta: 'Todos los actores' }].concat(
                actores.map((a) => ({ clave: a.id, etiqueta: a.name, count: a.count })),
              );
              abrirDialogoFiltro('Filtrar por actor principal', ops, f.person, (clave, texto) => {
                f.person = Number(clave);
                f.personName = Number(clave) ? texto : '';
                reanudar('person');
              });
              return;
            }
            if (tipo === 'unwatched') {
              const ops = [
                { clave: 'todos', etiqueta: 'Todos los títulos' },
                { clave: 'no-vistos', etiqueta: 'Solo no vistos' },
              ];
              abrirDialogoFiltro('Estado de reproducción', ops, f.unwatched ? 'no-vistos' : 'todos', (clave) => {
                f.unwatched = clave === 'no-vistos';
                reanudar('unwatched');
              });
              return;
            }
          });
        });

        if (enfocarFiltro) {
          const btnFoco = barra.querySelector<HTMLElement>('[data-filtro="' + enfocarFiltro + '"]');
          if (btnFoco) enfocar(btnFoco);
        }
      },
    );
    const repasar = repasarRejilla;
    ponerRefrescarLista(() => {
      const trozo = trozoAlVolver(posiciones['lib-' + id] || null, PAGINA);
      return api.titulos(id, trozo.base, trozo.cuantos, f).then((d) => () => Boolean(repasar && repasar(d.items, trozo.base, d.total)));
    });
  } catch (e) {
    if (turno !== turnoPantalla) return;
    pintar('lib-' + id, '<div class="vacio">No se pudo cargar la biblioteca.' +
      '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>Reintentar</button>' +
      '<button class="boton" data-nav data-inicio>Ir al inicio</button></div></div>');
    const rein = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (rein) rein.addEventListener('click', () => void pantallaBiblioteca(id, nombre));
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(rein);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
  }
}

/** Para las listas que llegan enteras: favoritos, ver más tarde y una saga. */
function refrescarEntera(traer: () => Promise<Titulo[]>): () => Promise<() => boolean> {
  const repasar = repasarRejilla;
  return () => traer().then((items) => () => Boolean(repasar && repasar(items, 0, items.length)));
}

export async function pantallaWatchlist() {
  entrarEn('watchlist', () => void pantallaWatchlist());
  const turno = turnoPantalla;
  pintarCargando('watchlist');
  try {
    const items = await api.watchlist();
    if (turno !== turnoPantalla) return;
    pantallaRejilla('watchlist', tr('Ver más tarde', 'Watchlist'), items.length + ' títulos', items);
    ponerRefrescarLista(refrescarEntera(() => api.watchlist()));
  } catch (e) {
    if (turno !== turnoPantalla) return;
    pintar('watchlist', '<div class="vacio">' + tr('No se pudo cargar la lista.', 'Could not load watchlist.') +
      '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>' + tr('Reintentar', 'Retry') + '</button>' +
      '<button class="boton" data-nav data-inicio>' + tr('Ir al inicio', 'Go to home') + '</button></div></div>');
    const rein = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (rein) rein.addEventListener('click', () => void pantallaWatchlist());
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(rein);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
  }
}

export async function pantallaFavoritos() {
  entrarEn('favoritos', () => void pantallaFavoritos());
  const turno = turnoPantalla;
  pintarCargando('favoritos');
  try {
    const items = await api.favoritos();
    if (turno !== turnoPantalla) return;
    pantallaRejilla('favoritos', 'Favoritos', items.length + ' títulos', items);
    ponerRefrescarLista(refrescarEntera(() => api.favoritos()));
  } catch (e) {
    if (turno !== turnoPantalla) return;
    pintar('favoritos', '<div class="vacio">No se pudieron cargar los favoritos.' +
      '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>Reintentar</button>' +
      '<button class="boton" data-nav data-inicio>Ir al inicio</button></div></div>');
    const rein = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (rein) rein.addEventListener('click', () => void pantallaFavoritos());
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(rein);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
  }
}

export async function pantallaSagas() {
  entrarEn('sagas', () => void pantallaSagas());
  const turno = turnoPantalla;
  pintarCargando('sagas');
  let sagas;
  try {
    sagas = await api.colecciones();
    if (turno !== turnoPantalla) return;
  } catch (e) {
    if (turno !== turnoPantalla) return;
    pintar('sagas', '<div class="vacio">No se pudieron cargar las sagas.' +
      '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>Reintentar</button>' +
      '<button class="boton" data-nav data-inicio>Ir al inicio</button></div></div>');
    const rein = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (rein) rein.addEventListener('click', () => void pantallaSagas());
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(rein);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
    return;
  }

  const cuerpo =
    '<div class="cabecera" data-bloque><h1>Sagas</h1><p>' + sagas.length + ' colecciones</p></div>' +
    '<div class="rejilla" data-bloque>' +
    sagas
      .map(
        (s) =>
          '<div class="tarjeta" data-nav data-saga="' + esc(s.name) + '">' +
          '<div class="lamina">' +
          (s.imagen_propia
            ? '<img data-src="' + imagen.saga(s.name, 320) + '" alt="">'
            : s.poster_id
              ? '<img data-src="' + imagen.poster(s.poster_id, 320) + '" alt="">'
              : '<span class="sin-lamina">' + esc(s.name) + '</span>') +
          '</div>' +
          '<div class="nombre">' + esc(s.name) + '</div>' +
          '<div class="anyo">' + s.count + ' títulos</div>' +
          '</div>',
      )
      .join('') +
    '</div>';

  pintar('sagas', cuerpo);
  marco.querySelectorAll<HTMLElement>('[data-saga]').forEach((el) => {
    el.addEventListener('click', () => {
      ponerFocoSaga(el.getAttribute('data-saga'));
      void pantallaSaga(focoSaga || '');
    });
  });
  // Al volver de una saga, a su tarjeta; si no, a la primera.
  const deAntes = focoSaga ? Array.prototype.filter.call(marco.querySelectorAll<HTMLElement>('[data-saga]'), (el: HTMLElement) => el.getAttribute('data-saga') === focoSaga)[0] as HTMLElement | undefined : null;
  enfocar(deAntes || marco.querySelector<HTMLElement>('.rejilla [data-nav]'));
  alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
}

async function pantallaSaga(nombre: string) {
  entrarEn('saga-' + nombre, () => void pantallaSaga(nombre));
  const turno = turnoPantalla;
  pintarCargando('sagas');
  try {
    const datos = await api.coleccion(nombre);
    if (turno !== turnoPantalla) return;
    pantallaRejilla('sagas', datos.name, datos.items.length + ' títulos, en orden cronológico', datos.items);
    ponerRefrescarLista(refrescarEntera(() => api.coleccion(nombre).then((d) => d.items)));

  } catch (e) {
    if (turno !== turnoPantalla) return;
    void pantallaSagas();
  }
}
