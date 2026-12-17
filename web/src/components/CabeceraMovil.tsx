import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, enApp, type User } from '../lib/api.ts';

/** La barra de arriba de MWScraper: dónde estás, volver de una ficha, cambiar de perfil y las opciones de la app. */
export default function CabeceraMovil({ titulo, usuario, alVolver }: { titulo: string; usuario?: User; alVolver?: () => void }) {
  const qc = useQueryClient();
  // Que la app apunte la sesión nada más entrar: si Android la cierra antes de pasar por segundo plano, volvería a pedir el PIN.
  useEffect(() => { if (usuario) enApp()?.sesion(); }, [usuario?.id]);
  const salir = async () => {
    if (!window.confirm('¿Cerrar la sesión de este móvil para entrar con otro perfil?')) return;
    await api.logout().catch(() => undefined);
    enApp()?.sesion();
    await qc.resetQueries();
  };
  return (
    <header className="fixed inset-x-0 top-0 z-50 flex h-14 items-center gap-2 border-b border-white/8 bg-ink-950/95 px-3 text-left backdrop-blur-xl">
      {alVolver && (
        <button type="button" onClick={alVolver} aria-label="Volver a la lista" className="grid h-11 w-11 place-items-center rounded-full text-mist-200 active:bg-white/10">
          <svg viewBox="0 0 16 16" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M10 3 5 8l5 5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      )}
      <h1 className="min-w-0 flex-1 truncate pl-1 text-[18px] font-bold text-white">{titulo}</h1>
      {usuario && (
        <button type="button" onClick={() => void salir()} aria-label={`Perfil ${usuario.name}: cambiar`} className="grid h-11 w-11 place-items-center">
          <span className="grid h-8 w-8 place-items-center rounded-full text-[13px] font-bold text-ink-950" style={{ background: usuario.color ?? '#f0a54a' }}>{usuario.name.charAt(0).toUpperCase()}</span>
        </button>
      )}
      {enApp() && (
        <button type="button" onClick={() => enApp()?.opciones()} aria-label="Opciones de la app" className="grid h-11 w-11 place-items-center rounded-full text-mist-300 active:bg-white/10">
          <svg viewBox="0 0 16 16" className="h-5 w-5" fill="currentColor" aria-hidden="true"><circle cx="8" cy="3" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="8" cy="13" r="1.4" /></svg>
        </button>
      )}
    </header>
  );
}
