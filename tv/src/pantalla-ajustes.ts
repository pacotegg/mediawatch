/** La pantalla de Ajustes. */
import { servidor, api, olvidarToken, token, imagen } from './api.ts';
import { ajustes, guardarAjustes, restablecerAjustes, type Ajustes } from './ajustes.ts';
import { conectarTareas, filasTareas, tareasBiblioteca, tareasServidor } from './ajustes-tareas.ts';
import { confirmar } from './dialogos.ts';
import { tr, t } from './i18n.ts';
import { indexar, enfocar, alEnfocar, alPulsar, TECLA, actual, manejadorActual } from './nav.ts';
import { aviso, avisoRapido, esc, icono, infoPlataforma, marco } from './comun.ts';
import {
  atrasHaciaMenu, bibliotecas, destinosBase, pintar, ponerPortadaGuardada, portadaGuardada, soyAdmin,
} from './menu.ts';
import { pantallaConexion, pantallaServidor } from './conexion.ts';
import { VERSION_APP } from './main.ts';

/** Una fila: el nombre a la izquierda y lo que se elige a la derecha, siempre en la misma columna. La ayuda sale abajo al enfocarla. */
function fila(nombre: string, ayuda: string, control: string, detalle = '', atributos = ''): string {
  return (
    '<div class="fila-ajuste" data-ayuda="' + esc(ayuda) + '"' + atributos + '>' +
    '<div class="fila-nombre">' + esc(nombre) + (detalle ? '<small>' + esc(detalle) + '</small>' : '') + '</div>' +
    '<div class="fila-control">' + control + '</div></div>'
  );
}

const boton = (atributo: string, texto: string) => '<button class="eleccion" data-nav ' + atributo + '>' + esc(texto) + '</button>';

const grupo = (titulo: string, filas: string) => '<div class="grupo" data-bloque><h2>' + esc(titulo) + '</h2>' + filas + '</div>';

const textoSiNo = (activo: boolean) => (activo ? tr('Sí', 'On') : tr('No', 'Off'));

function textoAltura(subir: number): string {
  if (subir === 0) return tr('Donde siempre', 'Default position');
  return Math.abs(subir) + (subir > 0 ? tr(' px más arriba', ' px higher') : tr(' px más abajo', ' px lower'));
}

type CampoSiNo = { [K in keyof Ajustes]: Ajustes[K] extends boolean ? K : never }[keyof Ajustes];

export function pantallaAjustes(pestanaInicial?: string) {
  const a = ajustes();

  /** Los valores de cada campo, para guardar el que se pulsa tal cual (número, texto o sí/no) sin adivinar su tipo. */
  const valores: { [campo: string]: unknown[] } = {};
  const elegir = <K extends keyof Ajustes>(campo: K, nombre: string, ayuda: string, opciones: [Ajustes[K], string][], atributos = '') => {
    valores[campo] = opciones.map((o) => o[0]);
    return fila(nombre, ayuda, opciones
      .map(([valor, texto], i) =>
        '<button class="eleccion' + (valor === a[campo] ? ' activa' : '') + '" data-nav data-campo="' + campo + '" data-i="' + i + '">' + esc(texto) + '</button>')
      .join(''), '', atributos);
  };
  const siNo = (campo: CampoSiNo, nombre: string, ayuda: string) =>
    fila(nombre, ayuda,
      '<button class="eleccion interruptor' + (a[campo] ? ' activa' : '') + '" data-nav data-interruptor="' + campo + '" role="switch" aria-checked="' + a[campo] + '">' +
      '<i></i><span>' + textoSiNo(a[campo]) + '</span></button>');

  const biblioteca = soyAdmin ? tareasBiblioteca(panelEscaneo) : [];
  const delServidor = soyAdmin ? tareasServidor() : [];

  const paneles: { id: string; titulo: string; cuerpo: string }[] = [
    {
      id: 'reproduccion',
      titulo: tr('Reproducción', 'Playback'),
      cuerpo:
        grupo(tr('Al reproducir', 'While playing'),
          elegir('reanudar', tr('Al volver a un título', 'When reopening a title'), tr('Si sigue por donde lo dejaste o empieza desde el principio.', 'Whether it resumes where you left off or starts over.'),
            [[true, tr('Seguir', 'Resume')], [false, tr('Desde el principio', 'Start over')]]) +
          elegir('saltoCorto', tr('Salto hacia atrás', 'Skip back'), tr('Cuánto retrocede cada pulsación de la flecha izquierda.', 'How far each press of the left arrow goes back.'),
            [[10, '10 s'], [15, '15 s'], [30, '30 s']]) +
          elegir('saltoLargo', tr('Salto hacia delante', 'Skip forward'), tr('Cuánto avanza cada pulsación de la flecha derecha.', 'How far each press of the right arrow goes forward.'),
            [[30, '30 s'], [60, '60 s'], [120, '120 s']]) +
          siNo('horaDeFin', tr('Hora a la que termina', 'End time'), tr('Muestra «termina a las…» en los controles, además de lo que queda.', 'Shows «ends at…» in the controls, besides the time left.'))) +
        grupo(tr('Cabeceras y créditos', 'Intros and credits'),
          siNo('saltarCabecera', tr('Botón de saltar', 'Skip button'), tr('Ofrece saltar la cabecera de las series y los créditos finales.', 'Offers to skip series intros and end credits.')) +
          siNo('modoMaraton', tr('Modo maratón', 'Binge mode'), tr('Al encadenar episodios, salta la cabecera y el resumen sin preguntar.', 'When episodes chain, skips the intro and recap without asking.'))),
    },
    {
      id: 'audio-subs',
      titulo: tr('Audio y subtítulos', 'Audio & subtitles'),
      cuerpo:
        grupo(tr('Audio', 'Audio'),
          elegir('modoAudio', tr('Sonido', 'Sound'), tr('«Original» manda la pista intacta, con su Atmos. Los otros dos la convierten a DD+ y se pierde el Atmos: úsalos solo cuando hagan falta.',
            'Original sends the track untouched, Atmos included. The other two convert it to DD+ and Atmos is lost: use them only when needed.'),
            [['normal', tr('Original', 'Original')], ['night', tr('Volumen nocturno', 'Night mode')], ['dialogue', tr('Voces claras', 'Clear voice')]]) +
          siNo('passthroughAvanzado', tr('DTS y TrueHD directos', 'Direct DTS and TrueHD'), tr('Los manda por eARC sin convertir. Si la barra o el receptor no los entiende, no se oirá nada.',
            'Sends them over eARC unconverted. If the soundbar or receiver cannot decode them, there will be silence.'))) +
        grupo(tr('Subtítulos', 'Subtitles'),
          elegir('tamanoSubtitulos', tr('Tamaño', 'Size'), tr('También se cambia mientras ves algo, desde el menú de subtítulos.', 'You can also change it while watching, from the subtitles menu.'),
            [[80, tr('Pequeño', 'Small')], [100, tr('Normal', 'Normal')], [125, tr('Grande', 'Large')], [150, tr('Enorme', 'Huge')]]) +
          elegir('fondoSubtitulos', tr('Fondo', 'Background'), tr('La caja negra se lee mejor en escenas muy claras.', 'The black box is easier to read on bright scenes.'),
            [['sombra', tr('Sombra', 'Shadow')], ['caja', tr('Caja negra', 'Black box')]]) +
          fila(tr('Altura', 'Height'), tr('Los sube o los baja viendo un ejemplo sobre una imagen.', 'Moves them up or down over a sample picture.'),
            boton('data-posicion-subs', tr('Ajustar…', 'Adjust…')), textoAltura(a.subirSubtitulos))),
    },
    {
      id: 'pantalla',
      titulo: tr('Pantalla', 'Display'),
      cuerpo:
        grupo(tr('Portada y menú', 'Home and menu'),
          siNo('heroeRotar', tr('Destacados que cambian', 'Rotating highlights'), tr('El título grande de la portada va cambiando solo.', 'The large title on the home screen changes by itself.')) +
          elegir('heroeSegundos', tr('Cambiar cada', 'Change every'), tr('Cuánto dura cada título destacado de la portada.', 'How long each highlighted title stays.'),
            [[6, '6 s'], [9, '9 s'], [12, '12 s'], [20, '20 s']], a.heroeRotar ? ' data-segundos' : ' data-segundos hidden') +
          fila(tr('Secciones del menú', 'Menu sections'), tr('Cambia el orden de las secciones o esconde las que no uses.', 'Reorder the sections or hide the ones you do not use.'),
            boton('data-reordenar', tr('Ordenar…', 'Arrange…'))) +
          elegir('idiomaInterfaz', tr('Idioma', 'Language'), tr('El de los menús y botones de esta tele. No cambia el audio ni los subtítulos.', 'For the menus and buttons on this TV. Audio and subtitles are not affected.'),
            [['es', 'Español'], ['en', 'English']])) +
        grupo(tr('Aspecto', 'Appearance'),
          elegir('rendimiento', tr('Efectos', 'Effects'), tr('Si notas tirones, prueba con menos efectos.', 'If things stutter, try fewer effects.'),
            [['completo', tr('Todos', 'All')], ['medio', tr('Equilibrado', 'Balanced')], ['rapido', tr('Los mínimos', 'Minimal')]]) +
          siNo('estuche3D', tr('Estuche 3D', '3D case'), tr('En la ficha, la carátula se abre como un estuche con su disco.', 'On the title page, the cover opens like a case with its disc.')) +
          siNo('sintoniaFicha', tr('Música en las fichas', 'Theme music'), tr('Suena la sintonía del título al abrir su ficha.', "Plays the title's theme when you open its page."))) +
        grupo(tr('Salvapantallas', 'Screensaver'),
          elegir('salvaMenu', tr('En los menús', 'In menus'), tr('Cuánto tarda en salir si no tocas nada.', 'How long it waits when nothing is pressed.'),
            [[0, tr('Nunca', 'Never')], [1, '1 min'], [2, '2 min'], [5, '5 min']]) +
          elegir('salvaPausa', tr('Con el vídeo en pausa', 'While paused'), tr('Cuánto tarda en salir si dejas algo en pausa.', 'How long it waits when something is paused.'),
            [[0, tr('Nunca', 'Never')], [3, '3 min'], [5, '5 min'], [10, '10 min']])),
    },
  ];
  if (soyAdmin) {
    paneles.push(
      { id: 'biblioteca', titulo: tr('Biblioteca', 'Library'), cuerpo: grupo(tr('Tareas de la biblioteca', 'Library tasks'), filasTareas(biblioteca)) },
      {
        id: 'servidor',
        titulo: tr('Servidor', 'Server'),
        cuerpo:
          grupo(tr('Mantenimiento', 'Maintenance'), filasTareas(delServidor)) +
          '<div class="grupo"><h2>' + tr('Avisos', 'Alerts') + '</h2><div data-avisos><p class="dato">…</p></div></div>',
      },
    );
  }
  paneles.push({
    id: 'sistema',
    titulo: tr('Esta tele', 'This TV'),
    cuerpo:
      grupo(tr('Conexión', 'Connection'),
        fila(tr('Servidor', 'Server'), tr('Conecta esta tele a otro servidor de MediaWatch.', 'Connects this TV to another MediaWatch server.'), boton('data-servidor', tr('Cambiar…', 'Change…')), servidor()) +
        fila(tr('Emparejamiento', 'Pairing'), tr('Cierra la sesión en esta tele. Habrá que volver a entrar.', 'Signs this TV out. You will have to sign in again.'), boton('data-desemparejar', tr('Desemparejar', 'Unpair'))) +
        siNo('informes', tr('Informes técnicos', 'Technical reports'), tr('Manda a tu servidor, y a nadie más, los fallos y las peticiones que tardan, para poder mirar qué pasó.', 'Sends errors and slow requests to your server only, to see what happened.'))) +
      grupo(tr('Ajustes', 'Settings'),
        fila(tr('Restablecer ajustes', 'Reset settings'), tr('Deja los ajustes de esta tele como al principio, menos el idioma y el orden del menú.', 'Puts the settings of this TV back to default, except language and menu order.'),
          boton('data-restablecer-ajustes', tr('Restablecer', 'Reset')))) +
      '<div class="grupo"><h2>' + tr('Acerca de', 'About') + '</h2>' +
      '<p class="dato">MediaWatch ' + VERSION_APP + ' · ' + esc(infoPlataforma()) + ' · ' + bibliotecas.length + ' ' + tr('bibliotecas', 'libraries') + '</p>' +
      '<p class="dato">' + tr('Creado por Paco Gamiz', 'Created by Paco Gamiz') + '</p></div>',
  });

  let abierta = paneles.some((p) => p.id === pestanaInicial) ? pestanaInicial! : paneles[0].id;
  pintar('ajustes',
    '<div class="ajustes" data-bloque><div class="ajustes-cabecera"><h1 class="titulo-pantalla">' + esc(t('settings')) + '</h1>' +
    '<div class="ajustes-pestanas" role="tablist">' +
    paneles.map((p) => '<button class="pestana-ajustes' + (p.id === abierta ? ' activa' : '') + '" data-nav data-pestana="' + p.id + '">' + esc(p.titulo) + '</button>').join('') +
    '</div></div>' +
    paneles.map((p) => '<div class="panel-ajustes' + (p.id === abierta ? '' : ' oculto') + '" data-panel="' + p.id + '">' + p.cuerpo + '</div>').join('') +
    '</div>');

  // Fuera del lienzo: se queda quieta al pie mientras las filas se desplazan.
  const ayuda = document.createElement('div');
  ayuda.className = 'ayuda-ajuste';
  marco.querySelector('.contenido')!.appendChild(ayuda);

  const consultar: { [id: string]: () => void } = {};
  if (soyAdmin) {
    consultar.biblioteca = conectarTareas(biblioteca);
    const mirarServidor = conectarTareas(delServidor);
    consultar.servidor = () => { mirarServidor(); ponerAvisos(); };
  }
  const alAbrir = () => { if (consultar[abierta]) consultar[abierta](); };
  alAbrir();

  const abrir = (id: string) => {
    abierta = id;
    marco.querySelectorAll('.pestana-ajustes').forEach((b) => b.classList.toggle('activa', b.getAttribute('data-pestana') === id));
    marco.querySelectorAll('.panel-ajustes').forEach((p) => p.classList.toggle('oculto', p.getAttribute('data-panel') !== id));
    const lienzo = marco.querySelector<HTMLElement>('[data-lienzo]');
    if (lienzo) lienzo.style.transform = '';
    indexar();
    alAbrir();
  };

  /** Las filas que se ven, con lo que se enfoca al llegar a cada una: lo elegido o, si no hay, lo primero. */
  const filasVisibles = () =>
    (Array.prototype.slice.call(marco.querySelectorAll('.panel-ajustes:not(.oculto) .fila-ajuste')) as HTMLElement[]).filter((f) => f.offsetHeight > 0);
  const entrada = (f: HTMLElement | undefined) => (f ? f.querySelector<HTMLElement>('.activa') || f.querySelector<HTMLElement>('[data-nav]') : null);
  const pestanaActiva = () => marco.querySelector<HTMLElement>('.pestana-ajustes.activa');

  alEnfocar((el) => {
    const f = el.closest('.fila-ajuste');
    const texto = (f && f.getAttribute('data-ayuda')) || '';
    if (texto) ayuda.textContent = texto;
    ayuda.classList.toggle('visible', !!texto);
    const pestana = el.getAttribute('data-pestana');
    if (pestana && pestana !== abierta) abrir(pestana);
  });

  marco.querySelector('.ajustes')!.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-nav]');
    if (!el) return;
    const campo = el.getAttribute('data-campo');
    const interruptor = el.getAttribute('data-interruptor') as CampoSiNo | null;
    const pestana = el.getAttribute('data-pestana');
    if (campo) {
      guardarAjustes({ [campo]: valores[campo][Number(el.getAttribute('data-i'))] });
      if (campo === 'idiomaInterfaz') { pantallaAjustes('pantalla'); return; }
      el.parentElement!.querySelectorAll('.eleccion').forEach((b) => b.classList.toggle('activa', b === el));
    } else if (interruptor) {
      const activo = !ajustes()[interruptor];
      guardarAjustes({ [interruptor]: activo });
      el.classList.toggle('activa', activo);
      el.setAttribute('aria-checked', String(activo));
      el.querySelector('span')!.textContent = textoSiNo(activo);
      if (interruptor === 'heroeRotar') {
        marco.querySelector<HTMLElement>('[data-segundos]')!.hidden = !activo;
        indexar();
      }
    } else if (pestana) {
      if (pestana !== abierta) abrir(pestana);
      else enfocar(entrada(filasVisibles()[0]));
    } else if (el.hasAttribute('data-posicion-subs')) {
      panelAlturaSubtitulos(() => { el.closest('.fila-ajuste')!.querySelector('small')!.textContent = textoAltura(ajustes().subirSubtitulos); });
    } else if (el.hasAttribute('data-reordenar')) pantallaOrdenMenu();
    else if (el.hasAttribute('data-servidor')) pantallaServidor();
    else if (el.hasAttribute('data-desemparejar')) {
      confirmar(tr('¿Desemparejar esta tele?', 'Unpair this TV?'), tr('Se cierra la sesión y habrá que volver a entrar con el código o el PIN.', 'You will be signed out and will need the code or the PIN to sign in again.'), () => {
        olvidarToken();
        void pantallaConexion();
      }, tr('Sí, desemparejar', 'Yes, unpair'));
    } else if (el.hasAttribute('data-restablecer-ajustes')) {
      confirmar(tr('¿Restablecer los ajustes?', 'Reset settings?'), tr('Solo cambian los de esta tele. Lo que has visto y tus listas no se tocan.', 'Only this TV is affected. Your history and lists stay as they are.'), () => {
        restablecerAjustes();
        pantallaAjustes('sistema');
        aviso(tr('Ajustes restablecidos', 'Settings reset'));
      }, tr('Sí, restablecer', 'Yes, reset'));
    }
  });

  enfocar(pestanaActiva());
  alPulsar((tecla) => {
    const foco = actual();
    const miFila = foco ? foco.closest<HTMLElement>('.fila-ajuste') : null;
    const enPestanas = !!foco && foco.classList.contains('pestana-ajustes');
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      if (miFila) { enfocar(pestanaActiva()); return true; }
      return atrasHaciaMenu();
    }
    if ((tecla === TECLA.ARRIBA || tecla === TECLA.ABAJO) && (miFila || (enPestanas && tecla === TECLA.ABAJO))) {
      const filas = filasVisibles();
      const i = miFila ? filas.indexOf(miFila) : -1;
      if (tecla === TECLA.ABAJO) enfocar(entrada(filas[i + 1]));
      else enfocar(i > 0 ? entrada(filas[i - 1]) : pestanaActiva());
      return true;
    }
    return false;
  });
}

function ponerAvisos() {
  const caja = marco.querySelector<HTMLElement>('[data-avisos]');
  if (!caja) return;
  api.avisosSalud()
    .then((r) => {
      caja.innerHTML = r.avisos.length
        ? r.avisos.map((x) => '<p class="aviso-salud' + (x.nivel === 'error' ? ' grave' : '') + '">' + esc(x.texto) + '</p>').join('')
        : '<p class="dato">' + tr('Todo en orden', 'All good') + '</p>';
    })
    .catch(() => { caja.innerHTML = '<p class="dato">' + tr('No se pudo consultar', 'Could not check') + '</p>'; });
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
    '<div class="panel"><h3>' + tr('Actualizando la biblioteca', 'Scanning the library') + '</h3>' +
    '<p class="dato" data-donde>' + tr('Empezando…', 'Starting…') + '</p>' +
    '<div class="barra-escaneo"><i data-avance></i></div>' +
    '<p class="dato" data-cuenta></p>' +
    '<p class="pista-ayuda">' + tr('Volver cierra esto; la actualización sigue en el servidor.', 'Back closes this; the scan goes on in the server.') + '</p></div>';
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
      .then((r) => aviso(r.started ? tr('Actualizando la biblioteca… tarda medio minuto', 'Scanning the library… it takes half a minute') : r.reason || tr('Ya está en marcha', 'Already running')))
      .catch(() => aviso(tr('No se pudo pedir la actualización', 'Could not start the scan')));
    return;
  }

  const t = token();
  fuente = new EventSource(servidor() + '/api/scan/stream' + (t ? '?token=' + encodeURIComponent(t) : ''));
  fuente.addEventListener('progress', (e) => {
    const p = JSON.parse((e as MessageEvent).data) as { library: string; done: number; total: number; current: string };
    donde.textContent = p.library + (p.current ? ' · ' + p.current : '');
    avance.style.width = p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) + '%' : '0%';
    cuenta.textContent = p.done + tr(' de ', ' of ') + p.total;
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
    donde.textContent = tr('Listo', 'Done');
    avance.style.width = '100%';
    const c = d.cambios;
    if (!c) {
      cuenta.textContent = (d.results || []).map((r) => r.name + ': ' + r.count).join(' · ');
      return;
    }
    const lineas = [
      tr('Títulos: +', 'Titles: +') + c.titulosAnadidos + ' / −' + c.titulosRetirados + tr(' · Ficheros: +', ' · Files: +') + c.ficherosAnadidos + ' / −' + c.ficherosRetirados,
    ];
    const mas = (lista: string[], total: number) => lista.join(', ') + (total > lista.length ? tr(' y ', ' and ') + (total - lista.length) + tr(' más', ' more') : '');
    if (c.nuevos.length) lineas.push(tr('Nuevos: ', 'New: ') + mas(c.nuevos, c.titulosAnadidos));
    if (c.retirados.length) lineas.push(tr('Retirados: ', 'Removed: ') + mas(c.retirados, c.titulosRetirados));
    if (!c.titulosAnadidos && !c.titulosRetirados && !c.ficherosAnadidos && !c.ficherosRetirados) lineas[0] = tr('Sin cambios', 'No changes');
    cuenta.innerHTML = lineas.map((l) => esc(l)).join('<br>');
  });
  fuente.addEventListener('error', (e) => {
    // Dos cosas llegan por aquí: el aviso del servidor («ya hay un escaneo en
    // curso»), que trae datos, y un corte de conexión, que no.
    let mensaje = tr('Se ha cortado la conexión con el servidor', 'The connection to the server was lost');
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
function panelAlturaSubtitulos(alGuardar: () => void) {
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
    etiqueta.textContent = textoAltura(subir);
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
      alGuardar();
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
