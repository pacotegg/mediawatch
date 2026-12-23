import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, esApple, type CodecDescarga, type PerfilDescarga, type PlayInfo } from '../lib/api.ts';
import { pistaDeEntrada } from '../lib/calidad.ts';
import { usePreferences } from '../lib/preferences.tsx';
import { fileSize, languageName } from '../lib/format.ts';

/** Vídeo + audio, en kbps: lo mismo que pide el servidor (`descarga-apple.ts`). `apple` no recodifica casi nunca. */
const KBPS: Record<Exclude<PerfilDescarga, 'original' | 'apple'>, { techo: number; audio: number }> = {
  uhd: { techo: 7000, audio: 640 }, fhd: { techo: 3500, audio: 192 }, tablet: { techo: 1800, audio: 160 }, movil: { techo: 900, audio: 128 }, baja: { techo: 500, audio: 96 },
};

/** Los que van dentro: en las copias ligeras una pista por idioma, cuatro como mucho (`descarga-apple.ts`); en las demás, todas. */
function idiomas(info: PlayInfo, pista: number | null, perfil: PerfilDescarga): string[] {
  const primero = info.audio.find((a) => a.id === pista);
  const l = [...new Set([...(primero ? [primero] : []), ...info.audio].map((a) => a.language ?? ''))];
  return (perfil === 'original' || perfil === 'apple' ? l : l.slice(0, 4)).map((x) => (x ? languageName(x) : 'Sin idioma'));
}

function estimar(perfil: PerfilDescarga, codec: CodecDescarga, info: PlayInfo): number | null {
  if (perfil === 'original' || perfil === 'apple') return info.size ?? null;
  const { techo, audio } = KBPS[perfil];
  const original = info.size && info.duration ? (info.size * 8) / info.duration / 1000 : Infinity;
  const video = Math.max(400, Math.min(techo * (codec === 'h264' ? 1.1 : 0.75), perfil === 'uhd' ? original * 0.7 : Infinity));
  return ((video + audio * Math.min(4, new Set(info.audio.map((a) => a.language ?? '')).size || 1)) * 1000 * info.duration) / 8;
}

function Interruptor({ texto, pie, activo, cambiar }: { texto: string; pie?: string; activo: boolean; cambiar: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={activo} onClick={cambiar} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-white/6">
      <span className="min-w-0 flex-1 text-[13.5px]">{texto}{pie && <span className="block text-[11.5px] text-mist-500">{pie}</span>}</span>
      <span className={`h-6 w-10 shrink-0 rounded-full p-0.5 transition-colors ${activo ? 'bg-accent' : 'bg-white/15'}`}>
        <span className={`block h-5 w-5 rounded-full bg-white transition-transform ${activo ? 'translate-x-4' : ''}`} />
      </span>
    </button>
  );
}

/** Elegir la copia: tamaño, idioma y subtítulos antes de pedirla. Hoja desde abajo en el móvil, ventana en lo demás. */
export default function MenuDescarga({ fileId, titulo, alCerrar }: { fileId: number; titulo: string; alCerrar: () => void }) {
  const { data: info, error } = useQuery({ queryKey: ['play-info-descarga', fileId], queryFn: () => api.playInfo(fileId), retry: false });
  const { prefs } = usePreferences();
  const [perfil, setPerfil] = useState<PerfilDescarga | null>(null);
  const [audio, setAudio] = useState<number | null>(null);
  const [subs, setSubs] = useState(true);
  const [hdr, setHdr] = useState(true);
  const [codec, setCodec] = useState<CodecDescarga>('h265');
  const [estado, setEstado] = useState<'eligiendo' | 'pidiendo' | 'pedida'>('eligiendo');
  const [fallo, setFallo] = useState<string | null>(null);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') alCerrar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [alCerrar]);

  const opciones = useMemo(() => {
    if (!info?.video) return [];
    const { width, height, codec: cv } = info.video;
    const mide = (w: number, h: number) => width >= w * 0.95 || height >= h * 0.95;
    const copia = cv === 'h264' || cv === 'hevc';
    const l: [PerfilDescarga, string, string][] = [
      ['apple', esApple() ? 'Original para iPhone y iPad' : 'Original en MP4', copia ? 'Misma imagen, todos los idiomas' : 'Convertido a HEVC, todos los idiomas'],
    ];
    if (mide(3840, 2160)) l.push(['uhd', '4K ligera', 'Ocupa menos que el original']);
    if (mide(1920, 1080)) l.push(['fhd', '1080p', 'Se ve muy bien en una tablet']);
    if (mide(1280, 720)) l.push(['tablet', '720p', 'Equilibrada']);
    l.push(['movil', '480p', 'Para el móvil'], ['baja', '360p', 'Lo mínimo']);
    l.push(['original', 'Fichero original', (info.container ?? '').includes('matroska') ? 'MKV: necesita VLC o Infuse' : 'Tal como está en el servidor']);
    return l;
  }, [info]);

  const elegido = perfil ?? (opciones.some(([p]) => p === prefs.playback.descarga) ? prefs.playback.descarga : 'apple');
  const pista = audio ?? (info ? pistaDeEntrada(info.audio, prefs.audio.idioma)?.id : null) ?? null;
  const conSubs = info?.subtitles.some((s) => !/pgs|dvd/.test(s.codec)) ?? false;
  const recodifica = elegido !== 'original' && elegido !== 'apple';

  const pedir = async () => {
    setEstado('pidiendo');
    setFallo(null);
    try {
      await api.descargaPedir(fileId, elegido, recodifica ? codec : 'h265', elegido === 'original' ? undefined : { ...(pista !== null ? { audio: pista } : {}), subs: subs && conSubs, hdr });
      setEstado('pedida');
    } catch (e) {
      setFallo((e as Error).message);
      setEstado('eligiendo');
    }
  };

  return (
    <div className="fixed inset-0 z-90 flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={alCerrar}>
      <div
        role="dialog" aria-modal="true" aria-label={`Descargar ${titulo}`} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-ink-900 ring-1 ring-white/10 sm:max-w-md sm:rounded-3xl"
      >
        <div className="flex items-center gap-3 px-5 pt-4 pb-2">
          <div className="min-w-0 flex-1">
            <h2 className="text-[17px] font-semibold">Descargar</h2>
            <p className="truncate text-[12.5px] text-mist-500">{titulo}</p>
          </div>
          <button type="button" onClick={alCerrar} aria-label="Cerrar" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/8 text-mist-300">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19" /></svg>
          </button>
        </div>

        {estado === 'pedida' ? (
          <div className="px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <p className="text-[14px]">Copia pedida. En Descargas verás cuándo está lista para guardarla.</p>
            <Link to="/descargas" className="mt-5 grid min-h-12 place-items-center rounded-2xl bg-mist-100 text-[14px] font-semibold text-ink-950">Ver descargas</Link>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3">
              {error && <p className="px-2 py-6 text-[13px] text-red-400">{(error as Error).message}</p>}
              {!info && !error && <p className="px-2 py-6 text-[13px] text-mist-500">Mirando el fichero…</p>}
              {info && (
                <>
                  <div role="radiogroup" aria-label="Calidad" className="space-y-0.5 p-px">
                    {opciones.map(([valor, nombre, pie]) => {
                      const bytes = estimar(valor, codec, info);
                      return (
                        <button
                          key={valor} type="button" role="radio" aria-checked={elegido === valor} onClick={() => setPerfil(valor)}
                          className={`flex min-h-13 w-full items-center gap-3 rounded-xl px-3 py-2 text-left ${elegido === valor ? 'bg-accent/15 ring-1 ring-accent/60' : 'hover:bg-white/6'}`}
                        >
                          <span className="min-w-0 flex-1 text-[14px] font-medium">{nombre}<span className="block text-[11.5px] font-normal text-mist-500">{pie}</span></span>
                          {bytes && <span className="shrink-0 text-[12.5px] text-mist-300 tabular-nums">{valor === 'original' ? '' : '≈ '}{fileSize(bytes)}</span>}
                        </button>
                      );
                    })}
                  </div>

                  {elegido !== 'original' && (
                    <div className="mt-3 border-t border-white/8 pt-2">
                      {info.audio.length > 1 && (
                        <label className="flex min-h-11 items-center gap-3 px-3 text-[13.5px]">
                          <span className="flex-1">
                            Idioma al empezar
                            <span className="block text-[11.5px] text-mist-600">Se bajan todos: {idiomas(info, pista, elegido).join(', ')}</span>
                          </span>
                          <select value={pista ?? ''} onChange={(e) => setAudio(Number(e.target.value))} className="max-w-[60%] rounded-lg bg-white/8 px-3 py-2 text-[16px] sm:text-[13px]">
                            {info.audio.map((a) => (
                              <option key={a.id} value={a.id} className="bg-ink-900">{[a.language ? languageName(a.language) : 'Sin idioma', a.title].filter(Boolean).join(' · ')}</option>
                            ))}
                          </select>
                        </label>
                      )}
                      {conSubs && <Interruptor texto="Incluir subtítulos" activo={subs} cambiar={() => setSubs(!subs)} />}
                      {recodifica && info.video?.hdr && codec === 'h265' && <Interruptor texto="Conservar HDR" pie="Quítalo si lo vas a ver en una pantalla normal" activo={hdr} cambiar={() => setHdr(!hdr)} />}
                      {recodifica && <Interruptor texto="Para aparatos antiguos" pie="H.264: ocupa más y se abre en casi todos" activo={codec === 'h264'} cambiar={() => setCodec(codec === 'h264' ? 'h265' : 'h264')} />}
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              {fallo && <p className="mb-2 text-[12.5px] text-red-400">{fallo}</p>}
              <button type="button" disabled={!info || estado === 'pidiendo'} onClick={() => void pedir()} className="min-h-12 w-full rounded-2xl bg-mist-100 text-[14px] font-semibold text-ink-950 disabled:opacity-40">
                {estado === 'pidiendo' ? 'Pidiendo…' : 'Preparar descarga'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
