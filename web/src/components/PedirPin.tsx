import { useEffect, useState } from 'react';
import { alPedirPin } from '../lib/api.ts';

/** Pregunta el PIN cuando el servidor lo exige: fuera de casa, antes de tocar los discos. */
export default function PedirPin() {
  const [peticion, setPeticion] = useState<{ motivo: string; responder: (pin: string | null) => void } | null>(null);
  const [pin, setPin] = useState('');
  useEffect(() => {
    alPedirPin((motivo) => new Promise((responder) => { setPin(''); setPeticion({ motivo, responder }); }));
    return () => alPedirPin(null);
  }, []);
  const cerrar = (valor: string | null) => { setPeticion(null); setPin(''); peticion?.responder(valor); };
  // En la ventana y no en el campo: el botón Atrás de la app manda un Escape aunque el foco esté en otro sitio.
  useEffect(() => {
    if (!peticion) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar(null); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [peticion]);
  if (!peticion) return null;
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-black/75 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="pedir-pin">
      <form onSubmit={(e) => { e.preventDefault(); if (pin) cerrar(pin); }} className="w-full max-w-xs space-y-4 rounded-[var(--radius-panel)] bg-ink-900 p-5 ring-1 ring-white/10">
        <h2 id="pedir-pin" className="text-[17px] font-bold text-white">Confirma con tu PIN</h2>
        <p className="text-[13px] text-mist-400">{peticion.motivo}</p>
        <input
          type="password" inputMode="numeric" autoComplete="off" autoFocus aria-label="PIN" value={pin} onChange={(e) => setPin(e.target.value)}
          className="w-full rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-center text-[22px] tracking-[0.4em] text-white outline-none focus:border-accent"
        />
        <div className="flex justify-end gap-2">
          {/* Con su `type`: Intro pulsa el primer botón de envío, y no puede ser «Cancelar». */}
          <button type="button" onClick={() => cerrar(null)} className="rounded-full px-4 py-2.5 text-[13px] font-semibold text-mist-400">Cancelar</button>
          <button type="submit" disabled={!pin} className="rounded-full bg-mist-100 px-5 py-2.5 text-[13px] font-semibold text-ink-950 disabled:opacity-40">Confirmar</button>
        </div>
      </form>
    </div>
  );
}
