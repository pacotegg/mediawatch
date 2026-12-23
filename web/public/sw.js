/*
 * Service worker mínimo, y a propósito.
 *
 * Existe para dos cosas: que la aplicación se pueda instalar y que abra sin servidor, para llegar a los vídeos guardados en el
 * aparato. Esos vídeos NO pasan por aquí: los guarda la web en su almacén de ficheros (`web/src/lib/offline.ts`).
 *
 * Los ficheros de /assets/ llevan un hash en el nombre, así que su contenido no
 * cambia nunca y se pueden servir desde la caché sin miedo. Todo lo demás va a
 * la red primero: si se sirviera la caché antes, una versión nueva del servidor
 * tardaría días en llegar al móvil.
 */
const CACHE = 'tvwatch-v5';
const BASICOS = ['/icon-512.png', '/manifest.webmanifest'];

/** Cada versión de la página con su nombre: Brave no deja escribir encima de lo guardado («Entry already exists», medido) y se quedaba la vieja. */
const PAGINA = '/__pagina';
const esLaPagina = (p) => new URL(p.url).pathname.startsWith(PAGINA);
async function paginaGuardada() {
  const c = await caches.open(CACHE);
  const ultima = (await c.keys()).filter(esLaPagina).pop();
  return ultima ? c.match(ultima) : undefined;
}

/** La página y lo que carga al arrancar, juntos: con una sin lo otro, sin red salía en negro. */
async function guardarPagina(res) {
  const html = await res.clone().text();
  const suyos = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  if (!suyos.length) return;
  const c = await caches.open(CACHE);
  for (const u of suyos) if (!(await c.match(u))) await c.add(u);
  const mia = PAGINA + suyos.join('');
  if (await c.match(mia)) return;
  await c.put(mia, res);
  // Lo de las versiones anteriores ya no lo pide nadie.
  for (const p of await c.keys()) {
    const { pathname } = new URL(p.url);
    if (pathname.startsWith('/assets/') ? !suyos.includes(pathname) : esLaPagina(p) && pathname !== mia) await c.delete(p);
  }
}

self.addEventListener('install', (evento) => {
  evento.waitUntil((async () => {
    const c = await caches.open(CACHE);
    for (const u of BASICOS) if (!(await c.match(u))) await c.add(u);
    await guardarPagina(await fetch('/', { cache: 'no-store' }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (evento) => {
  const peticion = evento.request;
  if (peticion.method !== 'GET') return;

  const url = new URL(peticion.url);
  if (url.origin !== self.location.origin) return;

  // Nada de tocar la API ni el vídeo: son datos vivos y ficheros enormes. La app de la tele tampoco es cosa de esta.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/tv/')) return;

  if (url.pathname.startsWith('/assets/')) {
    evento.respondWith(
      caches.match(peticion).then(
        (guardada) =>
          guardada ||
          fetch(peticion).then((res) => {
            if (res.ok) {
              const copia = res.clone();
              evento.waitUntil(caches.open(CACHE).then((c) => c.put(peticion, copia)).catch(() => undefined));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Cualquier ruta de la aplicación es la misma página. Las que llevan extensión (/instalar.html) y /trailer, no.
  const esPagina = peticion.mode === 'navigate' && !/\.[a-z0-9]+$/i.test(url.pathname) && url.pathname !== '/trailer';
  if (esPagina) {
    evento.respondWith(
      fetch(peticion)
        .then((res) => {
          // Un 502 es el servidor reiniciándose: mejor la aplicación, que lo dice y enseña lo guardado, que un error en blanco.
          if (res.status >= 502 && res.status <= 504) return paginaGuardada().then((g) => g || res);
          if (res.ok && !res.redirected) evento.waitUntil(guardarPagina(res.clone()).catch(() => undefined));
          return res;
        })
        .catch(() => paginaGuardada().then((g) => g || Response.error())),
    );
    return;
  }

  if (!BASICOS.includes(url.pathname)) return;
  evento.respondWith(fetch(peticion).catch(() => caches.match(peticion).then((g) => g || Response.error())));
});
