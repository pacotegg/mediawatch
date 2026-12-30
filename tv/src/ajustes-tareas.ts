/** Las tareas del servidor que se lanzan desde Ajustes («Biblioteca» y «Servidor»): una fila cada una, con su estado y su botón. */
import { api } from './api.ts';
import { aviso, esc, marco } from './comun.ts';
import { confirmar } from './dialogos.ts';
import { cuandoFue } from './fechas.ts';
import { tr } from './i18n.ts';
import { actual, enfocar, indexar } from './nav.ts';

type EstadoTarea = { enMarcha: boolean; texto: string };

type Tarea = {
  id: string;
  nombre: string;
  ayuda: string;
  /** Lo que devuelve `lanzar` se enseña en un aviso; vacío, nada. */
  botones: { texto: string; lanzar: () => Promise<string>; confirma?: { titulo: string; detalle: string; si: string } }[];
  /** Con la tarea en marcha queda un solo botón, que la para. */
  parar?: () => Promise<string>;
  textoParar?: string;
  /** Lo que dice la fila desde que se pulsa hasta que el servidor contesta. */
  mientras?: string;
  estado?: () => Promise<EstadoTarea>;
};

const parado = (texto = ''): EstadoTarea => ({ enMarcha: false, texto: texto || tr('Sin nada en marcha', 'Nothing running') });
const enMarcha = (texto: string): EstadoTarea => ({ enMarcha: true, texto });
const nadaEnMarcha = () => tr('No había nada en marcha', 'Nothing was running');
const noFalta = () => tr('No falta ninguna', 'None missing');
const ultimaVez = () => tr('Última vez: ', 'Last run: ');
const de = () => tr(' de ', ' of ');
const gigas = (bytes: number) => (bytes / 1e9).toFixed(1).replace('.', tr(',', '.')) + ' GB';

const enPausa = () => tr(' · en pausa: alguien está viendo algo', ' · paused: someone is watching');
/** «5.532 de 5.742 vídeos», o que están todos. */
const cubiertas = (hechas: number, total: number, que: string) =>
  hechas >= total ? tr('Hechas en todos los ', 'Done for all ') + que : miles(hechas) + de() + miles(total) + ' ' + que;
const miles = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, tr('.', ','));

/** `tvwatch-2026-12-23-03-00-00.db.gz` (hora UTC) → «23/12/2026 04:00», en la hora de aquí. */
export function fechaDeCopia(nombre: string | null): string {
  const m = /(\d{4})-(\d\d)-(\d\d)-(\d\d)-(\d\d)/.exec(nombre || '');
  if (!m) return '';
  const f = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  const dos = (n: number) => (n < 10 ? '0' : '') + n;
  return dos(f.getDate()) + '/' + dos(f.getMonth() + 1) + '/' + f.getFullYear() + ' ' + dos(f.getHours()) + ':' + dos(f.getMinutes());
}

async function estadoActores(): Promise<EstadoTarea> {
  const r = await api.actoresEstado();
  const a = r.avance;
  if (r.enCurso) {
    if (!a) return enMarcha(tr('Arrancando…', 'Starting…'));
    const fase = {
      identificar: tr('Reconociendo el reparto', 'Identifying the cast'),
      fichas: tr('Buscando fotos y biografías', 'Finding photos and biographies'),
      fotos: tr('Buscando más fotos', 'Finding more photos'),
      traducir: tr('Traduciendo', 'Translating'),
    }[a.fase];
    const pausa = a.espera === 'viendo'
      ? tr(' · en pausa: alguien está viendo algo', ' · paused: someone is watching')
      : a.espera === 'traductor' ? tr(' · el traductor pide esperar', ' · the translator asked to wait') : '';
    return enMarcha(fase + (a.total ? ' · ' + a.hechos + de() + a.total : '') + pausa);
  }
  if (!r.fin) return parado();
  const fin = r.parada ? tr('Parada', 'Stopped') : r.codigo ? tr('Terminó con error', 'Ended with an error') : tr('Terminada', 'Finished');
  if (!a) return parado(fin);
  return parado(fin + ': ' + a.fotos + tr(' fotos, ', ' photos, ') + a.biografias + tr(' biografías, ', ' biographies, ') +
    a.traducidas + tr(' traducidas', ' translated') + (a.error ? ' · ' + a.error : ''));
}

/** Las tareas de la pestaña «Biblioteca», por para qué sirven. */
export function tareasBiblioteca(abrirEscaneo: () => void): { titulo: string; tareas: Tarea[] }[] {
  const iniciar = tr('Iniciar', 'Start');
  const contenido: Tarea[] = [
    {
      id: 'escaneo',
      nombre: tr('Actualizar la biblioteca', 'Scan library'),
      ayuda: tr('Busca títulos nuevos y retira los que ya no están. Puedes elegir una sola carpeta.', 'Finds new titles and drops the ones that are gone. You can pick a single folder.'),
      textoParar: tr('Ver', 'View'),
      estado: () => api.estadoEscaneo().then((r) => {
        if (r.scanning) return enMarcha(r.progreso ? r.progreso.library + ' · ' + r.progreso.done + de() + r.progreso.total : tr('Arrancando…', 'Starting…'));
        const u = r.ultimo;
        if (!u) return parado(tr('Lo nuevo entra solo a los pocos minutos', 'New titles show up by themselves in a few minutes'));
        if (!u.ok) return parado(tr('La última vez falló: ', 'The last run failed: ') + (u.error || ''));
        const c = u.cambios;
        const cuantos = c && (c.titulosAnadidos || c.titulosRetirados) ? '+' + c.titulosAnadidos + ' / −' + c.titulosRetirados + tr(' títulos', ' titles') : tr('sin cambios', 'no changes');
        return parado(ultimaVez() + cuandoFue(u.fin, new Date(), tr('hoy', 'today'), tr('ayer', 'yesterday')) + ' · ' + cuantos);
      }),
      botones: [{ texto: iniciar, lanzar: () => { abrirEscaneo(); return Promise.resolve(''); } }],
    },
  ];
  const alReproducir: Tarea[] = [
    {
      id: 'miniaturas',
      nombre: tr('Miniaturas de la barra', 'Seek-bar thumbnails'),
      ayuda: tr('Las imágenes que salen al avanzar. Las de lo nuevo se hacen solas cuando nadie está viendo nada; aquí puedes adelantarlas.', 'The pictures shown while seeking. New titles get them by themselves when nobody is watching; you can start it now.'),
      botones: [
        { texto: tr('Lo que voy a ver', 'What I will watch'), lanzar: () => api.miniaturas(false).then((r) => (r.total ? '' : noFalta())) },
        { texto: tr('Toda la biblioteca', 'Whole library'), lanzar: () => api.miniaturas(true).then((r) => (r.total ? '' : noFalta())) },
      ],
      parar: () => api.pararMiniaturas().then((r) => (r.parando ? tr('Se para al acabar la que está en curso', 'Stops after the current one') : nadaEnMarcha())),
      estado: () => api.estadoMiniaturas().then(({ lote: l, cobertura: k }) =>
        l.running
          ? enMarcha((l.hechas + l.fallos) + de() + l.total + (l.esperando ? enPausa() : ' · ' + l.actual))
          : parado(cubiertas(k.hechas, k.total, tr('vídeos', 'videos')) + (l.fallos ? ' · ' + l.fallos + tr(' fallidas', ' failed') : ''))),
    },
    {
      id: 'cabeceras',
      nombre: tr('Cabeceras y créditos de las series', 'Series intros and credits'),
      ayuda: tr('Para los botones de saltar la cabecera y pasar al siguiente episodio. Lo nuevo se analiza solo cuando nadie está viendo nada; no todas las series tienen cabecera.', 'For the skip-intro and next-episode buttons. New episodes are analysed by themselves when nobody is watching; not every series has an intro.'),
      botones: [{ texto: iniciar, lanzar: () => api.detectarCabeceras().then((r) => (r.total ? '' : noFalta())) }],
      parar: () => api.pararCabeceras().then((r) => (r.parando ? tr('Se para al acabar la temporada en curso', 'Stops after the current season') : nadaEnMarcha())),
      estado: () => api.estadoCabeceras().then(({ job: j, cobertura: k }) => {
        // `total` solo lo rellena el recorrido de toda la biblioteca; analizar una serie suelta deja «0 de 0», que no dice nada.
        const cuantas = j.total ? j.hechas + de() + j.total + ' · ' : '';
        return j.running
          ? enMarcha(cuantas + (j.esperando ? enPausa().slice(3) : j.showTitle + (j.season ? ' T' + j.season : '')))
          : parado(k ? tr('Cabecera en ', 'Intro in ') + miles(k.cabeceras) + tr(' y créditos en ', ' and credits in ') + miles(k.creditos) + de() + miles(k.episodios) + tr(' episodios', ' episodes') : '');
      }),
    },
    {
      id: 'creditos',
      nombre: tr('Créditos de las películas', 'Movie credits'),
      ayuda: tr('Busca dónde empiezan los créditos finales y si hay escenas después. Puede tardar horas.', 'Finds where end credits start and whether scenes follow. It can take hours.'),
      botones: [{ texto: iniciar, lanzar: () => api.detectarCreditosPeliculas().then((r) => (r.total ? '' : noFalta())) }],
      parar: () => api.pararCreditosPeliculas().then((r) => (r.parando ? tr('Se para al acabar la película en curso', 'Stops after the current movie') : nadaEnMarcha())),
      estado: () => api.estadoCreditosPeliculas().then((r) =>
        r.job.running
          ? enMarcha(r.job.hechas + de() + r.job.total + ' · ' + r.job.actual)
          : parado(r.analizadas ? r.conCreditos + tr(' encontrados en ', ' found in ') + r.analizadas + tr(' películas', ' movies') : '')),
    },
    {
      id: 'capitulos',
      nombre: tr('Capítulos de las películas', 'Movie chapters'),
      ayuda: tr('Busca en internet los nombres de los capítulos de las películas que no los traen.', 'Looks online for chapter names of movies that lack them.'),
      botones: [{ texto: iniciar, lanzar: () => api.capitulosLanzar().then(() => '') }],
      parar: () => api.capitulosParar().then((r) => (r.parando ? '' : nadaEnMarcha())),
      estado: () => api.capitulosEstado().then((r) =>
        r.enCurso
          ? enMarcha(r.revisadas + tr(' revisadas · ', ' checked · ') + r.guardadas + tr(' nuevas', ' new'))
          : parado(r.conCapitulos + tr(' películas los tienen de internet', ' movies have them from online') +
            (r.fin && r.codigo ? tr(' · terminó con error', ' · ended with an error') : ''))),
    },
  ];
  const fichas: Tarea[] = [
    {
      id: 'actores',
      nombre: tr('Actores y actrices', 'Actors and actresses'),
      ayuda: tr('Busca las fotos y biografías que faltan y traduce al español las que están en inglés, empezando por los principales. Puede tardar más de un día; si la paras, luego sigue por donde iba.',
        'Finds missing photos and biographies and translates English ones into Spanish, leads first. It can take over a day; if you stop it, it picks up where it was.'),
      botones: [{ texto: iniciar, lanzar: () => api.actoresLanzar().then(() => '') }],
      parar: () => api.actoresParar().then((r) => (r.parando ? '' : nadaEnMarcha())),
      estado: estadoActores,
    },
    {
      id: 'notas',
      nombre: tr('Notas que faltan', 'Missing ratings'),
      ayuda: tr('Rellena con OMDb las notas que faltan. Solo deja hacer 1.000 consultas al día.', 'Fills missing ratings from OMDb, which allows 1,000 lookups a day.'),
      botones: [{ texto: iniciar, lanzar: () => api.notasOmdb().then((r) => (r.total ? '' : noFalta())) }],
      parar: () => api.pararOmdb().then((r) => (r.parando ? '' : nadaEnMarcha())),
      estado: () => api.estadoOmdb().then((r) => {
        const l = r.lote;
        if (!r.configurada) return parado(tr('Falta la clave de OMDb', 'The OMDb key is missing'));
        if (l.running) return enMarcha(l.hechos + de() + l.total + ' · ' + l.actual);
        return parado(l.total ? ultimaVez() + l.anadidas + tr(' notas nuevas', ' new ratings') + (l.error ? ' · ' + l.error : '') : '');
      }),
    },
    {
      id: 'extras',
      nombre: tr('Nombres de los extras', 'Names of extras'),
      ayuda: tr('Pone título a los extras que solo tienen un nombre genérico.', 'Gives a title to extras that only have a generic name.'),
      mientras: tr('Identificando…', 'Identifying…'),
      botones: [{
        texto: iniciar,
        lanzar: () => api.identificarExtras().then((r) => r.identificados + de() + r.totalGenericos + tr(' identificados', ' identified')),
      }],
    },
  ];
  return [
    { titulo: tr('Títulos', 'Titles'), tareas: contenido },
    { titulo: tr('Al ver algo', 'While watching'), tareas: alReproducir },
    { titulo: tr('En las fichas', 'On title pages'), tareas: fichas },
  ];
}

export function tareasServidor(): Tarea[] {
  // La copia y la caché salen de la misma consulta, que recorre miles de ficheros: se pide una vez para las dos.
  let pedida: ReturnType<typeof api.estadoMantenimiento> | null = null;
  const estado = () => {
    if (!pedida) {
      pedida = api.estadoMantenimiento();
      const soltar = () => { pedida = null; };
      pedida.then(soltar, soltar);
    }
    return pedida;
  };
  return [
    {
      id: 'copia',
      nombre: tr('Copia de seguridad', 'Backup'),
      ayuda: tr('Guarda ahora una copia de la base de datos: catálogo, perfiles, progreso y listas. No copia los vídeos.', 'Backs up the database now: catalogue, profiles, progress and lists. Videos are not copied.'),
      mientras: tr('Copiando…', 'Backing up…'),
      botones: [{ texto: tr('Hacer copia', 'Back up'), lanzar: () => api.copiaSeguridad().then(() => tr('Copia hecha', 'Backup done')) }],
      estado: () => estado().then((r) => parado(r.copias.total
        ? tr('Última: ', 'Last: ') + fechaDeCopia(r.copias.ultima) + ' · ' + r.copias.total + tr(' guardadas', ' kept')
        : tr('No hay ninguna', 'There are none'))),
    },
    {
      id: 'cache',
      nombre: tr('Limpiar la caché', 'Clean cache'),
      ayuda: tr('Borra las imágenes reducidas de hace más de 45 días y las miniaturas de vídeos que ya no existen. Se vuelven a crear si hacen falta.',
        'Deletes resized images older than 45 days and thumbnails of videos that are gone. They are made again if needed.'),
      mientras: tr('Limpiando…', 'Cleaning…'),
      botones: [{
        texto: tr('Limpiar', 'Clean'),
        lanzar: () => api.limpiarCache().then((r) => tr('Borradas ', 'Deleted ') + r.cacheImagenes + tr(' imágenes y ', ' images and ') + r.trickplayHuerfano + tr(' carpetas de miniaturas', ' thumbnail folders')),
        confirma: {
          titulo: tr('¿Limpiar la caché?', 'Clean the cache?'),
          detalle: tr('Se borran imágenes reducidas antiguas y miniaturas de vídeos que ya no están. No se toca ningún vídeo ni carátula original.',
            'Old resized images and thumbnails of missing videos are deleted. No video or original artwork is touched.'),
          si: tr('Sí, limpiar', 'Yes, clean'),
        },
      }],
      estado: () => estado().then((r) => parado(tr('Imágenes ', 'Images ') + gigas(r.cacheImagenes.bytes) + tr(' · miniaturas ', ' · thumbnails ') + gigas(r.trickplay.bytes))),
    },
    {
      id: 'reinicio',
      nombre: tr('Reiniciar el servidor', 'Restart server'),
      ayuda: tr('Espera a que no haya nadie viendo nada, avisa a todos los aparatos y vuelve solo en uno o dos minutos.', 'Waits until nobody is watching, tells every device and comes back by itself in a minute or two.'),
      textoParar: tr('Cancelar', 'Cancel'),
      botones: [{
        texto: tr('Reiniciar', 'Restart'),
        lanzar: () => api.pedirReinicio().then(() => ''),
        confirma: {
          titulo: tr('¿Reiniciar el servidor?', 'Restart the server?'),
          detalle: tr('Se hará cuando no haya nadie viendo nada. La aplicación se quedará sin conexión uno o dos minutos.', 'It will happen when nobody is watching. The app will be offline for a minute or two.'),
          si: tr('Sí, reiniciar', 'Yes, restart'),
        },
      }],
      parar: () => api.cancelarReinicio().then(() => tr('Reinicio cancelado', 'Restart cancelled')),
      estado: () => api.estadoReinicio().then((r) =>
        !r.pendiente
          ? parado(tr('En funcionamiento', 'Running'))
          : enMarcha(r.salePara ? tr('Reiniciando en unos segundos…', 'Restarting in a few seconds…') : tr('Esperando a que nadie esté viendo nada', 'Waiting until nobody is watching'))),
    },
  ];
}

export function filasTareas(tareas: Tarea[]): string {
  return tareas.map((t) =>
    '<div class="fila-ajuste" data-tarea="' + t.id + '" data-ayuda="' + esc(t.ayuda) + '">' +
    '<div class="fila-nombre">' + esc(t.nombre) + (t.estado || t.mientras ? '<small data-estado>' + (t.estado ? '…' : '') + '</small>' : '') + '</div>' +
    '<div class="fila-control">' + t.botones.map((b, i) => '<button class="eleccion" data-nav data-boton="' + i + '">' + esc(b.texto) + '</button>').join('') + '</div></div>',
  ).join('');
}

/** Conecta las filas ya pintadas. Lo que devuelve pregunta los estados: se llama al abrir la pestaña, no al entrar en Ajustes. */
export function conectarTareas(tareas: Tarea[]): () => void {
  const consultas = tareas.map((t) => {
    const fila = marco.querySelector<HTMLElement>('[data-tarea="' + t.id + '"]');
    if (!fila) return () => undefined;
    const rotulo = fila.querySelector<HTMLElement>('[data-estado]');
    const botones = Array.prototype.slice.call(fila.querySelectorAll('[data-boton]')) as HTMLElement[];
    let corriendo = false;
    let reloj = 0;
    let ocupada = false;

    const decir = (texto: string) => { if (rotulo) rotulo.textContent = texto; };
    const poner = (activa: boolean) => {
      if (activa === corriendo) return;
      corriendo = activa;
      botones[0].textContent = activa ? t.textoParar || tr('Parar', 'Stop') : t.botones[0].texto;
      botones[0].classList.toggle('parar', activa && !!t.parar);
      if (botones.length < 2) return;
      const enfocado = actual();
      botones.slice(1).forEach((b) => b.classList.toggle('oculto', activa));
      indexar();
      if (enfocado && activa && botones.indexOf(enfocado) > 0) enfocar(botones[0]);
    };
    const mirar = () => {
      window.clearTimeout(reloj);
      const panel = fila.closest('.panel-ajustes');
      if (!t.estado || !fila.isConnected || !panel || panel.classList.contains('oculto')) return;
      t.estado()
        .then((e) => { if (!ocupada && fila.isConnected) { decir(e.texto); poner(e.enMarcha); } })
        .catch(() => decir(corriendo ? tr('Sin respuesta; se vuelve a intentar…', 'No answer; trying again…') : tr('No se pudo consultar', 'Could not check')))
        .then(() => { window.clearTimeout(reloj); if (corriendo) reloj = window.setTimeout(mirar, 5000); });
    };
    const hacer = (accion: () => Promise<string>, mientras?: string) => {
      if (ocupada) return;
      ocupada = true;
      if (mientras) decir(mientras);
      accion()
        .then((m) => { if (m) aviso(m); if (!t.estado) decir(m); })
        .catch((e) => { aviso((e as Error).message || tr('No se pudo hacer', 'It could not be done')); if (!t.estado) decir(''); })
        .then(() => { ocupada = false; mirar(); });
    };
    botones.forEach((b, i) => b.addEventListener('click', () => {
      if (corriendo && t.parar) { hacer(t.parar); return; }
      const { lanzar, confirma } = t.botones[i];
      if (confirma) confirmar(confirma.titulo, confirma.detalle, () => hacer(lanzar, t.mientras), confirma.si);
      else hacer(lanzar, t.mientras);
    }));
    return mirar;
  });
  return () => consultas.forEach((c) => c());
}
