/** «hoy 22:20», «ayer 02:00» o «28/12 02:00». */
export function cuandoFue(iso: string, ahora: Date, hoy = 'hoy', ayer = 'ayer'): string {
  const f = new Date(iso);
  const dos = (n: number) => (n < 10 ? '0' : '') + n;
  const dia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dias = Math.round((dia(ahora) - dia(f)) / 86400000);
  return (dias === 0 ? hoy : dias === 1 ? ayer : dos(f.getDate()) + '/' + dos(f.getMonth() + 1)) + ' ' + dos(f.getHours()) + ':' + dos(f.getMinutes());
}
