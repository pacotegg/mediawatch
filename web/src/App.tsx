import { Component, type ErrorInfo, type ReactNode, lazy, Suspense, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MotionConfig, motion, useReducedMotion } from 'motion/react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { MobileDrawer, Sidebar, TopBar, useSidebar } from './components/Sidebar.tsx';
import Home from './pages/Home.tsx';
import Library from './pages/Library.tsx';
import Login from './pages/Login.tsx';
// Con el arranque: sin red no se podría traer, y es quien enseña las copias guardadas.
import Player from './pages/Player.tsx';
import { api } from './lib/api.ts';
import Guardadas from './components/Guardadas.tsx';
import { cargar, recordarPerfil, sincronizar, useOffline } from './lib/offline.ts';
import PedirPin from './components/PedirPin.tsx';
import { EN_MWSCRAPER } from './lib/mwscraper.ts';
import { usePreferences, useReducirMovimiento } from './lib/preferences.tsx';

/*
 * Home and Library are what you land on, so they ship in the first chunk.
 * Everything else arrives when it is first opened — the settings screens in
 * particular drag in the metadata and analysis panels nobody needs to browse.
 */
const Detail = lazy(() => import('./pages/Detail.tsx'));
const Search = lazy(() => import('./pages/Search.tsx'));
const Person = lazy(() => import('./pages/Person.tsx'));
const Favorites = lazy(() => import('./pages/Favorites.tsx'));
const Watchlist = lazy(() => import('./pages/Watchlist.tsx'));
const Settings = lazy(() => import('./pages/Settings.tsx'));
const Scraper = lazy(() => import('./pages/Scraper.tsx'));
const Estadisticas = lazy(() => import('./pages/Estadisticas.tsx'));
const Descargas = lazy(() => import('./pages/Descargas.tsx'));
const Pair = lazy(() => import('./pages/Pair.tsx'));
const Plataformas = lazy(() => import('./pages/Plataformas.tsx'));
const CollectionsIndex = lazy(() => import('./pages/Collections.tsx').then((m) => ({ default: m.CollectionsIndex })));
const CollectionDetail = lazy(() => import('./pages/Collections.tsx').then((m) => ({ default: m.CollectionDetail })));

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error: Error | null }> {
  state: { hasError: boolean; error: Error | null } = { hasError: false, error: null };
  static getDerivedStateFromError(error: Error) { return { hasError: true, error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('[ErrorBoundary]', error, info); }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">
          <p className="mb-2 text-base font-medium text-mist-100">No se pudo cargar esta sección</p>
          <p className="mb-4 text-xs text-mist-500">{this.state.error?.message || 'Error inesperado'}</p>
          <button
            onClick={() => { this.setState({ hasError: false, error: null }); window.location.reload(); }}
            className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-ink-950 hover:brightness-110"
          >
            Recargar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function Page({ children }: { children: React.ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

export default function App() {
  const location = useLocation();
  const { collapsed, toggle, width } = useSidebar();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { data: user, isLoading, isError, error, refetch } = useQuery({ queryKey: ['me'], queryFn: api.me, retry: false, networkMode: 'always' });
  const { prefs } = usePreferences();
  useReducirMovimiento(prefs.interface.reduceMotion);

  const { guardadas } = useOffline();
  // Solo un 401 es «no hay sesión». Con el servidor reiniciándose o sin red, enseñar el inicio de sesión hacía creer que
  // se había perdido la sesión; se dice qué pasa y se puede reintentar.
  const status = (error as { status?: number } | null)?.status;
  const sinServidor = isError && status !== 401;
  useEffect(() => {
    if (user) { recordarPerfil(user.id); void sincronizar(); }
    else if (status === 401) recordarPerfil(null);
    else if (sinServidor) void cargar();
  }, [user?.id, status, sinServidor]);
  // Al volver la red se entra solo, salvo que se esté viendo una guardada: no se le corta. Se recarga entera, y solo si el servidor
  // contesta: la página salió de la caché y puede ser de una versión anterior, a la que ya le faltan trozos.
  const [probando, setProbando] = useState<'no' | 'si' | 'sigue'>('no');
  const reconectar = () => {
    setProbando('si');
    api.me().then(() => window.location.reload(), (e: { status?: number }) => { if (e.status === 401) window.location.reload(); else setProbando('sigue'); });
  };
  useEffect(() => {
    if (!sinServidor) return;
    const volver = () => { if (!document.querySelector('video')) reconectar(); };
    window.addEventListener('online', volver);
    return () => window.removeEventListener('online', volver);
  }, [sinServidor]);

  if (isLoading) {
    return <div className="grid min-h-screen place-items-center bg-ink-950 text-mist-600">Media Watch</div>;
  }

  if (sinServidor && guardadas.length > 0) {
    return (
      <div className="min-h-dvh bg-ink-950 px-4 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(2rem+env(safe-area-inset-bottom))] sm:px-8">
        <div className="mx-auto max-w-[900px]">
          <div className="mb-6 flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold tracking-tight">Sin conexión</h1>
              <p className="text-[13px] text-mist-500">{probando === 'sigue' ? 'El servidor sigue sin contestar.' : 'Puedes ver lo que guardaste. Lo que veas se apuntará al volver.'}</p>
            </div>
            <button onClick={reconectar} disabled={probando === 'si'} className="min-h-11 shrink-0 rounded-full bg-white/10 px-4 text-[13px] disabled:opacity-50">{probando === 'si' ? 'Probando…' : 'Reintentar'}</button>
          </div>
          <Guardadas />
        </div>
      </div>
    );
  }
  if (sinServidor) {
    return (
      <div className="grid min-h-screen place-items-center bg-ink-950 px-6 text-center">
        <div>
          <p className="mb-1 text-base font-medium text-mist-100">No se puede conectar con el servidor</p>
          <p className="mb-5 text-xs text-mist-500">Puede estar reiniciándose. Tu sesión sigue guardada.</p>
          <button onClick={() => void refetch()} className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-ink-950 hover:brightness-110">
            Reintentar
          </button>
        </div>
      </div>
    );
  }
  if (isError || !user) return <Login />;

  // La app MWScraper es esta misma web enseñando solo el Scraper, con las pestañas abajo.
  if (EN_MWSCRAPER) {
    return (
      <MotionConfig reducedMotion={prefs.interface.reduceMotion ? 'always' : 'user'}>
        <div className="min-h-dvh bg-ink-950">
          <ErrorBoundary>
            <Suspense fallback={<div className="grid min-h-dvh place-items-center text-mist-600">Cargando…</div>}><Scraper /></Suspense>
          </ErrorBoundary>
          <PedirPin />
        </div>
      </MotionConfig>
    );
  }

  const isPlayer = location.pathname.startsWith('/ver/');
  /*
   * En la ventana de vídeo del cliente de escritorio la imagen la pinta mpv POR DETRÁS de la web, así que
   * el armazón no puede llevar fondo: con `bg-ink-950` se veía todo negro y el vídeo no (14/10/2026).
   */
  const enVideoEscritorio = isPlayer && new URLSearchParams(location.search).get('escritorio') === '1';

  return (
    <MotionConfig reducedMotion={prefs.interface.reduceMotion ? 'always' : 'user'}>
      <div className={`min-h-screen min-h-dvh ${enVideoEscritorio ? '' : 'bg-ink-950'}`}>
        {!isPlayer && <div className="grain" aria-hidden />}
        <PedirPin />
        {!isPlayer && (
          <>
            <Sidebar collapsed={collapsed} onToggle={toggle} />
            <TopBar user={user} left={width} onOpenMenu={() => setDrawerOpen(true)} />
            <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
          </>
        )}
        <div
          className="transition-[margin] duration-300 ease-[var(--ease-out)]"
          style={{ ['--sidebar' as string]: `${width}px` }}
        >
          <div className={isPlayer ? '' : 'md:ml-(--sidebar)'}>
            <ErrorBoundary>
              <Suspense fallback={<div className="grid min-h-screen place-items-center text-mist-600">Cargando…</div>}>
                <Routes location={location}>
                  <Route path="/" element={<Page><Home /></Page>} />
                  <Route path="/biblioteca/:id" element={<Page><Library /></Page>} />
                  <Route path="/titulo/:id" element={<Page><Detail /></Page>} />
                  <Route path="/persona/:id" element={<Page><Person /></Page>} />
                  <Route path="/buscar" element={<Page><Search /></Page>} />
                  <Route path="/sagas" element={<Page><CollectionsIndex /></Page>} />
                  <Route path="/saga/:name" element={<Page><CollectionDetail /></Page>} />
                  <Route path="/favoritos" element={<Page><Favorites /></Page>} />
                  <Route path="/watchlist" element={<Page><Watchlist /></Page>} />
                  <Route path="/plataformas" element={<Page><Plataformas /></Page>} />
                  <Route path="/plataformas/:clave" element={<Page><Plataformas /></Page>} />
                  <Route path="/ajustes" element={<Page><Settings /></Page>} />

                  <Route path="/scraper" element={<Page><Scraper /></Page>} />
                  <Route path="/estadisticas" element={<Page><Estadisticas /></Page>} />
                  <Route path="/descargas" element={<Page><Descargas /></Page>} />
                  <Route path="/emparejar" element={<Page><Pair /></Page>} />
                  <Route path="/ver/:fileId" element={<Player />} />
                  <Route path="*" element={<Page><Home /></Page>} />
                </Routes>
              </Suspense>
            </ErrorBoundary>
          </div>
        </div>
      </div>
    </MotionConfig>
  );
}
