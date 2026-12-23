/** Carga de imágenes: solo lo que está a la vista o a punto de estarlo. */
import { marco } from './comun.ts';

export let observador: IntersectionObserver | null = null;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerObservador = (v: IntersectionObserver | null) => { observador = v; };

/*
 * Las carátulas se enseñan de tres en tres por fotograma y ya descodificadas. Al bajar deprisa llegaban ocho a la vez y las
 * ocho se descodificaban y abrían su fundido en el mismo fotograma.
 */
const porPoner: HTMLImageElement[] = [];
let poniendo = false;
function ponerSiguientes() {
  for (let n = 0; n < 3 && porPoner.length; n++) {
    const img = porPoner.shift() as HTMLImageElement;
    // Fuera de la pantalla, sin fundido: no se ve y era una animación más encima del desplazamiento.
    const r = img.getBoundingClientRect();
    if (r.top > 1080 || r.bottom < 0 || r.left > 1920 || r.right < 0) img.classList.add('directa');
    img.classList.add('puesta');
  }
  if (porPoner.length) requestAnimationFrame(ponerSiguientes);
  else poniendo = false;
}
function ponerCaratula(img: HTMLImageElement) {
  const lista = () => {
    porPoner.push(img);
    if (!poniendo) { poniendo = true; requestAnimationFrame(ponerSiguientes); }
  };
  if (typeof img.decode === 'function') img.decode().then(lista, lista);
  else lista();
}

/** Pide una carátula que aún no se había pedido. */
export function pedirCaratula(img: HTMLImageElement) {
  const src = img.getAttribute('data-src');
  if (!src) return;
  // La clase se pone al cargar, no antes: si se pusiera ya, el fundido correria con el hueco vacio y la caratula seguiria
  // apareciendo de golpe al final.
  img.onload = () => ponerCaratula(img);
  img.onerror = () => img.classList.add('puesta');
  img.src = src;
  img.removeAttribute('data-src');
  // Ya estaba en la cache del navegador: sin fundido, directa, que es lo que hace que volver a una biblioteca se sienta
  // instantaneo.
  if (img.complete) img.classList.add('puesta');
}

/** Suma al observador las carátulas de unas tarjetas recién añadidas, sin volver a empezar con las demás. */
export function observarNuevas(tarjetas: HTMLElement[]) {
  if (!observador) { observarImagenes(); return; }
  tarjetas.forEach((el) => {
    const img = el.querySelector<HTMLImageElement>('img[data-src]');
    if (!img) return;
    observador!.observe(img);
    const u = img.getAttribute('data-src');
    if (u && !pedidas[u]) cola.push(u);
  });
  window.clearTimeout(arranqueCola);
  arranqueCola = window.setTimeout(siguienteDeLaCola, 1000);
}

/**
 * Una portada puede traer 180 carátulas. Cargarlas todas de golpe ahoga a la
 * tele; así solo se piden las que están a punto de verse, y el desplazamiento
 * se mantiene suave.
 */
export function observarImagenes() {
  if (!('IntersectionObserver' in window)) {
    marco.querySelectorAll<HTMLImageElement>('img[data-src]').forEach((img) => {
      img.onload = () => img.classList.add('puesta');
      img.onerror = () => img.classList.add('puesta');
      img.src = img.getAttribute('data-src') || '';
      img.removeAttribute('data-src');
    });
    return;
  }

  if (observador) observador.disconnect();
  observador = new IntersectionObserver(
    (entradas) => {
      entradas.forEach((entrada) => {
        if (!entrada.isIntersecting) return;
        const img = entrada.target as HTMLImageElement;
        pedirCaratula(img);
        observador!.unobserve(img);
      });
    },
    { rootMargin: '900px 600px' },
  );

  marco.querySelectorAll<HTMLImageElement>('img[data-src]').forEach((img) => observador!.observe(img));
  precargar();
}

/*
 * Precarga de caratulas.
 *
 * El observador solo pide la imagen cuando esta a punto de verse, y en una
 * rejilla de 1372 titulos eso significa esperar en cada pantallazo. Aqui se
 * piden todas las de la pantalla en segundo plano, de cuatro en cuatro y
 * empezando un segundo despues de pintar, para no competir con las que se ven.
 *
 * El servidor las manda con `Cache-Control` de treinta dias, asi que basta con
 * que el navegador las haya pedido una vez; ademas se guarda la referencia a las
 * ultimas 150 `Image` para que no las descarte enseguida. Mas no: una caratula
 * de 320 px descomprimida ocupa medio mega, y la memoria de esta tele no da
 * para guardar la biblioteca entera abierta.
 */
const pedidas: Record<string, boolean> = {};
const retenidas: HTMLImageElement[] = [];
let cola: string[] = [];
let enVuelo = 0;
let arranqueCola = 0;

function siguienteDeLaCola() {
  while (enVuelo < 4 && cola.length) {
    const url = cola.shift() as string;
    if (pedidas[url]) continue;
    pedidas[url] = true;
    enVuelo++;
    const img = new Image();
    const fin = () => {
      enVuelo--;
      siguienteDeLaCola();
    };
    img.onload = fin;
    img.onerror = fin;
    img.src = url;
    retenidas.push(img);
    if (retenidas.length > 150) retenidas.shift();
  }
}

/**
 * Suelta lo que la precarga tenga cogido.
 *
 * Al empezar una pelicula: la cola seguia pidiendo caratulas de la pantalla
 * anterior mientras el video arrancaba —mas peticiones y mas imagenes que
 * descodificar justo en el peor momento— y las 150 `Image` retenidas ocupan
 * memoria de video que la tele necesita para otra cosa.
 */
export function soltarPrecarga() {
  cola = [];
  window.clearTimeout(arranqueCola);
  retenidas.length = 0;
  if (observador) {
    observador.disconnect();
    observador = null;
  }
}

function precargar() {
  const urls: string[] = [];
  marco.querySelectorAll<HTMLImageElement>('img[data-src]').forEach((img) => {
    const u = img.getAttribute('data-src');
    if (u && !pedidas[u]) urls.push(u);
  });
  // La cola se reemplaza: al cambiar de pantalla, lo de la anterior ya no sirve.
  cola = urls;
  window.clearTimeout(arranqueCola);
  arranqueCola = window.setTimeout(siguienteDeLaCola, 1000);
}
