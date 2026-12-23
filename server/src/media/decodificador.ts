/*
 * Decodificación por hardware para recodificar con la Arc (QSV).
 *
 * AV1 NO va por av1_qsv: con ffmpeg 8.1.1 y el driver 32.0.101.9261 no saca ni un fotograma con algunos AV1 (un 4K HDR
 * de 10 bits y muestras de 8 bits, error -17 al montar los filtros; 14/12/2026). Por D3D11VA y pasando los fotogramas a
 * QSV con `hwmap` salen todos, también saltando a mitad, a 4K, escalado y con tonemap. `-extra_hw_frames 16` no es
 * opcional: sin él los Simpsons (AV1 1080p) dieron 229 fotogramas de 360 («get_buffer() failed»); con él, 360.
 * `exacta`: al saltar a mitad, hevc_qsv pone a cada imagen la hora de unas cuantas antes (3-4 fotogramas, 125 ms tarde respecto al
 * sonido; medido el 23/12/2026 contra la CPU). Por D3D11VA sale clavada y va casi igual de rápido (19x contra 22x).
 * Medido después en la biblioteca con vpp_qsv: tarde en 13 de 24 HEVC (hasta 3 fotogramas) y en 6 de 10 H.264 (hasta 6); con
 * `exacta`, ninguno. Cuesta unos 0,35 s más al arrancar y luego va a la misma velocidad. D3D11VA solo existe en Windows, y se pide
 * la gráfica de Intel (0x8086) porque la primera del equipo puede ser otra.
 * Desde el principio, sin salto, todo sigue como siempre (`-hwaccel qsv`).
 */
export function entradaQsv(codec: string | undefined, exacta = false): { antes: string[]; filtro: string } {
  if (codec === 'av1' || (exacta && process.platform === 'win32')) {
    return {
      antes: [
        '-init_hw_device', 'd3d11va=d3,vendor_id=0x8086',
        '-init_hw_device', 'qsv=hw@d3',
        '-hwaccel', 'd3d11va',
        '-hwaccel_device', 'd3',
        '-hwaccel_output_format', 'd3d11',
        '-extra_hw_frames', '16',
      ],
      filtro: 'hwmap=derive_device=qsv,',
    };
  }
  return { antes: ['-hwaccel', 'qsv', '-hwaccel_output_format', 'qsv'], filtro: '' };
}
