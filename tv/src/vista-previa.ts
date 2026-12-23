/*
 * Filas de MediaWatch en el menú de la tele (Smart Hub Preview de Samsung, «personal preview»), como las de Plex.
 *
 * Probado en la QN93A el 03/12/2026, con la app instalada en modo desarrollador:
 *   - Desde la propia app NO existe webapis.preview: lo entrega el servicio de fondo (service/service.js, id
 *     Cineteca01.preview), al que se le pasa el JSON ya hecho. Se deja también el intento directo, que no cuesta nada.
 *   - Con carátulas WebP la tele pintó solo la fila de prueba en PNG: van en JPEG (`formato=jpg` en el servidor).
 */
import { imagen } from './api.ts';
import { apuntar } from './registro.ts';

type Fila = { key: string; title: string; items: { id: number; title: string }[] };

const ID_SERVICIO = 'Cineteca01.preview';

// `position`: la tele ordena secciones y carátulas por él (ascendente). Sin él las pintaba en un orden propio, no en el
// que llegan (foto del 03/12/2026: Continuar viendo revuelto con el servidor mandándolo bien).
function seccion(titulo: string, items: { id: number; title: string }[], posicion: number) {
  return {
    title: titulo,
    position: posicion,
    tiles: items.slice(0, 12).map((t, i) => ({
      position: i,
      title: t.title,
      // JPEG: con WebP la tele descartaba la fila entera (prueba del 03/12/2026).
      image_url: imagen.poster(t.id, 170) + '&formato=jpg',
      image_ratio: '2by3',
      action_data: JSON.stringify({ itemId: t.id }),
      is_playable: false,
    })),
  };
}

let espera = 0;
let ultimaEntregada = '';

/**
 * Se llama cada vez que llega una portada nueva: antes solo al arrancar, y con la app días en segundo plano el menú de la tele
 * enseñaba un «Continuar viendo» viejo. Espera 3 s (al arrancar llegan dos seguidas: vale la última) y no molesta a un vídeo.
 */
export function publicarVistaPrevia(filas: Fila[]) {
  window.clearTimeout(espera);
  espera = window.setTimeout(() => {
    if (document.body.classList.contains('viendo')) publicarVistaPrevia(filas);
    else entregar(filas);
  }, 3000);
}

function entregar(filas: Fila[]) {
  const w = window as unknown as {
    webapis?: { preview?: { setPreviewData: (json: string, ok?: () => void, mal?: (e: { message?: string }) => void) => void } };
    tizen?: any;
  };
  if (!w.tizen && !w.webapis) return;

  const sections: object[] = [];
  const seguir = filas.filter((f) => f.key === 'continue')[0];
  const recientes = filas.filter((f) => f.key === 'recent')[0];
  if (seguir && seguir.items.length) sections.push(seccion('Continuar viendo', seguir.items, sections.length));
  if (recientes && recientes.items.length) sections.push(seccion('Añadido recientemente', recientes.items, sections.length));
  const json = JSON.stringify({ sections: sections });
  if (json === ultimaEntregada) return;
  ultimaEntregada = json;
  apuntar('vista previa: ' + sections.length + ' secciones, ' + json.length + ' caracteres');

  // 1. Desde la app.
  try {
    if (w.webapis && w.webapis.preview) {
      w.webapis.preview.setPreviewData(json,
        () => apuntar('vista previa: setPreviewData desde la app OK'),
        (e) => apuntar('vista previa: setPreviewData desde la app FALLA: ' + (e && e.message)));
    } else {
      apuntar('vista previa: no existe webapis.preview en la app');
    }
  } catch (e) {
    apuntar('vista previa: setPreviewData desde la app lanza: ' + ((e as Error).message || String(e)));
  }

  // 2. Por el servicio de fondo.
  try {
    const t = w.tizen;
    const control = new t.ApplicationControl('http://tizen.org/appcontrol/operation/pick', null, 'image/jpeg', null,
      [new t.ApplicationControlData('caller', ['ForegroundApp']), new t.ApplicationControlData('preview', [json])]);
    t.application.launchAppControl(control, ID_SERVICIO,
      () => apuntar('vista previa: servicio lanzado'),
      (e: { name?: string; message?: string }) => apuntar('vista previa: el servicio no arranca: ' + (e && (e.name + ' ' + e.message))));
  } catch (e) {
    apuntar('vista previa: lanzar el servicio lanza: ' + ((e as Error).message || String(e)));
  }
}

/** Lo que trae una carátula pulsada en el menú de la tele (clave PAYLOAD), o null. */
export function itemDeLaVistaPrevia(): number | null {
  try {
    const t = (window as unknown as { tizen?: any }).tizen;
    if (!t) return null;
    const pedido = t.application.getCurrentApplication().getRequestedAppControl();
    const datos = pedido && pedido.appControl && pedido.appControl.data;
    if (!datos) return null;
    for (let i = 0; i < datos.length; i++) {
      if (datos[i].key === 'PAYLOAD') {
        const crudo = JSON.parse(datos[i].value[0]).values;
        const id = Number(JSON.parse(crudo).itemId);
        apuntar('vista previa: pulsada carátula ' + id);
        return id > 0 ? id : null;
      }
    }
  } catch (e) {
    apuntar('vista previa: PAYLOAD ilegible: ' + ((e as Error).message || String(e)));
  }
  return null;
}
