/**
 * Foco y desplazamiento en el televisor.
 *
 * Tres decisiones que salen de ver la app funcionando en la tele:
 *
 * 1. **Nada de `window.scroll`.** Movía la página unos píxeles por pulsación y
 *    subir tras bajar varias filas iba a tirones. El lienzo se desplaza con
 *    `transform` y salta de fila en fila.
 * 2. **La geometría se calcula una vez por pantalla, no en cada tecla.** Medir
 *    con `getBoundingClientRect` los 175 elementos de una rejilla obliga al
 *    navegador a rehacer el diseño entero en cada pulsación, y en la tele se
 *    nota. Como al navegar solo cambian transformaciones —que no alteran el
 *    diseño— las posiciones de `offsetLeft/offsetTop` siguen siendo válidas.
 * 3. **El menú es una zona aparte.** Ocupa toda la altura, así que compitiendo
 *    por distancia se colaba en cualquier movimiento vertical. Se entra a él
 *    yendo a la izquierda y se sale yendo a la derecha, sin cálculos.
 */

export const TECLA = {
  IZQUIERDA: 37,
  ARRIBA: 38,
  DERECHA: 39,
  ABAJO: 40,
  ENTRAR: 13,
  ATRAS: 10009,
  ESCAPE: 27,
  REPRODUCIR: 415,
  PAUSA: 19,
  PLAY_PAUSA: 10252,
  PARAR: 413,
  RETROCEDER: 412,
  AVANZAR: 417,
  INFO: 457,
};

/** Altura a la que se coloca la fila enfocada. Deja ver la de arriba asomando. */
const FILA_Y = 300;
/** Igual que el `padding-left` de la pista: la primera carátula queda entera. */
const MARGEN_LATERAL = 150;
/** Holgura que se deja al traer un elemento a la vista fuera de las filas. */
const MARGEN_SUPERIOR = 60;
const MARGEN_INFERIOR = 110;
/** Holgura bajo la lista de episodios: es a lo que se viene, se le da casi todo. */
const MARGEN_LISTA = 40;
/** Filas que como minimo se ven a la vez en la lista de episodios. */
const FILAS_MINIMAS = 3;
/** Donde queda pegada arriba la seccion de episodios al entrar en ella. */
const MARGEN_SECCION = 28;

type Nodo = {
  el: HTMLElement; x: number; y: number; ancho: number; alto: number; menu: boolean; alfabeto: boolean;
  // Dentro de qué está. Se mira una vez al medir y no en cada tecla para cada tarjeta.
  carrusel: HTMLElement | null; acciones: Element | null; heroe: Element | null; primero: boolean;
};

let indice: Nodo[] = [];
let porElemento = new Map<HTMLElement, Nodo>();

/** La pantalla en la que se mueve el foco. Puede haber otra apartada debajo (volver.ts, `apartar`): ahí no se busca nada. */
let raiz: ParentNode = document;
export function usarRaiz(el: HTMLElement) {
  raiz = el;
  indice = [];
  porElemento = new Map();
  ultimoFoco = null;
  ultimoDelContenido = null;
  manejador = null;
  alCambiarFoco = null;
}

/** Guarda el índice, el foco y quién atiende el mando; lo que devuelve los repone tal cual, sin medir nada. */
export function guardarNav(): () => void {
  const g = { indice, porElemento, ultimoFoco, ultimoDelContenido, manejador, alCambiarFoco };
  return () => {
    indice = g.indice;
    porElemento = g.porElemento;
    ultimoFoco = g.ultimoFoco;
    ultimoDelContenido = g.ultimoDelContenido;
    manejador = g.manejador;
    alCambiarFoco = g.alCambiarFoco;
  };
}

/** Posición dentro del documento, sin que las transformaciones la falseen. */
function posicion(el: HTMLElement) {
  let x = 0;
  let y = 0;
  let actual: HTMLElement | null = el;
  while (actual) {
    x += actual.offsetLeft;
    y += actual.offsetTop;
    actual = actual.offsetParent as HTMLElement | null;
  }
  return { x, y };
}

function medir(el: HTMLElement) {
  if (el.offsetWidth === 0 || el.offsetHeight === 0) return;
  const p = posicion(el);
  const carrusel = el.closest('[data-carrusel]') as HTMLElement | null;
  const nodo: Nodo = {
    el,
    x: p.x + el.offsetWidth / 2,
    y: p.y + el.offsetHeight / 2,
    ancho: el.offsetWidth,
    alto: el.offsetHeight,
    menu: !!el.closest('[data-menu]'),
    alfabeto: !!el.closest('[data-alfabeto]'),
    carrusel,
    acciones: el.closest('.acciones'),
    heroe: el.closest('[data-heroe-texto]'),
    primero: !!carrusel && carrusel.querySelector('[data-nav]') === el,
  };
  indice.push(nodo);
  porElemento.set(el, nodo);
}

/** Se llama una vez tras pintar; navegar después no vuelve a medir nada. */
export function indexar() {
  indice = [];
  porElemento = new Map();
  raiz.querySelectorAll<HTMLElement>('[data-nav]').forEach(medir);
}

/**
 * Mide solo lo recien anadido y lo suma al indice.
 *
 * `indexar()` vuelve a medir todo, y eso cuesta: 53 ms con 617 elementos —tres
 * fotogramas perdidos— cada vez que la rejilla pide otra pagina de 120 titulos,
 * y va a mas segun se baja. Midiendo solo las tarjetas nuevas, el trabajo es
 * siempre el mismo por pagina.
 */
export function indexarAdemas(nuevos: HTMLElement[]) {
  nuevos.forEach(medir);
}

export const enfocables = (): HTMLElement[] => indice.map((n) => n.el);

let ultimoFoco: HTMLElement | null = null;
export function actual(): HTMLElement | null {
  // El último que se enfocó, si sigue siéndolo; si no, se busca por todo el documento.
  if (ultimoFoco && ultimoFoco.isConnected && ultimoFoco.classList.contains('enfocado')) return ultimoFoco;
  return raiz.querySelector<HTMLElement>('.enfocado');
}

/**
 * El menú ocupa la altura de la pantalla y con 17 entradas no cabe: medía
 * 1165 px en 1080, y «Cambiar de usuario» quedaba bajo el borde con el foco
 * puesto pero sin verse. `scrollTop` funciona con `overflow: hidden`, y como
 * el menú es el `offsetParent` de sus opciones, el índice sigue valiendo.
 */
function desplazarMenu(menu: HTMLElement, el: HTMLElement) {
  const holgura = 24;
  const abajo = el.offsetTop + el.offsetHeight + holgura - menu.clientHeight;
  const arriba = el.offsetTop - holgura;
  if (abajo > menu.scrollTop) menu.scrollTop = abajo;
  // En la mitad de arriba se vuelve del todo: si no, al llegar a «Inicio» la
  // marca del menú se quedaba medio cortada por arriba.
  else if (arriba < menu.scrollTop) menu.scrollTop = arriba < menu.clientHeight / 2 ? 0 : arriba;
}

function desplazarCarrusel(carrusel: HTMLElement, tarjeta: HTMLElement) {
  const pista = carrusel.firstElementChild as HTMLElement | null;
  if (!pista) return;

  // `scrollWidth`, no `offsetWidth`: la pista es un bloque con `nowrap`, asi que
  // mide lo mismo que el carrusel aunque las tarjetas se salgan por la derecha.
  // Con offsetWidth el tope daba 0 y ninguna fila se desplazaba jamas.
  const maximo = Math.max(0, pista.scrollWidth - carrusel.offsetWidth);
  const objetivo = Math.min(maximo, Math.max(0, tarjeta.offsetLeft - MARGEN_LATERAL));
  pista.style.transform = 'translateX(' + -Math.round(objetivo) + 'px)';
}

/**
 * Deja la lista de episodios con una ventana propia.
 *
 * Los episodios estaban fuera de todo `data-bloque`, y `desplazarVertical`
 * salia sin hacer nada en cuanto el elemento enfocado no estaba dentro de uno:
 * al bajar por la lista el foco se iba por debajo de la pantalla y no se veia
 * el cursor. Ahora la lista tiene una altura fija -lo que queda de pantalla- y
 * se desplaza por dentro; la pantalla no se mueve hasta que se sale de ella.
 *
 * La altura es de filas enteras, para que nunca quede una cortada a medias.
 * Hay que llamarla antes de `indexar()`: recorta la lista y todo lo que va
 * detras cambia de sitio.
 */
export function ajustarListaEpisodios(caja: HTMLElement) {
  const pista = caja.firstElementChild as HTMLElement | null;
  if (!pista) return;
  caja.style.height = '';
  pista.style.transform = '';

  const primera = pista.firstElementChild as HTMLElement | null;
  // El paso de una fila a la siguiente se mide: con cajas en rejilla ya no es la
  // altura de un elemento mas un margen conocido.
  let fila = primera ? primera.offsetHeight + 10 : 73;
  let hueco = 10;
  if (primera) {
    const siguienteFila = Array.prototype.slice.call(pista.children).filter((c: HTMLElement) => c.offsetTop > primera.offsetTop)[0] as HTMLElement | undefined;
    if (siguienteFila) {
      fila = siguienteFila.offsetTop - primera.offsetTop;
      hueco = fila - primera.offsetHeight;
    }
  }
  const arriba = posicion(caja).y;
  const natural = pista.offsetHeight;

  /*
   * Al entrar en los episodios, la seccion sube hasta pegarse arriba: asi la
   * lista gana casi toda la pantalla -con la pantalla quieta cabian cuatro filas
   * y el usuario pidio mas-. Se queda ahi mientras se recorre la lista, y solo
   * vuelve a moverse al salir de ella.
   */
  const bloque = caja.closest('.episodios') as HTMLElement | null;
  const yLienzo = Math.max(0, (bloque ? posicion(bloque).y : arriba) - MARGEN_SECCION);
  caja.setAttribute('data-y-lienzo', String(Math.round(yLienzo)));
  // Que el lienzo llegue hasta ahi aunque debajo no haya casi nada (series sin
  // reparto ni relacionadas): si no, el desplazamiento se queda corto.
  const lienzo = raiz.querySelector<HTMLElement>('[data-lienzo]');
  if (lienzo) lienzo.style.minHeight = Math.round(yLienzo) + 1080 + 'px';

  const ventana = 1080 - MARGEN_LISTA - (arriba - yLienzo);
  if (natural <= ventana) return; // cabe entera: sin recorte ni desplazamiento
  const filas = Math.max(FILAS_MINIMAS, Math.floor((ventana + hueco) / fila));
  caja.style.height = filas * fila - hueco + 'px';
}

/**
 * La ventana de una rejilla ocupa lo que queda de pantalla bajo la cabecera y
 * «Seguir viendo», que no se mueven. Hay que llamarla antes de `indexar()`.
 */
export function ajustarVentanaRejilla(ventana: HTMLElement) {
  ventana.style.height = '';
  const pista = ventana.firstElementChild as HTMLElement | null;
  if (pista) pista.style.transform = '';
  ventana.style.height = Math.max(200, 1080 - posicion(ventana).y - 14) + 'px';
}

/**
 * Anade tarjetas POR ENCIMA de las que ya hay sin que lo que se mira se mueva:
 * al crecer la pista por arriba todo baja, asi que se compensa con el mismo
 * desplazamiento. Sin eso, cargar la pagina anterior empujaba la tarjeta
 * enfocada una pagina entera hacia abajo.
 */
export function anadirPorArriba(pista: HTMLElement, html: string) {
  const antes = pista.offsetHeight;
  const y = -(parseFloat((/translateY\((-?[0-9.]+)px\)/.exec(pista.style.transform || '') || ['', '0'])[1]) || 0);
  pista.insertAdjacentHTML('afterbegin', html);
  const crecio = pista.offsetHeight - antes;
  colocarSinAnimar(pista, y + crecio);
}

/** Recoloca una lista de golpe, sin que se vea correr: para cuando lo que cambia es la lista y no el foco. */
function colocarSinAnimar(pista: HTMLElement, y: number) {
  pista.style.transition = 'none';
  pista.style.transform = 'translateY(' + -Math.round(y) + 'px)';
  void pista.offsetHeight; // que el navegador lo dé por hecho antes de devolverle la transición
  pista.style.transition = '';
}

/** A qué altura de la ventana se ve `el`, para dejarlo en el mismo sitio al volver. */
export function alturaEnVentana(pista: HTMLElement, el: HTMLElement): number {
  return el.offsetTop + (parseFloat((/translateY\((-?[0-9.]+)px\)/.exec(pista.style.transform || '') || ['', '0'])[1]) || 0);
}

/** Desplaza la lista para que `el` se vea a esa altura de la ventana. */
export function situarEnVentana(ventana: HTMLElement, el: HTMLElement, altura: number) {
  const pista = ventana.firstElementChild as HTMLElement | null;
  if (!pista) return;
  const maximo = Math.max(0, pista.offsetHeight - ventana.offsetHeight);
  colocarSinAnimar(pista, Math.max(0, Math.min(el.offsetTop - altura, maximo)));
}

/** Coloca la fila de `el` arriba del todo de la ventana, dejando asomar la anterior. */
export function situarFila(ventana: HTMLElement, el: HTMLElement) {
  const pista = ventana.firstElementChild as HTMLElement | null;
  if (!pista) return;
  const maximo = Math.max(0, pista.offsetHeight - ventana.offsetHeight);
  colocarSinAnimar(pista, Math.max(0, Math.min(el.offsetTop - 56, maximo)));
}

/**
 * Mueve la lista por dentro lo justo para que el elemento enfocado se vea. Sirve
 * para la lista de episodios y para la rejilla de una biblioteca; en la rejilla
 * se deja holgura, porque la tarjeta enfocada crece un 8 % y pegada al borde de
 * la ventana se recortaba.
 */
function desplazarLista(caja: HTMLElement, episodio: HTMLElement) {
  const pista = caja.firstElementChild as HTMLElement | null;
  if (!pista) return;
  const ventana = caja.offsetHeight;
  const maximo = Math.max(0, pista.offsetHeight - ventana);
  const actualY = -(parseFloat((/translateY\((-?[0-9.]+)px\)/.exec(pista.style.transform || '') || ['', '0'])[1]) || 0);

  const holgura = caja.hasAttribute('data-ventana') ? 16 : 10;
  const arriba = episodio.offsetTop - holgura;
  const abajo = episodio.offsetTop + episodio.offsetHeight + holgura;
  let objetivo = actualY;
  if (arriba < actualY) objetivo = arriba;
  else if (abajo > actualY + ventana) objetivo = abajo - ventana;

  pista.style.transform = 'translateY(' + -Math.round(Math.max(0, Math.min(objetivo, maximo))) + 'px)';
}

function desplazarVertical(el: HTMLElement, nodo: Nodo | undefined) {
  const lienzo = raiz.querySelector<HTMLElement>('[data-lienzo]');
  if (!lienzo) return;

  // Pantallas con la cabecera fija y una ventana que se desplaza por dentro (las
  // rejillas de las bibliotecas): el lienzo no se mueve nunca.
  if (lienzo.hasAttribute('data-fijo')) {
    lienzo.style.transform = '';
    return;
  }

  /*
   * Temporadas y episodios: la pantalla se queda donde deja ver la ventana de
   * la lista (casi siempre, en su sitio). Sin esta rama caian en el
   * `if (!bloque) return` de abajo y la pantalla no se movia nunca, ni siquiera
   * al volver a la lista desde el reparto, que la dejaba por encima.
   */
  if (el.closest('.episodios')) {
    const caja = raiz.querySelector<HTMLElement>('[data-lista-episodios]');
    const y = caja ? Number(caja.getAttribute('data-y-lienzo') || 0) : 0;
    const tope = Math.max(0, lienzo.offsetHeight - 1080 + 80);
    lienzo.style.transform = 'translateY(' + -Math.round(Math.max(0, Math.min(y, tope))) + 'px)';
    return;
  }

  const bloque = el.closest('[data-bloque]') as HTMLElement | null;
  if (!bloque) return;

  const actualY = -(parseFloat((/translateY\((-?[0-9.]+)px\)/.exec(lienzo.style.transform || '') || ['', '0'])[1]) || 0);

  let objetivo: number;
  if (bloque.hasAttribute('data-heroe')) {
    objetivo = 0;
  } else if (bloque.classList.contains('ficha')) {
    /*
     * La ficha se enseña entera desde arriba. Con la regla de «desplazar lo
     * justo», al volver del reparto a los botones la pantalla se quedaba donde
     * estaba y el logo, los datos y la sinopsis se perdian por encima: el
     * elemento enfocado ya se veia, asi que no habia nada que desplazar.
     */
    objetivo = Math.max(0, bloque.offsetTop);
  } else if (bloque.classList.contains('fila')) {
    // Las filas de la portada se colocan siempre a la misma altura: es lo que
    // hace que subir y bajar vaya de fila en fila y no a trompicones.
    objetivo = Math.max(0, bloque.offsetTop - FILA_Y);
  } else if (nodo) {
    /*
     * Fuera de las filas se desplaza lo justo para que el elemento se vea. Con
     * la altura fija, al entrar en la ficha de un actor el foco caía en la
     * primera carátula y empujaba la foto y la biografía fuera de la pantalla.
     */
    const arriba = nodo.y - nodo.alto / 2;
    const abajo = nodo.y + nodo.alto / 2;
    // En la última fila de enfocables se baja hasta el final: lo que queda
    // debajo sin nada que enfocar —el «Acerca de» de Ajustes— no llegaba a
    // verse nunca. «Fila», no «último»: en Ajustes el último está a la derecha
    // de «Cambiar servidor» y bajando no se pasa por él.
    const nadaDebajo = !indice.some((n) => !n.menu && !n.alfabeto && n.y - n.alto / 2 >= abajo);
    if (nadaDebajo) objetivo = Number.MAX_SAFE_INTEGER;
    else if (arriba - actualY < MARGEN_SUPERIOR) objetivo = arriba - MARGEN_SUPERIOR;
    else if (abajo - actualY > 1080 - MARGEN_INFERIOR) objetivo = abajo - 1080 + MARGEN_INFERIOR;
    else objetivo = actualY;
  } else {
    objetivo = Math.max(0, bloque.offsetTop - FILA_Y);
  }

  const maximo = Math.max(0, lienzo.offsetHeight - 1080 + 80);
  lienzo.style.transform = 'translateY(' + -Math.round(Math.max(0, Math.min(objetivo, maximo))) + 'px)';
}

/** Ultimo elemento del contenido que tuvo el foco: a el se vuelve desde el abecedario. */
let ultimoDelContenido: HTMLElement | null = null;

/** Quien quiere enterarse de cada cambio de foco: la rejilla pone el titulo entero en la cabecera. */
let alCambiarFoco: ((el: HTMLElement) => void) | null = null;
export function alEnfocar(fn: ((el: HTMLElement) => void) | null) {
  alCambiarFoco = fn;
}

/** Como `alEnfocar`, pero fijo para toda la app: las pantallas no lo pisan al cambiar (lo usa la precarga del cartel). */
let alEnfocarSiempre: ((el: HTMLElement) => void) | null = null;
export function alEnfocarEnTodas(fn: (el: HTMLElement) => void) {
  alEnfocarSiempre = fn;
}

export function enfocar(el: HTMLElement | null | undefined) {
  if (!el) return;
  if (!el.closest('[data-menu]') && !el.closest('[data-alfabeto]')) ultimoDelContenido = el;
  const nodo = porElemento.get(el);

  const carrusel = el.closest('[data-carrusel]') as HTMLElement | null;
  if (carrusel) desplazarCarrusel(carrusel, el);

  const lista = el.closest('[data-lista-episodios], [data-ventana]') as HTMLElement | null;
  if (lista) desplazarLista(lista, el);

  const menu = el.closest('[data-menu]') as HTMLElement | null;
  if (menu) desplazarMenu(menu, el);

  const panelFiltro = el.closest('.panel-filtro') as HTMLElement | null;
  if (panelFiltro) el.scrollIntoView({ block: 'nearest' });

  desplazarVertical(el, nodo);

  // Al final, con todas las medidas ya leídas: cambiar antes la clase o el rótulo obligaba a recalcular la página en medio.
  const previo = actual();
  if (previo) previo.classList.remove('enfocado');
  el.classList.add('enfocado');
  ultimoFoco = el;
  if (alCambiarFoco) alCambiarFoco(el);
  if (alEnfocarSiempre) alEnfocarSiempre(el);
}

/**
 * Cuánto está desplazada la fila (carrusel) de un elemento, en píxeles.
 *
 * El índice guarda la posición en el documento, y las filas se mueven con
 * `translateX`: una tarjeta que está la cuarta en su fila puede verse la
 * primera si la fila está desplazada. Subir y bajar tiene que mirar dónde se
 * ve cada tarjeta, no dónde está en el documento; si no, desde la cuarta de
 * «Conciertos» se subía a la cuarta de «Documentales» aunque estuviera fuera
 * de la pantalla.
 */
function desplazamientoDe(el: HTMLElement): number {
  const carrusel = el.closest('[data-carrusel]');
  const pista = carrusel ? (carrusel.firstElementChild as HTMLElement | null) : null;
  if (!pista) return 0;
  const m = /translateX\((-?[0-9.]+)px\)/.exec(pista.style.transform || '');
  return m ? parseFloat(m[1]) : 0;
}

/** Mejor candidato en una dirección, dentro de la misma zona. */
function mejorEn(desde: Nodo, direccion: number, excluir?: HTMLElement, soloDentro?: HTMLElement): HTMLElement | null {
  const vertical = direccion === TECLA.ARRIBA || direccion === TECLA.ABAJO;
  const xDesde = desde.x + (vertical ? desplazamientoDe(desde.el) : 0);

  // El desplazamiento de cada fila se lee una vez, no por tarjeta.
  const desplazamientos = new Map<Element, number>();
  const xVisible = (n: Nodo) => {
    if (!vertical) return n.x;
    const c = n.carrusel;
    if (!c) return n.x;
    let d = desplazamientos.get(c);
    if (d === undefined) { d = desplazamientoDe(n.el); desplazamientos.set(c, d); }
    return n.x + d;
  };

  const cDesde = desde.carrusel;
  const aDesde = desde.acciones;
  const hDesde = desde.heroe;
  const desdeEsPrimero = vertical && desde.primero;
  const desdeSinScroll = cDesde ? desplazamientoDe(desde.el) === 0 : true;

  type Candidato = { nodo: Nodo; avance: number; desvio: number };
  const candidatos: Candidato[] = [];
  let minAvance = Infinity;

  for (let i = 0; i < indice.length; i++) {
    const n = indice[i];
    if (n.el === desde.el || n.menu !== desde.menu || n.alfabeto !== desde.alfabeto) continue;
    if (excluir && excluir.contains(n.el)) continue;
    if (soloDentro && !soloDentro.contains(n.el)) continue;

    // Lo que no avanza hacia donde se va se descarta con las medidas, sin mirar nada más.
    const dy = n.y - desde.y;
    if (direccion === TECLA.ARRIBA ? -dy <= 8 : direccion === TECLA.ABAJO ? dy <= 8 : Math.abs(dy) > 70) continue;
    const dx = xVisible(n) - xDesde;

    // En vertical, nunca considerar elementos del mismo carrusel, barra de acciones o botones del héroe
    if (vertical) {
      if (cDesde && n.carrusel === cDesde) continue;
      if (aDesde && n.acciones === aDesde) continue;
      if (hDesde && n.heroe === hDesde) continue;
    }

    // En horizontal, nunca cruzar a filas superiores o inferiores
    if (!vertical) {
      if (Math.abs(dy) > 70) continue;
      if (cDesde && n.carrusel !== cDesde) continue;
      if (aDesde && n.acciones !== aDesde) continue;
      if (hDesde && n.heroe !== hDesde) continue;
    }

    // Lo que está fuera de la pantalla horizontalmente no es candidato al subir o bajar
    if (vertical && (xVisible(n) + n.ancho / 2 < 0 || xVisible(n) - n.ancho / 2 > 1920)) continue;

    /*
     * Al subir o bajar, el desvío se mide combinando el desborde fuera del
     * ancho del elemento con el desvío al centro, asegurando que elementos
     * alineados verticalmente ganen rotundamente y nunca se salte a una columna vecina.
     */
    let avance: number;
    let desvio: number;
    if (direccion === TECLA.IZQUIERDA) {
      avance = -dx;
      desvio = Math.abs(dy);
    } else if (direccion === TECLA.DERECHA) {
      avance = dx;
      desvio = Math.abs(dy);
    } else if (direccion === TECLA.ARRIBA) {
      avance = -dy;
      const nEsPrimero = n.primero && desplazamientoDe(n.el) === 0;
      if (desdeEsPrimero && desdeSinScroll && nEsPrimero) {
        desvio = 0;
      } else {
        const fuera = Math.max(0, Math.abs(dx) - n.ancho / 2);
        desvio = fuera * 2 + Math.abs(dx) * 0.5;
      }
    } else {
      avance = dy;
      const nEsPrimero = n.primero && desplazamientoDe(n.el) === 0;
      if (desdeEsPrimero && desdeSinScroll && nEsPrimero) {
        desvio = 0;
      } else {
        const fuera = Math.max(0, Math.abs(dx) - n.ancho / 2);
        desvio = fuera * 2 + Math.abs(dx) * 0.5;
      }
    }

    if (avance <= 8) continue;
    candidatos.push({ nodo: n, avance, desvio });
    if (avance < minAvance) minAvance = avance;
  }

  if (candidatos.length === 0) return null;

  // En vertical, priorizar estrictamente la fila o sección inmediatamente contigua
  // para que subir o bajar no salte una fila intermedia por deriva lateral.
  let mejor: HTMLElement | null = null;
  let mejorCoste = Infinity;
  const ventanaVertical = vertical ? Math.max(70, minAvance * 0.5) : Infinity;

  for (let i = 0; i < candidatos.length; i++) {
    const c = candidatos[i];
    if (vertical && c.avance > minAvance + ventanaVertical) continue;

    const coste = c.avance + c.desvio * (vertical ? 4 : 3);
    if (coste < mejorCoste) {
      mejorCoste = coste;
      mejor = c.nodo.el;
    }
  }
  return mejor;
}

/** Botón desde el que se subió a la sinopsis. */
let accionAntes: HTMLElement | null = null;

export function siguiente(direccion: number): HTMLElement | null {
  const foco = actual();
  if (!foco) return indice.length ? indice[0].el : null;

  const desde = porElemento.get(foco);
  if (!desde) return indice.length ? indice[0].el : null;

  const capaModal = foco.closest('.capa') as HTMLElement | null;
  if (capaModal) {
    return mejorEn(desde, direccion, undefined, capaModal);
  }

  /*
   * El abecedario del borde derecho es otra zona, como el menu: esta fijo y el
   * lienzo se mueve, asi que sus coordenadas no se pueden comparar. Se entra
   * yendo a la derecha desde lo ultimo de una fila y se sale yendo a la izquierda.
   */
  if (desde.alfabeto) {
    if (direccion === TECLA.IZQUIERDA) {
      const vuelta = ultimoDelContenido && document.body.contains(ultimoDelContenido) ? ultimoDelContenido : null;
      return vuelta || (indice.filter((n) => !n.menu && !n.alfabeto)[0] || { el: null }).el;
    }
    if (direccion === TECLA.DERECHA) return null;
  } else if (!desde.menu && direccion === TECLA.DERECHA && !mejorEn(desde, direccion)) {
    const activa = raiz.querySelector<HTMLElement>('[data-alfabeto] .activa') || raiz.querySelector<HTMLElement>('[data-alfabeto] [data-nav]');
    if (activa) return activa;
  }

  // Carátula 3D: a la izquierda está la ficha, no el menú (la regla de abajo se la llevaba al menú antes de llegar a la suya).
  if (foco.hasAttribute('data-estuche') && direccion === TECLA.IZQUIERDA) {
    const botones = raiz.querySelectorAll<HTMLElement>('.acciones [data-nav]');
    return raiz.querySelector<HTMLElement>('.ficha [data-sinopsis][data-nav]') || botones[botones.length - 1] || null;
  }

  // Cambio de zona: directo, sin medir distancias entre dos sistemas de
  // coordenadas que no se pueden comparar (el menú es fijo, el lienzo se mueve).
  if (!desde.menu && !desde.alfabeto && direccion === TECLA.IZQUIERDA && !mejorEn(desde, direccion)) {
    const activa = raiz.querySelector<HTMLElement>('.opcion.activa') || raiz.querySelector<HTMLElement>('.opcion');
    if (activa) return activa;
  }
  if (desde.menu && direccion === TECLA.DERECHA) {
    const vuelta = ultimoDelContenido && document.body.contains(ultimoDelContenido) ? ultimoDelContenido : null;
    return vuelta || (indice.filter((n) => !n.menu && !n.alfabeto)[0] || { el: null }).el;
  }

  // Transición desde el Hero hacia ABAJO:
  // Salir del Hero hacia abajo SIEMPRE cae en la primera tarjeta de la primera fila.
  if (foco.closest('[data-heroe]') && direccion === TECLA.ABAJO) {
    const primeraTarjeta = raiz.querySelector<HTMLElement>('.fila [data-carrusel] [data-nav], .fila [data-nav]');
    if (primeraTarjeta) return primeraTarjeta;
  }

  // Transición desde la primera fila hacia ARRIBA (hacia el Hero):
  if (foco.closest('.fila') && direccion === TECLA.ARRIBA) {
    const heroe = raiz.querySelector<HTMLElement>('[data-heroe]');
    if (heroe && foco.closest('.fila') === raiz.querySelector<HTMLElement>('.fila')) {
      const ver = raiz.querySelector<HTMLElement>('[data-heroe-ver]') || raiz.querySelector<HTMLElement>('[data-heroe] [data-nav]');
      if (ver) return ver;
    }
  }

  // Sinopsis cortada: se sube a ella desde cualquier botón y se baja al mismo del que se vino. A la derecha, la carátula.
  const sinopsis = raiz.querySelector<HTMLElement>('.ficha [data-sinopsis][data-nav]');
  if (sinopsis && foco.closest('.acciones') && direccion === TECLA.ARRIBA) {
    accionAntes = foco;
    return sinopsis;
  }
  if (sinopsis && foco === sinopsis) {
    if (direccion === TECLA.ABAJO) {
      return accionAntes && accionAntes.isConnected && raiz.contains(accionAntes) ? accionAntes : raiz.querySelector<HTMLElement>('.acciones [data-nav]');
    }
    if (direccion === TECLA.DERECHA) return raiz.querySelector<HTMLElement>('[data-estuche]');
    if (direccion === TECLA.ARRIBA) return null;
  }

  // Transición desde la barra de acciones (.acciones) de la ficha hacia ABAJO:
  if (foco.closest('.acciones') && direccion === TECLA.ABAJO) {
    const temp = raiz.querySelector<HTMLElement>('.temporadas .activa, .temporadas [data-nav]');
    if (temp) return temp;
    const epi = raiz.querySelector<HTMLElement>('[data-lista-episodios] [data-nav]');
    if (epi) return epi;
    const rep = raiz.querySelector<HTMLElement>('.reparto [data-nav]');
    if (rep) return rep;
    const res = raiz.querySelector<HTMLElement>('.resenas [data-nav]');
    if (res) return res;
    const ext = raiz.querySelector<HTMLElement>('.extras-fila [data-nav]');
    if (ext) return ext;
    const fila = raiz.querySelector<HTMLElement>('.fila [data-nav]');
    if (fila) return fila;
  }

  // Transición desde la primera sección bajo acciones hacia ARRIBA:
  if (direccion === TECLA.ARRIBA) {
    const listaEp = foco.closest('[data-lista-episodios]') as HTMLElement | null;
    /*
     * Sin pestañas de temporada (series muy largas, sin_temporadas: Los Simpson), subir desde la
     * PRIMERA fila de episodios va a las acciones, como si esa fila hiciera de pestañas. Hace falta
     * comprobar que es la primera fila y no cualquier episodio: la condición de antes solo miraba si
     * el foco estaba dentro de la lista, así que ARRIBA iba a las acciones desde cualquier fila —en
     * una lista de 38 episodios, desde la mitad para abajo "subir una fila" saltaba al principio del
     * todo en vez de a la fila de encima.
     */
    const topsEpisodios = listaEp ? Array.prototype.slice.call(listaEp.querySelectorAll('[data-nav]')).map((e: HTMLElement) => e.offsetTop) as number[] : [];
    const primeraFilaEpisodios = !!(listaEp && !raiz.querySelector('.temporadas') && topsEpisodios.length &&
      foco.offsetTop <= Math.min.apply(null, topsEpisodios));
    const bajoAcciones = foco.closest('.temporadas, .reparto') || primeraFilaEpisodios;
    if (bajoAcciones) {
      const rep = raiz.querySelector<HTMLElement>('.acciones [data-reproducir], .acciones [data-nav]');
      if (rep) return rep;
    }
  }

  // Navegación de la ficha con estuche 3D:
  // 1. Desde la barra de acciones (.acciones), pulsar a la derecha busca el siguiente botón en la barra.
  // Si ya es el último botón a la derecha, salta directamente al estuche 3D / carátula,
  // impidiendo que derive en diagonal hacia el reparto que está abajo.
  if (foco.closest('.acciones') && direccion === TECLA.DERECHA) {
    const acciones = foco.closest('.acciones')!;
    const dentro = mejorEn(desde, direccion, undefined, acciones as HTMLElement);
    if (dentro) return dentro;
    const estuche = raiz.querySelector<HTMLElement>('[data-estuche]');
    if (estuche) return estuche;
    return null;
  }

  // 2. Desde el estuche 3D:
  //    - Pulsar izquierda: vuelve al último botón de la fila de acciones.
  //    - Pulsar abajo: desciende a la fila de acciones (evitando saltar directamente al reparto).
  if (foco.hasAttribute('data-estuche') || foco.closest('[data-estuche]')) {
    if (direccion === TECLA.IZQUIERDA || direccion === TECLA.ABAJO) {
      const botones = Array.from(raiz.querySelectorAll<HTMLElement>('.acciones [data-nav]'));
      if (botones.length > 0) return botones[botones.length - 1];
    }
  }

  const lista = foco.closest('[data-lista-episodios]') as HTMLElement | null;
  const vertical = direccion === TECLA.ARRIBA || direccion === TECLA.ABAJO;

  /*
   * Dentro de la lista solo se miden las de la propia lista: sus posiciones son
   * las del documento y la lista se desplaza por dentro, asi que el ultimo
   * episodio «esta» muy por debajo de donde se ve.
   */
  if (lista && vertical) {
    // Las cajas estan en rejilla: arriba y abajo van a la fila de al lado, y solo
    // entre las de la propia lista -las de fuera no comparten coordenadas-.
    const dentro = mejorEn(desde, direccion, undefined, lista);
    if (dentro) return dentro;
    if (direccion === TECLA.ABAJO) {
      // Salir por abajo: se parte del borde inferior de la ventana, no de donde
      // estaria el episodio si la lista no estuviera recortada.
      const borde = posicion(lista).y + lista.offsetHeight - desde.alto / 2;
      return mejorEn(Object.assign({}, desde, { y: borde }), direccion, lista);
    }
  }

  /*
   * Desde algo que esta POR DEBAJO de la lista, bajar no puede entrar en ella.
   * Los episodios profundos tienen, en el documento, coordenadas mas abajo que
   * el reparto -la lista esta recortada, pero sus filas no-, y bajar desde el
   * ultimo bloque los elegia como destino: se saltaba al primer episodio.
   */
  const cajaLista = raiz.querySelector<HTMLElement>('[data-lista-episodios]');
  const bajoLaLista = !!cajaLista && !lista && direccion === TECLA.ABAJO
    && desde.y > posicion(cajaLista).y + cajaLista.offsetHeight;
  const candidato = mejorEn(desde, direccion, bajoLaLista ? cajaLista! : undefined);

  /*
   * Entrar en la lista desde fuera: por arriba se cae en el primer episodio, y
   * por abajo -volviendo del reparto- en el ultimo. Medido por distancia se
   * caia en uno cualquiera del medio.
   */
  if (candidato && !lista && vertical) {
    const destino = candidato.closest('[data-lista-episodios]') as HTMLElement | null;
    if (destino) {
      const elegido = (direccion === TECLA.ABAJO ? destino.firstElementChild!.firstElementChild : destino.firstElementChild!.lastElementChild) as HTMLElement | null;
      if (elegido) return elegido;
    }
  }
  return candidato;
}

type Manejador = (tecla: number, evento: KeyboardEvent) => boolean | void;
let manejador: Manejador | null = null;

/** A quien contarle que algo ha fallado; lo pone la aplicacion al arrancar. */
let alFallar: ((mensaje: string) => void) | null = null;

export function avisarDeFallos(fn: (mensaje: string) => void) {
  alFallar = fn;
}

/** La pantalla activa decide; si no devuelve true, actúa la navegación normal. */
export function alPulsar(fn: Manejador | null) {
  manejador = fn;
}

/**
 * Quien tiene el mando ahora mismo.
 *
 * Lo necesitan los paneles que se abren encima de una pantalla —elegir pista,
 * confirmar un borrado— para devolverlo al cerrarse. Antes cada uno lo
 * devolvia «a la portada», y cerrar el menu de audio y pulsar Volver te sacaba
 * al inicio vinieras de donde vinieras.
 */
export function manejadorActual(): Manejador | null {
  return manejador;
}

export function iniciarNavegacion() {
  let temporizadorEnterLargo: number | null = null;
  let enterLargoDisparado = false;
  let elementoPulsado: HTMLElement | null = null;

  document.addEventListener('keydown', (e) => {
    let tecla = e.keyCode;
    // En televisores LG webOS, la tecla Atrás del Magic Remote envía keyCode 461.
    // Se unifica con TECLA.ATRAS (10009) para que toda la navegación y menús respondan idénticos.
    if (tecla === 461) tecla = TECLA.ATRAS;

    /*
     * Si la pantalla activa revienta manejando una tecla, la excepcion subia
     * hasta aqui y se llevaba por delante el resto del manejador: a partir de
     * ese momento el mando dejaba de responder y no habia forma de saber por
     * que. Paso de verdad con `seekTo` en la tele. Ahora se recoge, se avisa y
     * la navegacion normal sigue funcionando.
     */
    let atendida = false;
    try {
      atendida = manejador ? manejador(tecla, e) === true : false;
    } catch (err) {
      atendida = false;
      if (alFallar) alFallar((err as Error).message || String(err));
    }
    if (atendida) {
      if (temporizadorEnterLargo) {
        window.clearTimeout(temporizadorEnterLargo);
        temporizadorEnterLargo = null;
        enterLargoDisparado = false;
      }
      if (elementoPulsado) {
        elementoPulsado.classList.remove('pulsando');
        elementoPulsado = null;
      }
      e.preventDefault();
      return;
    }

    if (tecla === TECLA.IZQUIERDA || tecla === TECLA.DERECHA || tecla === TECLA.ARRIBA || tecla === TECLA.ABAJO) {
      if (temporizadorEnterLargo) {
        window.clearTimeout(temporizadorEnterLargo);
        temporizadorEnterLargo = null;
        enterLargoDisparado = false;
        if (elementoPulsado) elementoPulsado.classList.remove('pulsando');
        elementoPulsado = null;
      }
      const destino = siguiente(tecla);
      if (destino) enfocar(destino);
      e.preventDefault();
      return;
    }

    if (tecla === TECLA.ENTRAR) {
      const el = actual();
      if (el) {
        if (el.hasAttribute('data-longpress')) {
          if (!e.repeat && !temporizadorEnterLargo) {
            enterLargoDisparado = false;
            elementoPulsado = el;
            el.classList.add('pulsando');
            temporizadorEnterLargo = window.setTimeout(() => {
              enterLargoDisparado = true;
              temporizadorEnterLargo = null;
              el.classList.remove('pulsando');
              el.dispatchEvent(new CustomEvent('abrir-detalle', { bubbles: true }));
            }, 450);
          }
          e.preventDefault();
          return;
        }
        el.click();
        e.preventDefault();
      }
    }

    if (tecla === TECLA.INFO) {
      const el = actual();
      if (el && el.hasAttribute('data-longpress')) {
        el.dispatchEvent(new CustomEvent('abrir-detalle', { bubbles: true }));
        e.preventDefault();
        return;
      }
    }
  });

  document.addEventListener('keyup', (e) => {
    let tecla = e.keyCode;
    if (tecla === TECLA.ENTRAR) {
      if (temporizadorEnterLargo) {
        window.clearTimeout(temporizadorEnterLargo);
        temporizadorEnterLargo = null;
      }
      if (elementoPulsado) {
        elementoPulsado.classList.remove('pulsando');
        if (!enterLargoDisparado) {
          elementoPulsado.click();
        }
        elementoPulsado = null;
        enterLargoDisparado = false;
        e.preventDefault();
      }
    }
  });

  const w = window as unknown as {
    tizen?: { tvinputdevice?: { registerKey?: (k: string) => void; registerKeys?: (k: string[]) => void } };
  };
  const entrada = w.tizen && w.tizen.tvinputdevice ? w.tizen.tvinputdevice : null;
  if (entrada && !entrada.registerKey && entrada.registerKeys) {
    // Firmware sin la version de una en una: se registra el bloque de siempre,
    // sin «Info», que es la unica que puede no existir.
    try {
      entrada.registerKeys(['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward']);
    } catch (e) {
      /* el emulador no siempre las expone */
    }
  } else if (entrada && entrada.registerKey) {
    // Una a una, no la lista entera: si un modelo no conoce alguna (en la QN93A
    // «Info» es la dudosa), `registerKeys` rechaza el bloque completo y se
    // quedan sin registrar tambien las de reproduccion, que si existen.
    const teclas = ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward', 'Info'];
    for (let i = 0; i < teclas.length; i++) {
      try {
        entrada.registerKey(teclas[i]);
      } catch (e) {
        /* esa tecla no existe en este modelo */
      }
    }
  }
}
