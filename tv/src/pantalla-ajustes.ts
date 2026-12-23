/** La pantalla de Ajustes. */
import { servidor, api, olvidarToken, token, imagen } from './api.ts';
import { ajustes, guardarAjustes, type Rendimiento } from './ajustes.ts';
import { tr, t } from './i18n.ts';
import { indexar, enfocar, alEnfocar, alPulsar, TECLA, actual, manejadorActual } from './nav.ts';
import { aviso, avisoRapido, esc, icono, infoPlataforma, marco } from './comun.ts';
import {
  atrasHaciaMenu, bibliotecas, destinosBase, pintar, ponerPortadaGuardada, portadaGuardada, soyAdmin,
} from './menu.ts';
import { pantallaConexion, pantallaServidor } from './conexion.ts';
import { VERSION_APP } from './main.ts';

function grupo(titulo: string, ayuda: string, cuerpo: string): string {
  return (
    '<div class="grupo" data-bloque><h2>' + esc(titulo) + '</h2>' +
    (ayuda ? '<p class="pista-ayuda">' + esc(ayuda) + '</p>' : '') +
    cuerpo + '</div>'
  );
}

type Opcion = { valor: string | number; texto: string };

function elecciones(campo: string, opciones: Opcion[], valorActual: string | number): string {
  return (
    '<div class="opciones">' +
    opciones
      .map(function (o: Opcion) {
        return (
          '<button class="eleccion' + (o.valor === valorActual ? ' activa' : '') + '" data-nav ' +
          'data-campo="' + campo + '" data-valor="' + o.valor + '">' + esc(o.texto) + '</button>'
        );
      })
      .join('') +
    '</div>'
  );
}

/** Qué campo se acaba de tocar, para reenfocarlo si hiciera falta. */
let focoAjustesDespues: string | null = null;

export function pantallaAjustes(pestanaInicial?: string) {
  const a = ajustes();

  const siNo = (campo: string, activo: boolean, es: string, en: string) =>
    elecciones(campo, [
      { valor: 'si', texto: tr(es + ': sí', en + ': on') },
      { valor: 'no', texto: tr(es + ': no', en + ': off') },
    ], activo ? 'si' : 'no');

  const pestanas = [
    { id: 'reproduccion', titulo: tr('Reproducción', 'Playback') },
    { id: 'audio-subs', titulo: tr('Audio y subtítulos', 'Audio & subtitles') },
    { id: 'pantalla', titulo: tr('Pantalla e interfaz', 'Display & interface') },
  ];
  if (soyAdmin) {
    pestanas.push({ id: 'mantenimiento', titulo: tr('Mantenimiento', 'Maintenance') });
  }
  pestanas.push({ id: 'sistema', titulo: tr('Sistema', 'System') });

  let pestanaActivaId = pestanas[0].id;
  if (pestanaInicial && pestanas.some((p) => p.id === pestanaInicial)) {
    pestanaActivaId = pestanaInicial;
  } else if (focoAjustesDespues) {
    if (['reanudar', 'saltoCorto', 'saltoLargo', 'horaDeFin', 'modoMaraton', 'saltarCabecera'].indexOf(focoAjustesDespues) >= 0) {
      pestanaActivaId = 'reproduccion';
    } else if (['modoAudio', 'passthroughAvanzado', 'tamanoSubtitulos', 'fondoSubtitulos'].indexOf(focoAjustesDespues) >= 0) {
      pestanaActivaId = 'audio-subs';
    } else if (['heroeRotar', 'heroeSegundos', 'sintoniaFicha', 'estuche3D', 'salvaMenu', 'salvaPausa', 'rendimiento', 'idiomaInterfaz'].indexOf(focoAjustesDespues) >= 0) {
      pestanaActivaId = 'pantalla';
    } else if (focoAjustesDespues === 'informes') {
      pestanaActivaId = 'sistema';
    }
  }

  const cabeceraTabs =
    '<div class="ajustes-cabecera">' +
    '<h1 class="titulo-pantalla">' + esc(t('settings')) + '</h1>' +
    '<div class="ajustes-pestanas" role="tablist">' +
    pestanas
      .map(function (p) {
        return (
          '<button class="pestana-ajustes' + (p.id === pestanaActivaId ? ' activa' : '') + '" data-nav data-pestana="' + p.id + '">' +
          esc(p.titulo) +
          '</button>'
        );
      })
      .join('') +
    '</div></div>';

  const panelReproduccion =
    '<div class="panel-ajustes' + (pestanaActivaId === 'reproduccion' ? '' : ' oculto') + '" data-panel="reproduccion">' +
    grupo(tr('Reproducción', 'Playback'), tr('Dónde empieza, cuánto salta cada flecha y si encadena episodios.', 'Where it starts, how far each arrow jumps and whether episodes chain.'),
      elecciones('reanudar', [{ valor: 'si', texto: tr('Reanudar donde lo dejé', 'Resume where I left off') }, { valor: 'no', texto: tr('Empezar de cero', 'Start over') }], a.reanudar ? 'si' : 'no') +
      elecciones('saltoCorto', [10, 15, 30].map(function (n: number) { return { valor: n, texto: tr('Atrás ', 'Back ') + n + ' s' }; }), a.saltoCorto) +
      elecciones('saltoLargo', [30, 60, 120].map(function (n: number) { return { valor: n, texto: tr('Adelante ', 'Forward ') + n + ' s' }; }), a.saltoLargo) +
      elecciones('horaDeFin', [{ valor: 'si', texto: tr('Mostrar «termina a las…»', 'Show «ends at…»') }, { valor: 'no', texto: tr('Solo lo que queda', 'Time left only') }], a.horaDeFin ? 'si' : 'no') +
      siNo('modoMaraton', a.modoMaraton, 'Modo maratón (salta cabecera y resumen al encadenar episodios)', 'Binge mode (skips intro and recap when chaining episodes)'),
    ) +
    grupo(tr('Saltar cabecera y créditos', 'Skip intro and credits'), tr('Muestra el botón para saltar la cabecera de las series y los créditos finales.', 'Shows the button to skip series intros and end credits.'),
      elecciones('saltarCabecera', [{ valor: 'si', texto: tr('Ofrecer saltar', 'Offer to skip') }, { valor: 'no', texto: tr('No ofrecer', "Don't offer") }], a.saltarCabecera ? 'si' : 'no'),
    ) +
    '</div>';

  const panelAudioSubs =
    '<div class="panel-ajustes' + (pestanaActivaId === 'audio-subs' ? '' : ' oculto') + '" data-panel="audio-subs">' +
    grupo(
      tr('Audio', 'Audio'),
      tr('Lo normal deja la pista intacta y la barra recibe el Atmos tal cual. Los otros dos modos obligan a recodificar el audio a DD+, así que se pierde el Atmos: úsalos solo cuando hagan falta.',
        'Original keeps the track untouched and the soundbar gets Atmos as is. The other two modes re-encode the audio to DD+, so Atmos is lost: use them only when needed.'),
      elecciones('modoAudio', [
        { valor: 'normal', texto: tr('Original', 'Original') },
        { valor: 'night', texto: tr('Volumen nocturno', 'Night mode') },
        { valor: 'dialogue', texto: tr('Voces claras', 'Clear voice') },
      ], a.modoAudio) +
      siNo('passthroughAvanzado', a.passthroughAvanzado, 'Passthrough avanzado (DTS / TrueHD)', 'Advanced passthrough (DTS / TrueHD)') +
      '<p class="dato">' + tr('Paso directo a la barra de sonido por eARC sin transcodificar a DD+. Requiere que la barra/receptor decodifique DTS/TrueHD o habrá silencio.', 'Direct passthrough to soundbar via eARC without transcoding to DD+. Requires soundbar/receiver to decode DTS/TrueHD or there will be silence.') + '</p>',
    ) +
    grupo(tr('Subtítulos', 'Subtitles'), tr('Los pinta la aplicación a partir de los que van dentro del vídeo: nunca se queman.', 'Drawn by the app from the tracks inside the video: never burned in.'),
      elecciones('tamanoSubtitulos', [
        { valor: 80, texto: tr('Pequeños', 'Small') }, { valor: 100, texto: tr('Normales', 'Normal') },
        { valor: 125, texto: tr('Grandes', 'Large') }, { valor: 150, texto: tr('Enormes', 'Huge') },
      ], a.tamanoSubtitulos) +
      elecciones('fondoSubtitulos', [
        { valor: 'sombra', texto: tr('Con sombra', 'Shadow') }, { valor: 'caja', texto: tr('Sobre caja negra', 'Black box') },
      ], a.fondoSubtitulos) +
      '<button class="boton" data-nav data-posicion-subs>' + tr('Ajustar la altura…', 'Adjust height…') + '</button>',
    ) +
    '</div>';

  const panelPantalla =
    '<div class="panel-ajustes' + (pestanaActivaId === 'pantalla' ? '' : ' oculto') + '" data-panel="pantalla">' +
    grupo(tr('Portada', 'Home screen'), tr('Rotación y tiempo de las carátulas destacadas de la portada.', 'Rotation and delay of featured items on the home screen.'),
      elecciones('heroeRotar', [{ valor: 'si', texto: tr('Portada: va cambiando', 'Home: rotates') }, { valor: 'no', texto: tr('Portada: fija', 'Home: fixed') }], a.heroeRotar ? 'si' : 'no') +
      elecciones('heroeSegundos', [6, 9, 12, 20].map(function (n: number) { return { valor: n, texto: tr('Cada ', 'Every ') + n + ' s' }; }), a.heroeSegundos),
    ) +
    grupo(tr('Aspecto y rendimiento', 'Appearance and performance'), tr('Música de las fichas, estuche 3D coleccionista y fluidez visual.', 'Theme music, 3D collector case and visual smoothness.'),
      siNo('sintoniaFicha', a.sintoniaFicha, 'Música de cabecera', 'Theme music') +
      siNo('estuche3D', a.estuche3D, 'Estuche 3D', '3D case') +
      elecciones('rendimiento', [
        { valor: 'completo', texto: tr('Todos los efectos', 'All effects') },
        { valor: 'medio', texto: tr('Equilibrado', 'Balanced') },
        { valor: 'rapido', texto: tr('Máxima fluidez', 'Smoothest') },
      ], a.rendimiento),
    ) +
    grupo(tr('Salvapantallas', 'Screensaver'), tr('Cuándo sale el salvapantallas de fondos. En pausa el margen es mayor a propósito: seguramente te has levantado un momento.', 'When the backdrop screensaver kicks in. Paused, the delay is longer on purpose: you probably just stepped away.'),
      elecciones('salvaMenu', [
        { valor: 0, texto: tr('Salvapantallas en el menú: no', 'Screensaver in menus: off') }, { valor: 1, texto: '1 min' },
        { valor: 2, texto: '2 min' }, { valor: 5, texto: '5 min' },
      ], a.salvaMenu) +
      elecciones('salvaPausa', [
        { valor: 0, texto: tr('Salvapantallas en pausa: no', 'Screensaver when paused: off') }, { valor: 3, texto: '3 min' },
        { valor: 5, texto: '5 min' }, { valor: 10, texto: '10 min' },
      ], a.salvaPausa),
    ) +
    grupo(tr('Idioma y menú', 'Language and menu'), tr('Idioma de la interfaz y orden de las secciones del menú.', 'Interface language and the order of menu sections.'),
      elecciones('idiomaInterfaz', [
        { valor: 'en', texto: 'English' },
        { valor: 'es', texto: 'Español' },
      ], a.idiomaInterfaz) +
      '<button class="boton" data-nav data-reordenar>' + tr('Reordenar o esconder secciones', 'Reorder or hide sections') + '</button>',
    ) +
    '</div>';

  const panelMantenimiento = soyAdmin
    ? '<div class="panel-ajustes' + (pestanaActivaId === 'mantenimiento' ? '' : ' oculto') + '" data-panel="mantenimiento">' +
      grupo(
        tr('Mantenimiento', 'Maintenance'),
        tr('Tareas de la biblioteca que corren en el servidor y se pausan solas si alguien está viendo algo. Las miniaturas de la barra se hacen una vez por película (solo fotogramas clave); hacerlas todas son días de máquina.',
          'Library tasks that run on the server and pause by themselves while someone is watching. Seek-bar thumbnails are made once per movie (keyframes only); doing them all takes days.'),
        '<button class="boton" data-nav data-escanear>' + tr('Actualizar biblioteca ahora', 'Scan library now') + '</button>' +
        '<p class="dato" data-estado-miniaturas>…</p>' +
        '<button class="boton" data-nav data-miniaturas>' + tr('Miniaturas: las que voy a ver', 'Thumbnails: what I will watch') + '</button>' +
        '<button class="boton" data-nav data-miniaturas-todo>' + tr('Miniaturas: toda la biblioteca', 'Thumbnails: whole library') + '</button>' +
        '<button class="boton" data-nav data-parar-miniaturas>' + tr('Parar miniaturas', 'Stop thumbnails') + '</button>' +
        '<p class="dato" data-estado-cabeceras>…</p>' +
        '<button class="boton" data-nav data-cabeceras>' + tr('Buscar cabeceras en las series nuevas', 'Find intros in new series') + '</button>' +
        '<button class="boton" data-nav data-parar-cabeceras>' + tr('Parar la búsqueda', 'Stop search') + '</button>' +
        '<p class="dato" data-estado-creditos-pelis>…</p>' +
        '<button class="boton" data-nav data-creditos-pelis>' + tr('Buscar créditos en las películas', 'Find credits in movies') + '</button>' +
        '<button class="boton" data-nav data-parar-creditos-pelis>' + tr('Parar la búsqueda', 'Stop search') + '</button>' +
        '<p class="dato" data-estado-notas>…</p>' +
        '<button class="boton" data-nav data-notas>' + tr('Rellenar notas que faltan (OMDb)', 'Fill missing ratings (OMDb)') + '</button>' +
        '<button class="boton" data-nav data-parar-notas>' + tr('Parar notas', 'Stop ratings') + '</button>' +
        '<p class="dato" data-estado-capitulos>…</p>' +
        '<button class="boton" data-nav data-capitulos>' + tr('Buscar capítulos de películas en internet', 'Find movie chapters online') + '</button>' +
        '<button class="boton" data-nav data-parar-capitulos>' + tr('Parar capítulos', 'Stop chapters') + '</button>' +
        '<button class="boton" data-nav data-identificar-extras>' + tr('Identificar extras', 'Identify extras') + '</button>',
      ) +
      '</div>'
    : '';

  const panelSistema =
    '<div class="panel-ajustes' + (pestanaActivaId === 'sistema' ? '' : ' oculto') + '" data-panel="sistema">' +
    grupo(tr('Servidor y esta tele', 'Server and this TV'), '',
      '<p class="dato">' + esc(servidor()) + '</p>' +
      '<button class="boton" data-nav data-servidor>' + tr('Cambiar servidor', 'Change server') + '</button>' +
      '<button class="boton" data-nav data-desemparejar>' + tr('Desemparejar esta tele', 'Unpair this TV') + '</button>' +
      siNo('informes', a.informes, 'Enviar informes técnicos', 'Send technical reports') +
      '<p class="dato">' + tr('Arranque, fallos y peticiones que fallan o tardan, para poder mirar qué pasó. Solo a tu servidor.', 'Startup, errors and failed or slow requests, to see what happened. Only to your server.') + '</p>') +
    grupo(tr('Acerca de', 'About'), '',
      '<p class="dato">Media Watch para Smart TV · Creado por Paco Gamiz</p>' +
      '<p class="dato">App ' + VERSION_APP + ' · ' + esc(infoPlataforma()) + ' · ' + bibliotecas.length + ' ' + tr('bibliotecas', 'libraries') + '</p>') +
    '</div>';

  const cuerpo =
    '<div class="ajustes" data-bloque>' +
    cabeceraTabs +
    panelReproduccion +
    panelAudioSubs +
    panelPantalla +
    panelMantenimiento +
    panelSistema +
    '</div>';

  pintar('ajustes', cuerpo);

  const activarPestana = (id: string) => {
    pestanaActivaId = id;
    marco.querySelectorAll<HTMLElement>('.pestana-ajustes').forEach((btn) => {
      if (btn.getAttribute('data-pestana') === id) btn.classList.add('activa');
      else btn.classList.remove('activa');
    });
    marco.querySelectorAll<HTMLElement>('.panel-ajustes').forEach((p) => {
      if (p.getAttribute('data-panel') === id) p.classList.remove('oculto');
      else p.classList.add('oculto');
    });
    const lienzo = document.querySelector<HTMLElement>('[data-lienzo]');
    if (lienzo) lienzo.style.transform = '';
    indexar();
  };

  marco.querySelectorAll<HTMLElement>('.pestana-ajustes').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-pestana');
      if (!id) return;
      if (pestanaActivaId !== id) {
        activarPestana(id);
      } else {
        const panelActivo = marco.querySelector<HTMLElement>('.panel-ajustes[data-panel="' + id + '"]');
        const primerElem = panelActivo ? panelActivo.querySelector<HTMLElement>('[data-nav]') : null;
        if (primerElem) enfocar(primerElem);
      }
    });
  });

  alEnfocar((el: HTMLElement) => {
    const pestana = el.getAttribute('data-pestana');
    if (pestana && pestana !== pestanaActivaId) {
      activarPestana(pestana);
    }
  });

  marco.querySelectorAll<HTMLElement>('[data-campo]').forEach(function (el: HTMLElement) {
    el.addEventListener('click', function () {
      const campo = el.getAttribute('data-campo') || '';
      const valor = el.getAttribute('data-valor') || '';
      if (campo === 'rendimiento') guardarAjustes({ rendimiento: valor as Rendimiento });
      else if (campo === 'heroeRotar') guardarAjustes({ heroeRotar: valor === 'si' });
      else if (campo === 'reanudar') guardarAjustes({ reanudar: valor === 'si' });
      else if (campo === 'heroeSegundos') guardarAjustes({ heroeSegundos: Number(valor) });
      else if (campo === 'saltoCorto') guardarAjustes({ saltoCorto: Number(valor) });
      else if (campo === 'saltoLargo') guardarAjustes({ saltoLargo: Number(valor) });
      else if (campo === 'salvaMenu') guardarAjustes({ salvaMenu: Number(valor) });
      else if (campo === 'salvaPausa') guardarAjustes({ salvaPausa: Number(valor) });
      else if (campo === 'tamanoSubtitulos') guardarAjustes({ tamanoSubtitulos: Number(valor) });
      else if (campo === 'fondoSubtitulos') guardarAjustes({ fondoSubtitulos: valor === 'caja' ? 'caja' : 'sombra' });
      else if (campo === 'modoAudio') guardarAjustes({ modoAudio: valor as 'normal' | 'night' | 'dialogue' });
      else if (campo === 'passthroughAvanzado') guardarAjustes({ passthroughAvanzado: valor === 'si' });
      else if (campo === 'saltarCabecera') guardarAjustes({ saltarCabecera: valor === 'si' });
      else if (campo === 'sintoniaFicha') guardarAjustes({ sintoniaFicha: valor === 'si' });
      else if (campo === 'estuche3D') guardarAjustes({ estuche3D: valor === 'si' });
      else if (campo === 'informes') guardarAjustes({ informes: valor === 'si' });
      else if (campo === 'horaDeFin') guardarAjustes({ horaDeFin: valor === 'si' });
      else if (campo === 'modoMaraton') guardarAjustes({ modoMaraton: valor === 'si' });
      else if (campo === 'idiomaInterfaz') {
        guardarAjustes({ idiomaInterfaz: valor as 'en' | 'es' });
        pantallaAjustes('pantalla');
        return;
      }

      const padre = el.closest('.opciones');
      if (padre) {
        padre.querySelectorAll('.eleccion').forEach(function (b) {
          b.classList.remove('activa');
        });
        el.classList.add('activa');
      }
    });
  });

  /*
   * Estado de la busqueda de cabeceras. Se refresca solo mientras se mire esta
   * pantalla: es un trabajo de horas y hay que poder ver por donde va.
   */
  const estadoCabeceras = marco.querySelector<HTMLElement>('[data-estado-cabeceras]');
  const mirarCabeceras = () => {
    if (!estadoCabeceras || !estadoCabeceras.parentElement) return;
    api
      .estadoCabeceras()
      .then((r) => {
        if (!estadoCabeceras.parentElement) return;
        const j = r.job;
        // `total` solo lo rellena el recorrido de toda la biblioteca; analizar
        // una serie suelta deja «0 de 0», que no dice nada.
        const cuantas = j.total ? ' · ' + j.hechas + ' de ' + j.total + ' series' : '';
        estadoCabeceras.textContent = j.running
          ? 'Analizando ' + j.showTitle + (j.season ? ' · temporada ' + j.season : '') + cuantas +
            ' · ' + j.found + ' tramos encontrados'
          : j.found
            ? 'Última pasada: ' + j.found + ' tramos' + (j.total ? ' en ' + j.hechas + ' series' : '')
            : 'Parada';
        if (j.running) window.setTimeout(mirarCabeceras, 5000);
      })
      .catch(() => {
        if (estadoCabeceras.parentElement) estadoCabeceras.textContent = 'No se pudo consultar';
      });
  };
  mirarCabeceras();

  // Estado del detector de créditos de películas: mismo patrón que cabeceras, otro trabajo de horas.
  const estadoCreditosPelis = marco.querySelector<HTMLElement>('[data-estado-creditos-pelis]');
  const mirarCreditosPelis = () => {
    if (!estadoCreditosPelis || !estadoCreditosPelis.parentElement) return;
    api
      .estadoCreditosPeliculas()
      .then((r) => {
        if (!estadoCreditosPelis.parentElement) return;
        const j = r.job;
        estadoCreditosPelis.textContent = j.running
          ? 'Analizando ' + j.actual + ' · ' + j.hechas + ' de ' + j.total + ' · ' + j.conCreditos + ' con créditos'
          : r.analizadas
            ? 'Última pasada: ' + r.conCreditos + ' con créditos en ' + r.analizadas + ' películas'
            : 'Parada';
        if (j.running) window.setTimeout(mirarCreditosPelis, 5000);
      })
      .catch(() => {
        if (estadoCreditosPelis.parentElement) estadoCreditosPelis.textContent = 'No se pudo consultar';
      });
  };
  mirarCreditosPelis();

  const estadoNotas = marco.querySelector<HTMLElement>('[data-estado-notas]');
  const mirarNotas = () => {
    if (!estadoNotas || !estadoNotas.parentElement) return;
    api
      .estadoOmdb()
      .then((r) => {
        if (!estadoNotas.parentElement) return;
        const l = r.lote;
        estadoNotas.textContent = !r.configurada
          ? 'Falta la clave de OMDb'
          : l.running
            ? 'Consultando ' + l.actual + ' · ' + l.hechos + ' de ' + l.total + ' · ' + l.anadidas + ' notas nuevas'
            : l.total
              ? 'Última tanda: ' + l.anadidas + ' notas nuevas en ' + l.hechos + ' títulos' + (l.error ? ' · ' + l.error : '')
              : 'Parada';
        if (l.running) window.setTimeout(mirarNotas, 5000);
      })
      .catch(() => {
        if (estadoNotas.parentElement) estadoNotas.textContent = 'No se pudo consultar';
      });
  };
  mirarNotas();

  const bNotas = marco.querySelector<HTMLElement>('[data-notas]');
  if (bNotas) bNotas.addEventListener('click', () => {
    api.notasOmdb()
      .then((r) => { aviso(r.total ? 'Consultando ' + r.total + ' títulos…' : 'No falta ninguna'); mirarNotas(); })
      .catch((e) => aviso((e as Error).message || 'No se pudo lanzar'));
  });
  const bPararNotas = marco.querySelector<HTMLElement>('[data-parar-notas]');
  if (bPararNotas) bPararNotas.addEventListener('click', () => {
    api.pararOmdb()
      .then((r) => { aviso(r.parando ? 'Parando…' : 'No había nada en marcha'); mirarNotas(); })
      .catch(() => aviso('No se pudo parar'));
  });

  const estadoCapitulos = marco.querySelector<HTMLElement>('[data-estado-capitulos]');
  const mirarCapitulos = () => {
    if (!estadoCapitulos || !estadoCapitulos.parentElement) return;
    api
      .capitulosEstado()
      .then((r) => {
        if (!estadoCapitulos.parentElement) return;
        estadoCapitulos.textContent = r.enCurso
          ? 'Buscando capítulos · ' + r.revisadas + ' revisadas · ' + r.guardadas + ' nuevas'
          : (r.fin ? 'Última búsqueda: ' + r.guardadas + ' nuevas de ' + r.revisadas + ' revisadas' + (r.codigo ? ' · terminó con error' : '') + ' · ' : '') +
            r.conCapitulos + ' películas con capítulos de internet';
        if (r.enCurso) window.setTimeout(mirarCapitulos, 5000);
      })
      .catch(() => {
        if (estadoCapitulos.parentElement) estadoCapitulos.textContent = 'No se pudo consultar';
      });
  };
  mirarCapitulos();
  const bCapitulos = marco.querySelector<HTMLElement>('[data-capitulos]');
  if (bCapitulos) bCapitulos.addEventListener('click', () => {
    api.capitulosLanzar()
      .then(() => { aviso('Buscando capítulos…'); mirarCapitulos(); })
      .catch((e) => aviso((e as Error).message || 'No se pudo lanzar'));
  });
  const bPararCapitulos = marco.querySelector<HTMLElement>('[data-parar-capitulos]');
  if (bPararCapitulos) bPararCapitulos.addEventListener('click', () => {
    api.capitulosParar()
      .then((r) => { aviso(r.parando ? 'Parando…' : 'No había nada en marcha'); mirarCapitulos(); })
      .catch(() => aviso('No se pudo parar'));
  });

  const estadoMiniaturas = marco.querySelector<HTMLElement>('[data-estado-miniaturas]');
  const mirarMiniaturas = () => {
    if (!estadoMiniaturas || !estadoMiniaturas.parentElement) return;
    api
      .estadoMiniaturas()
      .then((r) => {
        if (!estadoMiniaturas.parentElement) return;
        const l = r.lote;
        estadoMiniaturas.textContent = l.running
          ? 'Preparando ' + l.actual + ' · ' + (l.hechas + l.fallos) + ' de ' + l.total
          : l.total
            ? 'Última tanda: ' + l.hechas + ' hechas' + (l.fallos ? ', ' + l.fallos + ' fallidas' : '')
            : 'Parada';
        if (l.running) window.setTimeout(mirarMiniaturas, 5000);
      })
      .catch(() => {
        if (estadoMiniaturas.parentElement) estadoMiniaturas.textContent = 'No se pudo consultar';
      });
  };
  mirarMiniaturas();

  const lanzarMiniaturas = (todo: boolean) => {
    api
      .miniaturas(todo)
      .then((r) => {
        aviso(r.total ? 'Preparando ' + r.total + ' películas…' : 'No falta ninguna');
        mirarMiniaturas();
      })
      .catch((e) => aviso((e as Error).message || 'No se pudo lanzar'));
  };
  const bMini = marco.querySelector<HTMLElement>('[data-miniaturas]');
  if (bMini) bMini.addEventListener('click', () => lanzarMiniaturas(false));
  const bMiniTodo = marco.querySelector<HTMLElement>('[data-miniaturas-todo]');
  if (bMiniTodo) bMiniTodo.addEventListener('click', () => lanzarMiniaturas(true));
  const bMiniParar = marco.querySelector<HTMLElement>('[data-parar-miniaturas]');
  if (bMiniParar) bMiniParar.addEventListener('click', () => {
    api.pararMiniaturas()
      .then((r) => { aviso(r.parando ? 'Se para al acabar la que está en curso' : 'No había nada en marcha'); mirarMiniaturas(); })
      .catch(() => aviso('No se pudo parar'));
  });

  const bCabeceras = marco.querySelector<HTMLElement>('[data-cabeceras]');
  if (bCabeceras) bCabeceras.addEventListener('click', () => {
    api
      .detectarCabeceras()
      .then((r) => { aviso('Analizando ' + r.total + ' series… puede tardar horas'); mirarCabeceras(); })
      .catch((e) => aviso((e as Error).message || 'No se pudo lanzar'));
  });
  const bParar = marco.querySelector<HTMLElement>('[data-parar-cabeceras]');
  if (bParar) bParar.addEventListener('click', () => {
    api
      .pararCabeceras()
      .then((r) => { aviso(r.parando ? 'Se parará al acabar la temporada en curso' : 'No había nada en marcha'); mirarCabeceras(); })
      .catch(() => aviso('No se pudo parar'));
  });

  const bCreditosPelis = marco.querySelector<HTMLElement>('[data-creditos-pelis]');
  if (bCreditosPelis) bCreditosPelis.addEventListener('click', () => {
    api
      .detectarCreditosPeliculas()
      .then((r) => { aviso(r.total ? 'Analizando ' + r.total + ' películas… puede tardar horas' : 'No falta ninguna'); mirarCreditosPelis(); })
      .catch((e) => aviso((e as Error).message || 'No se pudo lanzar'));
  });
  const bPararCreditosPelis = marco.querySelector<HTMLElement>('[data-parar-creditos-pelis]');
  if (bPararCreditosPelis) bPararCreditosPelis.addEventListener('click', () => {
    api
      .pararCreditosPeliculas()
      .then((r) => { aviso(r.parando ? 'Se parará al acabar la película en curso' : 'No había nada en marcha'); mirarCreditosPelis(); })
      .catch(() => aviso('No se pudo parar'));
  });

  const bIdentificarExtras = marco.querySelector<HTMLElement>('[data-identificar-extras]');
  if (bIdentificarExtras) bIdentificarExtras.addEventListener('click', () => {
    aviso(tr('Identificando extras en la biblioteca…', 'Identifying extras in library…'));
    api
      .identificarExtras()
      .then((r) => aviso(tr('Extras: ' + r.identificados + ' identificados de ' + r.totalGenericos, 'Extras: ' + r.identificados + ' identified of ' + r.totalGenericos)))
      .catch((e) => aviso((e as Error).message || 'No se pudo lanzar'));
  });

  const bEscanear = marco.querySelector<HTMLElement>('[data-escanear]');
  if (bEscanear) bEscanear.addEventListener('click', () => panelEscaneo());
  const ps = marco.querySelector<HTMLElement>('[data-posicion-subs]');
  if (ps) ps.addEventListener('click', function () { panelAlturaSubtitulos(); });
  const r = marco.querySelector<HTMLElement>('[data-reordenar]');
  if (r) r.addEventListener('click', function () { pantallaOrdenMenu(); });
  const sv = marco.querySelector<HTMLElement>('[data-servidor]');
  if (sv) sv.addEventListener('click', function () { pantallaServidor(); });
  const de = marco.querySelector<HTMLElement>('[data-desemparejar]');
  if (de) {
    de.addEventListener('click', function () {
      olvidarToken();
      void pantallaConexion();
    });
  }

  const volver = focoAjustesDespues
    ? marco.querySelector<HTMLElement>('[data-campo="' + focoAjustesDespues + '"].activa')
    : null;
  focoAjustesDespues = null;
  enfocar(volver || marco.querySelector<HTMLElement>('.pestana-ajustes.activa') || marco.querySelector<HTMLElement>('.ajustes [data-nav]'));
  alPulsar(function (tecla: number) {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      const act = actual();
      if (act && !act.classList.contains('pestana-ajustes')) {
        const pestanaActiva = marco.querySelector<HTMLElement>('.pestana-ajustes.activa');
        if (pestanaActiva) {
          enfocar(pestanaActiva);
          return true;
        }
      }
      return atrasHaciaMenu();
    }
    return false;
  });
}

/**
 * Actualizar la biblioteca, enseñando por dónde va.
 *
 * El servidor ya publicaba el progreso en `/api/scan/stream` (un SSE con
 * biblioteca, hechos, total y la carpeta que está leyendo) y la tele no lo
 * usaba: llamaba a `POST /api/scan`, que contesta al instante, y lo único que
 * se veía era un «tarda medio minuto». Ojo: el stream ARRANCA el escaneo, no
 * se limita a mirarlo, así que aquí no se llama a las dos cosas.
 *
 * `EventSource` no puede mandar cabeceras, así que el token va en la URL, igual
 * que en las carátulas y el vídeo.
 */
function panelEscaneo() {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML =
    '<div class="panel"><h3>Actualizando la biblioteca</h3>' +
    '<p class="dato" data-donde>Empezando…</p>' +
    '<div class="barra-escaneo"><i data-avance></i></div>' +
    '<p class="dato" data-cuenta></p>' +
    '<p class="pista-ayuda">Volver cierra esto; la actualización sigue en el servidor.</p></div>';
  marco.appendChild(capa);
  const donde = capa.querySelector<HTMLElement>('[data-donde]')!;
  const avance = capa.querySelector<HTMLElement>('[data-avance]')!;
  const cuenta = capa.querySelector<HTMLElement>('[data-cuenta]')!;

  let fuente: EventSource | null = null;
  const cerrar = () => {
    if (fuente) fuente.close();
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    enfocar(focoAntes);
  };
  alPulsar((tecla) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.ENTRAR) { cerrar(); return true; }
    return true;
  });

  // Una tele sin EventSource se queda como estaba: pide el escaneo y avisa.
  if (typeof EventSource === 'undefined') {
    cerrar();
    api.escanear()
      .then((r) => aviso(r.started ? 'Actualizando la biblioteca… tarda medio minuto' : r.reason || 'Ya está en marcha'))
      .catch(() => aviso('No se pudo pedir la actualización'));
    return;
  }

  const t = token();
  fuente = new EventSource(servidor() + '/api/scan/stream' + (t ? '?token=' + encodeURIComponent(t) : ''));
  fuente.addEventListener('progress', (e) => {
    const p = JSON.parse((e as MessageEvent).data) as { library: string; done: number; total: number; current: string };
    donde.textContent = p.library + (p.current ? ' · ' + p.current : '');
    avance.style.width = p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) + '%' : '0%';
    cuenta.textContent = p.done + ' de ' + p.total;
  });
  fuente.addEventListener('done', (e) => {
    const d = JSON.parse((e as MessageEvent).data) as {
      results: { name: string; count: number }[];
      // Desde el 29/10/2026: lo que entró y salió. Un servidor anterior no lo manda.
      cambios?: { titulosAnadidos: number; titulosRetirados: number; ficherosAnadidos: number; ficherosRetirados: number; nuevos: string[]; retirados: string[] };
    };
    if (fuente) fuente.close();
    fuente = null;
    /*
     * La portada guardada es de antes del escaneo. Sin esto, el panel decía «Nuevos: Tal» y al volver salía la misma
     * lista de antes hasta que caducaba la caché (5 min) o se cerraba la aplicación: `pantallaPortada(true)` la
     * reutiliza mientras esté vigente. Tirarla aquí no cuesta nada —al volver se pide una vez— y es justo cuando se
     * sabe que ya no vale.
     */
    ponerPortadaGuardada(null);
    donde.textContent = 'Listo';
    avance.style.width = '100%';
    const c = d.cambios;
    if (!c) {
      cuenta.textContent = (d.results || []).map((r) => r.name + ': ' + r.count).join(' · ');
      return;
    }
    const lineas = [
      'Títulos: +' + c.titulosAnadidos + ' / −' + c.titulosRetirados + ' · Ficheros: +' + c.ficherosAnadidos + ' / −' + c.ficherosRetirados,
    ];
    const mas = (lista: string[], total: number) => lista.join(', ') + (total > lista.length ? ' y ' + (total - lista.length) + ' más' : '');
    if (c.nuevos.length) lineas.push('Nuevos: ' + mas(c.nuevos, c.titulosAnadidos));
    if (c.retirados.length) lineas.push('Retirados: ' + mas(c.retirados, c.titulosRetirados));
    if (!c.titulosAnadidos && !c.titulosRetirados && !c.ficherosAnadidos && !c.ficherosRetirados) lineas[0] = 'Sin cambios';
    cuenta.innerHTML = lineas.map((l) => esc(l)).join('<br>');
  });
  fuente.addEventListener('error', (e) => {
    // Dos cosas llegan por aquí: el aviso del servidor («ya hay un escaneo en
    // curso»), que trae datos, y un corte de conexión, que no.
    let mensaje = 'Se ha cortado la conexión con el servidor';
    const datos = (e as MessageEvent).data;
    if (datos) {
      try {
        mensaje = (JSON.parse(datos) as { message?: string }).message || mensaje;
      } catch (err) {
        /* el corte no trae cuerpo */
      }
    }
    if (fuente) fuente.close();
    fuente = null;
    donde.textContent = mensaje;
  });
}

/**
 * Altura de los subtítulos, sobre un fotograma de verdad.
 *
 * Se mueve en cada pulsación y no al aceptar, y encima de una imagen de la
 * biblioteca con una frase de dos líneas: un número de píxeles no dice nada, y
 * lo que se quiere saber es si tapa la cara del actor o los rótulos quemados.
 * Se usa la misma clase que el reproductor, con el tamaño y el fondo elegidos,
 * así que lo que se ve aquí es exactamente lo que se verá luego.
 */
function panelAlturaSubtitulos() {
  const a = ajustes();
  let subir = a.subirSubtitulos;
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  const heroe = portadaGuardada && portadaGuardada.datos.hero.length ? portadaGuardada.datos.hero[0] : null;
  const capa = document.createElement('div');
  capa.className = 'capa capa-ejemplo';
  capa.innerHTML =
    (heroe ? '<img class="ejemplo-fondo" alt="" src="' + esc(imagen.fondo(heroe.id, 1280)) + '">' : '') +
    '<div class="ejemplo-ayuda">Arriba y abajo mueven los subtítulos · Enter los deja así · Volver lo cancela' +
    '<b data-valor></b></div>' +
    '<div class="subtitulos-tv sub-' + a.tamanoSubtitulos + (a.fondoSubtitulos === 'caja' ? ' con-caja' : '') +
    '" data-muestra><span>Así van a quedar los subtítulos.</span>' +
    '<span>Una frase larga parte en dos líneas, como esta.</span></div>';
  marco.appendChild(capa);

  const muestra = capa.querySelector<HTMLElement>('[data-muestra]')!;
  const etiqueta = capa.querySelector<HTMLElement>('[data-valor]')!;
  const pintar2 = () => {
    muestra.style.setProperty('--subir', subir + 'px');
    etiqueta.textContent = subir === 0 ? 'Donde siempre' : (subir > 0 ? subir + ' px más arriba' : -subir + ' px más abajo');
  };
  pintar2();

  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    enfocar(focoAntes);
  };

  alPulsar((tecla) => {
    // Los topes no son de adorno: pasando de 360 el subtítulo se va al centro
    // de la pantalla, y por debajo de −60 se sale por el borde de abajo.
    if (tecla === TECLA.ARRIBA) { subir = Math.min(360, subir + 20); pintar2(); return true; }
    if (tecla === TECLA.ABAJO) { subir = Math.max(-60, subir - 20); pintar2(); return true; }
    if (tecla === TECLA.ENTRAR) {
      guardarAjustes({ subirSubtitulos: subir });
      cerrar();
      aviso(subir === 0 ? 'Subtítulos donde siempre' : 'Altura de los subtítulos guardada');
      return true;
    }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) { cerrar(); return true; }
    return true;
  });
}

/** Reordenar y esconder secciones del menú con interacción Grab & Drop. */
function pantallaOrdenMenu() {
  let enganchado: string | null = null;

  const dibujar = function (focoClave?: string): void {
    const a = ajustes();
    const todas = destinosBase();
    const orden = a.ordenMenu.length ? a.ordenMenu : todas.map((d) => d.clave);
    const ordenadas = todas.slice().sort((x, y) => {
      const ix = orden.indexOf(x.clave);
      const iy = orden.indexOf(y.clave);
      return (ix < 0 ? 999 : ix) - (iy < 0 ? 999 : iy);
    });

    const mover = function (clave: string, paso: number) {
      const claves = ordenadas.map((d) => d.clave);
      const i = claves.indexOf(clave);
      const j = i + paso;
      if (i < 0 || j < 0 || j >= claves.length) return;
      claves[i] = claves[j];
      claves[j] = clave;
      guardarAjustes({ ordenMenu: claves });
      dibujar(clave);
    };

    const alternarOculto = function (clave: string) {
      if (clave === 'ajustes') {
        avisoRapido('Ajustes no se puede ocultar');
        return;
      }
      const ocultos = a.ocultos.slice();
      const i = ocultos.indexOf(clave);
      if (i >= 0) ocultos.splice(i, 1);
      else ocultos.push(clave);
      guardarAjustes({ ocultos });
      dibujar(clave);
    };

    const filas = ordenadas
      .map((d, i) => {
        const oculta = a.ocultos.indexOf(d.clave) >= 0;
        const estaEnganchado = enganchado === d.clave;
        let badge = '';
        if (estaEnganchado) {
          badge = '<span class="badge-reordenar badge-moviendo">▲ ▼ Mover · OK Soltar</span>';
        } else if (oculta) {
          badge = '<span class="badge-reordenar badge-oculto">Oculto</span>';
        } else {
          badge = '<span class="badge-reordenar badge-visible">Visible</span>';
        }

        return (
          '<div class="item-reordenar' +
          (estaEnganchado ? ' enganchado' : '') +
          (oculta ? ' oculta' : '') +
          '" data-nav data-item-reordenar="' +
          d.clave +
          '">' +
          '<span class="reordenar-pos">' +
          (i + 1) +
          '</span>' +
          '<span class="reordenar-icono">' +
          icono(d.icono) +
          '</span>' +
          '<span class="reordenar-etiqueta">' +
          esc(d.etiqueta) +
          '</span>' +
          '<div class="reordenar-estado">' +
          badge +
          '</div>' +
          '</div>'
        );
      })
      .join('');

    pintar(
      'ajustes',
      '<div class="ajustes" data-bloque>' +
        '<h1 class="titulo-pantalla">Personalizar menú</h1>' +
        '<p class="pista-ayuda" style="margin-bottom:24px">Organiza o esconde cualquier sección a tu gusto. Pulsa OK para mover arriba o abajo.</p>' +
        '<div class="reordenar-contenedor">' +
        '<div class="reordenar-lista">' +
        filas +
        '<div class="reordenar-acciones-pie">' +
        '<button class="boton" data-nav data-restablecer>Restablecer orden</button>' +
        '<button class="boton primario" data-nav data-listo>Listo</button>' +
        '</div>' +
        '</div>' +
        '<div class="reordenar-panel-ayuda">' +
        '<h3>Controles</h3>' +
        '<div class="ayuda-item"><span class="k">[ OK ]</span><span><strong>Seleccionar</strong> para mover / <strong>Soltar</strong></span></div>' +
        '<div class="ayuda-item"><span class="k">[ ▲ / ▼ ]</span><span><strong>Subir o bajar</strong> la sección seleccionada</span></div>' +
        '<div class="ayuda-item"><span class="k">[ ► ]</span><span><strong>Mostrar / Ocultar</strong> sección</span></div>' +
        '<div class="ayuda-item"><span class="k">[ ATRÁS ]</span><span>Soltar selección o volver a Ajustes</span></div>' +
        '</div>' +
        '</div>' +
        '</div>',
    );

    marco.querySelectorAll<HTMLElement>('[data-item-reordenar]').forEach((el) => {
      const clave = el.getAttribute('data-item-reordenar') || '';
      el.addEventListener('click', () => {
        if (enganchado === clave) {
          enganchado = null;
        } else {
          enganchado = clave;
        }
        dibujar(clave);
      });
    });

    const rest = marco.querySelector<HTMLElement>('[data-restablecer]');
    if (rest) {
      rest.addEventListener('click', () => {
        enganchado = null;
        guardarAjustes({ ordenMenu: [], ocultos: [] });
        dibujar();
      });
    }

    const listo = marco.querySelector<HTMLElement>('[data-listo]');
    if (listo) {
      listo.addEventListener('click', () => {
        pantallaAjustes('pantalla');
      });
    }

    const objetivoFoco = focoClave
      ? marco.querySelector<HTMLElement>('[data-item-reordenar="' + focoClave + '"]')
      : marco.querySelector<HTMLElement>('.reordenar-lista [data-nav]');
    enfocar(objetivoFoco);

    alPulsar((tecla: number) => {
      if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
        if (enganchado) {
          const clave = enganchado;
          enganchado = null;
          dibujar(clave);
          return true;
        }
        pantallaAjustes('pantalla');
        return true;
      }

      if (enganchado) {
        if (tecla === TECLA.ARRIBA) {
          mover(enganchado, -1);
          return true;
        }
        if (tecla === TECLA.ABAJO) {
          mover(enganchado, 1);
          return true;
        }
        if (tecla === TECLA.ENTRAR) {
          const clave = enganchado;
          enganchado = null;
          dibujar(clave);
          return true;
        }
        if (tecla === TECLA.IZQUIERDA || tecla === TECLA.DERECHA) {
          return true;
        }
        return true;
      }

      const focoActual = actual();
      const claveFoco = focoActual?.getAttribute('data-item-reordenar');
      if (claveFoco) {
        if (tecla === TECLA.DERECHA) {
          alternarOculto(claveFoco);
          return true;
        }
      }

      return false;
    });
  };

  dibujar();
}
