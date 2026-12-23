import { useEffect, useState } from 'react';
import { direccion, parar, puntoDe, quitar, seguir, useOffline, ver, type Guardada } from '../lib/offline.ts';
import { dondeSeguir } from '../lib/puntos.ts';
import { clock, fileSize } from '../lib/format.ts';

function Caratula({ g }: { g: Guardada }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!g.caratula) return;
    let mia: string | null = null;
    let fuera = false;
    void direccion(`${g.id}.jpg`, 'image/jpeg').then((u) => {
      if (fuera) { if (u) URL.revokeObjectURL(u); return; }
      mia = u;
      setUrl(u);
    });
    return () => { fuera = true; if (mia) URL.revokeObjectURL(mia); };
  }, [g.id, g.caratula]);
  return <div className="h-[72px] w-12 shrink-0 overflow-hidden rounded-lg bg-ink-800">{url && <img src={url} alt="" className="h-full w-full object-cover" />}</div>;
}

/** Las copias que hay dentro de este dispositivo. Vale igual con red que sin ella. */
export default function Guardadas() {
  const { guardadas, activa, cola, error, libre } = useOffline();
  const [quitando, setQuitando] = useState<number | null>(null);
  const aviso = error && <p role="alert" className="mb-3 text-[13px] text-red-400">{error}</p>;
  if (!guardadas.length) return aviso || null;

  return (
    <section className="mb-8">
      <h2 className="mb-3 text-[17px] font-semibold">En este dispositivo</h2>
      {aviso}
      <div className="space-y-2">
        {guardadas.map((g) => {
          const bajando = activa?.id === g.id;
          const hechos = bajando ? activa.hechos : g.hechos;
          const completa = !bajando && hechos >= g.bytes;
          const enCola = cola.includes(g.id);
          const punto = puntoDe(g.id);
          const sigue = dondeSeguir(punto);
          const pie = completa
            ? `${fileSize(g.bytes)}${punto?.watched ? ' · Vista' : sigue ? ` · Por ${clock(sigue)}` : ''}${g.faltan ? ' · Faltan subtítulos o miniaturas' : ''}`
            : `${fileSize(hechos)} de ${fileSize(g.bytes)}${bajando ? (activa.esperando ? ' · Esperando conexión' : '') : enCola ? ' · En cola' : ' · Parada'}`;
          return (
            <div key={g.id} className="glass flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] p-3">
              <Caratula g={g} />
              <div className="min-w-[60%] flex-1 sm:min-w-0">
                <div className="line-clamp-2 text-[14px] font-medium">{g.titulo}</div>
                <div className="mt-0.5 text-[12px] text-mist-500">{pie}</div>
                {!completa && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${(hechos / g.bytes) * 100}%` }} />
                  </div>
                )}
              </div>
              <div className="ml-auto flex gap-2">
                {completa && <button type="button" onClick={() => ver(g)} className="min-h-11 rounded-full bg-accent px-5 text-[13px] font-semibold text-ink-950">{sigue ? 'Seguir' : 'Ver'}</button>}
                {!completa && (bajando || enCola) && <button type="button" onClick={parar} className="min-h-11 rounded-full bg-white/10 px-4 text-[13px]">Parar</button>}
                {!completa && !bajando && !enCola && <button type="button" onClick={() => seguir(g.id)} className="min-h-11 rounded-full bg-mist-100 px-4 text-[13px] font-semibold text-ink-950">Continuar</button>}
                <button
                  type="button"
                  onClick={() => {
                    if (quitando !== g.id) { setQuitando(g.id); setTimeout(() => setQuitando((q) => (q === g.id ? null : q)), 4000); return; }
                    setQuitando(null);
                    void quitar(g.id);
                  }}
                  className={`min-h-11 rounded-full px-4 text-[13px] ${quitando === g.id ? 'bg-red-600 font-semibold text-white' : 'bg-white/10'}`}
                >
                  {quitando === g.id ? '¿Seguro?' : 'Quitar'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {activa && <p className="mt-3 text-[12.5px] text-mist-400">Deja esta página abierta y la pantalla encendida: si sales, la descarga se para. Lo bajado no se pierde.</p>}
      {libre !== null && libre > 0 && <p className="mt-2 text-[12px] text-mist-600">Espacio que deja usar el navegador: {fileSize(libre)}</p>}
    </section>
  );
}
