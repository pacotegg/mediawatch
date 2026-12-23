/*
 * Escribe en el almacén privado del navegador (OPFS). Va en un worker porque `createSyncAccessHandle` solo existe aquí, y es lo que
 * escribe varios gigas sin pasarlos por memoria.
 */
type Acceso = { getSize(): number; write(b: Uint8Array, o: { at: number }): number; truncate(n: number): void; flush(): void; close(): void };
type Orden =
  | { tipo: 'bajar'; carpeta: string; nombre: string; url: string; bytes: number; fichero?: File }
  | { tipo: 'parar' }
  | { tipo: 'guardar'; id: number; carpeta: string; nombre: string; datos: ArrayBuffer };

const TROZO = 32 * 1024 * 1024;
let corte: AbortController | null = null;
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const definitivo = (texto: string) => Object.assign(new Error(texto), { definitivo: true });

async function abrir(carpeta: string, nombre: string): Promise<Acceso> {
  const raiz = await navigator.storage.getDirectory();
  const dir = await (await raiz.getDirectoryHandle('offline', { create: true })).getDirectoryHandle(carpeta, { create: true });
  const f = await dir.getFileHandle(nombre, { create: true });
  return (f as unknown as { createSyncAccessHandle(): Promise<Acceso> }).createSyncAccessHandle();
}

function escribir(a: Acceso, b: Uint8Array, pos: number) {
  let hecho = 0;
  while (hecho < b.byteLength) {
    const n = a.write(b.subarray(hecho), { at: pos + hecho });
    if (!n) throw definitivo('No queda sitio en este dispositivo');
    hecho += n;
  }
}

async function bajar(o: Extract<Orden, { tipo: 'bajar' }>) {
  corte = new AbortController();
  const orden = corte.signal;
  let a: Acceso;
  try {
    a = await abrir(o.carpeta, o.nombre);
  } catch {
    postMessage({ tipo: 'fallo', error: 'no se pudo abrir el almacén; puede que se esté guardando en otra ventana' });
    return;
  }
  try {
    // Lo que ya estaba se aprovecha: una descarga que empieza de cero cada vez no se termina nunca.
    let pos = a.getSize();
    if (pos > o.bytes) { a.truncate(0); pos = 0; }
    let avisado = 0;
    let fallos = 0;
    while (pos < o.bytes) {
      if (orden.aborted) { a.flush(); postMessage({ tipo: 'parada', hechos: pos }); return; }
      try {
        if (o.fichero) {
          const b = await o.fichero.slice(pos, pos + TROZO / 4).arrayBuffer().catch(() => null);
          if (!b?.byteLength) throw definitivo('no se pudo leer el fichero elegido');
          escribir(a, new Uint8Array(b), pos);
          pos += b.byteLength;
          postMessage({ tipo: 'avance', hechos: pos });
          continue;
        }
        const res = await fetch(o.url, {
          headers: { Range: `bytes=${pos}-${Math.min(pos + TROZO, o.bytes) - 1}` }, credentials: 'same-origin', signal: orden, cache: 'no-store',
        });
        if (res.status === 401) throw definitivo('hay que volver a entrar con tu perfil');
        if ([403, 404, 409, 410, 416].includes(res.status)) throw definitivo('la copia ya no está en el servidor');
        if (res.status !== 206 || !res.body) throw new Error('respuesta');
        const total = Number(/\/(\d+)$/.exec(res.headers.get('Content-Range') ?? '')?.[1]);
        if (total !== o.bytes) throw definitivo('la copia del servidor ha cambiado; quítala de aquí y guárdala otra vez');
        const lector = res.body.getReader();
        for (;;) {
          // Una wifi que se va sin avisar deja la lectura colgada para siempre.
          let reloj: ReturnType<typeof setTimeout> | undefined;
          const tope = new Promise<never>((_bien, mal) => {
            reloj = setTimeout(() => { void lector.cancel().catch(() => undefined); mal(new Error('sin datos')); }, 30_000);
          });
          const { done, value } = await Promise.race([lector.read(), tope]).finally(() => clearTimeout(reloj));
          if (done) break;
          escribir(a, value, pos);
          pos += value.byteLength;
          fallos = 0;
          if (Date.now() - avisado > 500) { avisado = Date.now(); postMessage({ tipo: 'avance', hechos: pos }); }
        }
        a.flush();
      } catch (e) {
        a.flush();
        if (orden.aborted) continue;
        if ((e as { definitivo?: boolean }).definitivo || (e as Error).name === 'QuotaExceededError') throw e;
        fallos += 1;
        postMessage({ tipo: 'avance', hechos: pos, esperando: true });
        await esperar(Math.min(15_000, 1000 * 2 ** Math.min(fallos, 4)));
      }
    }
    postMessage({ tipo: 'hecho', hechos: pos });
  } catch (e) {
    postMessage({ tipo: 'fallo', error: (e as Error).name === 'QuotaExceededError' ? 'no queda sitio en este dispositivo' : (e as Error).message });
  } finally {
    a.close();
  }
}

async function guardar(o: Extract<Orden, { tipo: 'guardar' }>) {
  let a: Acceso | null = null;
  let error: string | undefined;
  try {
    a = await abrir(o.carpeta, o.nombre);
    a.truncate(0);
    escribir(a, new Uint8Array(o.datos), 0);
    a.flush();
  } catch (e) {
    error = (e as Error).message || 'No se pudo escribir en este dispositivo';
  }
  // Cerrado antes de avisar: abierto, nadie más puede leerlo.
  a?.close();
  postMessage({ tipo: 'guardado', id: o.id, error });
}

onmessage = (ev: MessageEvent<Orden>) => {
  if (ev.data.tipo === 'parar') corte?.abort();
  else if (ev.data.tipo === 'bajar') void bajar(ev.data);
  else void guardar(ev.data);
};
