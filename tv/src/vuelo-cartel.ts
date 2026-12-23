/** El cartel que crece desde la lista hasta la ficha, y su precarga. */
import { imagen } from './api.ts';
import { alEnfocarEnTodas } from './nav.ts';
import { dibujarFilas } from './tarjetas.ts';
import { dibujarEpisodiosCerca } from './ficha.ts';

/*
 * Transición del cartel a la ficha: el cartel se viene hacia delante. Se copia a una capa fija encima de todo (fuera de
 * `marco`, que se repinta) y, debajo de él, una capa del color del fondo tapa la página mientras la ficha se pinta. Al
 * aterrizar, el cartel crece OPACO hasta tapar la pantalla y sigue de largo mientras se desvanece; la capa de fondo
 * desaparece justo cuando el cartel ya cubre todo, así que lo que queda es la ficha.
 *
 * Se atragantaba (19/10/2026) por tres cosas, quitadas aquí:
 *   - la fase 2 la arrancaba un setTimeout: si el hilo estaba ocupado con la ficha nueva, llegaba tarde y daba un tirón.
 *     Ahora todo es una sola animación (Web Animations, compositor) con dos tramos;
 *   - ocultar y mostrar `marco` con opacity repintaba la página entera a mitad del movimiento: ahora es una capa propia;
 *   - el cartel grande se cambiaba en pleno vuelo (decodificar a mitad): ahora solo si ya está decodificado al empezar.
 * Y arranca dos fotogramas después de pintar la ficha, para no coincidir con ese repintado.
 */
/*
 * El cartel grande del vuelo se pide al detenerse el foco en una tarjeta (0,3 s quieto), no al pulsarla: si no llegaba a
 * tiempo, el vuelo ampliaba ~15 veces el de 320 px y se veía pixelado. Se guarda la última para que siga decodificada.
 */
let precargaCartel = 0;
let cartelPrecargado: HTMLImageElement | null = null;
/** Solo para que el navegador no las suelte. */
let fichaPrecargada: HTMLImageElement[] = [];

alEnfocarEnTodas((el) => {
  if (el.classList.contains('episodio') && el.parentElement) {
    dibujarEpisodiosCerca(el.parentElement, Array.prototype.indexOf.call(el.parentElement.children, el));
  }
  dibujarFilas(el);
  window.clearTimeout(precargaCartel);
  if (!el.classList.contains('tarjeta')) return;
  const id = Number(el.getAttribute('data-id'));
  if (!id || !el.querySelector('.lamina img')) return;
  precargaCartel = window.setTimeout(() => {
    const url = imagen.poster(id, 800);
    if (cartelPrecargado && cartelPrecargado.src === url) return;
    const i = new Image();
    i.src = url;
    if (typeof i.decode === 'function') i.decode().catch(() => undefined);
    cartelPrecargado = i;
    // Y lo que enseña la ficha al destaparse: la primera vez el servidor tiene que hacer el fondo, y llegaba con la ficha ya puesta.
    fichaPrecargada = [imagen.fondo(id, 1920), imagen.logo(id, 480), imagen.poster(id, 500)].map((u) => { const x = new Image(); x.src = u; return x; });
  }, 300);
});

export function despegarCartel(elOrigen: HTMLElement): { aterrizar: () => void; cancelar: () => void; vuela: boolean } {
  const lamina = elOrigen.querySelector<HTMLElement>('.lamina') || elOrigen;
  const img = lamina.querySelector<HTMLImageElement>('img');
  const cont = elOrigen.closest('.contenido');
  if (!img || !img.src) {
    if (cont) cont.classList.add('transicion-saliendo');
    return { aterrizar: () => {}, cancelar: () => cont && cont.classList.remove('transicion-saliendo'), vuela: false };
  }

  const r = lamina.getBoundingClientRect();
  const fondo = document.createElement('div');
  fondo.className = 'vuelo-fondo';
  document.body.appendChild(fondo);
  const vuelo = document.createElement('div');
  vuelo.className = 'vuelo-cartel';
  vuelo.style.left = r.left + 'px';
  vuelo.style.top = r.top + 'px';
  vuelo.style.width = r.width + 'px';
  vuelo.style.height = r.height + 'px';
  const idCartel = Number(elOrigen.getAttribute('data-id'));
  // Con el cartel grande ya precargado se vuela con él desde el principio: cambiarlo a mitad era otro parón.
  const yaGrande = Boolean(idCartel && cartelPrecargado && cartelPrecargado.complete && cartelPrecargado.naturalWidth &&
    cartelPrecargado.src === new URL(imagen.poster(idCartel, 800), location.href).href);
  /*
   * En un lienzo y no en un <img>: la tele redibujaba el cartel al tamaño final (1.960 x 2.940, 70 trozos y 0,55 s de trabajo)
   * y hasta acabar no dejaba salir la ficha. Un lienzo es una textura ya hecha y solo se estira (medido en la QN93A, 23/12/2026).
   */
  const lienzoVuelo = document.createElement('canvas');
  lienzoVuelo.width = 600;
  lienzoVuelo.height = Math.round((600 * r.height) / r.width);
  const c2d = lienzoVuelo.getContext('2d', { alpha: false });
  const dibujar = (de: HTMLImageElement) => {
    if (!c2d || !de.naturalWidth) return;
    // Como `object-fit: cover`.
    const e = Math.max(lienzoVuelo.width / de.naturalWidth, lienzoVuelo.height / de.naturalHeight);
    const w = de.naturalWidth * e;
    const h = de.naturalHeight * e;
    c2d.drawImage(de, (lienzoVuelo.width - w) / 2, (lienzoVuelo.height - h) / 2, w, h);
  };
  dibujar(yaGrande ? cartelPrecargado! : img);
  vuelo.appendChild(lienzoVuelo);
  document.body.appendChild(vuelo);
  lamina.style.visibility = 'hidden';

  /*
   * Un solo movimiento, y arranca con la tecla: en 0,3 s el cartel tapa la pantalla mientras la ficha se dibuja detrás, y se
   * deshace en 0,18 s. Antes venía despacio hasta tener la ficha pintada y
   * aceleraba después: abrir costaba más de 1 s, y se notó como que iba peor (23/12/2026).
   */
  let seguridad = 0;
  let empezo = 0;
  const quitar = () => {
    window.clearTimeout(seguridad);
    lamina.style.visibility = '';
    if (vuelo.parentElement) vuelo.parentElement.removeChild(vuelo);
    if (fondo.parentElement) fondo.parentElement.removeChild(fondo);
  };
  const a = (escala: number) => {
    // Centro del cartel al centro de la pantalla (1920 x 1080); el origen de la transformación es la esquina.
    const dx = 960 - r.left - (r.width * escala) / 2;
    const dy = 540 - r.top - (r.height * escala) / 2;
    return 'translate(' + Math.round(dx) + 'px, ' + Math.round(dy) + 'px) scale(' + escala.toFixed(3) + ')';
  };
  const cubre = Math.max(1920 / r.width, 1080 / r.height) * 1.02;
  if (idCartel && !yaGrande) {
    // Pulsado sin llegar a pararse: el grande solo si está listo al arrancar. Cambiarlo más tarde era un parón a mitad de vuelo.
    const grande = new Image();
    grande.src = imagen.poster(idCartel, 800);
    if (typeof grande.decode === 'function') {
      grande.decode().then(() => {
        if (vuelo.parentElement && (!empezo || Date.now() - empezo < 120)) dibujar(grande);
      }, () => undefined);
    }
  }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!vuelo.parentElement) return;
    empezo = Date.now();
    fondo.classList.add('visible');
    vuelo.animate([{ transform: 'none' }, { transform: a(cubre) }], { duration: CUBRIR_MS, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'forwards' });
  }));
  return {
    vuela: true,
    cancelar: quitar,
    aterrizar: () => {
      // Fuera de los fotogramas: si el navegador no los da (app en segundo plano), la ficha no puede quedarse tapada.
      seguridad = window.setTimeout(quitar, 2000);
      const deshacer = () => {
        if (!vuelo.parentElement) return;
        fondo.style.display = 'none';
        const anim = vuelo.animate([
          { transform: a(cubre), opacity: 1 },
          { transform: a(cubre * 1.12), opacity: 0 },
        ], { duration: 180, easing: 'ease-out', fill: 'forwards' });
        anim.onfinish = quitar;
      };
      // La ficha ya se pinta con sus imágenes, y Chrome no enseña un cambio hasta tenerlo dibujado entero: el fundido puede salir en
      // el mismo fotograma. Esperar dos más costaba 0,25 s en la tele, y dejarlo encargado con `delay` salió 0,1 s más lento. Solo falta que el cartel haya terminado de tapar.
      const queda = empezo + CUBRIR_MS - Date.now();
      if (empezo && queda < 30) requestAnimationFrame(deshacer);
      else window.setTimeout(deshacer, empezo ? queda : CUBRIR_MS);
    },
  };
}
const CUBRIR_MS = 300;
