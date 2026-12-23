/* Reproductor: pista de audio y modo de escucha. */
import { idioma } from './api.ts';
import { guardarAjustes } from './ajustes.ts';
import { alPulsar } from './nav.ts';
import { aviso, avisoRapido } from './comun.ts';
import { disposicionCanales, esAtmos, nombreCodecAudio, recordarSerie, seleccion, type PistaInfo } from './pistas.ts';
import { menuLista, type OpcionLista } from './dialogos.ts';
import type { PiezasAudio, Video } from './video-tipos.ts';

export function nombreAudio(a: PistaInfo): string {
  const canales = a.channels ? ' ' + disposicionCanales(a.channels) : '';
  return idioma(a.language) + ' · ' + nombreCodecAudio(a.codec, esAtmos(a)) + canales;
}

export function piezasAudio(vid: Video): PiezasAudio {
  const { fileId, ficha, extra } = vid;

  // Antes, este botón pasaba al modo siguiente a ciegas; ahora se elige en un menú (los mismos tres del de audio).
  const menuEscucha = () => {
    const opciones: OpcionLista[] = [
      { valor: -10, texto: 'Normal', nota: 'la pista llega intacta; el Atmos sigue siendo Atmos' },
      { valor: -11, texto: 'Volumen nocturno', nota: 'comprime los golpes; recodifica a DD+ y se pierde el Atmos' },
      { valor: -12, texto: 'Voces claras', nota: 'estéreo con el canal central subido; se pierde el multicanal' },
    ];
    const actualModo = vid.modoAudio === 'night' ? -11 : vid.modoAudio === 'dialogue' ? -12 : -10;
    menuLista('Escucha', opciones, actualModo, (v) => { cambiarAudio(v); vid.construirBotones(); }, () => alPulsar(vid.manejarTeclas), vid.anclaMenu());
  };

  const menuAudio = () => {
    if (!vid.infoServidor || !vid.infoServidor.audio.length) {
      aviso('Todavía no se han leído las pistas');
      return;
    }
    const opciones: OpcionLista[] = vid.infoServidor.audio.map((a, n) => ({
      valor: n,
      texto: nombreAudio(a),
      nota: a.compatible === false ? 'la tele no la lee: el servidor la convierte a DD+ 5.1' : undefined,
    }));
    // Los modos de escucha tienen su propio botón y menú (menuEscucha) desde el 03/12/2026: aquí solo las pistas.

    menuLista('Pista de audio', opciones, vid.audioOrdinal, cambiarAudio, () => alPulsar(vid.manejarTeclas), vid.anclaMenu());
  };

  function cambiarAudio(n: number) {
    const inf = vid.infoServidor;
    if (!inf) return;

    if (n <= -10) {
      const nuevo = n === -11 ? 'night' : n === -12 ? 'dialogue' : 'normal';
      if (nuevo === vid.modoAudio) return;
      vid.modoAudio = nuevo as 'normal' | 'night' | 'dialogue';
      guardarAjustes({ modoAudio: vid.modoAudio });
      vid.abrirFlujo(vid.reproductor.tiempo());
      avisoRapido(vid.modoAudio === 'normal' ? 'Audio original' : vid.modoAudio === 'night' ? 'Volumen nocturno' : 'Voces claras');
      return;
    }

    const pista = inf.audio[n];
    const necesitaConvertir = !!pista && pista.compatible === false;
    const antes = vid.porTuberia();
    vid.audioOrdinal = n;
    vid.audioId = pista ? pista.id : undefined;
    vid.convertir = necesitaConvertir;
    seleccion.fileId = fileId;
    seleccion.audio = n;
    seleccion.audioId = vid.audioId;
    seleccion.convertir = necesitaConvertir;
    if (ficha.kind === 'show' && !extra) recordarSerie(ficha.id, 'audio', inf, n);

    // Volver a la primera pista es el fichero en crudo; cualquier otra, o una
    // que hay que convertir, es otro flujo del servidor (ver `porTuberia`).
    if (vid.porTuberia() || antes) {
      vid.abrirFlujo(vid.reproductor.tiempo());
      aviso(necesitaConvertir ? 'Convirtiendo el audio a DD+ 5.1…' : 'Cambiando de pista…');
      return;
    }
    if (vid.reproductor.elegirAudio(n)) avisoRapido('Audio: ' + nombreAudio(pista));
    else vid.abrirFlujo(vid.reproductor.tiempo());
  }

  return { menuEscucha, menuAudio };
}
