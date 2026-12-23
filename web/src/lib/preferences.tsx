import { calidadesGuardadas } from './calidad.ts';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type Preferences = {
  playback: {
    maxHeight: number;
    resume: boolean;
    autoPlayNext: boolean;
    autoSkipIntro: boolean;
    seekStep: number;
    seekStepLarge: number;
    /** De antes de separar casa y fuera: ya no se cambia, solo se lee (`calidadesGuardadas`). */
    adaptativo: 'auto' | 'siempre' | 'nunca';
    /** Altura, `ORIGINAL` o `AUTOMATICA` (lib/calidad.ts). */
    calidadCasa: number;
    calidadFuera: number;
    /** El perfil de descarga que sale marcado. */
    descarga: 'apple' | 'fhd' | 'tablet' | 'movil';
  };
  audio: {
    downmixStereo: boolean;
    normalize: boolean;
    defaultVolume: number;
    mode: 'normal' | 'dialogue' | 'night';
    /** Con qué idioma empezar: español si lo trae, o el del fichero. */
    idioma: 'spa' | 'orig';
  };
  subtitles: {
    size: number;
    color: string;
    background: 'none' | 'shadow' | 'box';
    offset: number;
  };
  interface: {
    reduceMotion: boolean;
    showWatched: boolean;
    sintoniaFicha: boolean;
    heroTrailer: boolean;
    case3D: boolean;
    language: 'en' | 'es';
  };
};

export const DEFAULTS: Preferences = {
  playback: { maxHeight: 0, resume: true, autoPlayNext: true, autoSkipIntro: true, seekStep: 10, seekStepLarge: 60, adaptativo: 'auto', calidadCasa: -1, calidadFuera: 0, descarga: 'fhd' },
  audio: { downmixStereo: true, normalize: false, defaultVolume: 1, mode: 'normal', idioma: 'orig' },
  subtitles: { size: 100, color: '#ffffff', background: 'shadow', offset: 0 },
  interface: { reduceMotion: false, showWatched: true, sintoniaFicha: false, heroTrailer: true, case3D: true, language: 'en' },
};

const STORAGE_KEY = 'cineteca.preferences';

type Section = keyof Preferences;

type Context = {
  prefs: Preferences;
  update: <S extends Section>(section: S, patch: Partial<Preferences[S]>) => void;
  reset: () => void;
};

const PreferencesContext = createContext<Context>({ prefs: DEFAULTS, update: () => {}, reset: () => {} });

/**
 * Completa lo guardado con los valores por defecto.
 *
 * Hay que aplicarlo también a lo que devuelve el servidor, no solo a la copia
 * local: unos ajustes guardados hace meses no traen las opciones añadidas
 * después, y si se usan tal cual esas opciones se quedan en `undefined` para
 * siempre —el control aparece vacío y la función nueva no se activa nunca.
 */
function conValoresPorDefecto(stored: Partial<Preferences> | null | undefined): Preferences {
  // Instalaciones existentes que ya tenían datos guardados mantienen español si no eligieron explícitamente; nuevas instalaciones usan inglés.
  const hasExistingData = Boolean(stored && Object.keys(stored).length > 0);
  const fallbackLang = hasExistingData ? 'es' : 'en';

  const idioma = (stored?.interface?.language ?? fallbackLang) === 'es' ? 'spa' : 'orig';

  return {
    playback: { ...DEFAULTS.playback, ...stored?.playback, ...calidadesGuardadas(stored?.playback ?? {}) },
    audio: { ...DEFAULTS.audio, idioma, ...stored?.audio },
    subtitles: { ...DEFAULTS.subtitles, ...stored?.subtitles },
    interface: {
      ...DEFAULTS.interface,
      language: fallbackLang,
      ...stored?.interface,
    },
  };
}

function readCache(): Preferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    return conValoresPorDefecto(JSON.parse(raw) as Partial<Preferences>);
  } catch {
    return DEFAULTS;
  }
}

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  // The cached copy avoids a flash of default settings while the server answers.
  const [prefs, setPrefs] = useState<Preferences>(readCache);

  useEffect(() => {
    fetch('/api/preferences', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((server: Partial<Preferences> | null) => {
        if (!server) return;
        const completo = conValoresPorDefecto(server);
        setPrefs(completo);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(completo));
      })
      .catch(() => undefined);
  }, []);

  const update = useCallback<Context['update']>((section, patch) => {
    setPrefs((current) => {
      const next = { ...current, [section]: { ...current[section], ...patch } };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      fetch('/api/preferences', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      }).catch(() => undefined);
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    setPrefs(DEFAULTS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULTS));
    fetch('/api/preferences', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(DEFAULTS),
    }).catch(() => undefined);
  }, []);

  const value = useMemo(() => ({ prefs, update, reset }), [prefs, update, reset]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export const usePreferences = () => useContext(PreferencesContext);

/** Aplica «Reducir movimiento» a las transiciones CSS (la regla vive en styles.css). */
export function useReducirMovimiento(activo: boolean) {
  useEffect(() => {
    document.documentElement.classList.toggle('reducir-movimiento', activo);
  }, [activo]);
}

/** Styles the native cue box; the only way to restyle WebVTT text. */
export function subtitleCss(s: Preferences['subtitles']): string {
  const background =
    s.background === 'box' ? 'rgba(0,0,0,0.75)' : 'transparent';
  const shadow =
    s.background === 'shadow'
      ? 'text-shadow: 0 2px 4px rgba(0,0,0,0.95), 0 0 8px rgba(0,0,0,0.8);'
      : '';
  return `::cue { font-size: ${s.size}%; color: ${s.color}; background-color: ${background}; ${shadow} font-family: 'Inter Variable', system-ui, sans-serif; }`;
}
