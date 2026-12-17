/*
 * ¿Se está viendo dentro de la app MWScraper? Se sabe por el agente que pone la app. `?mwscraper=1` enseña lo mismo en un navegador, para probar.
 */
const pedido = () => {
  try {
    if (new URLSearchParams(location.search).get('mwscraper') === '1') sessionStorage.setItem('mwscraper', '1');
    return sessionStorage.getItem('mwscraper') === '1';
  } catch {
    return false;
  }
};
/**
 * El título nuevo cuyo aviso se ha tocado (el nombre de su carpeta). La app lo pone en el `#nuevo=` de la dirección al abrir, o llama a `mwNuevo` si la
 * página ya estaba cargada. Va tras la almohadilla para que no salga del móvil.
 */
let pendiente = /^#nuevo=/.test(location.hash) ? (() => { try { return decodeURIComponent(location.hash.slice(7)); } catch { return ''; } })() : '';
let escuchar: ((carpeta: string) => void) | null = null;
let antes: (() => void) | null = null;
if (pendiente) history.replaceState(history.state, '', location.pathname + location.search);
const entregar = () => {
  if (!pendiente) return;
  antes?.();
  if (!escuchar) return;
  const c = pendiente;
  pendiente = '';
  escuchar(c);
};
(window as unknown as { mwNuevo?: (carpeta: string) => void }).mwNuevo = (c) => { pendiente = c; entregar(); };
export const nuevoPedido = {
  /** Para la página: cambiar a la pestaña donde está la bandeja antes de entregarlo. */
  antes(f: () => void) { antes = f; if (pendiente) f(); return () => { antes = null; }; },
  alLlegar(f: (carpeta: string) => void) { escuchar = f; entregar(); return () => { escuchar = null; }; },
};

export const EN_MWSCRAPER = /\bMWScraper\//.test(navigator.userAgent) || pedido();
