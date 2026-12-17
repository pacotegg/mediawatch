import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from './Controls.tsx';
import { api, type PlanSustitucion } from '../lib/api.ts';

/*
 * La película que se envía ya está en la biblioteca: comparar las dos versiones y cambiar el vídeo. La ficha, el progreso y los favoritos se
 * conservan, y la versión anterior se aparta (no se borra). Si el título no está en la biblioteca, no pinta nada.
 */
const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`;
const IDIOMA: Record<string, string> = { spa: 'castellano', eng: 'inglés', cat: 'catalán', fre: 'francés', ger: 'alemán', ita: 'italiano', jpn: 'japonés', por: 'portugués' };
const CANALES: Record<number, string> = { 1: 'mono', 2: 'estéreo', 6: '5.1', 8: '7.1' };
const idioma = (l: string | null) => (l ? IDIOMA[l] ?? l : 'sin idioma');
const FASES: Record<string, string> = { preparando: 'Preparando', copiando: 'Copiando la nueva', actualizando: 'Cambiando el vídeo', terminando: 'Poniendo el nombre y el .nfo' };

function Columna({ titulo, v }: { titulo: string; v: PlanSustitucion['vieja'] }) {
  const filas: [string, string][] = [
    ['Vídeo', [v.ancho && `${v.ancho}×${v.alto}`, v.codec?.toUpperCase(), v.hdr].filter(Boolean).join(' · ') || 'sin medir'],
    ['Audio', v.audios.map((a) => `${idioma(a.idioma)} ${(a.codec ?? '').replace('_ddp', '').replace('_', ' ').toUpperCase()} ${a.canales ? CANALES[a.canales] ?? `${a.canales} canales` : ''}`.trim()).join(', ') || 'ninguno'],
    ['Subtítulos', [...new Set(v.subs.map((s) => idioma(s.idioma)))].join(', ') || 'ninguno'],
    ['Duración', v.minutos ? `${v.minutos} min` : 'sin medir'],
    ['Tamaño', gb(v.bytes)],
  ];
  return (
    <div className="min-w-0 flex-1 rounded-xl bg-white/5 p-3">
      <div className="mb-1.5 font-semibold text-mist-100">{titulo}</div>
      <dl className="space-y-1">
        {filas.map(([k, t]) => <div key={k} className="flex gap-2"><dt className="w-20 shrink-0 text-mist-500">{k}</dt><dd className="min-w-0 break-words text-mist-200">{t}</dd></div>)}
      </dl>
    </div>
  );
}

export default function SustituirVersion({ id, tmdb = null, alTerminar }: { id: number; tmdb?: number | null; alTerminar?: (texto: string) => void }) {
  const qc = useQueryClient();
  const [abierta, setAbierta] = useState(false);
  const [pedida, setPedida] = useState(false);
  const existe = useQuery({ queryKey: ['gestor-existe', id, tmdb], queryFn: () => api.gestorSustituirPlan(id, tmdb, false), retry: false });
  const plan = useQuery({ queryKey: ['gestor-sustituir', id, tmdb], queryFn: () => api.gestorSustituirPlan(id, tmdb, true), retry: false, staleTime: 0, enabled: abierta && !pedida });
  const estado = useQuery({ queryKey: ['gestor'], queryFn: api.gestor, enabled: pedida, refetchInterval: (q) => (!q.state.data || q.state.data.sustitucion.corriendo ? 1000 : false) });
  const sustituir = useMutation({
    mutationFn: () => api.gestorSustituir(id, tmdb),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['gestor'] }); setPedida(true); },
  });
  const fin = pedida && estado.data && !estado.data.sustitucion.corriendo ? estado.data.sustitucion.resultado : null;
  useEffect(() => { if (fin?.ok) alTerminar?.(fin.texto); }, [fin?.ok, fin?.texto]);
  if (!existe.data?.existe) return null;
  if (!abierta) {
    return (
      <button type="button" onClick={() => setAbierta(true)} className="mt-1 rounded-full bg-amber-400/15 px-3 py-1.5 text-[12px] font-semibold text-amber-200 ring-1 ring-amber-400/30 hover:bg-amber-400/25">
        Ya la tienes en la biblioteca · Comparar y sustituir
      </button>
    );
  }
  if (plan.isLoading) return <p className="mt-1 text-[12.5px] text-mist-500">Comparando las dos versiones…</p>;
  if (plan.error) return <p className="mt-1 text-red-400">{(plan.error as Error).message}</p>;
  const p = plan.data?.plan;
  if (!p) return null;
  const s = pedida ? estado.data?.sustitucion : null;
  return (
    <div className="mt-2 space-y-3 rounded-xl bg-black/30 p-3 text-[12.5px] ring-1 ring-white/10">
      <p className="text-mist-200">Ya la tienes en la biblioteca. Puedes <b>cambiar la versión</b> y conservar la ficha, el progreso y los favoritos.</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Columna titulo="La que tienes" v={p.vieja} />
        <Columna titulo="La nueva" v={p.nueva} />
      </div>
      {p.avisos.length > 0
        ? <ul className="space-y-1 text-amber-300">{p.avisos.map((a) => <li key={a}>⚠ {a}</li>)}</ul>
        : <p className="text-emerald-300">No se pierde ningún idioma de audio ni de subtítulos.</p>}
      <p className="text-mist-400">La que tienes no se borra: pasa a <span className="break-all text-mist-300">{p.apartado}</span> y ocupa {gb(p.vieja.bytes)} hasta que la borres tú.</p>
      {!pedida && <Button variant="danger" onClick={() => sustituir.mutate()} disabled={sustituir.isPending}>Sí, sustituir la versión</Button>}
      {s?.corriendo && (
        <div className="space-y-1">
          <div className="text-mist-400">{FASES[s.fase] ?? s.fase}</div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/8"><div className="h-full bg-accent transition-all" style={{ width: `${s.bytesTotal ? Math.round((100 * s.bytesHechos) / s.bytesTotal) : 0}%` }} /></div>
        </div>
      )}
      {s?.resultado && !s.corriendo && <p className={s.resultado.ok ? 'text-emerald-300' : 'text-red-400'}>{s.resultado.texto}</p>}
      {sustituir.error && <p className="text-red-400">{(sustituir.error as Error).message}</p>}
    </div>
  );
}
