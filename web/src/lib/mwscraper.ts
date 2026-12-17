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
export const EN_MWSCRAPER = /\bMWScraper\//.test(navigator.userAgent) || pedido();
