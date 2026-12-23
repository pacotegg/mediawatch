/**
 * Descargas para ver sin conexión.
 *
 * El servidor prepara una copia ligera y aquí solo se ve el estado y el enlace.
 * Hay dos formas de llevársela: guardada dentro de la web, para verla aquí mismo
 * sin red, o como fichero con el gestor del navegador, que sigue en segundo plano.
 */
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import Guardadas from '../components/Guardadas.tsx';
import { api } from '../lib/api.ts';
import { anadirBajado, guardar, ponerAlDia, sePuedeGuardar, useOffline } from '../lib/offline.ts';

function tamano(bytes: number | null) {
  if (!bytes) return '';
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  return `${Math.round(bytes / 1e6)} MB`;
}

const ETIQUETA_PERFIL: Record<string, string> = {
  baja: 'Muy ligera · 360p',
  movil: 'Móvil · 480p',
  tablet: 'HD · 720p',
  fhd: 'Full HD · 1080p',
  uhd: '4K ligera',
  apple: 'Original en MP4',
  original: 'Fichero original',
};

export default function Descargas() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ['descargas'],
    queryFn: () => api.descargas(),
    // Mientras algo se está preparando conviene refrescar; parado, no.
    refetchInterval: (q) => (q.state.data?.descargas.some((d) => d.estado === 'preparando') ? 2000 : false),
  });

  const borrar = useMutation({
    mutationFn: (id: number) => api.descargaBorrar(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['descargas'] }),
  });

  const { guardadas, listo, preparando } = useOffline();
  useEffect(() => { if (listo && data) ponerAlDia(data.descargas); }, [listo, data]);

  useEffect(() => {
    document.title = 'Descargas · Media Watch';
  }, []);

  const descargas = data?.descargas ?? [];

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className="mx-auto max-w-[900px] px-4 page-pt page-pb sm:px-8"
    >
      <h1 className="mb-1 text-2xl font-bold tracking-tight">Descargas</h1>
      <p className="mb-6 text-[13px] text-mist-500">
        Guárdalas aquí para verlas en esta web sin conexión, o bájalas como fichero.
      </p>

      <Guardadas />
      {!sePuedeGuardar() && descargas.length > 0 && (
        <p className="mb-4 text-[12.5px] text-mist-500">
          {window.isSecureContext ? 'Este navegador no deja guardar vídeos dentro de la web; puedes bajarlos como fichero.' : 'Para guardarlas dentro de la web, entra por la dirección segura (https). Desde esta solo se pueden bajar como fichero.'}
        </p>
      )}
      {sePuedeGuardar() && descargas.some((d) => d.estado === 'lista' && d.perfil !== 'original' && !guardadas.some((g) => g.id === d.id && g.hechos >= g.bytes)) && (
        <div className="glass mb-6 flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] p-3">
          <p className="min-w-full flex-1 text-[12.5px] leading-relaxed text-mist-400 sm:min-w-0">
            ¿Vas a apagar la pantalla? Usa «Bajar fichero», que lo baja el navegador, y cuando acabe añádelo aquí. Después puedes borrar el fichero.
          </p>
          <label className="grid min-h-11 cursor-pointer place-items-center rounded-full bg-white/10 px-4 text-[12.5px] font-semibold hover:bg-white/16 focus-within:ring-2 focus-within:ring-accent">
            Añadir una ya bajada
            <input
              type="file" accept="video/mp4,.mp4,.m4v" className="sr-only"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void anadirBajado(f, descargas); }}
            />
          </label>
        </div>
      )}
      {guardadas.length > 0 && descargas.length > 0 && <h2 className="mb-3 text-[17px] font-semibold">Listas en el servidor</h2>}
      {isLoading && <p className="text-[13px] text-mist-500">Cargando…</p>}
      {error && !data && <p className="text-[13px] text-red-400">No se puede ver lo que hay en el servidor: {(error as Error).message}</p>}

      {!data ? null : descargas.length === 0 ? (
        <div className="glass rounded-[var(--radius-panel)] p-6 text-[13px] text-mist-500">
          Todavía no has pedido ninguna. Se piden desde la ficha de cada película o episodio de serie, con el botón de descargar.
        </div>
      ) : (
        <div className="space-y-2">
          {descargas.map((d) => (
            <div key={d.id} className="glass flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] p-3">
              <div className="min-w-full flex-1 sm:min-w-0">
                <div className="truncate text-[13.5px] font-medium">{d.titulo}</div>
                <div className="mt-0.5 text-[12px] text-mist-500">
                  {ETIQUETA_PERFIL[d.perfil] ?? d.perfil}
                  {d.bytes ? ` · ${tamano(d.bytes)}` : ''}
                  {d.estado === 'preparando' ? ` · preparando ${d.progreso}%` : ''}
                </div>
                {d.estado === 'preparando' && (
                  <div className="mt-1.5 h-1.5 w-full max-w-xs rounded-full bg-white/8">
                    <div className="h-1.5 rounded-full bg-accent transition-[width] duration-700" style={{ width: `${Math.max(2, d.progreso)}%` }} />
                  </div>
                )}
                {d.estado === 'error' && <div className="mt-1 text-[12px] text-red-400">{d.error}</div>}
              </div>

              {d.estado === 'lista' && d.perfil !== 'original' && sePuedeGuardar() && !guardadas.some((g) => g.id === d.id) && (
                <button type="button" disabled={preparando !== null} onClick={() => void guardar(d)} className="min-h-11 rounded-full bg-accent px-4 text-[12.5px] font-semibold text-ink-950 disabled:opacity-50">
                  {preparando === d.id ? 'Preparando…' : 'Guardar aquí'}
                </button>
              )}
              {d.estado === 'lista' && (
                <a
                  href={api.descargaUrl(d.id)}
                  download
                  className="grid min-h-11 place-items-center rounded-full bg-white/10 px-4 text-[12.5px] font-semibold hover:bg-white/16"
                >
                  Bajar fichero
                </a>
              )}
              <button
                onClick={() => borrar.mutate(d.id)}
                className="min-h-11 rounded-full bg-white/8 px-3 text-[12.5px] hover:bg-white/16"
                title={d.perfil === 'original' ? 'Quita el enlace; el fichero de la biblioteca no se toca' : 'Borra la copia del servidor'}
              >
                Quitar
              </button>
            </div>
          ))}
        </div>
      )}

      <p className="mt-6 text-[12px] text-mist-600">
        ¿Buscas algo que descargar? Entra en cualquier <Link to="/" className="underline hover:text-mist-300">película o serie</Link> y usa el botón de descargar de su ficha.
      </p>
    </motion.div>
  );
}
