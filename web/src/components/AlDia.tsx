import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Casilla, TextInput } from './Controls.tsx';
import { EN_MWSCRAPER } from '../lib/mwscraper.ts';
import { api, img, type GestorEncargo, type GestorFila } from '../lib/api.ts';

/*
 * «Al día»: los títulos cuyo nombre, edición o .nfo ya no dicen lo que hay en el disco. Una sola lista y un solo botón: se marca, se ve qué se
 * va a hacer exactamente y se confirma. La revisión se repite sola después de cada escaneo.
 */
const FILTROS = [
  ['', 'Todo'], ['resolucion', 'Resolución'], ['audio', 'Audio'], ['nombre', 'Nombre'], ['sugerencia', 'Posible edición'],
  ['nfo', '.nfo viejo'], ['sinnfo', 'Sin .nfo'], ['error', 'A mano'],
] as const;
const EDICIONES = ['Extended Edition', "Director's Cut", 'Unrated', 'Final Cut', 'Special Edition', 'Ultimate Edition', 'IMAX', 'Remastered', 'Fan Edit'];
const PAGINA = 100;
const plural = (n: number, uno: string, varios: string) => `${n.toLocaleString('es')} ${n === 1 ? uno : varios}`;
const minutos = (n: number) => `${Math.abs(Math.round(n))} min`;

function Barra({ texto, hechos, total }: { texto: string; hechos: number; total: number }) {
  return (
    <div className="space-y-1.5 rounded-2xl bg-white/5 p-4 text-[13px]" role="status">
      <div className="flex justify-between gap-4 text-mist-300"><span className="truncate">{texto}</span><span className="tabular-nums">{hechos}/{total}</span></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/8"><div className="h-full bg-accent transition-all" style={{ width: `${total ? (100 * hechos) / total : 0}%` }} /></div>
    </div>
  );
}

function Fila({ f, marcada, edicion, onMarcar, onEdicion, onDescartar }: {
  f: GestorFila; marcada: boolean; edicion: string | undefined; onMarcar: (v: boolean) => void; onEdicion: (v: string | undefined) => void; onDescartar: () => void;
}) {
  const s = f.sugerencia;
  const soloSugerencia = f.motivos.length === 1 && f.motivos[0] === 'sugerencia';
  const sePuede = f.motivos.some((m) => m !== 'sugerencia') || edicion !== undefined;
  return (
    <li className={`flex gap-3 rounded-2xl p-3 transition-colors ${marcada ? 'bg-accent/10 ring-1 ring-accent/30' : 'bg-white/4'}`}>
      <div className="pt-1"><Casilla marcada={marcada} onChange={(v) => sePuede && onMarcar(v)} /></div>
      <img src={img.poster(f.id, 120, f.arte_actualizado)} alt="" loading="lazy" onError={(ev) => { ev.currentTarget.style.visibility = 'hidden'; }} className="h-[66px] w-11 shrink-0 rounded-lg bg-ink-800 object-cover" />
      <div className="min-w-0 flex-1 space-y-1 text-[12.5px]">
        <div className="text-[14px] font-semibold text-mist-100">{f.titulo} <span className="font-normal text-mist-500">{f.anio} · {f.biblioteca}</span></div>
        {f.actual && f.nuevo && (
          <div className="break-words">
            <div className="text-mist-500 line-through decoration-mist-600">{f.actual}</div>
            <div className="text-emerald-300">{f.nuevo}</div>
          </div>
        )}
        {f.nfo.length > 0 && <div className="text-mist-400">{f.motivos.includes('sinnfo') ? 'Se crea su .nfo' : `En el .nfo cambia: ${f.nfo.filter((c) => c !== 'nuevo').join(', ')}`}</div>}
        {s && (
          <div className="space-y-2 rounded-xl bg-black/25 p-2.5">
            <div className="text-amber-200">
              {s.motivo}{Math.abs(s.diferencia) >= 2 ? `: ${minutos(s.diferencia)} más que los ${s.oficial} de TMDb` : ''}.
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={`Edición de ${f.titulo}`}
                value={edicion === undefined ? '-' : edicion}
                onChange={(e) => onEdicion(e.target.value === '-' ? undefined : e.target.value)}
                className="rounded-xl border border-white/8 bg-white/6 px-3 py-1.5 text-[12.5px]"
              >
                <option value="-" className="bg-ink-900">Dejarla como está</option>
                {f.edicion && <option value="" className="bg-ink-900">Quitar «{f.edicion}»</option>}
                {[...new Set([s.edicion, ...EDICIONES])].filter((e): e is string => Boolean(e)).map((e) => (
                  <option key={e} value={e} className="bg-ink-900">{e}{e === s.edicion ? (s.confianza === 'alta' ? ' (lo dice el fichero)' : ' (propuesta)') : ''}</option>
                ))}
              </select>
              <button type="button" onClick={onDescartar} className="rounded-full px-3 py-1.5 text-mist-400 hover:bg-white/8 hover:text-mist-100">Está bien así, no avisar más</button>
            </div>
          </div>
        )}
        {f.error && <div className="text-red-300">{f.error}</div>}
        {soloSugerencia && edicion === undefined && <div className="text-mist-600">Elige una edición para poder marcarla.</div>}
      </div>
    </li>
  );
}

export default function AlDia() {
  const qc = useQueryClient();
  const [motivo, setMotivo] = useState('');
  const [texto, setTexto] = useState('');
  const [q, setQ] = useState('');
  const [pagina, setPagina] = useState(0);
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const [ediciones, setEdiciones] = useState<Record<number, string>>({});
  const [verPlan, setVerPlan] = useState(false);
  const estado = useQuery({ queryKey: ['gestor'], queryFn: api.gestor, refetchInterval: (x) => (x.state.data?.revision.corriendo || x.state.data?.puesta.corriendo ? 1000 : 10_000) });
  const lista = useQuery({ queryKey: ['gestor-lista', motivo, q, pagina], queryFn: () => api.gestorLista({ motivo, q, offset: pagina * PAGINA }), placeholderData: (x) => x });
  const e = estado.data;
  const trabajando = Boolean(e?.revision.corriendo || e?.puesta.corriendo);

  useEffect(() => { const t = setTimeout(() => { setQ(texto); setPagina(0); }, 300); return () => clearTimeout(t); }, [texto]);
  const antes = useRef(false);
  useEffect(() => {
    if (antes.current && !trabajando) { qc.invalidateQueries({ queryKey: ['gestor-lista'] }); qc.invalidateQueries({ queryKey: ['scraper-lista'] }); }
    antes.current = trabajando;
  }, [trabajando, qc]);

  const encargos: GestorEncargo[] = [...marcados].map((id) => (ediciones[id] === undefined ? { id } : { id, edicion: ediciones[id] }));
  const plan = useMutation({ mutationFn: () => api.gestorPlan(encargos), onSuccess: () => setVerPlan(true) });
  const refrescar = () => qc.invalidateQueries({ queryKey: ['gestor'] });
  const revisar = useMutation({ mutationFn: api.gestorRevisar, onSuccess: refrescar });
  const gestionar = useMutation({ mutationFn: api.gestorGestionar, onSuccess: refrescar });
  const aplicar = useMutation({
    mutationFn: () => api.gestorAplicar(encargos),
    onSuccess: () => { setVerPlan(false); setMarcados(new Set()); setEdiciones({}); refrescar(); },
  });
  const descartar = useMutation({ mutationFn: api.gestorDescartar, onSuccess: () => qc.invalidateQueries({ queryKey: ['gestor-lista'] }) });
  const cambiarMarcas = (fn: (m: Set<number>) => void) => { setVerPlan(false); setMarcados((m) => { const n = new Set(m); fn(n); return n; }); };

  if (!e || !lista.data) return <p className="text-mist-500">{estado.error || lista.error ? ((estado.error ?? lista.error) as Error).message : 'Cargando…'}</p>;
  const { items, cuenta, ids, total } = lista.data;
  const fallidos = e.puesta.resultados.filter((r) => !r.ok);
  const todosMarcados = ids.length > 0 && ids.every((i) => marcados.has(i));
  const error = (plan.error ?? revisar.error ?? gestionar.error ?? aplicar.error ?? descartar.error) as Error | null;

  return (
    <div className="space-y-5">
      {!e.gestionarNfo && (
        <section className="space-y-3 rounded-[var(--radius-panel)] bg-accent/10 p-5 ring-1 ring-accent/30">
          <h2 className="text-[17px] font-bold text-white">Que MediaWatch lleve todos los .nfo</h2>
          <p className="max-w-2xl text-[13px] leading-relaxed text-mist-300">
            Lee los .nfo una última vez y, a partir de ahí, manda su base de datos: lo que cambies en otro programa ya no contará. Activarlo no toca ningún fichero; luego decides aquí qué poner al día.
          </p>
          <Button onClick={() => gestionar.mutate(true)} disabled={gestionar.isPending || trabajando}>Activar</Button>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-bold text-white">{cuenta.todos ? plural(cuenta.todos, 'título por repasar', 'títulos por repasar') : 'Todo al día'}</h2>
          <p className="text-[12.5px] text-mist-500">
            {e.gestionarNfo && `MediaWatch gestiona ${e.gestionados.toLocaleString('es')} de ${e.total.toLocaleString('es')} títulos. `}
            {e.revision.ultima ? `Revisado el ${new Date(e.revision.ultima).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}.` : cuenta.todos ? '' : 'Aún no se ha revisado desde que arrancó el servidor.'}
          </p>
        </div>
        <Button onClick={() => revisar.mutate()} disabled={trabajando || revisar.isPending}>Revisar ahora</Button>
      </div>

      {e.revision.corriendo && <Barra texto={`Revisando ${e.revision.actual}`} hechos={e.revision.hechos} total={e.revision.total} />}
      {e.puesta.corriendo && <Barra texto={`Poniendo al día ${e.puesta.actual}`} hechos={e.puesta.hechos} total={e.puesta.total} />}
      {!e.puesta.corriendo && e.puesta.terminado && (
        <div className="rounded-2xl bg-white/5 p-4 text-[13px]" role="status">
          <p className="text-emerald-300">{plural(e.puesta.hechos, 'título procesado', 'títulos procesados')}{fallidos.length ? '' : ', sin errores'}.</p>
          {fallidos.length > 0 && <ul className="mt-1 space-y-0.5 text-red-300">{fallidos.map((r) => <li key={r.id}>{r.titulo}: {r.error}</li>)}</ul>}
        </div>
      )}
      {error && <p className="text-red-400" role="alert">{error.message}</p>}

      <div className="flex flex-wrap items-center gap-1.5">
        {FILTROS.filter(([k]) => !k || cuenta[k] || motivo === k).map(([k, nombre]) => (
          <button
            key={k}
            type="button"
            aria-pressed={motivo === k}
            onClick={() => { setMotivo(k); setPagina(0); }}
            className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${motivo === k ? 'bg-accent/20 text-accent-soft ring-1 ring-accent/40' : 'bg-white/6 text-mist-400 hover:bg-white/10'}`}
          >
            {nombre} <span className="tabular-nums opacity-70">{cuenta[k || 'todos']}</span>
          </button>
        ))}
        <TextInput value={texto} onChange={setTexto} placeholder="Buscar título" className="ml-auto w-full rounded-full sm:w-56" />
      </div>

      {ids.length > 0 && (
        <div className={`glass sticky ${EN_MWSCRAPER ? 'top-14' : 'top-16'} z-10 flex flex-wrap items-center gap-3 rounded-2xl p-3 text-[13px] shadow-[var(--shadow-2)]`}>
          <button type="button" className="rounded-full bg-white/8 px-3.5 py-1.5 font-semibold text-mist-200 hover:bg-white/14" onClick={() => cambiarMarcas((m) => ids.forEach((i) => (todosMarcados ? m.delete(i) : m.add(i))))}>
            {todosMarcados ? 'Desmarcar' : 'Marcar'} {ids.length === 1 ? 'el que sale' : `los ${ids.length.toLocaleString('es')} que salen`}
          </button>
          <span className="text-mist-400">{plural(marcados.size, 'marcado', 'marcados')}</span>
          <div className="ml-auto"><Button onClick={() => plan.mutate()} disabled={!marcados.size || trabajando || plan.isPending}>{plan.isPending ? 'Calculando…' : 'Ver qué se hará'}</Button></div>
        </div>
      )}

      {verPlan && plan.data && (
        <section className="space-y-3 rounded-[var(--radius-panel)] bg-black/40 p-5 text-[12.5px] ring-1 ring-accent/30" aria-label="Qué se hará">
          <h3 className="text-[16px] font-bold text-white">Esto es lo que se hará en la biblioteca</h3>
          {marcados.size > plan.data.planes.length && <p className="text-mist-400">Detalle de los primeros {plan.data.planes.length}; a los otros {marcados.size - plan.data.planes.length} se les hace lo que dice su fila.</p>}
          <ul className="max-h-96 space-y-2.5 overflow-y-auto">
            {plan.data.planes.map((p) => (
              <li key={p.id} className="space-y-0.5 break-words">
                <div className="font-semibold text-mist-100">{p.titulo}</div>
                {p.pasos.map((x) => <div key={x.desde} className="text-mist-400">{x.desde} <span className="text-accent">→</span> <span className="text-mist-200">{x.final}</span></div>)}
                {p.nfo.slice(0, 5).map((x) => <div key={x.fichero} className="text-mist-400">{x.cambios[0] === 'nuevo' ? 'Se crea' : 'Se actualiza'} <span className="text-mist-200">{x.fichero}</span>{x.cambios[0] === 'nuevo' ? '' : ` (${x.cambios.join(', ')})`}</div>)}
                {p.nfo.length > 5 && <div className="text-mist-500">y {p.nfo.length - 5} .nfo más</div>}
                {p.avisos.map((a) => <div key={a} className="text-red-300">{a}</div>)}
                {!p.pasos.length && !p.nfo.length && !p.avisos.length && <div className="text-mist-500">Nada que cambiar.</div>}
              </li>
            ))}
          </ul>
          <p className="text-mist-400">No se borra nada. Cada .nfo sustituido se guarda en la carpeta _retirados de su biblioteca.</p>
          <div className="flex flex-wrap gap-3">
            <Button variant="danger" onClick={() => aplicar.mutate()} disabled={aplicar.isPending}>Sí, poner al día {plural(marcados.size, 'título', 'títulos')}</Button>
            <button type="button" onClick={() => setVerPlan(false)} className="rounded-full px-4 text-mist-400 hover:text-mist-100">Cancelar</button>
          </div>
        </section>
      )}

      <ul className="space-y-2">
        {items.map((f) => (
          <Fila
            key={f.id}
            f={f}
            marcada={marcados.has(f.id)}
            edicion={ediciones[f.id]}
            onMarcar={(v) => cambiarMarcas((m) => { if (v) m.add(f.id); else m.delete(f.id); })}
            onEdicion={(v) => {
              setEdiciones(({ [f.id]: _quitada, ...resto }) => (v === undefined ? resto : { ...resto, [f.id]: v }));
              cambiarMarcas((m) => { if (v !== undefined) m.add(f.id); else if (f.motivos.every((x) => x === 'sugerencia')) m.delete(f.id); });
            }}
            onDescartar={() => descartar.mutate(f.id)}
          />
        ))}
      </ul>
      {total > PAGINA && (
        <div className="flex items-center justify-center gap-4 text-[13px] text-mist-400">
          <Button onClick={() => setPagina((p) => p - 1)} disabled={pagina === 0}>Anteriores</Button>
          <span className="tabular-nums">{pagina * PAGINA + 1}–{Math.min(total, (pagina + 1) * PAGINA)} de {total}</span>
          <Button onClick={() => setPagina((p) => p + 1)} disabled={(pagina + 1) * PAGINA >= total}>Siguientes</Button>
        </div>
      )}
    </div>
  );
}
