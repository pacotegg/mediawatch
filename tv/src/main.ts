/** La app de la tele: aquí solo arranca, vigila los fallos y pone el salvapantallas. Cada pantalla está en su archivo. */
import { token, api, olvidarToken, imagen, enviarRegistro, servidor } from './api.ts';
import { ajustes, cargarAjustes } from './ajustes.ts';
import { tr } from './i18n.ts';
import { TECLA, iniciarNavegacion, avisarDeFallos } from './nav.ts';
import { cargarAppsInstaladas } from './plataformas.ts';
import { apuntar } from './registro.ts';
import { publicarVistaPrevia, itemDeLaVistaPrevia } from './vista-previa.ts';
import { guardarPortada, leerPortada } from './portada-guardada.ts';
import { aviso, infoPlataforma } from './comun.ts';
import {
  ajustarMenu, bibliotecas, perfilInfantil, ponerBibliotecas, ponerPerfilInfantil, ponerPortadaGuardada, ponerSoyAdmin,
  portadaGuardada, reproductorActivo, type DatosPortada, ultimaTecla,
} from './menu.ts';
import { audioTema, turnoPantalla } from './volver.ts';
import './tarjetas.ts';
import './imagenes.ts';
import { pantallaPortada } from './portada.ts';
import './listados.ts';
import { pantallaBuscar } from './buscador.ts';
import { pantallaFicha } from './ficha.ts';
import './pistas.ts';
import { pantallaReproductor } from './video.ts';
import './pantalla-ajustes.ts';
import { pantallaConexion } from './conexion.ts';
import './dialogos.ts';
import './coleccionista.ts';
import './extras.ts';
import './editar-metadatos.ts';
import './persona.ts';
import './pantalla-plataformas.ts';
import './filtros.ts';
import './vuelo-cartel.ts';

/* La misma que `version` de public/config.xml: al subirla, subir las dos. */
export const VERSION_APP = '3.68.30';

/*
 * El móvil como mando.
 *
 * Cada dos segundos se pregunta al servidor si el móvil ha mandado algo, desde
 * cualquier pantalla: un texto para buscar —escribir «El halcón maltés» con
 * las flechas son cuarenta pulsaciones— o «ver esto en la tele», que arranca
 * el reproductor donde el móvil lo dejó. Es lo que hace Chromecast, pero con
 * esta aplicación de receptor, que es lo que tiene una Samsung sin Google Cast.
 *
 * Mientras se ve algo no se pregunta: el servidor guarda la orden dos minutos
 * y se recoge al salir del reproductor. Si el servidor no contesta no pasa
 * nada y no se avisa: esto es un añadido.
 */
function despacharTeclaVirtual(tecla: string) {
  const mapa: Record<string, number> = {
    arriba: TECLA.ARRIBA,
    abajo: TECLA.ABAJO,
    izquierda: TECLA.IZQUIERDA,
    derecha: TECLA.DERECHA,
    ok: TECLA.ENTRAR,
    atras: TECLA.ATRAS,
    play_pause: TECLA.PLAY_PAUSA,
  };
  const codigo = mapa[tecla];
  if (!codigo) return;
  const evt = new KeyboardEvent('keydown', { keyCode: codigo, which: codigo, bubbles: true, cancelable: true });
  Object.defineProperty(evt, 'keyCode', { get: () => codigo });
  Object.defineProperty(evt, 'which', { get: () => codigo });
  document.dispatchEvent(evt);
}

/*
 * El servidor entrega cada aviso UNA vez a quien pregunte. Había un segundo sondeo dentro del reproductor y este se los
 * llevaba sin enseñarlos (mensajes, «para» y el aviso de reinicio casi nunca se veían): ahora solo pregunta este.
 */
let alPararDesdeAviso: ((motivo: string | null) => void) | null = null;
/** Un módulo no puede cambiar la variable de otro: se cambia por aquí. */
export const ponerAlPararDesdeAviso = (v: ((motivo: string | null) => void) | null) => { alPararDesdeAviso = v; };

let escuchandoAlMovil = false;
function escucharAlMovil() {
  // `arrancar` se repite al emparejar o cambiar de servidor: sin esto, cada vez quedaba otro sondeo más.
  if (escuchandoAlMovil) return;
  escuchandoAlMovil = true;
  /*
   * Consulta en espera (`espera=1`): el servidor la sostiene hasta 8 s y contesta en cuanto hay algo, y aquí se vuelve
   * a preguntar enseguida. Antes se preguntaba cada 1,2 s y cada tecla del mando del móvil tardaba eso en notarse.
   * Una sola consulta a la vez: con el servidor caído no se amontonan, se espera 3 s entre intentos.
   */
  let ordenDelMovil: { orden: { itemId: number; fileId: number; episodeId: number | null; position: number }; cuando: number } | null = null;
  let busquedaDelMovil: string | null = null;
  const consultar = () => {
    if (!token()) { window.setTimeout(consultar, 2000); return; }
    let siguiente = 150;
    api
      .mando()
      .then((r) => {
        // Con el límite diario agotado el servidor manda «parar» en CADA consulta y sin esperar: fuera del reproductor no
        // hay nada que parar, y enseñarlo repetiría el aviso sin parar.
        if (r.parar) {
          siguiente = 1200;
          if (alPararDesdeAviso) alPararDesdeAviso(r.mensaje);
        } else if (r.mensaje) {
          aviso('Mensaje: ' + r.mensaje);
        }
        const teclas = r.teclas && r.teclas.length ? r.teclas : r.tecla ? [r.tecla] : [];
        // Un respiro entre una y otra: un «ok» abre una pantalla y la siguiente flecha ya debe caer en ella.
        teclas.forEach((t, i) => window.setTimeout(() => despacharTeclaVirtual(t), i * 120));
        /*
         * El servidor entrega la orden UNA vez: si llega viendo otra cosa (o junto a teclas) se guarda aquí y se abre al
         * salir del reproductor. Antes se tiraba y el móvil decía «lo recoge al salir» (03/12/2026). Caduca a 30 min.
         */
        if (r.reproducir) {
          ordenDelMovil = { orden: r.reproducir, cuando: Date.now() };
          if (document.body.classList.contains('viendo')) aviso('Desde el móvil: se abrirá al salir del vídeo');
        }
        if (r.buscar) busquedaDelMovil = r.buscar;
        if (teclas.length || document.body.classList.contains('viendo')) return;
        if (ordenDelMovil && Date.now() - ordenDelMovil.cuando > 30 * 60_000) ordenDelMovil = null;
        if (ordenDelMovil) {
          const o = ordenDelMovil.orden;
          ordenDelMovil = null;
          busquedaDelMovil = null;
          aviso('Desde el móvil: reproduciendo…');
          api
            .ficha(o.itemId)
            .then((ficha) => pantallaReproductor(ficha, o.fileId, o.episodeId, o.position))
            .catch(() => aviso('No se pudo abrir lo que mandó el móvil'));
          return;
        }
        if (busquedaDelMovil) {
          const texto = busquedaDelMovil;
          busquedaDelMovil = null;
          aviso('Desde el móvil: «' + texto + '»');
          pantallaBuscar(texto);
        }
      })
      .catch(() => { siguiente = 3000; })
      .then(() => { window.setTimeout(consultar, siguiente); });
  };
  consultar();
}

/*
 * Pantalla de arranque (#arranque en index.html): se queda al menos 0,9 s para que el logo llegue a verse entero y se
 * funde al tener la primera pantalla. Con tope de 10 s por si algo no llega a contestar.
 */
const inicioArranque = Date.now();
function quitarArranque() {
  const capa = document.getElementById('arranque');
  if (!capa || capa.classList.contains('fuera')) return;
  window.setTimeout(() => {
    capa.classList.add('fuera');
    window.setTimeout(() => { if (capa.parentElement) capa.parentElement.removeChild(capa); }, 500);
  }, Math.max(0, 900 - (Date.now() - inicioArranque)));
}
window.setTimeout(quitarArranque, 10_000);

/**
 * Trae la portada de verdad después de pintar la guardada. Si nadie ha tocado el mando se cambia en el sitio; si ya se está
 * moviendo, se deja lista para la próxima vez que se vuelva al inicio. Sin servidor, lo dice una vez y sigue intentándolo.
 */
async function refrescarPortada(avisado = false): Promise<void> {
  const turno = turnoPantalla;
  const tecla = ultimaTecla;
  try {
    const [b, datos] = await Promise.all([api.bibliotecas(), api.portada()]);
    ponerBibliotecas(b);
    ponerPortadaGuardada({ datos, cuando: Date.now() });
    guardarPortada(localStorage, datos, b);
    publicarVistaPrevia(datos.rows);
    if (turno === turnoPantalla && tecla === ultimaTecla) void pantallaPortada(true);
    if (avisado) aviso(tr('Ya hay conexión con el servidor', 'Connected to the server'));
  } catch (e) {
    if ((e as { status?: number }).status === 401) {
      olvidarToken();
      void pantallaConexion();
      return;
    }
    if (!avisado) aviso(tr('El servidor no contesta. Reintentando…', 'The server is not responding. Retrying…'));
    window.setTimeout(() => void refrescarPortada(true), 6000);
  }
}

export async function arrancar() {
  if (!token()) {
    quitarArranque();
    void pantallaConexion();
    return;
  }
  // Con una portada guardada se pinta al momento y se refresca por detrás; sin ella, como siempre.
  const deAntes = leerPortada<DatosPortada, typeof bibliotecas>(localStorage);
  if (deAntes) {
    ponerBibliotecas(deAntes.bibliotecas);
    ponerPortadaGuardada({ datos: deAntes.datos, cuando: Date.now() });
  } else {
    try {
      ponerBibliotecas(await api.bibliotecas());
    } catch (e) {
      ponerBibliotecas([]);
    }
  }
  // Solo el administrador borra: a los demás no se les enseña el botón.
  api.yo().then((u) => {
    ponerSoyAdmin(u.is_admin === 1);
    ponerPerfilInfantil(Boolean(u.kid_ratings && u.kid_ratings.length > 0));
  }).catch(() => undefined);
  pantallaPortada(Boolean(deAntes)).then(() => {
    quitarArranque();
    if (deAntes) void refrescarPortada();
    // Filas en el menú de la tele (ver vista-previa.ts) con lo que ya trajo la portada.
    if (portadaGuardada) publicarVistaPrevia(portadaGuardada.datos.rows);
    // Abierta desde una carátula del menú de la tele: a su ficha.
    const desdeMenu = itemDeLaVistaPrevia();
    if (desdeMenu) void pantallaFicha(desdeMenu);
  }, quitarArranque);
  // Con la app ya abierta, la carátula llega por este evento (eden_resume en config.xml).
  window.addEventListener('appcontrol', () => {
    const id = itemDeLaVistaPrevia();
    if (id && !document.body.classList.contains('viendo')) void pantallaFicha(id);
  });
  escucharAlMovil();
}

/*
 * Fondos de la biblioteca, en pausa o en el menú, con tiempos distintos a
 * propósito: en pausa alguien se ha levantado un momento, así que el margen
 * por defecto es mayor (5 min) que en el menú (2 min), donde no hay nada que
 * perder por entrar antes. Vale cualquier pantalla que no sea el reproductor
 * —portada, rejilla, ficha, buscar, ajustes—: si llevas dos minutos sin tocar
 * el mando, ya no estás leyendo nada.
 *
 * Los fondos son los que ya trajo la portada (`portadaGuardada`): no hace
 * falta pedirle nada nuevo al servidor, y con 1.802 títulos con fanart en la
 * biblioteca, lo que ya está cargado en memoria (héroe + todas las filas) da
 * de sobra para no repetir en una sesión larga.
 */
let capaSalva: HTMLElement | null = null;
let cicloSalva = 0;
let ultimaActividad = Date.now();
let fondosSalva: { id: number; title: string; usePoster?: boolean }[] = [];
let indiceSalva = -1;
let ladoASalva = true;
const INTERVALO_SALVA_MS = 14_000;

function fondosParaSalva(): { id: number; title: string; usePoster?: boolean }[] {
  if (!portadaGuardada) return [];
  const vistos = new Set<number>();
  const salida: { id: number; title: string; usePoster?: boolean }[] = [];
  const candidatos = portadaGuardada.datos.hero.concat(...portadaGuardada.datos.rows.map((r) => r.items));
  for (const t of candidatos) {
    if (perfilInfantil && t.kind !== 'movie') continue;
    if (t.has_fanart && !vistos.has(t.id)) {
      vistos.add(t.id);
      salida.push({ id: t.id, title: t.title });
    } else if (perfilInfantil && t.has_poster && !vistos.has(t.id)) {
      vistos.add(t.id);
      salida.push({ id: t.id, title: t.title, usePoster: true });
    }
  }
  // Al azar, no el orden de la portada: si no, cada sesión larga ve la misma secuencia.
  for (let i = salida.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [salida[i], salida[j]] = [salida[j], salida[i]];
  }
  return salida;
}

/** Cambia al siguiente fondo con un cruce suave; el que entra hace un zoom lento. */
function avanzarSalva() {
  if (!capaSalva || !fondosSalva.length) return;
  indiceSalva = (indiceSalva + 1) % fondosSalva.length;
  const t = fondosSalva[indiceSalva];
  const entra = capaSalva.querySelector<HTMLImageElement>(ladoASalva ? '[data-salva-a]' : '[data-salva-b]')!;
  const sale = capaSalva.querySelector<HTMLImageElement>(ladoASalva ? '[data-salva-b]' : '[data-salva-a]')!;
  const titulo = capaSalva.querySelector<HTMLElement>('[data-salva-titulo]')!;
  ladoASalva = !ladoASalva;
  entra.classList.remove('activa');
  entra.onload = () => {
    void entra.offsetWidth; // reinicia la animación de zoom del CSS
    entra.classList.add('activa');
    sale.classList.remove('activa');
    titulo.textContent = t.title;
  };
  entra.src = t.usePoster ? imagen.poster(t.id, 600) : imagen.fondo(t.id, 1920);
}

function mostrarSalvapantallas() {
  if (capaSalva) return;
  fondosSalva = fondosParaSalva();
  if (fondosSalva.length < 2) return; // recién arrancado, sin portada cargada todavía
  indiceSalva = -1;
  ladoASalva = true;
  const div = document.createElement('div');
  div.className = 'salva';
  div.innerHTML =
    '<img class="salva-img" data-salva-a alt="">' +
    '<img class="salva-img" data-salva-b alt="">' +
    '<div class="salva-velo"></div>' +
    '<div class="salva-titulo" data-salva-titulo></div>';
  document.body.appendChild(div);
  capaSalva = div;
  avanzarSalva();
  cicloSalva = window.setInterval(avanzarSalva, INTERVALO_SALVA_MS);
}

function ocultarSalvapantallas() {
  if (!capaSalva) return;
  window.clearInterval(cicloSalva);
  capaSalva.remove();
  capaSalva = null;
}

// Captura, no burbuja: así se adelanta a cualquier pantalla y, si el
// salvapantallas está encendido, se traga la tecla entera — la que lo quita
// no debe además activar el botón que tuviera el foco debajo.
document.addEventListener('keydown', (e) => {
  ultimaActividad = Date.now();
  if (capaSalva) {
    e.preventDefault();
    e.stopImmediatePropagation();
    ocultarSalvapantallas();
  }
}, true);

window.setInterval(() => {
  if (capaSalva) return;
  const aj = ajustes();
  const inactivoMin = (Date.now() - ultimaActividad) / 60_000;
  const enPausa = reproductorActivo !== null && reproductorActivo.estado() === 'PAUSED';
  const enMenu = !enPausa && !document.body.classList.contains('viendo');
  if (enPausa && aj.salvaPausa > 0 && inactivoMin >= aj.salvaPausa) mostrarSalvapantallas();
  else if (enMenu && aj.salvaMenu > 0 && inactivoMin >= aj.salvaMenu) mostrarSalvapantallas();
}, 5_000);

cargarAjustes();
iniciarNavegacion();
// Qué apps hay instaladas: hace falta para ofrecer «abrir Movistar+» solo
// cuando esa app existe de verdad. La tele tarda un momento en contestar.
cargarAppsInstaladas();

/*
 * En una tele no hay consola que abrir. Un fallo suelto se traduce en que algo
 * deja de responder sin decir nada, y desde el sofa no hay manera de saber si
 * se ha roto la aplicacion, el servidor o la red. Estos dos avisos convierten
 * ese silencio en una linea en pantalla, que es lo unico que hace falta para
 * saber por donde mirar.
 */
avisarDeFallos((mensaje) => { apuntar('fallo al pulsar: ' + mensaje); aviso('Fallo al pulsar: ' + mensaje); });
window.addEventListener('error', (e) => {
  const donde = e.filename ? ' (' + String(e.filename).split('/').pop() + ':' + e.lineno + ')' : '';
  apuntar('fallo: ' + (e.message || 'desconocido') + donde);
  aviso('Fallo: ' + (e.message || 'desconocido') + donde);
});
window.addEventListener('unhandledrejection', (e) => {
  const razon = (e as PromiseRejectionEvent).reason;
  apuntar('fallo sin atender: ' + ((razon && (razon as Error).message) || String(razon)));
  aviso('Fallo sin atender: ' + ((razon && (razon as Error).message) || String(razon)));
});

/*
 * Registro técnico hacia el servidor (ver registro.ts): una línea de arranque y envío cada minuto, a los 20 s de
 * arrancar y al volver a primer plano. Con «Enviar informes técnicos» apagado se sigue apuntando en la tele, pero no sale.
 */
function modeloTele(): string {
  try {
    const w = window as unknown as { webapis?: { productinfo?: { getRealModel?: () => string; getFirmware?: () => string } } };
    const pi = w.webapis && w.webapis.productinfo;
    if (pi && pi.getRealModel) return pi.getRealModel() + (pi.getFirmware ? ' fw ' + pi.getFirmware() : '');
  } catch (e) { /* sin productinfo */ }
  return navigator.userAgent.slice(0, 60);
}
const dispositivoTele = infoPlataforma() + ' · ' + modeloTele();
const enviarSiToca = () => { if (ajustes().informes) void enviarRegistro(VERSION_APP, dispositivoTele); };
apuntar('arranque ' + VERSION_APP + ' · ' + dispositivoTele + ' · ' + window.innerWidth + 'x' + window.innerHeight + ' · servidor ' + servidor());
window.setTimeout(enviarSiToca, 20_000);
window.setInterval(enviarSiToca, 60_000);
document.addEventListener('visibilitychange', () => {
  apuntar(document.visibilityState === 'hidden' ? 'a segundo plano' : 'vuelve a primer plano');
  // La música de la ficha no debe seguir sonando encima de otra app; al volver, sigue si la ficha sigue ahí.
  if (audioTema) {
    if (document.visibilityState === 'hidden') audioTema.pause();
    else audioTema.play().catch(() => undefined);
  }
  if (document.visibilityState === 'visible') window.setTimeout(enviarSiToca, 3000);
});

// El menú se abre y cierra según dónde esté el foco; la navegación ya lo ha
// movido cuando llega este manejador, porque se registró antes.
document.addEventListener('keydown', () => setTimeout(ajustarMenu, 0));

void arrancar();
