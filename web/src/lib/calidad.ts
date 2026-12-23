/** Calidad de reproducción: una para casa y otra para fuera, como en la app de Android. */

/** El vídeo original siempre, aunque la línea no dé. */
export const ORIGINAL = -1;
/** Que la calidad suba y baje con la línea. */
export const AUTOMATICA = 0;

/**
 * Lo elegido, o lo que toque según los ajustes de antes («Calidad máxima» y «Adaptar la calidad a la red»), que siguen guardados: quien
 * hubiera puesto un tope lo conserva en los dos sitios.
 */
export function calidadesGuardadas(p: { maxHeight?: number; adaptativo?: string; calidadCasa?: number; calidadFuera?: number }): { calidadCasa: number; calidadFuera: number } {
  const tope = (p.maxHeight ?? 0) > 0 ? p.maxHeight! : null;
  return {
    calidadCasa: p.calidadCasa ?? tope ?? (p.adaptativo === 'siempre' ? AUTOMATICA : ORIGINAL),
    calidadFuera: p.calidadFuera ?? tope ?? (p.adaptativo === 'nunca' ? ORIGINAL : AUTOMATICA),
  };
}

/** La pista con la que empezar si no se ha elegido otra antes en ese título: en español si la trae, o la que marque el fichero. */
export function pistaDeEntrada<T extends { language: string | null; default: boolean }>(audio: T[], idioma: string): T | undefined {
  const deFabrica = audio.find((a) => a.default) ?? audio[0];
  if (idioma !== 'spa' || /^(spa|es|esp)$/i.test(deFabrica?.language ?? '')) return deFabrica;
  return audio.find((a) => /^(spa|es|esp)$/i.test(a.language ?? '')) ?? deFabrica;
}
