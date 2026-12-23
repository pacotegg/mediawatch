/** Los títulos de cada plataforma de streaming y cuáles tienes. */
import { api, imagen } from './api.ts';
import { enfocar, alPulsar, TECLA } from './nav.ts';
import { abrirApp } from './plataformas.ts';
import { aviso, esc, marco } from './comun.ts';
import { atrasHaciaMenu, pintar, pintarCargando } from './menu.ts';
import { entrarEn, turnoPantalla } from './volver.ts';
import { pantallaPortada } from './portada.ts';
import { pantallaFicha } from './ficha.ts';

/*
 * Catálogo de las plataformas del usuario.
 *
 * Aquí NO se reproduce: Movistar+, Prime y Apple TV+ van cifradas y solo las
 * sirve su propia app. Lo que ya está en la biblioteca se marca y abre la copia
 * de casa; lo demás ofrece abrir la app de la plataforma, sin intentar saltar al
 * título (los enlaces profundos de esas apps no están documentados).
 */
/*
 * `toLocaleString('es-ES')` no se usa: hay teles con ICU recortado, donde esa
 * llamada no falla pero devuelve separadores ingleses (8,076 en vez de 8.076).
 */
const milesConPunto = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

let plataformaActiva = '';
let plataformaKind: 'movie' | 'show' = 'movie';
let plataformaPagina = 1;

export async function pantallaPlataformas(clave?: string, kind?: 'movie' | 'show', pagina = 1) {
  entrarEn('plataformas', () => void pantallaPlataformas(plataformaActiva, plataformaKind, plataformaPagina));
  const turno = turnoPantalla;
  pintarCargando('plataformas');

  let todas: { clave: string; nombre: string; mia?: boolean }[];
  let titulosPorPlataforma: { [clave: string]: number } = {};
  try {
    const r = await api.plataformas();
    if (turno !== turnoPantalla) return;
    todas = r.plataformas;
    (r.porPlataforma || []).forEach((x) => { titulosPorPlataforma[x.clave] = x.titulos; });
  } catch (e) {
    if (turno !== turnoPantalla) return;
    pintar('plataformas', '<div class="vacio">No se pudieron cargar las plataformas.' +
      '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>Reintentar</button>' +
      '<button class="boton" data-nav data-inicio>Ir al inicio</button></div></div>');
    const rein = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (rein) rein.addEventListener('click', () => void pantallaPlataformas(clave, kind, pagina));
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(rein);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
    return;
  }
  if (!todas.length) {
    pintar('plataformas', '<div class="vacio">No hay ninguna plataforma configurada.' +
      '<div class="acciones" data-bloque><button class="boton" data-nav data-inicio>Ir al inicio</button></div></div>');
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(ini);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
    return;
  }
  // Solo las del perfil son pestañas; el resto se «conectan» en la pantalla de elegir (la pestaña «＋»).
  const lista = todas.filter((p) => p.mia);
  if (!lista.length || clave === '+') {
    pantallaMisPlataformas(todas, titulosPorPlataforma);
    return;
  }

  plataformaActiva = clave && lista.some((p) => p.clave === clave) ? clave : plataformaActiva || lista[0].clave;
  plataformaKind = kind || plataformaKind;
  plataformaPagina = Math.max(1, pagina);
  const nombre = (lista.filter((p) => p.clave === plataformaActiva)[0] || lista[0]).nombre;

  let datos;
  try {
    datos = await api.catalogoPlataforma(plataformaActiva, plataformaKind, 'popular', plataformaPagina);
    if (turno !== turnoPantalla) return;
  } catch (e) {
    if (turno !== turnoPantalla) return;
    // El catálogo sale de internet (TMDb) y puede fallar de vez en cuando: se
    // dice y se deja reintentar, en vez de quedarse en «Cargando…».
    pintar(
      'plataformas',
      '<div class="vacio">No se pudo pedir el catálogo de ' + esc(nombre) + '.' +
        '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>Reintentar</button></div></div>',
    );
    const otra = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (otra) otra.addEventListener('click', () => void pantallaPlataformas(plataformaActiva, plataformaKind, plataformaPagina));
    enfocar(otra);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
    return;
  }

  const pestanyas =
    '<div class="plat-barra" data-bloque>' +
    lista
      .map((p) => '<button class="plat-pestanya' + (p.clave === plataformaActiva ? ' activa' : '') + '" data-nav data-plat="' + p.clave + '">' + esc(p.nombre) + '</button>')
      .join('') +
    '<button class="plat-pestanya" data-nav data-plat="+">＋ Plataformas</button>' +
    '<span class="plat-separador"></span>' +
    (['movie', 'show'] as const)
      .map((k) => '<button class="plat-pestanya' + (k === plataformaKind ? ' activa' : '') + '" data-nav data-plat-kind="' + k + '">' + (k === 'movie' ? 'Películas' : 'Series') + '</button>')
      .join('') +
    '</div>';

  const tarjetas = datos.items
    .map((x) => {
      const marca = x.enBiblioteca !== null ? '<span class="plat-marca">En tu biblioteca</span>' : '';
      // `data-src`, no `src`: el observador de imágenes (observarImagenes) es
      // quien les pone la clase `puesta`, y sin ella `.lamina img` se queda a
      // opacidad 0. Con `src` directo la imagen se descarga pero no se ve nunca.
      const lamina = x.poster
        ? '<img data-src="' + imagen.plataforma(x.poster, 342) + '" alt="">'
        : '<span class="sin-lamina">' + esc(x.title) + '</span>';
      return (
        '<div class="tarjeta" data-nav data-plat-item="' + x.tmdbId + '"' +
        (x.enBiblioteca !== null ? ' data-en-casa="' + x.enBiblioteca + '"' : '') + '>' +
        '<div class="lamina">' + lamina + marca + '</div>' +
        '<div class="nombre">' + esc(x.title) + '</div>' +
        '<div class="anyo">' + (x.year || '') + '</div>' +
        '</div>'
      );
    })
    .join('');

  const paginacion =
    '<div class="plat-paginas" data-bloque>' +
    (plataformaPagina > 1 ? '<button class="boton" data-nav data-plat-antes>Anterior</button>' : '') +
    '<span class="dato">Página ' + plataformaPagina + ' de ' + datos.paginas + '</span>' +
    (plataformaPagina < datos.paginas ? '<button class="boton" data-nav data-plat-despues>Siguiente</button>' : '') +
    '</div>';

  pintar(
    'plataformas',
    '<div class="cabecera" data-bloque><h1>' + esc(nombre) + '</h1><p>' +
      milesConPunto(datos.total) + ' ' + (plataformaKind === 'movie' ? 'películas' : 'series') +
      ' · no se reproducen aquí: se abren en su aplicación · datos de JustWatch</p></div>' +
      pestanyas +
      (tarjetas ? '<div class="rejilla" data-bloque>' + tarjetas + '</div>' : '<div class="vacio">Sin resultados.</div>') +
      paginacion,
  );

  marco.querySelectorAll<HTMLElement>('[data-plat]').forEach((el) => {
    el.addEventListener('click', () => void pantallaPlataformas(el.getAttribute('data-plat') || '', plataformaKind, 1));
  });
  marco.querySelectorAll<HTMLElement>('[data-plat-kind]').forEach((el) => {
    el.addEventListener('click', () => void pantallaPlataformas(plataformaActiva, el.getAttribute('data-plat-kind') as 'movie' | 'show', 1));
  });
  const antes = marco.querySelector<HTMLElement>('[data-plat-antes]');
  if (antes) antes.addEventListener('click', () => void pantallaPlataformas(plataformaActiva, plataformaKind, plataformaPagina - 1));
  const despues = marco.querySelector<HTMLElement>('[data-plat-despues]');
  if (despues) despues.addEventListener('click', () => void pantallaPlataformas(plataformaActiva, plataformaKind, plataformaPagina + 1));

  marco.querySelectorAll<HTMLElement>('[data-plat-item]').forEach((el) => {
    el.addEventListener('click', () => {
      const enCasa = el.getAttribute('data-en-casa');
      if (enCasa) { void pantallaFicha(Number(enCasa)); return; }
      if (!abrirApp(plataformaActiva)) aviso('Para verla, abre ' + nombre + ' en la tele');
    });
  });

  enfocar(marco.querySelector<HTMLElement>('.rejilla [data-nav]') || marco.querySelector<HTMLElement>('.plat-barra [data-nav]'));
  alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
}

/**
 * Las plataformas posibles (las que JustWatch da en España) y un botón para «conectarlas».
 * No hay inicio de sesión —van cifradas y no tienen API para terceros—: conectar es decir
 * «tengo esta suscripción», y entonces los títulos muestran «también en…» solo de las tuyas.
 */
function pantallaMisPlataformas(todas: { clave: string; nombre: string; mia?: boolean }[], titulos: { [clave: string]: number }) {
  pintar(
    'plataformas',
    '<div class="ajustes" data-bloque>' +
      '<h1 class="titulo-pantalla">Mis plataformas</h1>' +
      '<p class="pista-ayuda" style="margin-bottom:26px">Abre la aplicación de cada plataforma, y marca «Conectar» en las que tengas contratadas: los títulos de tu biblioteca que estén en ellas lo dirán en su ficha. Disponibilidad según JustWatch, en España.</p>' +
      todas.map((p) =>
        '<div class="orden-fila' + (p.mia ? '' : ' oculta') + '"><span class="nom-menu">' + esc(p.nombre) + (titulos[p.clave] ? ' · ' + titulos[p.clave] + ' títulos' : '') + '</span>' +
        '<button class="mini" data-nav data-abrir-app="' + p.clave + '">Abrir</button>' +
        '<button class="mini" data-nav data-conectar="' + p.clave + '">' + (p.mia ? 'Conectada ✓' : 'Conectar') + '</button></div>',
      ).join('') +
      '<div style="margin-top:26px"><button class="boton primario" data-nav data-listo>Listo</button></div>' +
      '</div>',
  );
  marco.querySelectorAll<HTMLElement>('[data-conectar]').forEach((el) => {
    el.addEventListener('click', () => {
      const p = todas.filter((x) => x.clave === el.getAttribute('data-conectar'))[0];
      if (!p) return;
      const pintarEstado = () => {
        el.textContent = p.mia ? 'Conectada ✓' : 'Conectar';
        if (el.parentElement) {
          if (p.mia) el.parentElement.classList.remove('oculta');
          else el.parentElement.classList.add('oculta');
        }
      };
      p.mia = !p.mia;
      pintarEstado();
      api.guardarMisPlataformas(todas.filter((x) => x.mia).map((x) => x.clave))
        .then(() => aviso(p.mia ? p.nombre + ' conectada: verás «también en ' + p.nombre + '» en tus títulos' : p.nombre + ' quitada'))
        .catch(() => { p.mia = !p.mia; pintarEstado(); aviso('No se pudo guardar'); });
    });
  });
  marco.querySelectorAll<HTMLElement>('[data-abrir-app]').forEach((el) => {
    el.addEventListener('click', () => {
      const clave = el.getAttribute('data-abrir-app') || '';
      const p = todas.filter((x) => x.clave === clave)[0];
      if (!abrirApp(clave)) aviso('Para abrirla, instala ' + (p ? p.nombre : 'la aplicación') + ' en la tele');
    });
  });
  const listo = marco.querySelector<HTMLElement>('[data-listo]');
  if (listo) {
    listo.addEventListener('click', () => {
      const primera = todas.filter((x) => x.mia)[0];
      void pantallaPlataformas(primera ? primera.clave : undefined, plataformaKind, 1);
    });
  }
  enfocar(marco.querySelector<HTMLElement>('[data-conectar]'));
  alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? atrasHaciaMenu() : false));
}
