/** Preferencias de la televisión. Se guardan en el propio aparato. */

const CLAVE = 'tvwatch.ajustes';

export type Rendimiento = 'rapido' | 'medio' | 'completo';

export type Ajustes = {
  /** 'rapido' quita sombras, degradados y transiciones: la tele va suelta. */
  rendimiento: Rendimiento;
  heroeRotar: boolean;
  heroeSegundos: number;
  reanudar: boolean;
  saltoCorto: number;
  saltoLargo: number;
  /** Claves del menú en el orden elegido; las que falten van al final. */
  ordenMenu: string[];
  ocultos: string[];
  /** Tamaño de los subtítulos, en porcentaje del normal (42 px). */
  tamanoSubtitulos: number;
  /** Fondo tras el texto: 'sombra' basta casi siempre, 'caja' para cine ruidoso. */
  fondoSubtitulos: 'sombra' | 'caja';
  /**
   * Cuántos píxeles se SUBEN los subtítulos respecto a su sitio de siempre.
   * Negativo los baja. Hay teles con la imagen recortada por abajo y películas
   * con rótulos quemados justo ahí, y no hay una altura que valga para todas.
   */
  subirSubtitulos: number;
  /** Cómo sale el audio: normal (sin tocar), noche o voces claras. */
  modoAudio: 'normal' | 'night' | 'dialogue';
  /** Paso directo a barra/receptor eARC de pistas de alta definición (DTS, TrueHD) sin transcodificar a DD+. */
  passthroughAvanzado: boolean;
  /** Ofrecer el botón de saltar cabecera cuando se haya detectado. */
  saltarCabecera: boolean;
  /** Música de cabecera en la ficha del título. */
  sintoniaFicha: boolean;
  /** Estuche coleccionista 3D con disco extraíble. */
  estuche3D: boolean;
  /** Enseñar en el reproductor a qué hora termina lo que se está viendo. */
  horaDeFin: boolean;
  /**
   * Modo maratón: en un episodio que llega ENCADENADO del anterior, salta solo la cabecera y el resumen. Antes los
   * saltaba siempre (también al abrir un episodio a mano o al reanudar), y por eso se llegó a quitar.
   */
  modoMaraton: boolean;
  /*
   * Salvapantallas de fondos, en minutos de quietud. 0 lo apaga.
   *
   * Dos tiempos y no uno porque no es lo mismo: en el menú no hay nada que
   * mirar y puede entrar pronto; en pausa te has levantado un momento y que
   * te tape la película a los dos minutos es un incordio. Esta tele es Neo
   * QLED, no OLED, así que esto es estética, no defensa contra el quemado.
   */
  salvaMenu: number;
  salvaPausa: number;
  /** Idioma de la interfaz: 'en' por defecto para nuevas instalaciones, 'es' para instalaciones existentes. */
  idiomaInterfaz: 'en' | 'es';
  /** Mandar al servidor el registro técnico (arranque, fallos, peticiones que fallan). Como «Enviar informes técnicos» de Android. */
  informes: boolean;
};

const POR_DEFECTO: Ajustes = {
  /*
   * Todos los efectos, y no por gusto: medido en la QN93A con 363 tarjetas en
   * pantalla y veinte saltos de foco seguidos, «completo» da 16,8 ms de mediana
   * por fotograma —60 por segundo clavados— y ningún fotograma por encima de
   * 18,3 ms. «rapido», que quita sombras y transiciones, midió un fotograma de
   * 33,7 ms. O sea que la tele mueve la interfaz bonita sin despeinarse y
   * quitarle cosas no la hacía ir mejor.
   */
  rendimiento: 'completo',
  heroeRotar: true,
  heroeSegundos: 9,
  reanudar: true,
  saltoCorto: 15,
  saltoLargo: 60,
  ordenMenu: [],
  ocultos: [],
  tamanoSubtitulos: 100,
  fondoSubtitulos: 'sombra',
  subirSubtitulos: 0,
  modoAudio: 'normal',
  passthroughAvanzado: false,
  saltarCabecera: true,
  sintoniaFicha: false,
  estuche3D: false,
  horaDeFin: true,
  modoMaraton: true,
  salvaMenu: 2,
  salvaPausa: 5,
  idiomaInterfaz: 'en',
  informes: true,
};

let actuales: Ajustes = POR_DEFECTO;

export function cargarAjustes(): Ajustes {
  try {
    const crudo = localStorage.getItem(CLAVE);
    if (crudo) {
      const guardado = JSON.parse(crudo) as Partial<Ajustes>;
      actuales = {
        rendimiento: guardado.rendimiento || POR_DEFECTO.rendimiento,
        heroeRotar: guardado.heroeRotar !== false,
        heroeSegundos: guardado.heroeSegundos || POR_DEFECTO.heroeSegundos,
        reanudar: guardado.reanudar !== false,
        saltoCorto: guardado.saltoCorto || POR_DEFECTO.saltoCorto,
        saltoLargo: guardado.saltoLargo || POR_DEFECTO.saltoLargo,
        ordenMenu: guardado.ordenMenu || [],
        ocultos: guardado.ocultos || [],
        tamanoSubtitulos: guardado.tamanoSubtitulos || POR_DEFECTO.tamanoSubtitulos,
        fondoSubtitulos: guardado.fondoSubtitulos === 'caja' ? 'caja' : 'sombra',
        // `??`: cero es «donde siempre», no «sin valor».
        subirSubtitulos: guardado.subirSubtitulos ?? 0,
        modoAudio: guardado.modoAudio || POR_DEFECTO.modoAudio,
        passthroughAvanzado: guardado.passthroughAvanzado === true,
        saltarCabecera: guardado.saltarCabecera !== false,
        sintoniaFicha: guardado.sintoniaFicha === true,
        estuche3D: guardado.estuche3D === true,
        horaDeFin: guardado.horaDeFin !== false,
        modoMaraton: guardado.modoMaraton !== false,
        idiomaInterfaz: guardado.idiomaInterfaz || (crudo ? 'es' : 'en'),
        /*
         * Con `??`, no con `||`: cero es «apagado», un valor legítimo que `||`
         * convertiría en el de por defecto. Faltaban los dos aquí —estaban en
         * `POR_DEFECTO` pero no en esta reconstrucción—, así que en cualquier
         * tele con ajustes guardados quedaban en `undefined`, y como la
         * comprobación es `aj.salvaPausa > 0`, el salvapantallas no llegaba a
         * salir nunca.
         */
        salvaMenu: guardado.salvaMenu ?? POR_DEFECTO.salvaMenu,
        salvaPausa: guardado.salvaPausa ?? POR_DEFECTO.salvaPausa,
        informes: guardado.informes !== false,
      };
    }
  } catch (e) {
    actuales = POR_DEFECTO;
  }
  aplicarRendimiento();
  return actuales;
}

export const ajustes = () => actuales;

export function guardarAjustes(cambios: Partial<Ajustes>) {
  actuales = Object.assign({}, actuales, cambios);
  try {
    localStorage.setItem(CLAVE, JSON.stringify(actuales));
  } catch (e) {
    /* sin almacenamiento: valdrá solo para esta sesión */
  }
  aplicarRendimiento();
}

/** Todo como recién instalado, menos el idioma y el orden del menú (que tiene su propio «Restablecer»). */
export function restablecerAjustes() {
  const { idiomaInterfaz, ordenMenu, ocultos } = actuales;
  guardarAjustes(Object.assign({}, POR_DEFECTO, { idiomaInterfaz, ordenMenu, ocultos }));
}

/** El modo se aplica con una clase en <body> y lo resuelve el CSS. */
function aplicarRendimiento() {
  const clases = document.body.className.split(/\s+/).filter((c) => c.indexOf('rend-') !== 0);
  clases.push('rend-' + actuales.rendimiento);
  document.body.className = clases.join(' ').trim();
}

/** Ordena las claves del menú según la preferencia, sin perder ninguna nueva. */
export function ordenar<T extends { clave: string }>(lista: T[]): T[] {
  const orden = actuales.ordenMenu;
  const ocultos = actuales.ocultos;
  const visibles = lista.filter((d) => ocultos.indexOf(d.clave) < 0);
  if (orden.length === 0) return visibles;

  const posicion = (clave: string) => {
    const i = orden.indexOf(clave);
    return i < 0 ? 999 : i;
  };
  return visibles.slice().sort((a, b) => posicion(a.clave) - posicion(b.clave));
}
