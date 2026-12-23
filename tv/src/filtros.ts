/** Los filtros de una biblioteca. */
import { actual, manejadorActual, indexar, enfocar, alPulsar, TECLA } from './nav.ts';
import { esc, marco } from './comun.ts';

type EstadoFiltrosBiblioteca = {
  sort: string;
  genre: string;
  decade: string;
  quality: string;
  runtime: string;
  studio: string;
  person: number;
  personName: string;
  unwatched: boolean;
  seed?: number;
};

export const FILTROS_DEFECTO: EstadoFiltrosBiblioteca = {
  sort: 'title',
  genre: '',
  decade: '',
  quality: '',
  runtime: '',
  studio: '',
  person: 0,
  personName: '',
  unwatched: false,
};

export const filtrosPorLib: Record<number, EstadoFiltrosBiblioteca> = {};
export function getFiltrosLib(id: number): EstadoFiltrosBiblioteca {
  if (!filtrosPorLib[id]) filtrosPorLib[id] = Object.assign({}, FILTROS_DEFECTO);
  return filtrosPorLib[id];
}

export const ETIQUETAS_SORT: Record<string, string> = {
  title: 'Título (A-Z)',
  title_desc: 'Título (Z-A)',
  year_desc: 'Año (recientes)',
  year_asc: 'Año (antiguos)',
  rating_desc: 'Mejor valoradas',
  rating_asc: 'Menor valoración',
  added_desc: 'Añadidas recientemente',
  added_asc: 'Añadidas antiguamente',
  runtime_desc: 'Duración (más largas)',
  runtime_asc: 'Duración (más cortas)',
  size: 'Tamaño (mayor)',
  size_asc: 'Tamaño (menor)',
  random: 'Aleatorio',
};

export const ETIQUETAS_DECADA: Record<string, string> = {
  '': 'Todos',
  '2020': '2020s',
  '2010': '2010s',
  '2000': '2000s',
  '1990': '1990s',
  '1980': '1980s',
  '1970': '1970s',
  '<1970': '<1970 (Clásicos)',
};

export const ETIQUETAS_CALIDAD: Record<string, string> = {
  '': 'Todas',
  '4k': '4K UHD',
  '1080p': '1080p FHD',
  '720p': '720p HD',
  'sd': 'SD (<720p)',
};

export const ETIQUETAS_DURACION: Record<string, string> = {
  '': 'Todas',
  'short': '< 90 min',
  'medium': '90–120 min',
  'long': '> 120 min',
};

export function hayFiltrosActivos(f: EstadoFiltrosBiblioteca): boolean {
  return (
    f.sort !== 'title' ||
    !!f.genre ||
    !!f.decade ||
    !!f.quality ||
    !!f.runtime ||
    !!f.studio ||
    f.person > 0 ||
    f.unwatched
  );
}

export function abrirDialogoFiltro(
  titulo: string,
  opciones: { clave: string | number; etiqueta: string; count?: number }[],
  seleccionada: string | number,
  alElegir: (clave: string | number, etiqueta: string) => void,
) {
  const anterior = actual();
  const teclasAntes = manejadorActual();

  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML =
    '<div class="panel panel-filtro"><h3>' + esc(titulo) + '</h3>' +
    opciones
      .map(
        (o) =>
          '<button class="linea' + (String(o.clave) === String(seleccionada) ? ' elegida' : '') + '" data-nav data-clave="' + esc(String(o.clave)) + '">' +
          esc(o.etiqueta) +
          (o.count !== undefined ? '<span class="recuento-opcion">' + o.count + '</span>' : '') +
          '</button>',
      )
      .join('') +
    '</div>';
  marco.appendChild(capa);
  indexar();

  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    indexar();
    enfocar(anterior);
    alPulsar(teclasAntes);
  };

  const elegidaEl = capa.querySelector<HTMLElement>('.linea.elegida');
  enfocar(elegidaEl || capa.querySelector<HTMLElement>('.linea[data-nav]'));

  capa.querySelectorAll<HTMLElement>('.linea[data-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      const c = el.getAttribute('data-clave') ?? '';
      const texto = (el.childNodes[0]?.textContent || '').trim();
      cerrar();
      alElegir(c, texto);
    });
  });

  alPulsar((tecla) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      cerrar();
      return true;
    }
    return false;
  });
}
