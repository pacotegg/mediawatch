/** La portada: destacado y filas. */
import { api, olvidarToken, anotarSello, imagen, type Titulo } from './api.ts';
import { ajustes } from './ajustes.ts';
import { enfocar, indexarAdemas, actual, indexar, enfocables, alPulsar, TECLA } from './nav.ts';
import { publicarVistaPrevia } from './vista-previa.ts';
import { guardarPortada } from './portada-guardada.ts';
import { esc, marco } from './comun.ts';
import {
  atrasHaciaMenu, bibliotecas, filaPortada, focoPortada, pintar, pintarCargando, ponerPortadaGuardada, ponerRotarHeroe,
  ponerTemporizadorHeroe, portadaGuardada, portadaVale, puestoPortada, rotarHeroe, temporizadorHeroe, type DatosPortada,
  ultimaTecla,
} from './menu.ts';
import { adelantado, adelantar, entrarEn, ponerPrepararVuelta, ponerRefrescarLista, turnoPantalla } from './volver.ts';
import { conectarTarjetas, dibujarFilas, filaHtml } from './tarjetas.ts';
import { observarNuevas, pedirCaratula } from './imagenes.ts';
import { pantallaFicha } from './ficha.ts';
import { pantallaConexion, pantallaServidor } from './conexion.ts';

export async function pantallaPortada(volviendo = false) {
  entrarEn('portada', () => void pantallaPortada(true));
  const turno = turnoPantalla;

  let datos: DatosPortada;
  const guardada = volviendo && portadaVale() ? portadaGuardada!.datos : null;
  if (guardada) {
    datos = guardada;
  } else {
    pintarCargando('inicio');
    try {
      datos = await ((volviendo && adelantado<DatosPortada>('portada')) || api.portada());
      if (turno !== turnoPantalla) return;
      ponerPortadaGuardada({ datos, cuando: Date.now() });
      guardarPortada(localStorage, datos, bibliotecas);
      publicarVistaPrevia(datos.rows);
    } catch (e) {
    if (turno !== turnoPantalla) return;
    if ((e as { status?: number }).status === 401) {
      olvidarToken();
      void pantallaConexion();
      return;
    }
    /*
     * El servidor puede estar reiniciándose: el vigilante lo levanta en menos
     * de un minuto. Antes la app se quedaba con el cartel puesto para siempre y
     * había que salir y volver a entrar; ahora vuelve a intentarlo sola.
     */
    pintar(
      'inicio',
      '<div class="vacio">No se pudo conectar con el servidor.<br>' +
        '<span class="dato" data-reintento>Reintentando…</span>' +
        '<div class="acciones" data-bloque><button class="boton" data-nav data-ahora>Reintentar ahora</button>' +
        '<button class="boton" data-nav data-otro-servidor>Cambiar de servidor</button></div></div>',
    );
    enfocar(marco.querySelector<HTMLElement>('[data-ahora]'));
    const ahora = marco.querySelector<HTMLElement>('[data-ahora]');
    if (ahora) ahora.addEventListener('click', () => void pantallaPortada());
    const otro = marco.querySelector<HTMLElement>('[data-otro-servidor]');
    if (otro) otro.addEventListener('click', () => pantallaServidor());
    window.setTimeout(() => {
      // Si ya se ha ido a otra pantalla, no se molesta a nadie.
      if (marco.querySelector('[data-reintento]')) void pantallaPortada();
    }, 6000);
    return;
    }
  }

  const heroes = datos.hero.slice(0, 6);
  heroes.forEach(anotarSello);
  let html = '';

  if (heroes.length) {
    html +=
      '<div class="heroe" data-bloque data-heroe>' +
      heroes
        .map((h, i) =>
          '<div class="heroe-fondo' + (i === 0 ? ' visible' : '') + '" data-fondo="' + i + '">' +
          // 1280 y no 1920: preparar la imagen al empezar cada fundido es la mitad
          // del parón que queda (medido el 07/10 en la QN93A: 155-211 ms a 1920,
          // 126-165 a 1280). Va bajo los velos, la diferencia de nitidez no se ve.
          (h.has_fanart ? '<img src="' + imagen.fondo(h.id, 1280) + '" alt="">' : '') +
          '</div>',
        )
        .join('') +
      '<div class="velo-izq"></div><div class="velo-abajo"></div>' +
      '<div class="heroe-texto" data-heroe-texto></div>' +
      '<div class="puntos" data-puntos>' +
      heroes.map((_, i) => '<span class="punto' + (i === 0 ? ' activo' : '') + '"></span>').join('') +
      '</div></div>';
  }

  /*
   * Primero las filas que se ven y alguna más; el resto, de una en una con la pantalla ya puesta. Colocar de golpe las 240
   * tarjetas era el parón al volver a la portada (0,3-0,5 s en la QN93A). Se añaden por debajo: nada de lo puesto se mueve.
   */
  let filas = datos.rows.filter((f) => f.items.length);
  const tiene = (f: { items: Titulo[] } | undefined) => Boolean(f && f.items.some((t) => String(t.id) === focoPortada));
  // La misma película puede estar en varias filas: se vuelve a la fila de la que se salió, aunque ella ya no esté (al
  // marcarla vista se va de «Continuar viendo»).
  const suFila = filas.findIndex((f) => f.title === filaPortada);
  const filaFoco = !volviendo || !focoPortada ? -1 : suFila >= 0 ? suFila : filas.findIndex(tiene);
  const primeras = Math.max(0, filaFoco) + 4;
  filas.slice(0, primeras).forEach((f) => { html += filaHtml(f.title, f.items); });

  pintar('inicio', html);
  conectarTarjetas();
  ponerPrepararVuelta(() => { if (!portadaVale()) adelantar('portada', () => api.portada()); });
  const lienzoPortada = marco.querySelector<HTMLElement>('[data-lienzo]');
  const miRaiz = marco;
  /*
   * Con las filas puestas y el mando quieto, las primeras carátulas de cada una se piden y descodifican ya. Si no, se hacía al
   * llegar a ellas: la primera bajada iba a 22 fps y con esto a 39 (QN93A, 30/12/2026).
   */
  const adelantarCaratulas = () => {
    if (!lienzoPortada || !lienzoPortada.isConnected) return;
    if (marco !== miRaiz || Date.now() - ultimaTecla < 600) { window.setTimeout(adelantarCaratulas, 400); return; }
    const faltan = Array.prototype.slice.call(lienzoPortada.querySelectorAll('.tarjeta:nth-child(-n+9) img[data-src]'), 0, 3) as HTMLImageElement[];
    if (!faltan.length) return;
    faltan.forEach(pedirCaratula);
    window.setTimeout(adelantarCaratulas, 100);
  };
  const ponerFila = (n: number) => {
    if (n >= filas.length) { adelantarCaratulas(); return; }
    if (!lienzoPortada || !lienzoPortada.isConnected) return;
    // Con una ficha encima se espera: aquí todo se mide y se conecta en la pantalla de ahora.
    if (marco !== miRaiz) { window.setTimeout(() => ponerFila(n), 400); return; }
    lienzoPortada.insertAdjacentHTML('beforeend', filaHtml(filas[n].title, filas[n].items));
    conectarTarjetas();
    const nuevas = Array.prototype.slice.call(lienzoPortada.lastElementChild!.querySelectorAll('.tarjeta')) as HTMLElement[];
    indexarAdemas(nuevas);
    const foco = actual();
    if (foco) dibujarFilas(foco);
    observarNuevas(nuevas);
    window.setTimeout(() => ponerFila(n + 1), 50);
  };
  window.setTimeout(() => ponerFila(primeras), 500);

  // Las filas que no han cambiado se dejan; las demás se rehacen, y el foco sigue en su título o, si se fue, en su puesto.
  ponerRefrescarLista(() => api.portada().then((nuevos) => () => {
    ponerPortadaGuardada({ datos: nuevos, cuando: Date.now() });
    guardarPortada(localStorage, nuevos, bibliotecas);
    publicarVistaPrevia(nuevos.rows);
    if (!lienzoPortada) return false;
    const foco = actual();
    const suFila = foco ? foco.closest<HTMLElement>('.fila') : null;
    const puestas = [].slice.call(lienzoPortada.querySelectorAll('.fila')) as HTMLElement[];
    const nFila = suFila ? puestas.indexOf(suFila) : -1;
    const idFoco = foco ? foco.getAttribute('data-id') : null;
    const puesto = suFila && foco && foco.parentElement ? Array.prototype.indexOf.call(foco.parentElement.children, foco) : 0;
    const huella = (f: { title: string; items: Titulo[] }) => f.title + JSON.stringify(f.items);
    const antes = filas.map(huella);
    filas = nuevos.rows.filter((f) => f.items.length);
    let cambios = 0;
    const quedan = filas.map((f) => {
      const n = antes.indexOf(huella(f));
      if (n >= 0 && puestas[n]) return puestas[n];
      cambios++;
      const molde = document.createElement('div');
      molde.innerHTML = filaHtml(f.title, f.items);
      return molde.firstElementChild as HTMLElement;
    });
    if (!cambios && quedan.length === puestas.length && quedan.every((el, n) => el === puestas[n])) return true;
    puestas.forEach((el) => { if (quedan.indexOf(el) < 0) lienzoPortada.removeChild(el); });
    // `insertBefore` solo donde el orden no coincide: mover un nodo que ya está en su sitio lo recoloca entero.
    let sigue = lienzoPortada.querySelector('.fila');
    quedan.forEach((el) => {
      if (el === sigue) { sigue = el.nextElementSibling; return; }
      lienzoPortada.insertBefore(el, sigue);
    });
    conectarTarjetas();
    indexar();
    if (!foco || foco.isConnected) { if (foco) enfocar(foco); return true; }
    const contenido = marco.querySelector('.contenido');
    if (contenido) {
      contenido.classList.add('quieto');
      window.setTimeout(() => contenido.classList.remove('quieto'), 60);
    }
    const mismaPorTitulo = quedan.filter((_, n) => filas[n].title === ((suFila && suFila.querySelector('h2')!.textContent) || ''))[0];
    const fila = mismaPorTitulo || quedan[Math.min(Math.max(0, nFila), quedan.length - 1)];
    const suyas = fila ? ([].slice.call(fila.querySelectorAll('.tarjeta')) as HTMLElement[]) : [];
    enfocar(suyas.filter((el) => el.getAttribute('data-id') === idFoco)[0] || suyas[Math.min(puesto, suyas.length - 1)] ||
      marco.querySelector<HTMLElement>('[data-heroe] [data-nav]') || enfocables()[0]);
    // Sus carátulas, ya: el observador no trabaja con la portada debajo de la ficha.
    marco.querySelectorAll<HTMLImageElement>('.fila .tarjeta:not(.lejos) img[data-src]').forEach(pedirCaratula);
    return true;
  }));

  if (heroes.length) montarHeroe(heroes);
  // Al volver, a la tarjeta en la que se estaba; si ya no está, al héroe.
  const enFila = filaFoco >= 0 ? marco.querySelectorAll('.fila')[filaFoco].querySelectorAll<HTMLElement>('.tarjeta') : null;
  const deAntes = enFila
    ? [].slice.call(enFila).filter((el: HTMLElement) => el.getAttribute('data-id') === focoPortada)[0] || enFila[Math.min(puestoPortada, enFila.length - 1)]
    : null;
  enfocar(deAntes || marco.querySelector<HTMLElement>('[data-heroe] [data-nav]') || enfocables()[0]);

  alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
}

/**
 * El héroe rota entre varias películas. El texto se reescribe en su sitio para
 * no rehacer los fondos, que ya están cargados y solo se cruzan con opacidad.
 */
function montarHeroe(heroes: Titulo[]) {
  let indice = 0;

  /*
   * El bloque (y sus botones) se crea una vez; en cada cambio solo se cambian
   * logo, datos y sinopsis. Antes se rehacía entero con `innerHTML` y había
   * que volver a medir los 260 enfocables y recolocar el foco: medido en la
   * QN93A el 07/10, cada cambio costaba un parón de ~200 ms. Los botones no se
   * mueven aunque cambie el alto del texto, porque el bloque va anclado abajo,
   * así que el índice de navegación sigue valiendo.
   */
  const precargarLogo = (h: Titulo) => {
    if (!h.has_logo) return;
    const im = new Image();
    im.src = imagen.logo(h.id, 520);
    if (im.decode) im.decode().catch(() => { /* ya se cargará al mostrarlo */ });
  };

  const pintarTexto = () => {
    const h = heroes[indice];
    const caja = marco.querySelector<HTMLElement>('[data-heroe-texto]');
    if (!caja) return;

    if (!caja.querySelector('[data-heroe-ver]')) {
      caja.innerHTML =
        '<div data-heroe-cabecera></div><div class="heroe-meta" data-heroe-meta></div>' +
        '<div class="heroe-sinopsis" data-heroe-sinopsis></div>' +
        '<button class="boton primario" data-nav data-heroe-ver>Ver ficha</button>' +
        '<button class="boton" data-nav data-heroe-anterior>Anterior</button>' +
        '<button class="boton" data-nav data-heroe-siguiente>Siguiente</button>';
      const ver = caja.querySelector<HTMLElement>('[data-heroe-ver]');
      if (ver) ver.addEventListener('click', () => void pantallaFicha(heroes[indice].id));
      const ant = caja.querySelector<HTMLElement>('[data-heroe-anterior]');
      if (ant) ant.addEventListener('click', () => cambiar((indice - 1 + heroes.length) % heroes.length));
      const sig = caja.querySelector<HTMLElement>('[data-heroe-siguiente]');
      if (sig) sig.addEventListener('click', () => cambiar((indice + 1) % heroes.length));
      indexar();
    }

    const cabecera = caja.querySelector<HTMLElement>('[data-heroe-cabecera]');
    if (cabecera) {
      cabecera.innerHTML = h.has_logo
        ? '<img class="heroe-logo" src="' + imagen.logo(h.id, 520) + '" alt="">'
        : '<h1 class="heroe-titulo">' + esc(h.title) + '</h1>';
    }
    const meta = caja.querySelector<HTMLElement>('[data-heroe-meta]');
    if (meta) {
      meta.innerHTML =
        [h.year, h.runtime ? Math.round(h.runtime) + ' min' : '', h.library_name].filter(Boolean).join('  ·  ') +
        (h.rating ? '  ·  <span class="nota">★ ' + h.rating.toFixed(1) + '</span>' : '');
    }
    const sinopsis = caja.querySelector<HTMLElement>('[data-heroe-sinopsis]');
    if (sinopsis) {
      sinopsis.textContent = h.plot || '';
      sinopsis.style.display = h.plot ? '' : 'none';
    }

    // El del siguiente, ya cargado y descodificado para cuando le toque.
    if (heroes.length > 1) precargarLogo(heroes[(indice + 1) % heroes.length]);
  };

  /*
   * En dos tiempos. Medido en la QN93A el 07/10: preparar la imagen nueva
   * (~100 ms) y redibujar el texto (~50-100 ms) son trabajo de la GPU que no
   * se puede quitar, y caían en el primer fotograma del fundido: se veía como
   * un tirón. Primero se cambia el texto y se deja la imagen siguiente a
   * opacidad casi nula (`preparando`), que obliga a prepararla con la pantalla
   * quieta; el fundido empieza después, con todo listo.
   */
  let preparacion = 0;
  const cambiar = (nuevo: number) => {
    indice = nuevo;
    const fondos = marco.querySelectorAll<HTMLElement>('[data-fondo]');
    const siguiente = fondos[indice];
    pintarTexto();
    marco.querySelectorAll<HTMLElement>('[data-puntos] .punto').forEach((el, i) => {
      if (i === indice) el.classList.add('activo');
      else el.classList.remove('activo');
    });
    if (siguiente) siguiente.classList.add('preparando');
    window.clearTimeout(preparacion);
    preparacion = window.setTimeout(() => {
      fondos.forEach((el, i) => {
        el.classList.remove('preparando');
        if (i === indice) el.classList.add('visible');
        else el.classList.remove('visible');
      });
    }, 350);
  };

  pintarTexto();
  window.clearInterval(temporizadorHeroe);
  // Rota siempre: pausarlo cuando el foco estaba en el héroe significaba no
  // rotar nunca, porque ahí es donde arranca el foco al abrir la portada.
  // `pintarTexto` vuelve a colocar el foco en el mismo botón tras el cambio.
  //
  // Pero no mientras se usa el mando: cada cambio repinta el texto y abre un
  // fundido a pantalla completa, y cayendo en mitad de la navegación se veía
  // como un tirón. Se espera a que el mando lleve un rato quieto.
  ponerRotarHeroe(() => {
    window.clearInterval(temporizadorHeroe);
    if (!ajustes().heroeRotar) return;
    ponerTemporizadorHeroe(window.setInterval(() => {
      if (Date.now() - ultimaTecla < 4000) return;
      cambiar((indice + 1) % heroes.length);
    }, ajustes().heroeSegundos * 1000));
  });
  rotarHeroe!();
}
