import { spawn } from 'node:child_process';
import { config } from '../config.ts';

/*
 * HDR a SDR con libplacebo (BT.2390) en vez de `vpp_qsv=tonemap=1`, que hunde las sombras a negro: con «Endgame» la tablet la
 * daba casi a oscuras (24/12/2026). Va igual de rápido en la Arc (4K a 1080p, 4,0x los dos). Necesita Vulkan, que no todos
 * los equipos tienen: se prueba una vez y, hasta que responda bien, se sigue con el de la gráfica.
 */
let placebo = false;

const FILTRO_TONO = 'libplacebo=tonemapping=bt.2390:colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv';

/**
 * Las opciones de `vpp_qsv` (tamaño y demás) para una salida SDR; con `hdr`, pasando antes el HDR a SDR. Sale en 8 bits,
 * o en 10 con `diez` (menos bandas en lo oscuro), que solo se cumple con libplacebo.
 * Sin nada que hacer en `vpp_qsv` (`entrada10`: el original ya es de 10 bits y no se escala) se salta ese paso: misma imagen,
 * fotograma a fotograma, en un 17 % menos de tiempo (25/12/2026).
 */
export function vppSdr(opciones: string[], hdr: boolean, diez = false, entrada10 = false): string {
  if (hdr && placebo && entrada10 && !opciones.length) return `hwdownload,format=p010,${FILTRO_TONO}:format=${diez ? 'p010' : 'nv12'}`;
  if (hdr && placebo) return `vpp_qsv=${[...opciones, 'format=p010'].join(':')},hwdownload,format=p010,${FILTRO_TONO}:format=${diez ? 'p010' : 'nv12'}`;
  return `vpp_qsv=${[...opciones, ...(hdr ? ['tonemap=1'] : []), 'format=nv12'].join(':')}`;
}

export function probarPlacebo(): Promise<boolean> {
  return new Promise((resolve) => {
    const fin = (ok: boolean) => { placebo = ok; resolve(ok); };
    const proc = spawn(config.ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-nostdin',
      '-f', 'lavfi', '-i', 'color=gray:s=320x180:r=24:d=0.2,format=p010,setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc',
      '-vf', `${FILTRO_TONO}:format=nv12`, '-f', 'null', '-',
    ], { windowsHide: true, stdio: 'ignore', timeout: 20_000 });
    proc.on('error', () => fin(false));
    proc.on('close', (code) => fin(code === 0));
  });
}
