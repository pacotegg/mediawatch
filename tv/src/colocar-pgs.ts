/**
 * Tamaño y altura de un subtítulo de imagen (PGS): el `transform` del lienzo, con el origen en su esquina.
 * `caja` es lo pintado, en puntos del lienzo (`ancho` x `alto`), que se ve centrado y sin deformar en 1920x1080.
 * Crece desde su borde de abajo (o de arriba, si es un rótulo de la mitad superior) y nunca se sale de la pantalla.
 */
export function colocarPgs(caja: number[] | null, ancho: number, alto: number, tamano: number, subir: number): string {
  if (!caja || (tamano === 100 && !subir)) return '';
  const e = Math.min(1920 / ancho, 1080 / alto);
  const ox = (1920 - ancho * e) / 2;
  const oy = (1080 - alto * e) / 2;
  const izq = ox + caja[0] * e;
  const arr = oy + caja[1] * e;
  const der = ox + caja[2] * e;
  const aba = oy + caja[3] * e;
  const pedido = tamano / 100;
  const s = pedido <= 1 ? pedido : Math.max(1, Math.min(pedido, 1880 / (der - izq), 1040 / (aba - arr)));
  const esDeAbajo = (arr + aba) / 2 > 540;
  // Límites: 20 px de margen, o donde ya estuviera si el disco lo puso más al borde.
  const entre = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const x = entre(((izq + der) / 2) * (1 - s), Math.min(20, izq) - izq * s, Math.max(1900, der) - der * s);
  const y = entre((esDeAbajo ? aba : arr) * (1 - s) - (esDeAbajo ? subir : 0), Math.min(20, arr) - arr * s, Math.max(1060, aba) - aba * s);
  return 'translate(' + x.toFixed(1) + 'px, ' + y.toFixed(1) + 'px) scale(' + s.toFixed(3) + ')';
}
