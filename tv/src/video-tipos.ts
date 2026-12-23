/* Reproductor: los tipos que comparten sus piezas (`video-*.ts`). */
import type { Ajustes } from './ajustes.ts';
import type { api, Extra, Ficha, InfoReproduccion, RangoSalto, Tira } from './api.ts';
import type { Reproductor } from './player.ts';

export type Cue = { start: number; end: number; text: string };

/** Los elementos de la pantalla, tal como los deja `montarPantalla`. */
export type PantallaVideo = {
  readonly lienzo: HTMLElement;
  readonly osd: HTMLElement;
  readonly cargando: HTMLElement;
  readonly barraCaja: HTMLElement;
  readonly barra: HTMLElement;
  readonly marca: HTMLElement;
  readonly tActual: HTMLElement;
  readonly tTotal: HTMLElement;
  readonly tSalto: HTMLElement;
  readonly tFin: HTMLElement;
  readonly capaSubs: HTMLElement;
  readonly panelInfo: HTMLElement;
  readonly cajaBotones: HTMLElement;
  readonly previa: HTMLElement;
  readonly previaFoto: HTMLElement;
  readonly previaHora: HTMLElement;
  readonly botonTramo: HTMLElement;
};

/** Lo que ve cualquier pieza de `pantallaReproductor`: los datos del vídeo, su estado y lo que ofrecen las demás piezas. */
export type EstadoVideo = PantallaVideo & {
  readonly ficha: Ficha;
  readonly fileId: number;
  readonly episodeId: number | null;
  readonly desde: number;
  readonly alVolver: (() => void) | null | undefined;
  readonly encadenado: boolean;
  readonly extra: Extra | null;
  readonly aj: Ajustes;
  readonly fichero: Ficha['files'][number];
  duracionFichero: number;
  readonly ep: NonNullable<Ficha['episodes']>[number] | undefined;
  portadaArranque: HTMLElement | null;
  /** Quita la portada de arranque: fundida cuando ya hay imagen, de golpe si hay que enseñar un error. */
  readonly quitarPortadaArranque: (fundida: boolean) => void;
  botones: HTMLElement[];
  enBotones: boolean;
  iBoton: number;
  minutosApagado: number;
  ocultarEn: number;
  // Última posición que el reproductor dio por buena: si AVPlay pierde la conexión su reloj cae a 0.
  // Empieza en el punto pedido: si falla antes de arrancar, el reintento sigue ahí y no en 0 (que luego pisaba lo guardado).
  ultimaPosBuena: number;
  destinoSalto: number | null;
  temporizadorSalto: number;
  temporizadorSub: number;
  infoServidor: InfoReproduccion | null;
  infoVisible: boolean;
  audioOrdinal: number;
  subOrdinal: number;
  /** Frases del subtítulo que pinta la app (las externas y las incrustadas con desfase). */
  cuesExternos: Cue[];
  audioId: number | undefined;
  convertir: boolean;
  modoAudio: Ajustes['modoAudio'];
  /*
   * El desfase de subtítulos es POR PISTA y lo guarda el servidor (`offsetMs`). Antes arrancaba con el valor GLOBAL de
   * Ajustes, que cada «Enter» del panel de sincronía sobrescribía: lo que se ajustaba en una película se aplicaba a
   * todas las siguientes (11/11/2026). Ahora empieza en 0 y se toma de la pista elegida.
   */
  retardoSubs: number;
  cerrado: boolean;
  marcadoVisto: boolean;
  // La película que va detrás en la saga (el servidor ya las manda por orden de estreno). Se pide al empezar para que
  // esté lista en los créditos. No arranca sola: son dos horas y se ofrece.
  saga: { ficha: Ficha; fileId: number; desde: number } | null;
  tira: Tira | null;
  /** Cortes del flujo que se han intentado recuperar, y cuándo fue el último. */
  reintentos: number;
  ultimoReintento: number;
  temporizadorReintento: number;
  capaError: HTMLElement | null;
  /** Tramo que se está ofreciendo saltar ahora mismo, y si tiene el foco. */
  tramoActivo: RangoSalto | null;
  enTramo: boolean;
  abiertoA: number;
  temporizadorWatchNext: number;
  watchNextCancelado: boolean;
  watchNextFocoPrimario: boolean;
};

export type PiezasSubtitulos = {
  quitarPgs: () => void;
  subNativo: () => number;
  desfasarIncrustada: () => void;
  cargarSubExterno: (trackId: string, relevo?: boolean) => void;
  pintarSubExt: (segundos: number) => void;
  menuSubtitulos: () => void;
  aplicarAspectoSubs: () => void;
  ponerTextoSub: (texto: string) => void;
};

export type PiezasFlujo = {
  porTuberia: () => boolean;
  llevarA: (segundos: number, modo?: "salto" | "exacto") => void;
  total: () => number;
  abrirFlujo: (desdeSegundos: number, modo?: "reanudar" | "salto" | "exacto") => void;
  manejarVisibilidad: () => void;
  saltar: (delta: number) => void;
};

export type PiezasFin = {
  guardarPunto: (cuerpo: Parameters<typeof api.progreso>[0]) => Promise<{ ok: true; }>;
  salir: () => void;
  siguienteEpisodio: () => NonNullable<Ficha['episodes']>[number] | undefined;
  alTerminar: (directo?: boolean) => void;
};

export type PiezasControles = {
  pintarTiempos: (segundos: number) => void;
  mostrar: () => void;
  pintarFocoBotones: () => void;
  refrescarPlay: () => void;
  construirBotones: () => void;
  pintarCapitulos: () => void;
  anclaMenu: () => number;
  menuTemporizadorDormir: () => void;
};

export type PiezasPrevia = {
  pedirTira: () => void;
  miniaturaPara: (segundos: number) => number;
  mostrarPrevia: (segundos: number, porcentaje: number) => void;
  esconderPrevia: () => void;
};

export type PiezasTramos = {
  cerrarWatchNext: () => void;
  pintarFocoWatchNext: () => void;
  revisarTramo: (segundos: number) => void;
  saltarTramo: () => void;
  menuMarcarTramos: () => void;
};

export type PiezasErrores = {
  tratarError: (mensaje: string) => void;
};

export type PiezasInfo = {
  pintarInfo: () => void;
  alternarInfo: () => void;
};

export type PiezasAudio = {
  menuEscucha: () => void;
  menuAudio: () => void;
};

export type PiezasCapitulos = {
  adelantarCapitulos: (segundos: number) => void;
  menuCapitulos: () => void;
};

export type PiezasTeclas = {
  accionar: (accion: string | null) => void;
  manejarTeclas: (tecla: number) => boolean;
};

/** El primer nivel de `vid`: cada pieza publica aquí lo que usan las demás. */
export type PiezasVideo = PiezasSubtitulos
  & PiezasFlujo
  & PiezasFin
  & PiezasControles
  & PiezasPrevia
  & PiezasTramos
  & PiezasErrores
  & PiezasInfo
  & PiezasAudio
  & PiezasCapitulos
  & PiezasTeclas;

export type Video = EstadoVideo & PiezasVideo & { reproductor: Reproductor };
