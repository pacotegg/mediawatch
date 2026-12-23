/** Tráileres y extras. */
import { servidor, type Ficha, type Extra, imagen } from './api.ts';
import { manejadorActual, actual, alPulsar, enfocar, TECLA } from './nav.ts';
import { aviso, esc, marco, reloj } from './comun.ts';
import { pantallaReproductor } from './video.ts';
import { menuLista } from './dialogos.ts';

/**
 * Lista de opciones con su propio teclado. Quien la abre decide a dónde se
 * vuelve al cerrarla, porque el reproductor no quiere lo mismo que la ficha.
 */
/**
 * Los extras de un titulo: featurettes, «como se hizo», escenas eliminadas.
 *
 * Dos niveles cuando son muchos -Breaking Bad tiene 143, repartidos por
 * temporada en el propio disco-: primero las secciones y dentro los videos. Con
 * pocos se entra directo, que para seis un menu de paso sobra.
 *
 * A diferencia de `menuLista`, este pinta la miniatura del video enfocado: son
 * nombres como «301 No Mas» que no dicen nada por si solos.
 */
/**
 * Tráiler a pantalla completa. El reproductor de YouTube no se puede incrustar
 * en la app directamente (error 153: la app es un fichero local), así que se
 * carga la página `/trailer` del servidor, que lo incrusta por http y reenvía
 * los mensajes del reproductor. Comprobado en la QN93A el 07/10: 1080p.
 * OK o Play pausa; Atrás o Stop sale; al acabar o si falla, sale solo.
 */
export function verTrailer(youtube: string) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();
  document.body.classList.add('viendo');

  const marcoVideo = document.createElement('iframe');
  marcoVideo.className = 'capa-trailer';
  marcoVideo.setAttribute('allow', 'autoplay; encrypted-media');
  marcoVideo.setAttribute('tabindex', '-1');
  marcoVideo.src = servidor() + '/trailer?v=' + encodeURIComponent(youtube);
  marco.appendChild(marcoVideo);

  let pausado = false;
  let cerrado = false;
  const orden = (func: string) => {
    if (marcoVideo.contentWindow) marcoVideo.contentWindow.postMessage(JSON.stringify({ event: 'command', func: func, args: [] }), '*');
  };
  const cerrar = () => {
    if (cerrado) return;
    cerrado = true;
    window.removeEventListener('message', alMensaje);
    if (marcoVideo.parentElement) marcoVideo.parentElement.removeChild(marcoVideo);
    document.body.classList.remove('viendo');
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };
  const alMensaje = (e: MessageEvent) => {
    if (e.source !== marcoVideo.contentWindow) return;
    let d: { event?: string; info?: { playerState?: number } | number } = {};
    try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (x) { return; }
    if (d.event === 'onError') {
      cerrar();
      aviso('Este tráiler no se puede ver aquí');
    } else if (d.event === 'infoDelivery' && d.info && typeof d.info === 'object' && d.info.playerState === 0) {
      cerrar(); // terminado
    }
  };
  window.addEventListener('message', alMensaje);
  // Que las teclas sigan llegando a la app y no al reproductor.
  window.focus();

  alPulsar((tecla) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.PARAR) { cerrar(); return true; }
    if (tecla === TECLA.ENTRAR || tecla === TECLA.PLAY_PAUSA || tecla === TECLA.PAUSA || tecla === TECLA.REPRODUCIR) {
      pausado = tecla === TECLA.PAUSA ? true : tecla === TECLA.REPRODUCIR ? false : !pausado;
      orden(pausado ? 'pauseVideo' : 'playVideo');
      return true;
    }
    return true;
  });
}

const EXTRAS_DIRECTO = 10;

export function menuExtras(ficha: Ficha, extras: Extra[], volverAFicha: () => void, alCerrar: () => void) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();
  const seccionDe = (e: Extra) => (e.grupo ? e.tipo + ' · ' + e.grupo : e.tipo);
  const secciones: string[] = [];
  for (let n = 0; n < extras.length; n++) {
    const nom = seccionDe(extras[n]);
    if (secciones.indexOf(nom) < 0) secciones.push(nom);
  }

  const porSecciones = extras.length > EXTRAS_DIRECTO && secciones.length > 1;

  const cerrarTodo = () => {
    alPulsar(teclasAntes);
    alCerrar();
    if (focoAntes) enfocar(focoAntes);
  };

  const verLista = (titulo: string, lista: Extra[], alVolver: () => void) => {
    const capa = document.createElement('div');
    capa.className = 'capa';
    capa.innerHTML =
      '<div class="panel panel-extras"><h3>' + esc(titulo) + '</h3>' +
      '<div class="extras-cuerpo">' +
      '<div class="extras-previa"><img alt=""><p class="extras-pie"></p></div>' +
      '<div class="extras-lista">' +
      lista
        .map((e) => '<button class="linea">' + esc(e.titulo) +
          (e.duration ? '<span class="nota-linea">' + (puntoExtra(e) ? reloj(puntoExtra(e)) + ' de ' : '') + minutos(e.duration) + '</span>' : '') + '</button>')
        .join('') +
      '</div></div></div>';
    marco.appendChild(capa);

    const lineas: HTMLElement[] = [];
    capa.querySelectorAll<HTMLElement>('.linea').forEach((el) => lineas.push(el));
    const previa = capa.querySelector<HTMLImageElement>('.extras-previa img')!;
    const pie = capa.querySelector<HTMLElement>('.extras-pie')!;
    let i = 0;

    const prev = actual();
    if (prev) prev.classList.remove('enfocado');

    const pintarFoco = () => {
      for (let n = 0; n < lineas.length; n++) {
        if (n === i) lineas[n].classList.add('enfocado');
        else lineas[n].classList.remove('enfocado');
      }
      if (lineas[i]) lineas[i].scrollIntoView({ block: 'nearest' });
      if (lista[i]) {
        previa.src = imagen.extra(lista[i].id);
        pie.textContent = lista[i].tipo + (lista[i].grupo ? ' · ' + lista[i].grupo : '');
      }
    };
    pintarFoco();

    const cerrar = () => {
      if (capa.parentElement) capa.parentElement.removeChild(capa);
    };

    const elegir = (n: number) => {
      const e = lista[n];
      if (!e) return;
      cerrar();
      cerrarTodo();
      verExtra(ficha, e, volverAFicha);
    };

    lineas.forEach((b, n) => {
      b.addEventListener('click', () => elegir(n));
    });

    alPulsar((tecla) => {
      if (tecla === TECLA.ABAJO) { i = Math.min(lineas.length - 1, i + 1); pintarFoco(); return true; }
      if (tecla === TECLA.ARRIBA) { i = Math.max(0, i - 1); pintarFoco(); return true; }
      if (tecla === TECLA.ENTRAR) { elegir(i); return true; }
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) { cerrar(); alVolver(); return true; }
      return true;
    });
  };

  if (!porSecciones) {
    verLista('Extras', extras, cerrarTodo);
    return;
  }

  const verSecciones = () => {
    const opciones = secciones.map((nom, n) => {
      let cuantos = 0;
      for (let k = 0; k < extras.length; k++) if (seccionDe(extras[k]) === nom) cuantos++;
      return { texto: nom, nota: String(cuantos), valor: n };
    });
    menuLista(
      'Extras',
      opciones,
      -1,
      (v) => {
        const lista: Extra[] = [];
        for (let k = 0; k < extras.length; k++) if (seccionDe(extras[k]) === secciones[v]) lista.push(extras[k]);
        verLista(secciones[v], lista, verSecciones);
      },
      cerrarTodo,
    );
  };
  verSecciones();
}

/** «12 min», para la lista de extras. */
export function minutos(segundos: number): string {
  const m = Math.round(segundos / 60);
  return m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : m + ' min';
}

/** Punto desde el que seguir un extra; 0 si no se empezó, se acabó o apenas se vio. */
export function puntoExtra(e: Extra): number {
  return !e.watched && e.position > 5 ? e.position : 0;
}

/** Extra al que devolver el foco cuando la ficha se vuelva a montar. */
export let extraAlVolver = 0;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerExtraAlVolver = (v: typeof extraAlVolver) => { extraAlVolver = v; };

/**
 * Un extra se ve con el reproductor de siempre (16/12/2026): pistas, subtítulos y reanudar. Para el servidor es un
 * fichero más, con su número en negativo.
 */
export function verExtra(ficha: Ficha, extra: Extra, volverAFicha: () => void) {
  const abrir = (desde: number) => {
    extraAlVolver = extra.id;
    pantallaReproductor(ficha, -extra.id, null, desde, volverAFicha, false, extra);
  };
  const punto = puntoExtra(extra);
  if (!punto) { abrir(0); return; }
  menuLista(extra.titulo, [
    { valor: 1, texto: 'Seguir desde ' + reloj(punto) },
    { valor: 0, texto: 'Ver desde el principio' },
  ], 1, (v) => abrir(v ? punto : 0));
}
