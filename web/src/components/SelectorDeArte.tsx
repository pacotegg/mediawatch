import { EN_MWSCRAPER } from '../lib/mwscraper.ts';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, img as imgs, type ImagenDisponible, type PapelArte } from '../lib/api.ts';

/*
 * SelectorDeArte: selector y visor de imágenes de alta fidelidad (TMDb / fanart.tv / subidas propias).
 * La franja de arriba (título y tipos de imagen) se queda fija y solo se desplaza la galería; la barra de confirmar sale abajo al elegir una.
 */

const PAPELES: { clave: PapelArte; etiqueta: string; proporcion: string }[] = [
  { clave: 'poster', etiqueta: 'Carátula', proporcion: 'aspect-2/3' },
  { clave: 'fanart', etiqueta: 'Fondo', proporcion: 'aspect-video' },
  { clave: 'clearlogo', etiqueta: 'Logotipo', proporcion: 'aspect-video' },
  { clave: 'landscape', etiqueta: 'Apaisada', proporcion: 'aspect-video' },
  { clave: 'discart', etiqueta: 'Disco', proporcion: 'aspect-square' },
];

const DE_GOLPE = 30;

/** TMDb ofrece w1280 para alta resolución; fanart.tv entrega la imagen grande directamente. */
function grande(i: ImagenDisponible): string {
  return i.url.includes('image.tmdb.org') ? i.url.replace('/original/', '/w1280/') : i.url;
}

export default function SelectorDeArte({
  itemId,
  kind,
  titulo,
  anio,
  tmdbId,
  arriba = EN_MWSCRAPER ? 'top-14' : 'top-16',
  alCerrar,
}: {
  itemId: number;
  kind: 'movie' | 'show';
  titulo: string;
  anio: number | null;
  tmdbId: number | null;
  /** Dónde se queda pegada la franja: bajo la barra de la página, o en `top-0` dentro de una ventana con su propio desplazamiento. */
  arriba?: string;
  alCerrar?: () => void;
}) {
  const queryClient = useQueryClient();
  const [elegido, setElegido] = useState<number | null>(tmdbId);
  const [papel, setPapel] = useState<PapelArte>('poster');
  const [consulta, setConsulta] = useState(titulo);
  const [aviso, setAviso] = useState('');
  const [previa, setPrevia] = useState<ImagenDisponible | null>(null);
  const [visibles, setVisibles] = useState(DE_GOLPE);
  const [version, setVersion] = useState(() => String(Date.now()));
  const inicio = useRef<HTMLDivElement>(null);
  const elegirPapel = (p: PapelArte) => {
    setPapel(p);
    // Con la galería ya bajada, otro tipo de imagen se empieza a ver desde el principio.
    if (inicio.current && inicio.current.getBoundingClientRect().top < 0) inicio.current.scrollIntoView({ block: 'start' });
  };

  useEffect(() => {
    if (tmdbId != null) setElegido(tmdbId);
  }, [tmdbId]);

  useEffect(() => {
    setPrevia(null);
    setVisibles(DE_GOLPE);
    setAviso('');
  }, [papel, elegido]);

  const busqueda = useMutation({
    mutationFn: () => api.enrichSearch(consulta.trim(), kind, anio),
    onError: (e: Error) => setAviso(`No se pudo: ${e.message}`),
  });

  const { data: imagenes, isLoading } = useQuery({
    queryKey: ['arte', kind, elegido],
    queryFn: () => api.enrichImagenes(kind, elegido!),
    enabled: elegido != null,
    retry: false,
  });

  const refrescarFicha = () => {
    setVersion(String(Date.now()));
    queryClient.invalidateQueries({ queryKey: ['item', itemId] });
    queryClient.invalidateQueries({ queryKey: ['home'] });
    queryClient.invalidateQueries({ queryKey: ['scraper-titulo', itemId] });
    queryClient.invalidateQueries({ queryKey: ['scraper-historial', itemId] });
  };

  const etiquetaPapel = PAPELES.find((p) => p.clave === papel)!.etiqueta;

  const poner = useMutation({
    mutationFn: (url: string | null) => api.ponerArte(itemId, papel, url),
    onSuccess: (_r, url) => {
      setPrevia(null);
      setAviso(url ? `${etiquetaPapel}: imagen actualizada con éxito.` : `${etiquetaPapel}: restaurada la imagen original del disco.`);
      refrescarFicha();
    },
    onError: (e: Error) => setAviso(`No se pudo: ${e.message}`),
  });

  const subir = useMutation({
    mutationFn: (fichero: File) => api.subirArte(itemId, papel, fichero),
    onSuccess: () => {
      setPrevia(null);
      setAviso(`${etiquetaPapel}: imagen personalizada aplicada.`);
      refrescarFicha();
    },
    onError: (e: Error) => setAviso(`No se pudo: ${e.message}`),
  });

  const { data: buzon } = useQuery({ queryKey: ['buzon-arte'], queryFn: () => api.buzonArte(), retry: false });
  const delBuzon = useMutation({
    mutationFn: (nombre: string) => api.ponerArteDelBuzon(itemId, papel, nombre),
    onSuccess: () => {
      setAviso(`${etiquetaPapel}: imagen aplicada desde el buzón.`);
      refrescarFicha();
    },
    onError: (e: Error) => setAviso(`No se pudo: ${e.message}`),
  });

  const lista: ImagenDisponible[] = imagenes?.[papel] ?? [];
  const forma = PAPELES.find((p) => p.clave === papel)!.proporcion;
  const contiene = papel === 'discart' || papel === 'clearlogo';
  const ocupado = poner.isPending || subir.isPending || delBuzon.isPending;
  const rejilla = papel === 'poster' || papel === 'discart'
    ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6'
    : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

  return (
    <div ref={inicio} className="@container scroll-mt-16 space-y-3">
      <div className={`sticky ${arriba} z-20 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-ink-900/95 px-3 py-2 ring-1 ring-white/10 shadow-[var(--shadow-2)] backdrop-blur-xl`}>
        <div className="flex min-w-0 flex-1 basis-24 items-center gap-2.5">
          <img key={version} src={imgs.poster(itemId, 120, version)} alt="" className="h-9 w-6 shrink-0 rounded object-cover" onError={(e) => (e.currentTarget.style.display = 'none')} />
          <div className="truncate text-[14px] font-bold text-white">{titulo}{anio ? <span className="ml-1.5 font-normal text-mist-400">({anio})</span> : null}</div>
        </div>
        <div className="no-scrollbar order-last flex w-full gap-1 overflow-x-auto rounded-full bg-black/25 p-1 ring-1 ring-white/8 @2xl:order-none @2xl:w-auto">
          {PAPELES.map((p) => {
            const activo = papel === p.clave;
            const cuenta = imagenes?.[p.clave]?.length ?? 0;
            return (
              <button
                key={p.clave}
                type="button"
                aria-pressed={activo}
                onClick={() => elegirPapel(p.clave)}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-medium transition-all duration-200 ${
                  activo
                    ? 'bg-accent/20 text-accent-soft shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] ring-1 ring-accent/40'
                    : 'text-mist-400 hover:bg-white/6 hover:text-mist-100'
                }`}
              >
                <span>{p.etiqueta}</span>
                {cuenta > 0 && (
                  <span className={`hidden rounded-full px-1.5 text-[10.5px] @4xl:inline tabular-nums ${activo ? 'bg-accent/25 text-accent-soft' : 'bg-white/8 text-mist-500'}`}>
                    {cuenta}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Acciones auxiliares compactas */}
        <div className="flex shrink-0 items-center gap-1.5 text-[12px]">
          <label
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white/6 px-3.5 py-1.5 font-medium text-mist-200 ring-1 ring-white/10 transition-colors hover:bg-white/12 ${
              ocupado ? 'pointer-events-none opacity-40' : ''
            }`}
            title="Sube un archivo JPEG, PNG o WebP de hasta 20 MB"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M8 11V3m0 0L4.5 6.5M8 3l3.5 3.5M2 13h12" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className={subir.isPending ? '' : 'hidden @4xl:inline'}>{subir.isPending ? 'Subiendo…' : 'Subir'}</span>
            <input
              type="file"
              aria-label="Subir imagen"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              disabled={ocupado}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) subir.mutate(f);
              }}
            />
          </label>

          <button
            type="button"
            onClick={() => poner.mutate(null)}
            disabled={ocupado}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/4 px-3 py-1.5 text-mist-400 ring-1 ring-white/6 transition-colors hover:bg-white/10 hover:text-mist-200 disabled:opacity-40"
            aria-label="Restaurar la imagen del disco"
            title="Restaura la imagen original que tinymediamanager o el disco guardó"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-mist-500" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9L2 6.5M2 2.5v4h4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="hidden @4xl:inline">Restaurar</span>
          </button>
          {alCerrar && (
            <button type="button" onClick={alCerrar} className="rounded-full bg-white/10 px-3.5 py-1.5 font-semibold text-mist-100 hover:bg-white/16">Cerrar</button>
          )}
        </div>

        {/* Dentro de la franja: con la galería bajada, arriba del todo no se veía si se había cambiado. */}
        {aviso && <p role="status" className={`order-last w-full px-1 text-[12.5px] ${aviso.startsWith('No se pudo') ? 'text-red-300' : 'text-emerald-300'}`}>{aviso}</p>}
      </div>

      {/* Galería de imágenes disponibles */}
      <div>
        {elegido == null && (
          <p className="py-8 text-center text-[13px] text-mist-500">
            Busca primero la película (abajo en «Buscar en TMDb con otro título») para cargar sus galerías oficiales.
          </p>
        )}
        {isLoading && (
          <div className="flex items-center justify-center gap-2.5 py-12 text-[13px] text-mist-400">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />
            <span>Consultando galerías de TMDb y fanart.tv…</span>
          </div>
        )}

        {!isLoading && (
          <div className="space-y-5">
            <div className={`grid gap-3 ${rejilla}`}>
              <div className={`relative overflow-hidden rounded-xl bg-ink-800 ring-2 ring-emerald-400/60 ${forma}`}>
                <span className="absolute inset-0 grid place-items-center text-[12px] text-mist-500">Sin imagen</span>
                <img
                  key={`${papel}-${version}`}
                  src={imgs[papel === 'clearlogo' ? 'logo' : papel](itemId, 700, version)}
                  alt={`${etiquetaPapel} en uso`}
                  className={`relative h-full w-full bg-ink-800 ${contiene ? 'object-contain p-2' : 'object-cover'}`}
                  onError={(e) => (e.currentTarget.style.display = 'none')}
                />
                <span className="absolute top-2 left-2 rounded-full bg-emerald-400 px-2 py-0.5 text-[10px] font-bold text-ink-950 uppercase shadow-md">En uso</span>
              </div>
              {lista.slice(0, visibles).map((i) => {
                const esCandidata = previa?.url === i.url;
                return (
                  <button
                    key={i.url}
                    type="button"
                    onClick={() => { setAviso(''); setPrevia(i); }}
                    disabled={ocupado}
                    className={`group relative overflow-hidden rounded-xl bg-ink-800 text-left ring-1 transition-all duration-200 hover:scale-[1.02] disabled:opacity-50 ${forma} ${
                      esCandidata
                        ? 'ring-2 ring-accent shadow-[0_0_24px_-4px_rgba(240,165,74,0.65)]'
                        : 'ring-white/10 shadow-[0_6px_18px_-4px_rgba(0,0,0,0.7)] hover:ring-white/30'
                    }`}
                  >
                    <img
                      src={i.vista}
                      alt=""
                      loading="lazy"
                      className={`h-full w-full transition-transform duration-300 group-hover:scale-105 ${contiene ? 'object-contain p-2' : 'object-cover'}`}
                    />

                    {/* Badge superior de estado o selección */}
                    <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                      {esCandidata && (
                        <span className="flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold tracking-wide text-ink-950 uppercase shadow-md">
                          <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2.5">
                            <path d="M2 6l3 3 5-5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                          Seleccionada
                        </span>
                      )}
                      {i.idioma && (
                        <span className="rounded-full bg-black/60 px-1.5 py-0.5 text-[9.5px] font-medium tracking-wider text-mist-200 uppercase backdrop-blur-md">
                          {i.idioma}
                        </span>
                      )}
                    </div>

                    {/* Metadata en hover inferior */}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-2 text-[11px] text-mist-200 opacity-90 transition-opacity group-hover:opacity-100">
                      <div className="flex items-center justify-between font-mono text-[10px] text-mist-300 tabular-nums">
                        <span>{i.ancho > 0 ? `${i.ancho}×${i.alto}` : 'HQ'}</span>
                        <span className="text-[10px] font-sans font-medium text-accent opacity-0 transition-opacity group-hover:opacity-100">
                          Elegir →
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {lista.length > visibles && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => setVisibles((v) => v + DE_GOLPE)}
                  className="rounded-full bg-white/8 px-6 py-2.5 text-[13px] font-medium text-mist-200 ring-1 ring-white/10 transition-colors hover:bg-white/14"
                >
                  Cargar más imágenes ({lista.length - visibles} restantes)
                </button>
              </div>
            )}
          </div>
        )}

        {elegido != null && !isLoading && lista.length === 0 && (
          <div className="rounded-2xl bg-white/3 p-8 text-center text-mist-500 ring-1 ring-white/6">
            <p className="text-[13.5px]">No hay {etiquetaPapel.toLowerCase()}s disponibles en TMDb para este título.</p>
            <p className="mt-1 text-[12px] text-mist-600">Puedes subir tu propio archivo con el botón «Subir» de arriba.</p>
          </div>
        )}
      </div>

      {/*
       * Barra de confirmar con una candidata elegida. Va colgada de la página y no de aquí: dentro de un panel con desenfoque, `fixed` se mide
       * contra el panel y la barra quedaba al final de la galería, fuera de la pantalla.
       */}
      {previa && createPortal(
        <div className={`pointer-events-none fixed ${EN_MWSCRAPER ? 'bottom-20' : 'bottom-6'} left-1/2 z-95 w-full max-w-xl -translate-x-1/2 px-4`}>
          <div className="pointer-events-auto flex items-center justify-between gap-3 rounded-full bg-ink-900/95 p-2 pl-3 shadow-[0_20px_45px_-8px_rgba(0,0,0,0.9),0_0_24px_rgba(240,165,74,0.25)] ring-1 ring-white/15 backdrop-blur-2xl">
            <div className="flex min-w-0 items-center gap-3">
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full ring-1 ring-accent">
                <img src={grande(previa)} alt="" className="h-full w-full object-cover" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-[12.5px] font-semibold text-mist-100">
                  Aplicar como {etiquetaPapel.toLowerCase()}
                </div>
                <div className="text-[11px] text-mist-500">
                  {previa.ancho > 0 ? `${previa.ancho}×${previa.alto} px` : 'Resolución nativa'}
                  {previa.idioma ? ` · ${previa.idioma.toUpperCase()}` : ' · Sin texto'}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPrevia(null)}
                className="rounded-full px-3 py-1.5 text-[12px] font-medium text-mist-400 hover:text-mist-200"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => poner.mutate(previa.url)}
                disabled={ocupado}
                className="flex items-center gap-1.5 rounded-full bg-gradient-to-r from-accent to-accent-soft px-4 py-2 text-[12.5px] font-bold text-ink-950 shadow-[0_4px_16px_rgba(240,165,74,0.5)] transition hover:brightness-110 disabled:opacity-40"
              >
                {poner.isPending ? 'Guardando…' : 'Confirmar cambio'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Secciones secundarias plegadas con estilo limpio */}
      <div className="space-y-3 pt-4">
        <details className="group rounded-2xl bg-white/3 p-4 ring-1 ring-white/6 transition-colors open:bg-white/4">
          <summary className="flex cursor-pointer items-center justify-between text-[12.5px] font-medium text-mist-400 hover:text-mist-200">
            <span className="flex items-center gap-2">
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-mist-500" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" strokeLinecap="round" />
              </svg>
              ¿No coincide la película en TMDb? Buscar con otro término o ID
            </span>
            <span className="text-mist-600 group-open:rotate-180 transition-transform">▼</span>
          </summary>
          <div className="mt-3.5 space-y-3 pt-2">
            <div className="flex gap-2">
              <input
                value={consulta}
                onChange={(e) => setConsulta(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && busqueda.mutate()}
                placeholder="Título o ID de TMDb…"
                className="min-w-0 flex-1 rounded-xl border border-white/8 bg-black/30 px-3.5 py-2 text-[13px] text-mist-100 outline-none transition-colors focus:border-accent/40"
              />
              <button
                type="button"
                onClick={() => busqueda.mutate()}
                disabled={busqueda.isPending}
                className="shrink-0 rounded-full bg-white/10 px-4 py-2 text-[12.5px] font-medium text-mist-200 hover:bg-white/16 disabled:opacity-40"
              >
                {busqueda.isPending ? 'Buscando…' : 'Buscar'}
              </button>
            </div>
            {busqueda.data && busqueda.data.results.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {busqueda.data.results.slice(0, 8).map((r) => (
                  <button
                    key={r.tmdbId}
                    type="button"
                    onClick={() => setElegido(r.tmdbId)}
                    className={`rounded-full px-3 py-1.5 text-[11.5px] font-medium transition-colors ${
                      elegido === r.tmdbId
                        ? 'bg-accent/20 text-accent-soft ring-1 ring-accent/40'
                        : 'bg-white/6 text-mist-300 hover:bg-white/12'
                    }`}
                  >
                    {r.title} {r.year ? `(${r.year})` : ''}
                  </button>
                ))}
              </div>
            )}
          </div>
        </details>

        {buzon && buzon.imagenes.length > 0 && (
          <details className="group rounded-2xl bg-white/3 p-4 ring-1 ring-white/6 transition-colors open:bg-white/4">
            <summary className="flex cursor-pointer items-center justify-between text-[12.5px] font-medium text-mist-400 hover:text-mist-200">
              <span className="flex items-center gap-2">
                <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-mist-500" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M2 4h12v9H2z" strokeLinecap="round" /><path d="M2 7l6 4 6-4" strokeLinecap="round" />
                </svg>
                Imágenes locales en el buzón ({buzon.imagenes.length} archivos en <code className="text-mist-500 font-mono text-[11px]">{buzon.carpeta}</code>)
              </span>
              <span className="text-mist-600 group-open:rotate-180 transition-transform">▼</span>
            </summary>
            <div className="mt-3.5 grid grid-cols-2 gap-3 pt-2 sm:grid-cols-4 lg:grid-cols-6">
              {buzon.imagenes.map((i) => (
                <button
                  key={i.nombre}
                  type="button"
                  onClick={() => delBuzon.mutate(i.nombre)}
                  disabled={ocupado}
                  title={`${i.nombre} (${Math.round(i.bytes / 1024)} kB) — Asignar como ${etiquetaPapel.toLowerCase()}`}
                  className={`group relative overflow-hidden rounded-xl bg-ink-800 ring-1 ring-white/10 transition-all hover:scale-105 hover:ring-accent ${forma}`}
                >
                  <img src={`/api/enrich/arte/buzon/${encodeURIComponent(i.nombre)}`} alt="" loading="lazy" className="h-full w-full object-cover" />
                  <span className="absolute inset-x-0 bottom-0 truncate bg-black/80 px-2 py-1 text-[10px] text-mist-200">
                    {i.nombre}
                  </span>
                </button>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
