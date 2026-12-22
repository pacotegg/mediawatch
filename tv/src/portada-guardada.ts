/*
 * La última portada, guardada en la tele para pintarla nada más abrir la app en vez de esperar al servidor.
 *
 * Sin esto, con el servidor reiniciándose, la tele se quedaba con el logotipo y luego con «No se pudo conectar»: las bibliotecas se
 * piden tres veces con 12 s de tope cada una (hubo arranques que se rindieron a los 38 s). Lo guardado es de UN perfil: se borra
 * al cambiar de sesión (ver `guardarToken` y `olvidarToken`), para que nadie vea lo que otro estaba viendo.
 */
export const CLAVE_PORTADA = 'cineteca.tv.portada';
const DIAS = 7;

export interface PortadaEnDisco<D, B> { datos: D; bibliotecas: B; cuando: number }
type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function leerPortada<D extends { hero: unknown[]; rows: unknown[] }, B extends unknown[]>(
  almacen: Almacen, ahora = Date.now(),
): PortadaEnDisco<D, B> | null {
  try {
    const p = JSON.parse(almacen.getItem(CLAVE_PORTADA) || 'null') as PortadaEnDisco<D, B> | null;
    if (!p || !p.datos || !Array.isArray(p.datos.hero) || !Array.isArray(p.datos.rows) || !Array.isArray(p.bibliotecas)) return null;
    if (!p.bibliotecas.length || !(ahora - p.cuando < DIAS * 86_400_000)) return null;
    return p;
  } catch (e) {
    return null;
  }
}

export function guardarPortada(almacen: Almacen, datos: unknown, bibliotecas: unknown[], ahora = Date.now()) {
  if (!bibliotecas.length) return;
  try {
    almacen.setItem(CLAVE_PORTADA, JSON.stringify({ datos, bibliotecas, cuando: ahora }));
  } catch (e) {
    /* sin sitio o sin almacenamiento: se arranca como siempre */
  }
}
