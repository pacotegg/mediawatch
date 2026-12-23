/** La edición física en 3D a pantalla completa. */
import { type Ficha, imagen } from './api.ts';
import { manejadorActual, actual, alPulsar, enfocar, TECLA } from './nav.ts';
import { esc, marco } from './comun.ts';
import { disposicionCanales, nombreCodecAudio } from './pistas.ts';

/** Formato de la edición física por la resolución real del mejor fichero: antes un DVD de 480p salía como Blu-ray. */
export function formatoFisico(ficha: Ficha): string {
  if ((ficha.tags || []).indexOf('4K') >= 0) return '4K ULTRA HD';
  const alto = ficha.files.reduce((m, f) => Math.max(m, f.height || 0), 0);
  const ancho = ficha.files.reduce((m, f) => Math.max(m, f.width || 0), 0);
  if (alto >= 1000 || ancho >= 1800) return 'BLU-RAY 1080P';
  if (alto >= 700 || ancho >= 1200) return 'HD 720P';
  return alto > 0 ? 'DVD' : 'BLU-RAY';
}

/** Modal inmersivo a pantalla completa para admirar la edición física coleccionista en la TV. */
export function dialogoEdicionColeccionista(ficha: Ficha, elOrigen?: HTMLElement | null) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  let rotacionY = -8;
  let deltaX = 0;
  let deltaY = 0;
  let escalaInicial = 0.42;
  if (elOrigen) {
    const rect = elOrigen.getBoundingClientRect();
    const centroX = rect.left + rect.width / 2;
    const centroY = rect.top + rect.height / 2;
    deltaX = Math.round(centroX - 1920 / 2);
    deltaY = Math.round(centroY - 1080 / 2);
    escalaInicial = Math.max(0.35, Math.min(0.55, rect.width / 860));
  }

  const es4k = (ficha.tags || []).indexOf('4K') >= 0;
  const chips: string[] = [];
  const formato = formatoFisico(ficha);
  chips.push(formato);
  const hdrTag = (ficha.tags || []).find((t) => t.indexOf('HDR') === 0 || t === 'DV');
  if (hdrTag) chips.push(hdrTag);
  const audioTag = (ficha.tags || []).find((t) => t === 'Atmos' || t === 'DTS-HD' || t === 'TrueHD' || t === '5.1' || t === '7.1');
  if (audioTag) chips.push(audioTag);
  // Se redondea el total antes de partirlo: con 119,6 min salía «1h 60m».
  const minutosTotales = ficha.runtime ? Math.round(ficha.runtime) : 0;
  if (minutosTotales) {
    const horas = Math.floor(minutosTotales / 60);
    const mins = minutosTotales % 60;
    chips.push(horas > 0 ? horas + 'h ' + mins + 'm' : mins + 'm');
  }

  /*
   * Libreto de la hoja de dentro: lo que se vería impreso en el interior de una edición de coleccionista. Todo sale de la
   * ficha que ya está cargada; lo que falte, no se pinta.
   */
  const nombresDe = (rol: string, tope: number) =>
    (ficha.cast || []).filter((p) => p.role === rol).slice(0, tope).map((p) => p.name).join(', ');
  const direccion = nombresDe('director', 2);
  const reparto = nombresDe('actor', 6);
  const generos = (ficha.genres || []).slice(0, 3).join(', ');
  const estudio = ficha.studio || '';
  const fichaVideo = ficha.files.filter((f) => f.id !== undefined && f.height).sort((a, b) => (b.height || 0) - (a.height || 0))[0];
  const textoVideo = fichaVideo
    ? (fichaVideo.width || '?') + '×' + fichaVideo.height + (fichaVideo.video_codec ? ' ' + fichaVideo.video_codec.toUpperCase() : '') + (fichaVideo.hdr ? ' · ' + fichaVideo.hdr : '')
    : '';
  // Los nombres de las pistas del mejor fichero, limpios y sin repetir (dos pistas iguales en idiomas distintos salen una vez).
  // Atmos y más canales primero: con las dos primeras en el orden del fichero, un Atmos que fuera tercero no salía.
  const nombresAudio: string[] = [];
  const conAtmos = (c: string | null) => /atmos|joc/i.test(c || '');
  ((fichaVideo && fichaVideo.audio) || []).slice()
    .sort((a, b) => (conAtmos(b.codec) ? 1 : 0) - (conAtmos(a.codec) ? 1 : 0) || (b.channels || 0) - (a.channels || 0))
    .forEach((a: { codec: string | null; channels: number | null }) => {
      const t = (nombreCodecAudio(a.codec, false) + ' ' + disposicionCanales(a.channels)).trim();
      if (t && nombresAudio.indexOf(t) < 0) nombresAudio.push(t);
    });
  const textoAudio = nombresAudio.slice(0, 2).join(' · ');
  const idiomasSubs: string[] = [];
  ((fichaVideo && fichaVideo.subtitles) || []).forEach((st: { language: string | null }) => {
    const l = (st.language || '').toUpperCase();
    if (l && idiomasSubs.indexOf(l) < 0) idiomasSubs.push(l);
  });
  const textoSubs = idiomasSubs.slice(0, 4).join(', ');
  const fila = (clave: string, valor: string) =>
    valor ? '<div class="libreto-fila"><b>' + clave + '</b><span>' + esc(valor) + '</span></div>' : '';

  const marcaFormato = '<div class="estuche-lomo-sup-tv' + (es4k ? ' es-4k' : '') + '" style="height: 28px;">' +
    '<span class="estuche-lomo-texto-tv" style="font-size: 12px;">' + (es4k ? '4K ULTRA HD' : formato === 'DVD' ? 'DVD' : 'Blu-ray') + '</span></div>';

  const capa = document.createElement('div');
  capa.className = 'capa capa-coleccionista preparando';
  capa.style.setProperty('--origen-x', deltaX + 'px');
  capa.style.setProperty('--origen-y', deltaY + 'px');
  capa.style.setProperty('--escala-inicial', String(escalaInicial));
  capa.innerHTML =
    // Una sola imagen pequeña para el fondo y la bandeja: ampliada a pantalla ya sale suave, sin `filter: blur` sobre
    // 1920x1080 (caro en la tele) y sin pedir dos tamaños del mismo fondo.
    (ficha.has_fanart ? '<img class="coleccionista-fondo-pantalla" src="' + imagen.fondo(ficha.id, 640) + '" alt="">' : '') +
    '<div class="coleccionista-escenario">' +
    '<div class="coleccionista-estuche animando-apertura" style="--rot-y: ' + rotacionY + 'deg;">' +
    '<div class="coleccionista-libro">' +
    // Hoja izquierda: la tapa. Cerrada, está girada 180° sobre la bandeja con la carátula a la vista; al abrirse pasa a la
    // izquierda y enseña el libreto. Dos caras, cada una oculta cuando mira hacia atrás: sin eso, la carátula se veía en espejo
    // mientras giraba.
    '<div class="coleccionista-pagina">' +
    '<div class="coleccionista-tapa">' +
    '<div class="cara cara-exterior">' + marcaFormato +
    '<img src="' + imagen.poster(ficha.id, 1000) + '" alt="' + esc(ficha.title) + '">' +
    '<div class="estuche-brillo-tv"></div><div class="estuche-haz-luz-tv"></div></div>' +
    '<div class="cara cara-interior">' +
    // Sin «TVWATCH ARCHIVE» (28/10/2026): el año va pegado al título y, si no cabe, baja solo a la línea siguiente.
    '<div class="libreto-titulo">' + esc(ficha.title) + (ficha.year ? ' <small>' + esc(String(ficha.year)) + '</small>' : '') + '</div>' +
    (ficha.tagline ? '<div class="libreto-eslogan">«' + esc(ficha.tagline) + '»</div>' : '') +
    fila('Dirección', direccion) + fila('Reparto', reparto) + fila('Género', generos) +
    fila('Estudio', estudio) +
    '<div class="libreto-tecnica">' + fila('Vídeo', textoVideo) + fila('Audio', textoAudio) + fila('Subtítulos', textoSubs) +
    fila('Duración', minutosTotales ? Math.floor(minutosTotales / 60) + ' h ' + (minutosTotales % 60) + ' min' : '') + '</div>' +
    '</div>' +
    '</div>' +
    '</div>' +
    // Bisagra central
    '<div class="coleccionista-lomo-bisagra"></div>' +
    // Hoja derecha: bandeja con el disco
    '<div class="coleccionista-bandeja">' +
    // Se destapa al ritmo de la tapa (ver .coleccionista-destapado en app.css).
    '<div class="coleccionista-destapado"><div class="coleccionista-destapado-dentro">' +
    (ficha.has_fanart ? '<img class="coleccionista-bandeja-fondo" src="' + imagen.fondo(ficha.id, 640) + '" alt="">' : '') +
    '<div class="coleccionista-bandeja-circulo"></div>' +
    (ficha.has_discart
      ? '<img class="coleccionista-disco" src="' + imagen.disco(ficha.id, 800) + '" alt="Disco ' + esc(ficha.title) + '">'
      : '<img class="coleccionista-disco" src="' + imagen.poster(ficha.id, 800) + '" style="border-radius:50%; object-fit:cover;" alt="Disco">') +
    '<div class="coleccionista-reflejo"></div>' +
    '<div class="coleccionista-pivote"></div>' +
    '</div></div>' +
    '</div>' +
    '</div>' +
    '</div>' +
    '</div>' +
    '<div class="coleccionista-info">' +
    '<div class="coleccionista-chips">' +
    chips.map((c) => '<span class="coleccionista-chip' + (c.indexOf('4K') >= 0 ? ' dorado' : '') + '">' + esc(c) + '</span>').join('') +
    '</div>' +
    '<div class="coleccionista-ayuda">◀ ▶ Inclinar perspectiva 3D · Enter o Volver para cerrar</div>' +
    '</div>';

  marco.appendChild(capa);

  const estuche = capa.querySelector<HTMLElement>('.coleccionista-estuche')!;
  let abierto = false;

  // El giro con las flechas sigue al objetivo fotograma a fotograma (requestAnimationFrame) en vez de con una transición
  // CSS: cada pulsación reiniciaba la transición de 0,5 s y, con la tecla mantenida, avanzaba a tirones y muy despacio.
  let rotacionVista = rotacionY;
  let giroPendiente = 0;
  let ultimoFotograma = 0;
  const actualizarPerspectiva = () => {
    estuche.style.transform = 'translate(0, 0) scale(1) rotateY(' + rotacionVista.toFixed(2) + 'deg) rotateX(2deg)';
  };
  const pasoGiro = (ahora: number) => {
    const dt = ultimoFotograma ? Math.min(64, ahora - ultimoFotograma) : 16.7;
    ultimoFotograma = ahora;
    const falta = rotacionY - rotacionVista;
    if (Math.abs(falta) < 0.05) {
      rotacionVista = rotacionY;
      actualizarPerspectiva();
      giroPendiente = 0;
      ultimoFotograma = 0;
      return;
    }
    // ~90 % del camino en 160 ms, independiente de los fotogramas por segundo de la tele.
    rotacionVista += falta * (1 - Math.pow(0.75, dt / 16.7));
    actualizarPerspectiva();
    giroPendiente = window.requestAnimationFrame(pasoGiro);
  };

  // Al acabar la apertura (vuelo, tapa y disco: 2,1 s; ver app.css) se suelta la clase: la tapa y el libro ya están en
  // su sitio definitivo, el transform en línea deja inclinar con las flechas sin que la animación lo pise, y `abierto`
  // arranca el movimiento de reposo (la caja flota; el disco se queda quieto).
  let temporizadorApertura = 0;
  let cerrando = false;
  const arrancar = () => {
    if (cerrando || !capa.classList.contains('preparando')) return;
    capa.classList.remove('preparando');
    temporizadorApertura = window.setTimeout(() => {
      estuche.classList.remove('animando-apertura');
      estuche.classList.add('abierto');
      abierto = true;
      rotacionVista = rotacionY;
      actualizarPerspectiva();
    }, 2150);
  };
  // La apertura espera a tener las imágenes decodificadas (carátula de 1000 px, disco de 800), con un tope de 0,4 s:
  // decodificarlas a mitad del vuelo era lo que daba el tirón.
  const decodificando = Array.prototype.slice.call(capa.querySelectorAll('img')).map((img: HTMLImageElement) =>
    img.decode ? img.decode().catch(() => undefined) : Promise.resolve());
  void Promise.all(decodificando).then(arrancar);
  window.setTimeout(arrancar, 400);

  const cerrar = () => {
    if (cerrando) return;
    cerrando = true;
    window.clearTimeout(temporizadorApertura);
    if (giroPendiente) window.cancelAnimationFrame(giroPendiente);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
    capa.classList.remove('preparando');
    capa.classList.add('cerrando');
    window.setTimeout(() => { if (capa.parentElement) capa.parentElement.removeChild(capa); }, 270);
  };

  alPulsar((tecla) => {
    if (tecla === TECLA.IZQUIERDA || tecla === TECLA.DERECHA) {
      // Antes de que termine la apertura, la animación manda: tocar el transform ahora lo haría saltar.
      if (!abierto) return true;
      rotacionY = tecla === TECLA.IZQUIERDA ? Math.max(-35, rotacionY - 12) : Math.min(35, rotacionY + 12);
      if (!giroPendiente) giroPendiente = window.requestAnimationFrame(pasoGiro);
      return true;
    }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.ENTRAR) {
      cerrar();
      return true;
    }
    return true;
  });
}
