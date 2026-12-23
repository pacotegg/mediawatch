/* Reproductor: miniatura del punto al que vas a saltar. */
import { imagen, api, type Tira } from './api.ts';
import { reloj } from './comun.ts';
import type { PiezasPrevia, Video } from './video-tipos.ts';

/** Lo que el panel de controles deja libre a cada lado; igual que su `padding`. */
const MARGEN_OSD = 110;

/** Las miniaturas son de 160 px: en una pantalla de 1920 hay que agrandarlas. */
const ESCALA_PREVIA = 2;

export function piezasPrevia(vid: Video): PiezasPrevia {
  const { fileId, previaFoto, previaHora, previa } = vid;

  /* --------------------------------------------------- vista previa del salto */

  /**
   * Miniatura del punto al que vas a caer.
   *
   * La tira la fabrica el lote del servidor (solo fotogramas clave, hojas de
   * 10x10 miniaturas de 160 px). Pedirla NO la fabrica, y el lote se aparta
   * mientras alguien ve algo: si no está al abrir, no va a aparecer durante la
   * película, así que se pregunta una sola vez (antes, cada 30 s hasta 20 veces).
   */
  const pedirTira = () => {
    if (vid.cerrado || vid.tira) return;
    api
      .tira(fileId)
      .then((r) => {
        if ((r as Tira).times && (r as Tira).times.length) vid.tira = r as Tira;
      })
      .catch(() => undefined);
  };

  /** La miniatura más cercana a ese segundo; los tiempos no vienen ordenados. */
  const miniaturaPara = (segundos: number): number => {
    const t = vid.tira as Tira;
    let mejor = 0;
    let distancia = Infinity;
    for (let n = 0; n < t.times.length; n++) {
      const d = t.times[n] > segundos ? t.times[n] - segundos : segundos - t.times[n];
      if (d < distancia) {
        distancia = d;
        mejor = n;
      }
    }
    return mejor;
  };

  const mostrarPrevia = (segundos: number, porcentaje: number) => {
    if (!vid.tira) return;
    const t = vid.tira;
    const n = miniaturaPara(segundos);
    const porHoja = t.columns * t.rows;
    const hoja = Math.floor(n / porHoja);
    const dentro = n % porHoja;
    const columna = dentro % t.columns;
    const fila = Math.floor(dentro / t.columns);

    const ancho = t.tileWidth * ESCALA_PREVIA;
    const alto = t.tileHeight * ESCALA_PREVIA;
    previaFoto.style.width = ancho + 'px';
    previaFoto.style.height = alto + 'px';
    previaFoto.style.backgroundImage = 'url(' + imagen.tira(fileId, hoja) + ')';
    previaFoto.style.backgroundSize = t.columns * ancho + 'px ' + t.rows * alto + 'px';
    previaFoto.style.backgroundPosition = -columna * ancho + 'px ' + -fila * alto + 'px';
    previaHora.textContent = reloj(segundos);

    // El centro de la miniatura sigue a la marca, sin salirse de los márgenes
    // del panel: pegada al borde se veía cortada.
    const anchoUtil = 1920 - MARGEN_OSD * 2;
    const centro = MARGEN_OSD + (porcentaje / 100) * anchoUtil;
    const media = (t.tileWidth * ESCALA_PREVIA) / 2;
    previa.style.left = Math.round(Math.max(MARGEN_OSD, Math.min(1920 - MARGEN_OSD - media * 2, centro - media))) + 'px';
    previa.style.display = 'block';
  };

  const esconderPrevia = () => {
    previa.style.display = 'none';
  };

  return { pedirTira, miniaturaPara, mostrarPrevia, esconderPrevia };
}
