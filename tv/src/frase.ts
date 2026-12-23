/**
 * Frase que toca en el segundo `segundos` de la película con el desfase que haya puesto el usuario.
 * `retardoMs` positivo = más tarde, igual que en el servidor, la web, los PGS y AVPlay. Hasta la 3.68.25 se sumaba, y en los
 * subtítulos externos de la tele el ajuste iba al revés: «+» los adelantaba.
 */
export function fraseEn(frases: { start: number; end: number; text: string }[], segundos: number, retardoMs: number): string {
  const seg = segundos - retardoMs / 1000;
  const activa = frases.find((c) => seg >= c.start && seg <= c.end);
  return activa ? activa.text : '';
}
