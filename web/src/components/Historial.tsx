import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Panel } from './Controls.tsx';
import { api, img } from '../lib/api.ts';
import type { FilaHistorial, ResumenHistorial } from '../lib/api.ts';

const n = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 });

function fecha(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}

const FRANJA_TEXTO: Record<string, string> = {
  madrugada: 'de madrugada',
  mañana: 'por la mañana',
  tarde: 'por la tarde',
  noche: 'por la noche',
};

function tituloFila(f: FilaHistorial): string {
  if (f.episodio !== null) {
    return `${f.titulo} · ${String(f.temporada).padStart(2, '0')}x${String(f.episodio).padStart(2, '0')}${f.tituloEpisodio ? ` — ${f.tituloEpisodio}` : ''}`;
  }
  return f.titulo;
}

/**
 * Historial de visionado, estilo Plex: estadísticas arriba, curiosidades, y la lista
 * cronológica de lo visto debajo. Para usuarios normales es siempre lo suyo; un
 * administrador puede elegir a quién mirar.
 */
export default function Historial() {
  const { data: yo } = useQuery({ queryKey: ['me'], queryFn: api.me });
  const { data: usuarios } = useQuery({ queryKey: ['users'], queryFn: api.users, enabled: yo?.is_admin === 1 });
  const [verId, setVerId] = useState<number | null>(null);
  const userId = verId ?? yo?.id ?? null;

  const { data, isLoading } = useQuery({
    queryKey: ['historial', userId],
    queryFn: () => api.historial(userId!),
    enabled: userId !== null,
  });

  if (!yo) return null;

  return (
    <div className="flex flex-col gap-5">
      {yo.is_admin === 1 && usuarios && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-mist-500">Ver historial de:</span>
          <select
            className="rounded-lg bg-white/6 px-3 py-1.5 text-white ring-1 ring-white/10"
            value={userId ?? yo.id}
            onChange={(e) => setVerId(Number(e.target.value))}
          >
            {usuarios.users.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
        </div>
      )}

      {isLoading && <div className="text-sm text-mist-500">Cargando historial…</div>}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Estadistica valor={data.resumen.peliculas} etiqueta="películas" />
            <Estadistica valor={data.resumen.series} etiqueta="series" />
            <Estadistica valor={data.resumen.episodios} etiqueta="episodios" />
            <Estadistica valor={n(data.resumen.diasVistos)} etiqueta="días vistos" />
          </div>

          <Curiosidades resumen={data.resumen} />

          <Panel title="Visto recientemente">
            {data.items.length === 0 && <p className="text-sm text-mist-500">Aún no hay nada registrado.</p>}
            <div className="flex flex-col gap-2">
              {data.items.map((f) => (
                <div key={f.id} className="flex items-center gap-3 rounded-xl bg-white/4 p-2.5 ring-1 ring-white/6">
                  <img src={img.poster(f.itemId, 90)} alt="" className="h-16 w-11 shrink-0 rounded-md object-cover bg-ink-700" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-white">{tituloFila(f)}</p>
                    <p className="text-xs text-mist-500">{fecha(f.cuando)}{!f.terminado && ' · sin terminar'}</p>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}

function Estadistica({ valor, etiqueta }: { valor: number | string; etiqueta: string }) {
  return (
    <div className="rounded-2xl bg-white/4 p-4 text-center ring-1 ring-white/6">
      <p className="text-2xl font-bold text-white">{valor}</p>
      <p className="text-xs text-mist-500">{etiqueta}</p>
    </div>
  );
}

function Curiosidades({ resumen }: { resumen: ResumenHistorial }) {
  const { curiosidades: c } = resumen;
  const notas: string[] = [];
  if (c.generoFavorito) notas.push(`Tu género favorito es ${c.generoFavorito.nombre.toLowerCase()}: ${n(c.generoFavorito.horas)} horas.`);
  if (c.maraton) notas.push(`Tu mayor maratón: ${c.maraton.episodios} episodios de ${c.maraton.titulo} el mismo día.`);
  if (c.franjaFavorita) notas.push(`Ves más contenido ${FRANJA_TEXTO[c.franjaFavorita.franja] ?? c.franjaFavorita.franja} (${n(c.franjaFavorita.horas)} horas).`);
  if (c.rachaDias >= 2) notas.push(`Tu mejor racha: ${c.rachaDias} días seguidos viendo algo.`);

  if (notas.length === 0) return null;

  return (
    <Panel title="Curiosidades">
      <ul className="flex flex-col gap-2 text-sm text-mist-300">
        {notas.map((n, i) => <li key={i}>✨ {n}</li>)}
      </ul>
    </Panel>
  );
}
