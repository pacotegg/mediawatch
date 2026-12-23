/* Reproductor: pantalla de información. */
import { idioma, servidor } from './api.ts';
import { esc, reloj } from './comun.ts';
import { nombreAudio } from './video-audio.ts';
import type { PiezasInfo, Video } from './video-tipos.ts';

/** Peso legible, para la pantalla de información. */
function peso(bytes: number): string {
  if (!bytes) return '—';
  const gb = bytes / 1073741824;
  return gb >= 1 ? gb.toFixed(2) + ' GB' : Math.round(bytes / 1048576) + ' MB';
}

/** ffprobe devuelve «matroska,webm»; en pantalla basta con «MKV». */
function nombreContenedor(c: string | undefined): string {
  const primero = (c || '').split(',')[0];
  if (primero === 'matroska') return 'MKV';
  if (primero === 'mov' || primero === 'mp4') return 'MP4';
  return primero.toUpperCase();
}

export function piezasInfo(vid: Video): PiezasInfo {
  const { panelInfo } = vid;

  /* ---------------------------------------------------------- información */

  const filaInfo = (etiqueta: string, valor: string) =>
    '<div class="fila-info"><span>' + esc(etiqueta) + '</span><b>' + esc(valor) + '</b></div>';

  const NOMBRE_MODO: Record<string, string> = {
    normal: 'Normal (la pista original, intacta)',
    night: 'Nocturno: menos golpes, voces al mismo nivel',
    dialogue: 'Voces claras: mezcla a estéreo subiendo el centro',
  };

  function pintarInfo() {
    const inf = vid.infoServidor;
    const v = inf && inf.video ? inf.video : null;
    const pistaAudio = inf && inf.audio[vid.audioOrdinal] ? inf.audio[vid.audioOrdinal] : undefined;
    const subs = vid.reproductor.pistasNativas('TEXT');

    panelInfo.innerHTML =
      '<h3>Reproducción</h3>' +
      filaInfo(
        'Modo',
        vid.modoAudio !== 'normal'
          ? 'Audio reprocesado a DD+ · vídeo sin tocar'
          : vid.convertir
            ? 'Audio convertido a DD+ 5.1 · vídeo sin tocar'
            : 'Directo: el fichero original, sin transcodificar',
      ) +
      filaInfo(
        'Fichero',
        (inf ? nombreContenedor(inf.container) : '') +
          (inf && inf.size ? ' · ' + peso(inf.size) : '') +
          (inf && inf.bitrate ? ' · ' + Math.round(inf.bitrate / 1000000) + ' Mb/s' : ''),
      ) +
      filaInfo(
        'Vídeo',
        v
          ? (v.codec || '').toUpperCase() + ' · ' + v.width + '×' + v.height +
            ' · ' + (Math.round(v.fps * 1000) / 1000) + ' fps' + (v.hdr ? ' · ' + v.hdr : '')
          : '—',
      ) +
      filaInfo(
        'Audio',
        pistaAudio
          ? nombreAudio(pistaAudio) + (vid.porTuberia() ? ' → reprocesado' : ' → tal cual a la barra')
          : '—',
      ) +
      filaInfo('Escucha', NOMBRE_MODO[vid.modoAudio]) +
      filaInfo(
        'Subtítulos',
        vid.subOrdinal < 0
          ? 'Apagados'
          : (subs[vid.subOrdinal] && subs[vid.subOrdinal].idioma ? idioma(subs[vid.subOrdinal].idioma) : 'Pista ' + (vid.subOrdinal + 1)) +
            ' · del propio fichero, sin quemar' +
            (vid.retardoSubs ? ' · desfase ' + (vid.retardoSubs / 1000).toFixed(1) + ' s' : ''),
      ) +
      (inf && inf.chapters && inf.chapters.length > 1 ? filaInfo('Capítulos', String(inf.chapters.length)) : '') +
      filaInfo('Estado', vid.reproductor.estado() + ' · ' + reloj(vid.reproductor.tiempo()) + ' de ' + reloj(vid.total())) +
      filaInfo('Servidor', servidor().replace(/^https?:\/\//, '')) +
      (vid.reproductor.fallo ? filaInfo('Último aviso', vid.reproductor.fallo) : '');
  }

  const alternarInfo = () => {
    vid.infoVisible = !vid.infoVisible;
    panelInfo.style.display = vid.infoVisible ? 'block' : 'none';
    if (vid.infoVisible) pintarInfo();
  };

  return { pintarInfo, alternarInfo };
}
