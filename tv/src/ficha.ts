/** La ficha de una película o serie. */
import { type Ficha, api, imagen, anotarSello, idioma, type InfoReproduccion } from './api.ts';
import { ajustes } from './ajustes.ts';
import {
  ajustarListaEpisodios, indexar, alEnfocar, alPulsar, TECLA, enfocar, indexarAdemas, manejadorActual, actual,
} from './nav.ts';
import { idDeApp, abrirApp } from './plataformas.ts';
import { etiquetaNR } from './edad.ts';
import { colocarFilas } from './logos.ts';
import { aviso, avisoRapido, botonIcono, esc, iconoAccion, marco, premiosEnEspanol, reloj } from './comun.ts';
import { conMovimiento, pintar, pintarCargando, ponerCartelDeVuelta, soyAdmin } from './menu.ts';
import {
  apartada, apartar, entrarEn, listaDeAhora, pararTemaMusical, prepararLaVuelta, reproducirTemaMusical, turnoPantalla,
  volverALista, volverDesde,
} from './volver.ts';
import { filaHtml } from './tarjetas.ts';
import { observarImagenes, observarNuevas } from './imagenes.ts';
import { pantallaPortada } from './portada.ts';
import {
  disposicionCanales, esEtiquetaDePista, menuPistas, nombreCodecAudio, pistaInicial, pistasGuardadas, resolverSerie,
  seleccion, seleccionSerie, textoQueFalta,
} from './pistas.ts';
import { pantallaReproductor } from './video.ts';
import { generarAvisoEdad } from './video-aviso-edad.ts';
import { nombreAudio } from './video-audio.ts';
import { confirmar, dialogoResena, dialogoSinopsis, seCorta } from './dialogos.ts';
import { dialogoEdicionColeccionista, formatoFisico } from './coleccionista.ts';
import { extraAlVolver, menuExtras, minutos, ponerExtraAlVolver, puntoExtra, verExtra, verTrailer } from './extras.ts';
import { NOMBRE_FUENTE, menuEditarMetadatos } from './editar-metadatos.ts';
import { pantallaPersona } from './persona.ts';
import { despegarCartel } from './vuelo-cartel.ts';

/**
 * Las notas de cada sitio, con su escala.
 *
 * IMDb y TMDb puntúan sobre 10 y los tomatómetros sobre 100: se enseña cada una
 * como la da su casa, porque convertirlas a una escala común daría números que
 * no coinciden con los que se ven en ningún sitio. Si no hay ninguna, se cae a
 * la nota suelta de siempre.
 */
const LOGOS_NOTAS: Record<string, string> = {
  imdb: '<svg class="logo-nota" width="40" height="20" viewBox="0 0 48 24"><rect width="48" height="24" rx="4" fill="#f5c518"/><text x="24" y="17" font-family="sans-serif" font-size="14" font-weight="900" fill="#000" text-anchor="middle">IMDb</text></svg>',
  tomatometerallcritics: '<svg class="logo-nota" width="22" height="22" viewBox="0 0 24 24"><circle cx="12" cy="13" r="9" fill="#fa320a"/><path d="M12 4 C11 1, 13 1, 12 4 M8 7 C11 4, 13 4, 16 7" stroke="#00d000" stroke-width="2.5" fill="none" stroke-linecap="round"/></svg>',
  tmdb: '<svg class="logo-nota" width="42" height="20" viewBox="0 0 50 24"><rect width="50" height="24" rx="4" fill="#01b4e4"/><text x="25" y="17" font-family="sans-serif" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">TMDb</text></svg>',
  themoviedb: '<svg class="logo-nota" width="42" height="20" viewBox="0 0 50 24"><rect width="50" height="24" rx="4" fill="#01b4e4"/><text x="25" y="17" font-family="sans-serif" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">TMDb</text></svg>',
  tvdb: '<svg class="logo-nota" width="42" height="20" viewBox="0 0 50 24"><rect width="50" height="24" rx="4" fill="#20b26c"/><text x="25" y="17" font-family="sans-serif" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">TVDB</text></svg>',
  thetvdb: '<svg class="logo-nota" width="42" height="20" viewBox="0 0 50 24"><rect width="50" height="24" rx="4" fill="#20b26c"/><text x="25" y="17" font-family="sans-serif" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">TVDB</text></svg>',
  metacritic: '<svg class="logo-nota" width="22" height="22" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#333"/><text x="12" y="16" font-family="sans-serif" font-size="11" font-weight="700" fill="#6c3" text-anchor="middle">mc</text></svg>',
};

function notasHtml(ficha: Ficha): string {
  const notas = ficha.ratings || [];
  if (!notas.length) {
    return ficha.rating ? '<div class="linea-nota">★ ' + ficha.rating.toFixed(1) + '</div>' : '';
  }
  return (
    '<div class="linea-nota">' +
    notas
      .map((n) => {
        const logo = LOGOS_NOTAS[n.fuente] || '';
        const valor = n.maximo === 100 ? Math.round(n.valor) + '%' : (Math.round(n.valor * 10) / 10).toFixed(1);
        return (
          '<span class="nota-fuente">' +
          logo +
          '<b>' +
          valor +
          '</b>' +
          (!logo ? esc(n.etiqueta) : '') +
          '</span>'
        );
      })
      .join('') +
    '</div>'
  );
}
/*
 * En una temporada muy larga solo se dibujan los episodios de alrededor del foco (cinco filas por lado): con 243 puestos,
 * cada pulsación paraba 84 ms en la QN93A y así, 42 (23/12/2026). Con pocos no se nota y se dejan todos.
 */
export function dibujarEpisodiosCerca(lista: HTMLElement, i: number) {
  if (lista.children.length <= 60) return;
  for (let n = 0; n < lista.children.length; n++) {
    const lejos = Math.abs(n - i) > 30;
    const el = lista.children[n];
    if (el.classList.contains('lejos') !== lejos) el.classList.toggle('lejos', lejos);
  }
}

/** Se cumple cuando están descargadas (o no existen), y como mucho a los 0,45 s: no se espera más por un adorno. */
function esperarImagenes(urls: string[]): Promise<unknown> {
  // Sin `decode()`: en la tele cada uno espera a un fotograma entero, y al abrir una ficha eso eran 0,3 s más.
  const todas = urls.map((url) => new Promise<void>((lista) => {
    const i = new Image();
    i.onload = i.onerror = () => lista();
    i.src = url;
  }));
  return Promise.race([Promise.all(todas), new Promise((res) => window.setTimeout(res, 450))]);
}

/*
 * Todos los logos de estudio, uno debajo de otro y con el mismo peso visual: misma ÁREA, no misma altura. Con una caja fija
 * (260 x 75) un logo casi cuadrado como el león de MGM salía a 116 x 75, la mitad que uno alargado. Cada uno espera a
 * tener su tamaño antes de verse, para no dar saltos. Los que no cargan se quitan.
 */
// Los tamaños (áreas de partida, topes) viven en logos.ts, junto a la elección del hueco.
/*
 * Hasta dónde pueden bajar: la fila de Reparto empieza hacia los 912 px. Medido el 19/10/2026 sobre 1.973 títulos: 611
 * tienen un logo, 561 dos, 299 tres y 227 de cuatro a ocho; a tamaño normal caben tres. Con más, se encogen TODOS por igual
 * hasta caber, en vez de dejar alguno fuera.
 */
const FONDO_LOGOS = 890;
async function pintarLogosEstudio(id: number, caja: HTMLElement) {
  let estudios: string[] = [];
  try { estudios = (await api.logosEstudio(id)).estudios; } catch { /* sin lista: sin logos */ }
  if (!caja.isConnected) return;
  if (!estudios.length) { caja.style.display = 'none'; return; }
  // Rótulo hermano de «Dirigida por» (mismo estilo, .direccion): pedido el 19/10/2026.
  const rotulo = document.createElement('div');
  rotulo.className = 'direccion producida-por';
  rotulo.textContent = 'Producida por';
  caja.appendChild(rotulo);
  let pendientes = estudios.length;
  /*
   * Uno solo, grande como siempre. Varios, de dos en dos: el segundo al lado del primero, el tercero y el cuarto debajo
   * (pedido el 19/10/2026), todos con la misma área. Si las filas no caben hasta el reparto, se encogen todos por igual.
   */
  const colocar = () => {
    const imgs = Array.prototype.slice.call(caja.querySelectorAll('img')) as HTMLImageElement[];
    if (!imgs.length) { caja.style.display = 'none'; return; }
    // `en-flujo` (series sin pestañas de temporada): una sola fila compacta, uno al lado del otro, que
    // envuelve a una segunda línea sola si no caben todos — en vez de la rejilla de dos en dos (pensada
    // para flotar junto al cartel) que aquí solo empuja los episodios más de lo necesario.
    if (caja.classList.contains('en-flujo')) {
      const ALTO_LOGO = 54;
      const filaFlujo = document.createElement('div');
      filaFlujo.className = 'fila-logos-flujo';
      imgs.forEach((img) => {
        const r = img.naturalWidth / img.naturalHeight || 1;
        img.style.height = ALTO_LOGO + 'px';
        img.style.width = Math.round(ALTO_LOGO * r) + 'px';
        img.classList.add('listo');
        filaFlujo.appendChild(img);
      });
      caja.appendChild(filaFlujo);
      return;
    }
    /*
     * Dónde cabe, MIDIENDO la ficha (logos.ts). Antes la caja se ensanchaba hacia la izquierda suponiendo que allí no había
     * nada, y sí: la sinopsis llega hasta x≈1170 y los siete botones hasta x≈1411. Con cinco logos («Project Hail Mary»,
     * 12/11/2026) salían encima de los botones y de la etiqueta de audio, amontonados. Sin hueco ni encogiendo: mejor ningún
     * logo que uno pisando los botones.
     */
    caja.style.display = colocarFilas(caja, rotulo, marco, imgs, FONDO_LOGOS) ? '' : 'none';
  };
  // En flujo, los logos empujan los episodios hacia abajo al terminar de cargar: igual que con el logo
  // del título (ver más abajo), la ventana de la lista y el índice de navegación se habían medido con
  // la ficha más corta (sin los logos todavía) y se quedaban tapando una posición que ya no era la
  // suya — el foco se perdía pantalla abajo, fuera de lo que el lienzo dejaba ver.
  const hecho = () => {
    if (--pendientes !== 0 || !caja.isConnected) return;
    colocar();
    if (caja.classList.contains('en-flujo')) {
      const listaEp = marco.querySelector<HTMLElement>('[data-lista-episodios]');
      if (listaEp) { ajustarListaEpisodios(listaEp); indexar(); }
      return;
    }
    /*
     * Lo de debajo de los logos puede cambiar DESPUÉS de colocarlos: «también está en tu suscripción» llega del servidor y
     * empuja el reparto, y las etiquetas de audio/subtítulos se repintan al elegir pista. Se vuelve a colocar, con un pequeño
     * retraso para juntar varios cambios seguidos. Solo se observa el cuerpo de la ficha: la caja de logos es su hermana, así
     * que colocarla no dispara el observador otra vez.
     */
    const cuerpoFicha = marco.querySelector<HTMLElement>('.ficha-cuerpo');
    if (cuerpoFicha && typeof MutationObserver !== 'undefined') {
      let espera = 0;
      const obs = new MutationObserver(() => {
        if (!caja.isConnected) { obs.disconnect(); return; }
        window.clearTimeout(espera);
        espera = window.setTimeout(() => { if (caja.isConnected) colocar(); }, 200);
      });
      obs.observe(cuerpoFicha, { childList: true, subtree: true, characterData: true });
    }
  };
  for (const nombre of estudios) {
    const img = document.createElement('img');
    img.className = 'logo-estudio-3d';
    img.alt = nombre;
    img.onload = hecho;
    img.onerror = () => { if (img.parentElement) img.parentElement.removeChild(img); hecho(); };
    img.src = imagen.estudioNombre(nombre, 400);
    caja.appendChild(img);
  }
}

export async function pantallaFicha(id: number, volverA?: (() => void) | null, focoInicialId?: number, elOrigen?: HTMLElement | null) {
  const previa = listaDeAhora();
  entrarEn('ficha-' + id, () => void pantallaFicha(id, volverA, focoInicialId));
  const turno = turnoPantalla;
  const vengoDe = volverA || volverDesde;
  const vuelo = elOrigen ? despegarCartel(elOrigen) : null;
  let imagenesFicha: Promise<unknown> = Promise.resolve();
  if (previa) {
    // Mientras llega la ficha, Atrás la cancela y no se mueve nada más.
    alEnfocar(null);
    alPulsar((tecla) => {
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) { if (vuelo) vuelo.cancelar(); volverALista(previa); }
      return true;
    });
    const contenido = marco.querySelector('.contenido');
    if (!vuelo && contenido) contenido.classList.add('saliendo');
    // El fondo y el logo se piden ya, no al pintar la ficha: llegan durante el vuelo.
    imagenesFicha = esperarImagenes([imagen.fondo(id, 1920), imagen.logo(id, 480), imagen.poster(id, 500)]);
  } else if (!elOrigen) pintarCargando(null);

  let ficha: Ficha;
  try {
    const pFicha = api.ficha(id);
    ficha = await pFicha;
    // Se pinta una vez y completa. Pintarla sin imágenes y otra vez al llegar costaba el doble (medido en la tele, 23/12/2026).
    await imagenesFicha;
    if (turno !== turnoPantalla) { if (vuelo) vuelo.cancelar(); return; }
    anotarSello(ficha);
    if (ficha.has_theme) {
      reproducirTemaMusical(ficha.id);
    } else {
      pararTemaMusical();
    }
  } catch (e) {
    if (vuelo) vuelo.cancelar();
    if (turno !== turnoPantalla) return;
    /*
     * Antes esto te echaba a la portada. Si el servidor tarda —porque está
     * ocupado, o acaba de reiniciarse— te encontrabas en el inicio sin saber
     * por qué, justo después de salir de una película. Mejor quedarse aquí y
     * ofrecer volver a intentarlo.
     */
    if (previa) apartar(previa);
    pintar(
      null,
      '<div class="vacio">No se pudo abrir la ficha.' +
        '<div class="acciones" data-bloque><button class="boton" data-nav data-reintentar>Reintentar</button>' +
        '<button class="boton" data-nav data-inicio>Ir al inicio</button></div></div>',
    );
    const rein = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (rein) rein.addEventListener('click', () => void pantallaFicha(id, volverA, focoInicialId));
    const ini = marco.querySelector<HTMLElement>('[data-inicio]');
    if (ini) ini.addEventListener('click', () => void pantallaPortada());
    enfocar(rein);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? (void pantallaPortada(), true) : false));
    return;
  }

  const esSerie = ficha.kind === 'show';
  const fichero = ficha.files.filter((f) => !f.episode_id)[0];
  const progreso = ficha.progress.filter((p) => p.episode_id === null)[0];
  let reanudar = ajustes().reanudar && progreso && !progreso.watched && progreso.position >= 45 ? progreso.position : 0;
  /*
   * Fichero cuyas pistas se enseñan en la ficha: la película, o en una serie el
   * episodio que toca (o el primero). Lo que se elige en una serie vale, por idioma,
   * para todos sus episodios (ver `seleccionSerie`).
   */
  const ficheroPistasId: number | null = esSerie
    ? (ficha.nextUp ? (ficha.files.filter((f) => f.episode_id === ficha.nextUp!.id)[0] || { id: 0 }).id || null : null) ||
      ((ficha.episodes || []).filter((e) => e.file_id).sort((a, b) => a.season - b.season || a.episode - b.episode)[0] || { file_id: null }).file_id
    : (fichero ? fichero.id : null);

function formatoAspecto(ancho?: number | null, alto?: number | null): string {
  if (!ancho || !alto || alto === 0) return '';
  const r = ancho / alto;
  if (r >= 2.30 && r <= 2.45) return '2.39:1';
  if (r >= 2.15 && r < 2.30) return '2.20:1';
  if (r >= 1.95 && r < 2.15) return '2.00:1';
  if (r >= 1.80 && r < 1.95) return '1.85:1';
  if (r >= 1.70 && r < 1.80) return '16:9';
  if (r >= 1.55 && r < 1.70) return '16:10';
  if (r >= 1.45 && r < 1.55) return '1.50:1';
  if (r >= 1.30 && r < 1.45) return '4:3';
  return r.toFixed(2) + ':1';
}

  const etiquetas: string[] = [];
  if (fichero) {
    const alto = fichero.height || 0;
    const ancho = fichero.width || 0;
    if (ancho >= 3500 || alto >= 1600) etiquetas.push('4K');
    else if (ancho >= 1900 || alto >= 800) etiquetas.push('1080p');
    else if (ancho >= 1200 || alto >= 700) etiquetas.push('720p');
    if (fichero.video_codec) etiquetas.push(fichero.video_codec.toUpperCase());
    if (fichero.hdr) etiquetas.push(fichero.hdr);
    const formato = formatoAspecto(ancho, alto);
    if (formato) etiquetas.push(formato);

    // El audio importa tanto como la resolución: saber si hay 5.1 o si la pista
    // está en tu idioma es lo que decide si vas a poder verla esta noche.
    (fichero.audio || []).slice(0, 3).forEach((a: { codec: string | null; language: string | null; channels: number | null }) => {
      const nombre = nombreCodecAudio(a.codec, false);
      const canales = disposicionCanales(a.channels);
      const lengua = a.language ? idioma(a.language) : '';
      const texto = [nombre, canales, lengua].filter(Boolean).join(' ');
      if (texto && etiquetas.indexOf(texto) < 0) etiquetas.push(texto);
    });

    const subs = (fichero.subtitles || []).map((x: { language: string | null }) => x.language).filter(Boolean);
    const distintos: string[] = [];
    subs.forEach((l: string | null) => { if (l && distintos.indexOf(l) < 0) distintos.push(l); });
    if (distintos.length) etiquetas.push('Subs: ' + distintos.slice(0, 3).map(idioma).join(', '));
  }

  let vista = Boolean(progreso && progreso.watched === 1);
  let esFavorita = ficha.favorite === 1;
  let enWatchlist = Boolean(ficha.watchlist);
  let acciones = '';
  // Reproducir es el único con texto: es a lo que se viene. El resto, iconos
  // con su nombre al enfocarlos (ver botonIcono).
  if (!esSerie && fichero) {
    acciones =
      '<button class="boton primario boton-play" data-nav data-reproducir>' + iconoAccion('play') +
      (reanudar > 0 ? 'Reanudar ' + reloj(reanudar) + textoQueFalta(reanudar, (fichero.duration || (ficha.runtime ? ficha.runtime * 60 : 0))) : 'Reproducir') + '</button>' +
      (reanudar > 0 ? botonIcono('data-desde-cero', 'reiniciar', 'Desde el principio') : '') +
      botonIcono('data-pistas="audio"', 'audio', 'Audio') +
      botonIcono('data-pistas="subs"', 'subtitulos', 'Subtítulos');
  } else if (esSerie && ficheroPistasId) {
    acciones =
      botonIcono('data-pistas="audio"', 'audio', 'Audio') +
      botonIcono('data-pistas="subs"', 'subtitulos', 'Subtítulos');
  }
  // «Eliminar» va el último a propósito: es lo único que no se puede deshacer,
  // y no debe quedar de paso entre los botones que se usan todos los días.
  if (ficha.extras_count && ficha.extras_count > 0) {
    acciones += botonIcono('data-extras', 'extras', 'Extras (' + ficha.extras_count + ')');
  }
  acciones +=
    botonIcono('data-vista', vista ? 'vistaSi' : 'vista', vista ? 'Vista · quitar' : 'Marcar vista', vista ? ' activo' : '') +
    botonIcono('data-favorito', esFavorita ? 'favoritoSi' : 'favorito', esFavorita ? 'Quitar de favoritos' : 'Añadir a favoritos', esFavorita ? ' activo' : '') +
    botonIcono('data-watchlist', enWatchlist ? 'marcadorSi' : 'marcador', enWatchlist ? 'Quitar de ver más tarde' : 'Ver más tarde', enWatchlist ? ' activo' : '') +
    (soyAdmin ? botonIcono('data-editar', 'metadatos', 'Editar metadatos / Arte') : '') +
    (soyAdmin ? botonIcono('data-borrar', 'eliminar', 'Eliminar', ' peligro') : '');

  const directores = (ficha.cast || []).filter((c) => c.role === 'director');
  const actores = (ficha.cast || []).filter((c) => c.role === 'actor').slice(0, 10);
  const reparto = [...directores.map((d) => ({ ...d, character: 'Dirección' })), ...actores];

  // Duración en horas y minutos: «1h 34m» se lee de un vistazo desde el sofá,
  // «94 min» hay que traducirlo mentalmente.
  const duracion = !esSerie && ficha.runtime
    ? (ficha.runtime >= 60 ? Math.floor(ficha.runtime / 60) + 'h ' + Math.round(ficha.runtime % 60) + 'm' : Math.round(ficha.runtime) + 'm')
    : '';
  // Edad en la ficha: «Sin calificación»/NR si es NR; si no, la etiqueta del aviso de reproducción; sin dato, nada.
  const edad = !(ficha.mpaa && String(ficha.mpaa).trim())
    ? ''
    : etiquetaNR(ficha.mpaa, ajustes().idiomaInterfaz === 'es') || generarAvisoEdad(ficha).badge;
  const datos = [ficha.year ? String(ficha.year) : '', duracion, edad].filter(Boolean);
  const generos = (ficha.genres || []).slice(0, 4).join(', ');
  const direccion = (ficha.cast || []).filter((c) => c.role === 'director').map((c) => c.name).slice(0, 2).join(', ');

  /*
   * Una sola columna de texto sobre el fotograma, como en Plex: identidad,
   * datos, sinopsis y acciones bajan en el orden en que se leen. No hay cartel
   * porque el fondo ya es la imagen, y el detalle técnico se aparta a una
   * esquina: interesa antes de darle a reproducir, pero no compite con el resto.
   */
  // Entrada (03/12/2026): el fondo se funde y el contenido sube, ~0,3 s, solo transform y opacity. Al abrir la ficha, no al
  // repintarla (focoInicialId: se vuelve a ella) ni cuando el cartel ya vuela a pantalla completa, que hace de transición.
  const conEntrada = focoInicialId === undefined && !(vuelo && vuelo.vuela);
  let cuerpo =
    '<div class="ficha-fondo' + (conEntrada ? ' animar-entrada' : '') + '">' + (ficha.has_fanart ? '<img decoding="sync" src="' + imagen.fondo(ficha.id, 1920) + '" alt="">' : '') + '</div>' +
    '<div class="ficha-velo"></div>' +
    '<div class="ficha' + (conEntrada ? ' animar-entrada' : '') + '" data-bloque>' +
    '<div class="ficha-cuerpo">' +

    (ficha.has_logo
      ? '<img class="ficha-logo" decoding="sync" src="' + imagen.logo(ficha.id, 480) + '" alt="">' +
        '<div class="ficha-titulo-es">' + esc(ficha.title) + '</div>'
      : '<h1 class="ficha-titulo">' + esc(ficha.title) + '</h1>') +

    // Siempre presente (vacía no ocupa: ver CSS), para poder poner la marca «Vista» sin repintar la ficha.
    ('<div class="linea-datos">' +
        datos.map((d) => '<span>' + esc(d) + '</span>').join('') +
        (vista ? '<span class="chip-vista">Vista</span>' : '') +
        '</div>') +
    (generos ? '<div class="linea-generos">' + esc(generos) + '</div>' : '') +
    notasHtml(ficha) +
    (premiosEnEspanol(ficha.premios) ? '<div class="linea-premios">' + esc(premiosEnEspanol(ficha.premios)) + '</div>' : '') +

    (ficha.plot ? '<div class="sinopsis-caja" data-sinopsis><div class="sinopsis">' + esc(ficha.plot) + '</div><span class="sinopsis-ok">OK · leer entera</span></div>' : '') +
    (direccion ? '<div class="direccion">Dirigida por ' + esc(direccion) + '</div>' : '') +

    // En flujo y no en posicion absoluta: a 730 px fijos acababan encima de
    // los nombres del reparto en cuanto la sinopsis tenia tres lineas.
    // Las de audio y subtítulos van en su propio hueco: se repintan al elegir
    // pista, marcando la que se va a usar.
    (etiquetas.length || fichero || ficheroPistasId
      ? '<div class="tecnicas">' +
        etiquetas.filter((t) => !esEtiquetaDePista(t)).map((t) => '<span class="etiqueta-tec' + (t === '4K' || t.indexOf('HDR') === 0 ? ' destacada' : '') + '">' + esc(t) + '</span>').join('') +
        '<span data-chips-pistas>' +
        etiquetas.filter(esEtiquetaDePista).map((t) => '<span class="etiqueta-tec">' + esc(t) + '</span>').join('') +
        '</span></div>'
      : '') +

    '<div class="acciones">' + acciones + '</div>' +
    // Hueco para «también está en tu suscripción»; se rellena cuando conteste
    // el servidor, para no retrasar la ficha por un dato secundario.
    '<div data-donde-ver></div>' +
    '</div>' +
    (ajustes().estuche3D && ficha.has_poster
      ? '<div class="estuche-3d-tv" data-nav data-estuche tabindex="0" role="button" aria-label="Ver edición física">' +
        (ficha.has_discart ? '<img class="estuche-disco-tv" src="' + imagen.disco(ficha.id, 600) + '" alt="">' : '') +
        '<div class="estuche-caja-tv">' +
        '<div class="estuche-lomo-sup-tv' + ((ficha.tags || []).indexOf('4K') >= 0 ? ' es-4k' : '') + '">' +
        '<span class="estuche-lomo-texto-tv">' + (formatoFisico(ficha) === '4K ULTRA HD' ? '4K ULTRA HD' : formatoFisico(ficha) === 'DVD' ? 'DVD' : 'Blu-ray') + '</span>' +
        '</div>' +
        '<img class="estuche-poster-tv" decoding="sync" src="' + imagen.poster(ficha.id, 500) + '" alt="">' +
        '<div class="estuche-brillo-tv"></div>' +
        '<div class="estuche-haz-luz-tv"></div>' +
        '</div>' +
        '<div class="estuche-hint-tv">Edición física · Enter</div>' +
        '</div>'
      : '') +
    // Los logos (todos los estudios, uno debajo de otro) se ponen al llegar la lista: ver pintarLogosEstudio.
    // En series sin pestañas de temporada (sin_temporadas) el hueco de cabecera es demasiado corto
    // para flotar los logos sobre el fondo sin pisar la ventana de episodios, que empieza justo
    // debajo: van en flujo normal, empujando los episodios en vez de solaparlos.
    (ficha.studio
      ? '<div class="estudio-logo-tv-wrap' + (ficha.sin_temporadas ? ' en-flujo' : (ajustes().estuche3D && ficha.has_poster ? '' : ' sin-estuche')) + '" data-logos-estudio></div>'
      : '') +
    '</div>';

  // En una serie, los episodios van justo debajo de las acciones: es a lo que
  // se viene. El reparto y las relacionadas, después.
  let bloqueEpisodios = '';
  if (esSerie && ficha.episodes && ficha.episodes.length) {
    // La ayuda va FUERA de [data-lista-episodios]: nav.ts asume que el primer hijo de esa caja
    // es la pista que se recorta y se desplaza (ajustarListaEpisodios/desplazarLista). Metida dentro
    // como primer hijo (hasta el 03/11/2026), esas funciones medían y desplazaban la ayuda (22 px) en
    // vez de la pista real: en listas largas (sin_temporadas) la ventana nunca se recortaba ni se
    // desplazaba, y el foco se perdía pantalla abajo sin que nada lo trajera de vuelta.
    const ayudaEpisodios = '<div class="pista-ayuda-episodios">OK: opciones y sinopsis · ▶: reproducir directo</div>';
    if (ficha.sin_temporadas) {
      // Series muy largas (Los Simpson): la lista de episodios se enseña ya, sin pestañas de temporada.
      bloqueEpisodios = '<div class="episodios"><h3>Episodios</h3>' + ayudaEpisodios + '<div data-lista-episodios></div></div>';
    } else {
      const temporadas: number[] = [];
      ficha.episodes.forEach((e) => {
        if (temporadas.indexOf(e.season) < 0) temporadas.push(e.season);
      });
      temporadas.sort((a, b) => a - b);
      // La primera temporada por defecto es la 1; los especiales (0) quedan como pestaña destacada.
      let primera = temporadas[0];
      for (let i = 0; i < temporadas.length; i++) { if (temporadas[i] > 0) { primera = temporadas[i]; break; } }
      const inicial = ficha.nextUp ? ficha.nextUp.season : primera;

      bloqueEpisodios =
        '<div class="episodios"><h3>Episodios</h3><div class="temporadas">' +
        temporadas
          .map(
            (n) =>
              '<button class="temporada' + (n === inicial ? ' activa' : '') + (n === 0 ? ' especial' : '') + '" data-nav data-temporada="' + n + '">' +
              (n === 0 ? '★ Especiales' : 'Temporada ' + n) + '</button>',
          )
          .join('') +
        '</div>' + ayudaEpisodios + '<div data-lista-episodios></div></div>';
    }
  }
  cuerpo += bloqueEpisodios;

  if (reparto.length) {
    cuerpo +=
      // Misma mecanica que las filas de la portada: una pista sin saltos de
      // linea dentro de un carrusel, que se desplaza para traer al enfocado.
      // Antes el septimo actor caia a una segunda fila y se cortaba.
      // `data-bloque` es lo que permite al foco bajar hasta aqui desplazando
      // la pantalla: sin el, la fila quedaba fija y los nombres se cortaban.
      // Con la clase `fila` la navegacion lo coloca a altura fija, como a las
      // filas de la portada, en vez de medir la tarjeta: la medida se tomaba
      // antes de cargar fotos y nombres y dejaba el nombre 20 px fuera.
      '<div class="reparto fila" data-bloque><h3>Reparto</h3><div class="carrusel" data-carrusel><div class="pista">' +
      reparto
        .map(
          (p) =>
            '<div class="persona" data-nav data-persona="' + p.id + '"><div class="foto">' +
            (p.has_thumb ? '<img data-src="' + imagen.persona(p.id, 160) + '" alt="">' : '') +
            '</div><div class="nom">' + esc(p.name) + '</div>' +
            (p.character ? '<div class="pap">' + esc(p.character) + '</div>' : '') +
            '</div>',
        )
        .join('') +
      '</div></div></div>';
  }

  cuerpo += '<div data-bloque-resenas></div>';
  cuerpo += '<div data-bloque-extras></div>';

  let filasDeAbajo = '';
  if (ficha.collectionItems && ficha.collectionItems.length > 1) filasDeAbajo += filaHtml(ficha.collection || 'En la misma saga', ficha.collectionItems);
  if (ficha.similar && ficha.similar.length) filasDeAbajo += filaHtml('Relacionadas', ficha.similar);
  // Quedan por debajo de la pantalla: al abrir desde una lista se ponen con la ficha ya quieta, y pintarla cuesta menos.
  if (!previa) cuerpo += filasDeAbajo;

  cuerpo += '</div>';
  if (previa) apartar(previa);
  pintar(null, cuerpo);
  if (vuelo) vuelo.aterrizar();
  // La entrada deja `will-change` y un transform fijados (fill forwards): una capa de pantalla completa reservada
  // mientras dure la ficha. Al acabar, fuera.
  const fichaEntrando = marco.querySelector<HTMLElement>('.ficha.animar-entrada');
  if (fichaEntrando) {
    fichaEntrando.addEventListener('animationend', function fin(e) {
      if (e.target !== fichaEntrando) return;
      fichaEntrando.classList.remove('animar-entrada');
      fichaEntrando.removeEventListener('animationend', fin);
    });
  }
  // Solo se puede enfocar si se corta: parar en un texto que ya se lee entero sería una pulsación de más.
  // Con la ficha ya quieta: medirlo durante la transición salía ~50 ms peor en la QN93A (medianas de 8 aperturas, 23/12/2026).
  const cajaSinopsis = marco.querySelector<HTMLElement>('[data-sinopsis]');
  if (cajaSinopsis) window.setTimeout(() => {
    if (turno !== turnoPantalla || !cajaSinopsis.isConnected || !seCorta(cajaSinopsis.firstElementChild as HTMLElement)) return;
    cajaSinopsis.setAttribute('data-nav', '');
    cajaSinopsis.setAttribute('role', 'button');
    indexarAdemas([cajaSinopsis]);
    cajaSinopsis.addEventListener('click', () => dialogoSinopsis({
      titulo: ficha.title,
      datos: datos.concat(generos ? [generos] : []),
      texto: ficha.plot || '',
      pie: direccion ? 'Dirigida por ' + direccion : '',
      foto: ficha.has_poster ? imagen.poster(ficha.id, 500) : '',
    }));
  }, 900);
  const cajaLogos = marco.querySelector<HTMLElement>('[data-logos-estudio]');
  if (cajaLogos) void pintarLogosEstudio(ficha.id, cajaLogos);

  const conectarDeAbajo = () => marco.querySelectorAll<HTMLElement>('.tarjeta:not([data-lista])').forEach((el) => {
    el.setAttribute('data-lista', '1');
    el.addEventListener('click', () => {
      const relId = Number(el.getAttribute('data-id'));
      if (relId) {
        void pantallaFicha(relId, () => void pantallaFicha(ficha.id, vengoDe, relId), undefined, el);
      }
    });
  });
  conectarDeAbajo();
  if (previa && filasDeAbajo) {
    window.setTimeout(() => {
      const lienzo = marco.querySelector<HTMLElement>('[data-lienzo]');
      if (turno !== turnoPantalla || !lienzo || !lienzo.querySelector('.ficha')) return;
      const antes = lienzo.children.length;
      lienzo.insertAdjacentHTML('beforeend', filasDeAbajo);
      conectarDeAbajo();
      const nuevas: HTMLElement[] = [];
      for (let n = antes; n < lienzo.children.length; n++) nuevas.push(...([].slice.call(lienzo.children[n].querySelectorAll('.tarjeta')) as HTMLElement[]));
      indexarAdemas(nuevas);
      observarNuevas(nuevas);
    }, 700);
  }

  const volverAqui = () => void pantallaFicha(ficha.id, vengoDe, focoInicialId);
  const abrir = (fileId: number, episodeId: number | null, desde: number) =>
    pantallaReproductor(ficha, fileId, episodeId, desde, volverAqui);

  const bRep = marco.querySelector<HTMLElement>('[data-reproducir]');
  if (bRep && fichero) bRep.addEventListener('click', () => abrir(fichero.id, null, reanudar));
  const bCero = marco.querySelector<HTMLElement>('[data-desde-cero]');
  if (bCero && fichero) bCero.addEventListener('click', () => abrir(fichero.id, null, 0));

  const bVista = marco.querySelector<HTMLElement>('[data-vista]');
  if (bVista) {
    bVista.addEventListener('click', () => {
      // Se cambia en el sitio, como favoritos: repintar la ficha entera parecía una recarga (22/12/2026).
      api
        .marcarVista(ficha.id, !vista)
        .then(() => {
          vista = !vista;
          prepararLaVuelta(); // lo que se vea al volver ya no es lo de antes
          // El servidor deja la posición a cero tanto al marcar como al desmarcar: ya no hay nada que reanudar.
          const p = ficha.progress.filter((x) => x.episode_id === null)[0];
          if (p) { p.watched = vista ? 1 : 0; p.position = 0; }
          else ficha.progress.push({ episode_id: null, position: 0, duration: null, watched: vista ? 1 : 0 });
          // Si mientras contestaba se salió de la ficha, no hay nada que pintar.
          if (!bVista.isConnected) return;
          reanudar = 0;
          const rotulo = vista ? 'Vista · quitar' : 'Marcar vista';
          bVista.classList.toggle('activo', vista);
          bVista.innerHTML = iconoAccion(vista ? 'vistaSi' : 'vista') + '<span class="rotulo">' + rotulo + '</span>';
          bVista.setAttribute('aria-label', rotulo);
          if (bRep) bRep.innerHTML = iconoAccion('play') + 'Reproducir';
          if (bCero && bCero.parentElement) bCero.parentElement.removeChild(bCero);
          const linea = marco.querySelector<HTMLElement>('.linea-datos');
          const chip = marco.querySelector<HTMLElement>('.chip-vista');
          if (vista && !chip && linea) linea.insertAdjacentHTML('beforeend', '<span class="chip-vista">Vista</span>');
          else if (!vista && chip && chip.parentElement) chip.parentElement.removeChild(chip);
          indexar();
          avisoRapido(vista ? 'Marcada como vista' : 'Marcada como no vista');
        })
        .catch(() => aviso('No se pudo guardar'));
    });
  }

  const bEditar = marco.querySelector<HTMLElement>('[data-editar]');
  if (bEditar) {
    bEditar.addEventListener('click', () => {
      menuEditarMetadatos(ficha, () => {
        void pantallaFicha(ficha.id, vengoDe, focoInicialId);
      });
    });
  }

  const bBorrar = marco.querySelector<HTMLElement>('[data-borrar]');
  if (bBorrar) {
    bBorrar.addEventListener('click', () => {
      confirmar(
        'Eliminar «' + ficha.title + '»',
        (esSerie ? 'Se borra la serie ENTERA con su carpeta' : 'Se borra la carpeta de la película') + ', sin papelera. No se puede deshacer.',
        () => {
          api
            .borrar(ficha.id, ficha.title)
            .then((r) => {
              aviso('Eliminada: ' + r.titulo);
              void pantallaPortada();
            })
            .catch((e) => aviso((e as Error).message || 'No se pudo eliminar'));
        },
      );
    });
  }

  const bEstuche = marco.querySelector<HTMLElement>('[data-estuche]');
  if (bEstuche) {
    bEstuche.addEventListener('click', () => {
      dialogoEdicionColeccionista(ficha, bEstuche);
    });
  }

  /*
   * El botón de extras solo existe en el DOM si el título tiene extras (ficha.extras_count > 0).
   * Al pulsarlo se piden los extras y se abre el menú.
   */
  const bExtras = marco.querySelector<HTMLElement>('[data-extras]');
  if (bExtras) {
    bExtras.addEventListener('click', () => {
      const primera = marco.querySelector<HTMLElement>('[data-extra]');
      if (primera) {
        enfocar(primera);
        return;
      }
      api
        .extras(ficha.id)
        .then((r) => {
          const losExtras = r.extras || [];
          if (losExtras.length === 0) {
            aviso('Este título no tiene material extra');
            return;
          }
          menuExtras(ficha, losExtras, volverAqui, () => {
            indexar();
            enfocar(bExtras);
          });
        })
        .catch(() => { /* sin conexión */ });
    });
  }

  const bFav = marco.querySelector<HTMLElement>('[data-favorito]');
  if (bFav) {
    bFav.addEventListener('click', () => {
      // Antes estaba fijo en `true`: solo sabía añadir, nunca quitar, y el botón
      // no cambiaba, así que parecía que no hacía nada.
      // Se cambia en el sitio: repintar la ficha mandaba el foco a Reproducir.
      api
        .favorito(ficha.id, !esFavorita)
        .then(() => {
          esFavorita = !esFavorita;
          bFav.classList.toggle('activo', esFavorita);
          const rotulo = esFavorita ? 'Quitar de favoritos' : 'Añadir a favoritos';
          bFav.innerHTML = iconoAccion(esFavorita ? 'favoritoSi' : 'favorito') + '<span class="rotulo">' + rotulo + '</span>';
          bFav.setAttribute('aria-label', rotulo);
          avisoRapido(esFavorita ? 'Añadida a favoritos' : 'Quitada de favoritos');
        })
        .catch(() => aviso('No se pudo guardar'));
    });
  }

  const bWatch = marco.querySelector<HTMLElement>('[data-watchlist]');
  if (bWatch) {
    bWatch.addEventListener('click', () => {
      api
        .watchlistToggle(ficha.id, !enWatchlist)
        .then(() => {
          enWatchlist = !enWatchlist;
          bWatch.classList.toggle('activo', enWatchlist);
          const rotulo = enWatchlist ? 'Quitar de ver más tarde' : 'Ver más tarde';
          bWatch.innerHTML = iconoAccion(enWatchlist ? 'marcadorSi' : 'marcador') + '<span class="rotulo">' + rotulo + '</span>';
          bWatch.setAttribute('aria-label', rotulo);
          avisoRapido(enWatchlist ? 'Añadida a ver más tarde' : 'Quitada de ver más tarde');
        })
        .catch(() => aviso('No se pudo guardar'));
    });
  }

  /*
   * Las etiquetas de audio y subtítulos enseñan **lo que se va a oír y leer**:
   * la pista elegida (o la que se pondría sola) va marcada en ámbar, y si la
   * tele no la lee, se dice que se convertirá. Se pintan al abrir la ficha y
   * se repintan al elegir otra cosa en «Audio» o «Subtítulos».
   */
  const pintarChipsDePistas = (info: InfoReproduccion) => {
    const hueco = marco.querySelector<HTMLElement>('[data-chips-pistas]');
    if (!hueco || !ficheroPistasId) return;
    const propia = seleccion.fileId === ficheroPistasId;
    const deLaSerie = esSerie && seleccionSerie && seleccionSerie.itemId === ficha.id ? resolverSerie(info, seleccionSerie) : null;
    const guardadas = pistasGuardadas(info);
    const iAudio = propia ? seleccion.audio : guardadas.audio !== null ? guardadas.audio : deLaSerie ? deLaSerie.audio : pistaInicial(info.audio);
    const iSub = propia ? seleccion.subtitulo : guardadas.subtitulo !== null ? guardadas.subtitulo : deLaSerie ? deLaSerie.subtitulo : -1;
    const chip = (texto: string, elegida: boolean) =>
      '<span class="etiqueta-tec' + (elegida ? ' elegida' : '') + '">' + (elegida ? '\u25b6 ' : '') + esc(texto) + '</span>';
    let html = '';
    info.audio.forEach((a, i) => {
      if (i !== iAudio && i >= 3) return;
      html += chip(nombreAudio(a) + (a.compatible === false && i === iAudio ? ' \u00b7 se convertirá a DD+' : ''), i === iAudio);
    });
    const subsIncrustados = info.subtitles.filter((s) => s.source === 'embedded');
    const subsExternos = info.subtitles.filter((s) => s.source === 'external');
    const totalSubs = subsIncrustados.length + subsExternos.length;
    const subTexto = (() => {
      if (iSub === -1) {
        return totalSubs > 0 ? 'Subtítulos: Desactivados (' + totalSubs + ' disp.)' : 'Sin subtítulos';
      }
      if (iSub >= 0 && subsIncrustados[iSub]) {
        const s = subsIncrustados[iSub];
        return 'Subtítulos: ' + (s.title ? s.title + ' (' + idioma(s.language) + ')' : idioma(s.language) + (s.forced ? ' (forzados)' : ''));
      }
      if (iSub <= -10 && subsExternos[-(iSub + 10)]) {
        const s = subsExternos[-(iSub + 10)];
        return 'Subtítulos (SRT): ' + (s.title ? s.title : idioma(s.language) + (s.forced ? ' (forzados)' : ''));
      }
      return 'Sin subtítulos';
    })();
    html += chip(subTexto, iSub !== -1);
    hueco.innerHTML = html;
  };
  if (ficheroPistasId) api.pistas(ficheroPistasId).then(pintarChipsDePistas).catch(() => undefined);

  marco.querySelectorAll<HTMLElement>('[data-pistas]').forEach((el) => {
    el.addEventListener('click', () => {
      if (ficheroPistasId) void menuPistas(ficheroPistasId, el.getAttribute('data-pistas') === 'audio' ? 'audio' : 'subs', pintarChipsDePistas, esSerie ? ficha.id : undefined);
    });
  });

  marco.querySelectorAll<HTMLElement>('[data-persona]').forEach((el) => {
    el.addEventListener('click', () => void pantallaPersona(Number(el.getAttribute('data-persona')), () => void pantallaFicha(ficha.id, vengoDe, focoInicialId)));
  });

  if (esSerie && ficha.episodes) {
    const panelDetalleEpisodio = (ep: NonNullable<Ficha['episodes']>[number], elEp: HTMLElement) => {
      const teclasAntes = manejadorActual();
      const focoAntes = actual();
      const p = ficha.progress.filter((x) => x.episode_id === ep.id)[0];
      const pos = p ? p.position : 0;
      const esVisto = Boolean(p && p.watched);
      const totalSeg = (p && p.duration) || ep.duration || 0;
      const durMin = totalSeg > 0 ? Math.round(totalSeg / 60) + ' min' : '';
      const tieneProgreso = pos >= 45 && !esVisto;

      const capa = document.createElement('div');
      capa.className = 'capa';

      const urlFoto = ep.has_thumb ? imagen.episodio(ep.id, 480) : '';

      capa.innerHTML =
        '<div class="panel panel-detalle-ep">' +
        '<div class="detalle-ep-cabecera">' +
        (urlFoto ? '<div class="detalle-ep-foto-wrap"><img src="' + esc(urlFoto) + '" alt="" class="detalle-ep-foto" /></div>' : '') +
        '<div class="detalle-ep-info">' +
        '<div class="detalle-ep-sub">Temporada ' + ep.season + ' · Episodio ' + ep.episode + (durMin ? ' · ' + durMin : '') + '</div>' +
        '<h3 class="detalle-ep-titulo">' + esc(ep.title || 'Episodio ' + ep.episode) + '</h3>' +
        '<div class="detalle-ep-estado' + (esVisto ? ' visto' : '') + '">' + (esVisto ? '✓ Marcado como visto' : tieneProgreso ? 'En reproducción (' + reloj(Math.round(pos)) + ')' : 'Pendiente de ver') + '</div>' +
        '</div>' +
        '</div>' +
        (ep.plot ? '<div class="sinopsis-caja" data-sinopsis><div class="detalle-ep-sinopsis">' + esc(ep.plot) + '</div></div>' : '<div class="detalle-ep-sinopsis vacia">Sin sinopsis disponible para este episodio.</div>') +
        '<div class="detalle-ep-botones">' +
        '<button class="linea enfocado" data-nav data-ep-play>' + (tieneProgreso ? 'Reanudar desde ' + reloj(Math.round(pos)) : 'Reproducir') + '</button>' +
        (tieneProgreso || esVisto ? '<button class="linea" data-nav data-ep-inicio>Reproducir desde el inicio</button>' : '') +
        '<button class="linea" data-nav data-ep-toggle>' + (esVisto ? 'Marcar como no visto' : 'Marcar como visto') + '</button>' +
        '<button class="linea" data-nav data-ep-cerrar>Cerrar</button>' +
        '</div>' +
        '</div>';

      marco.appendChild(capa);
      const cajaPlot = capa.querySelector<HTMLElement>('[data-sinopsis]');
      if (cajaPlot && seCorta(cajaPlot.firstElementChild as HTMLElement)) {
        cajaPlot.setAttribute('data-nav', '');
        cajaPlot.setAttribute('role', 'button');
        cajaPlot.insertAdjacentHTML('beforeend', '<span class="sinopsis-ok">OK · leer entera</span>');
        cajaPlot.addEventListener('click', () => dialogoSinopsis({
          titulo: ep.title || 'Episodio ' + ep.episode,
          datos: [ficha.title, 'Temporada ' + ep.season + ' · Episodio ' + ep.episode].concat(durMin ? [durMin] : []),
          texto: ep.plot || '',
          pie: '',
          foto: ficha.has_poster ? imagen.poster(ficha.id, 500) : '',
        }));
      }
      indexar();

      const cerrar = () => {
        if (capa.parentElement) capa.parentElement.removeChild(capa);
        indexar();
        alPulsar(teclasAntes);
        if (focoAntes) enfocar(focoAntes);
      };

      const btnPlay = capa.querySelector<HTMLElement>('[data-ep-play]');
      const btnInicio = capa.querySelector<HTMLElement>('[data-ep-inicio]');
      const btnToggle = capa.querySelector<HTMLElement>('[data-ep-toggle]');
      const btnCerrar = capa.querySelector<HTMLElement>('[data-ep-cerrar]');

      if (btnPlay) {
        btnPlay.addEventListener('click', () => {
          cerrar();
          if (ep.file_id) abrir(ep.file_id, ep.id, tieneProgreso ? pos : 0);
        });
      }
      if (btnInicio) {
        btnInicio.addEventListener('click', () => {
          cerrar();
          if (ep.file_id) abrir(ep.file_id, ep.id, 0);
        });
      }
      if (btnToggle) {
        btnToggle.addEventListener('click', () => {
          const nuevoVisto = !esVisto;
          void api.marcarVista(ficha.id, nuevoVisto, ep.id).then(() => {
            prepararLaVuelta();
            let prog = ficha.progress.filter((x) => x.episode_id === ep.id)[0];
            if (prog) {
              prog.watched = nuevoVisto ? 1 : 0;
              if (!nuevoVisto) prog.position = 0;
            } else {
              ficha.progress.push({ episode_id: ep.id, position: 0, duration: ep.duration, watched: nuevoVisto ? 1 : 0 });
            }
            if (nuevoVisto) {
              elEp.classList.add('vista');
              if (!elEp.querySelector('.ep-visto')) {
                const imgWrap = elEp.querySelector('.ep-imagen');
                if (imgWrap) imgWrap.insertAdjacentHTML('beforeend', '<span class="ep-visto" title="Visto">✓</span>');
              }
              const pBar = elEp.querySelector('.progreso');
              if (pBar && pBar.parentElement) pBar.parentElement.removeChild(pBar);
            } else {
              elEp.classList.remove('vista');
              const check = elEp.querySelector('.ep-visto');
              if (check && check.parentElement) check.parentElement.removeChild(check);
            }
            aviso(nuevoVisto ? 'Episodio marcado como visto' : 'Episodio marcado como pendiente');
            cerrar();
          }).catch((err) => {
            aviso('Error al actualizar: ' + ((err as Error).message || 'desconocido'));
          });
        });
      }
      if (btnCerrar) btnCerrar.addEventListener('click', cerrar);

      enfocar(btnPlay || btnCerrar);
      alPulsar((tecla) => {
        if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
          cerrar();
          return true;
        }
        return false;
      });
    };

    let temporadaPintada: number | null = null;
    const pintarEpisodios = (temporada: number) => {
      const caja = marco.querySelector<HTMLElement>('[data-lista-episodios]');
      if (!caja) return;
      const deLaTemporada = ficha.sin_temporadas
        ? ficha.episodes!.filter((e) => e.file_id)
        : ficha.episodes!.filter((e) => e.season === temporada && e.file_id);

      caja.innerHTML =
        '<div class="pista-episodios">' + deLaTemporada
        .map((e) => {
          const p = ficha.progress.filter((x) => x.episode_id === e.id)[0];
          const total = (p && p.duration) || e.duration || 0;
          const pct = p && !p.watched && total ? Math.min(100, (p.position / total) * 100) : 0;
          const durMin = total > 0 ? Math.round(total / 60) + ' min' : '';
          const esVisto = p && p.watched;
          return (
            '<div class="episodio' + (esVisto ? ' vista' : '') + '" data-nav data-file="' + e.file_id + '" data-ep="' + e.id + '">' +
            '<div class="ep-imagen">' +
            (e.has_thumb ? '<img data-src="' + imagen.episodio(e.id, 320) + '" alt="">' : '') +
            '<span class="ep-num">' + (ficha.sin_temporadas ? e.season + 'x' + e.episode : 'E' + e.episode) + '</span>' +
            (durMin ? '<span class="ep-duracion">' + esc(durMin) + '</span>' : '') +
            (esVisto ? '<span class="ep-visto" title="Visto">✓</span>' : '') +
            (pct > 1 ? '<div class="progreso"><i style="width:' + pct.toFixed(0) + '%"></i></div>' : '') +
            '</div>' +
            '<div class="ep-titulo">' + esc(e.title || 'Episodio ' + e.episode) + '</div>' +
            '</div>'
          );
        })
        .join('') + '</div>';
      dibujarEpisodiosCerca(caja.firstElementChild as HTMLElement, 0);
      observarImagenes();

      caja.querySelectorAll<HTMLElement>('.episodio').forEach((el) => {
        const epId = Number(el.getAttribute('data-ep'));
        const epObj = ficha.episodes?.find((x) => x.id === epId);

        el.addEventListener('abrir-detalle', () => {
          if (epObj) panelDetalleEpisodio(epObj, el);
        });

        el.addEventListener('click', () => {
          if (epObj) panelDetalleEpisodio(epObj, el);
        });
      });

      if (!ficha.sin_temporadas) {
        marco.querySelectorAll<HTMLElement>('[data-temporada]').forEach((el) => {
          if (Number(el.getAttribute('data-temporada')) === temporada) el.classList.add('activa');
          else el.classList.remove('activa');
        });
      }
      ajustarListaEpisodios(caja);
      indexar();
      // Al cambiar de temporada los episodios entran por el lado hacia el que se va.
      if (temporadaPintada !== null && temporadaPintada !== temporada && conMovimiento()) {
        const lado = temporada > temporadaPintada ? 70 : -70;
        caja.animate([
          { opacity: 0, transform: 'translateX(' + lado + 'px)' },
          { opacity: 1, transform: 'translateX(0px)' },
        ], { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      }
      temporadaPintada = temporada;
    };

    // El logo carga despues de pintar y empuja todo lo de debajo: la ventana de
    // la lista y las posiciones del indice se tomaron con la ficha mas corta.
    const logo = marco.querySelector<HTMLImageElement>('.ficha-logo');
    if (logo && !logo.complete) {
      logo.addEventListener('load', () => {
        const caja = marco.querySelector<HTMLElement>('[data-lista-episodios]');
        if (caja) ajustarListaEpisodios(caja);
        indexar();
      });
    }

    if (ficha.sin_temporadas) {
      pintarEpisodios(0);
    } else {
      marco.querySelectorAll<HTMLElement>('[data-temporada]').forEach((el) => {
        el.addEventListener('click', () => pintarEpisodios(Number(el.getAttribute('data-temporada'))));
      });
      pintarEpisodios(ficha.nextUp ? ficha.nextUp.season : Number(marco.querySelector<HTMLElement>('[data-temporada]')!.getAttribute('data-temporada')));
    }
  }

  /*
   * El foco empieza en «Reproducir» (o «Reanudar»); en una serie, en el
   * episodio que toca ver. Antes apuntaba a una clase que no existía y caía
   * en la primera cosa navegable de la página: el «Inicio» del menú.
   */
  /*
   * «También en tu suscripción», sin bloquear la ficha: si el lote todavía no
   * ha pasado por este título no sale nada, y ya está. El botón abre la app de
   * la plataforma —no se puede reproducir aquí, va cifrada— y solo se ofrece si
   * esa app está instalada de verdad, según `getAppsInfo()`.
   */
  void api
    .dondeVer(id)
    .then((d) => {
      const hueco = marco.querySelector<HTMLElement>('[data-donde-ver]');
      if (!hueco || !d.suscripcion.length) return;
      hueco.innerHTML =
        '<div class="donde-ver"><span class="donde-ver-texto">También en:</span>' +
        d.suscripcion
          .map((p) => {
            const app = idDeApp(p.clave);
            return app
              ? '<button class="boton donde-ver-app" data-nav data-abrir-app="' + p.clave + '">' + esc(p.nombre) + '</button>'
              : '<span class="donde-ver-chip">' + esc(p.nombre) + '</span>';
          })
          .join('') +
        '</div>';
      hueco.querySelectorAll<HTMLElement>('[data-abrir-app]').forEach((el) => {
        el.addEventListener('click', () => {
          if (!abrirApp(el.getAttribute('data-abrir-app') || '')) aviso('No se pudo abrir la aplicación');
        });
      });
      indexar();
    })
    .catch(() => undefined);

  /*
   * «Tráiler» solo si TMDb tiene alguno: se pregunta después de pintar para
   * no retrasar la ficha. En una serie, al pulsarlo se pide el de la
   * temporada elegida (el servidor da el de la serie si esa no tiene).
   */
  void api
    .trailer(id)
    .then((r) => {
      const acciones = marco.querySelector<HTMLElement>('.ficha .acciones');
      if (!r.trailer || !acciones || acciones.querySelector('[data-trailer]')) return;
      const molde = document.createElement('div');
      molde.innerHTML = botonIcono('data-trailer', 'trailer', 'Tráiler');
      const boton = molde.firstChild as HTMLElement;
      acciones.insertBefore(boton, acciones.querySelector('[data-extras], [data-vista]'));
      boton.addEventListener('click', () => {
        const activa = marco.querySelector<HTMLElement>('.temporada.activa');
        const temporada = esSerie && activa ? Number(activa.getAttribute('data-temporada')) : undefined;
        api
          .trailer(id, temporada)
          .then((t) => { if (t.trailer) verTrailer(t.trailer.youtube); })
          .catch(() => aviso('No se pudo cargar el tráiler'));
      });
      indexar();
    })
    .catch(() => undefined);

  void api
    .resenas(id)
    .then((r) => {
      const hueco = marco.querySelector<HTMLElement>('[data-bloque-resenas]');
      if (!hueco || !r.items || !r.items.length) return;
      hueco.innerHTML =
        '<div class="resenas fila" data-bloque><h3>Reseñas</h3><div class="carrusel" data-carrusel><div class="pista">' +
        r.items
          .map(
            (res) =>
              '<div class="tarjeta-resena" data-nav data-resena>' +
              '<div class="resena-cabecera"><span class="resena-autor">' +
              esc(res.autor) +
              '</span>' +
              (res.valor ? '<span class="nota">★ ' + res.valor.toFixed(1) + '</span>' : '') +
              '</div><div class="resena-cuerpo">' +
              esc(res.contenido) +
              '</div>' +
              (res.pie ? '<div class="resena-pie">' + esc(res.pie) + '</div>' : '') +
              '</div>',
          )
          .join('') +
        // Faltaba este cierre: el resultado de la línea siguiente (undefined)
        // acababa pintado como texto y los clics se conectaban antes de que
        // existieran las tarjetas, así que no se podía abrir ninguna.
        '</div></div></div>';
      hueco.querySelectorAll<HTMLElement>('[data-resena]').forEach((el, idx) => {
        el.addEventListener('click', () => {
          const res = r.items[idx];
          if (res) dialogoResena(res.autor, NOMBRE_FUENTE[res.fuente] || '', res.contenido + (res.pie ? '\n\n' + res.pie : ''));
        });
      });
      indexar();
    })
    .catch(() => undefined);

  if (ficha.extras_count && ficha.extras_count > 0) {
    void api
      .extras(ficha.id)
      .then((r) => {
        const hueco = marco.querySelector<HTMLElement>('[data-bloque-extras]');
        if (!hueco || !r.extras || !r.extras.length) return;
        const extras = r.extras;
        hueco.innerHTML =
          '<div class="extras-fila fila" data-bloque><h3>Material adicional y Extras (' + extras.length + ')</h3><div class="carrusel" data-carrusel><div class="pista">' +
          extras
            .map((e) => {
              const dur = e.duration ? minutos(e.duration) : '';
              const pct = e.duration ? Math.min(100, (puntoExtra(e) / e.duration) * 100) : 0;
              return (
                '<div class="tarjeta-extra" data-nav data-extra="' + e.id + '">' +
                '<div class="extra-foto">' +
                '<img data-src="' + imagen.extra(e.id) + '" alt="">' +
                '<span class="badge-tipo">' + esc(e.tipo) + '</span>' +
                (dur ? '<span class="badge-dur">' + esc(dur) + '</span>' : '') +
                (pct > 1 ? '<div class="progreso"><i style="width:' + pct.toFixed(0) + '%"></i></div>' : '') +
                '</div>' +
                '<div class="nombre">' + esc(e.titulo) + '</div>' +
                (e.grupo ? '<div class="sub">' + esc(e.grupo) + '</div>' : '') +
                '</div>'
              );
            })
            .join('') +
          '</div></div></div>';
        hueco.querySelectorAll<HTMLElement>('[data-extra]').forEach((el) => {
          const idExtra = Number(el.getAttribute('data-extra'));
          const elExtra = extras.find((x) => x.id === idExtra);
          if (elExtra) {
            el.addEventListener('click', () => {
              verExtra(ficha, elExtra, volverAqui);
            });
          }
        });
        indexar();
        observarImagenes();
        const visto = extraAlVolver ? hueco.querySelector<HTMLElement>('[data-extra="' + extraAlVolver + '"]') : null;
        ponerExtraAlVolver(0);
        if (visto) enfocar(visto);
      })
      .catch(() => undefined);
  }

  const tarjetaDeAntes = focoInicialId ? marco.querySelector<HTMLElement>('.tarjeta[data-id="' + focoInicialId + '"]') : null;
  const episodioQueToca = ficha.nextUp
    ? marco.querySelector<HTMLElement>('[data-ep="' + ficha.nextUp.id + '"]')
    : null;
  enfocar(
    tarjetaDeAntes ||
      (esSerie ? episodioQueToca || marco.querySelector<HTMLElement>('[data-lista-episodios] [data-nav]') : null) ||
      marco.querySelector<HTMLElement>('.acciones [data-nav]') ||
      marco.querySelector<HTMLElement>('.ficha [data-nav]'),
  );
  alPulsar((tecla) => {
    if (tecla === TECLA.REPRODUCIR || tecla === TECLA.PLAY_PAUSA) {
      const foco = actual();
      if (foco && foco.classList.contains('episodio')) {
        const epId = Number(foco.getAttribute('data-ep'));
        const fileId = Number(foco.getAttribute('data-file'));
        const p = ficha.progress.filter((x) => x.episode_id === epId)[0];
        abrir(fileId, epId, p && !p.watched ? p.position : 0);
        return true;
      }
      if (!esSerie && fichero) {
        abrir(fichero.id, null, reanudar);
        return true;
      }
      if (esSerie && ficha.nextUp) {
        const ep = (ficha.episodes || []).find((e) => e.id === ficha.nextUp!.id);
        if (ep && ep.file_id) {
          const p = ficha.progress.filter((x) => x.episode_id === ep.id)[0];
          abrir(ep.file_id, ep.id, p && !p.watched && p.position >= 45 ? p.position : 0);
          return true;
        }
      }
    }
    if (tecla === TECLA.INFO) {
      const foco = actual();
      if (foco && foco.classList.contains('episodio')) {
        foco.dispatchEvent(new CustomEvent('abrir-detalle'));
        return true;
      }
    }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      // A la pantalla de la que se vino, con su sitio; solo si no hay de dónde,
      // a la portada.
      ponerCartelDeVuelta({ id: ficha.id, hasta: Date.now() + 1500 });
      if (apartada && apartada.reabrir === vengoDe) { volverALista(apartada); return true; }
      const irse = () => {
        if (turno !== turnoPantalla) return;
        if (vengoDe) vengoDe();
        else void pantallaPortada();
      };
      const cuerpoAhora = marco.querySelector<HTMLElement>('.contenido');
      if (!conMovimiento() || !cuerpoAhora) { irse(); return true; }
      // La ficha se apaga nada más pulsar, y solo entonces se monta la pantalla de antes: si no, mientras se montaba no se
      // veía ninguna reacción a la tecla.
      alPulsar(() => true);
      cuerpoAhora.classList.add('saliendo');
      let ido = false;
      const una = () => { if (!ido) { ido = true; irse(); } };
      requestAnimationFrame(() => requestAnimationFrame(una));
      window.setTimeout(una, 150);
      return true;
    }
    return false;
  });
  // Con la ficha ya quieta, se pide lo que hará falta para volver.
  window.setTimeout(() => { if (turno === turnoPantalla) prepararLaVuelta(); }, 900);
}
