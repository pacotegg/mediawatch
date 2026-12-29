import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Casilla, TextInput } from './Controls.tsx';
import {
  api,
  img,
  type Candidato,
  type FilaNueva,
  type Proposal,
  type EstadoEnvio,
} from '../lib/api.ts';
import SustituirVersion from './SustituirVersion.tsx';
import { EN_MWSCRAPER, nuevoPedido } from '../lib/mwscraper.ts';
import SelectorDeArte from './SelectorDeArte.tsx';

/*
 * Asistente de Bandeja de Entrada & Scraper (AAA Workspace)
 * Vista unificada sin pasos lineales ("siguiente, siguiente"):
 * - Detección automática de Películas vs Series en carpetas de entrada.
 * - Conmutador rápido [🎬 Película | 📺 Serie] con re-búsqueda automática en TMDb.
 * - Selección de coincidencia TMDb y búsqueda manual directa.
 * - Selector de arte integrado bajo demanda.
 * - Enrutamiento inteligente a destino (Películas -> E:\Peliculas, Series -> E:\Series).
 * - Procesado y envío en un solo clic desde el panel flotante inferior.
 */

const CONFIANZA = {
  segura: ['Segura', 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30'],
  probable: ['Probable', 'bg-amber-500/15 text-amber-300 ring-amber-500/30'],
  dudosa: ['Dudosa · revisa', 'bg-rose-500/15 text-rose-300 ring-rose-500/30'],
  ninguna: ['Sin propuesta', 'bg-white/8 text-mist-400 ring-white/10'],
} as const;

const BOTON_LOTE = 'rounded-full bg-white/8 px-3.5 py-1.5 font-medium text-mist-200 ring-1 ring-white/10 transition-colors hover:bg-white/14 disabled:pointer-events-none disabled:opacity-40';

const pequena = (url: string | null) => (url ? url.replace('/original/', '/w342/') : null);

/**
 * Espera a que el servidor acabe una fase y devuelve los fallos de esos títulos. Sin tope de tiempo: un lote grande tarda minutos, y seguir con la
 * fase siguiente a medias dejaba títulos enviados sin renombrar. Un corte de red suelto no cuenta como fallo.
 */
async function esperarFase(fase: 'aplicacion' | 'renombrado', ids: number[]): Promise<Map<number, string>> {
  let cortes = 0;
  for (;;) {
    await new Promise((r) => setTimeout(r, 800));
    let est;
    try { est = (await api.scraperNuevos())[fase]; cortes = 0; } catch (e) {
      if (++cortes >= 15) throw e;
      continue;
    }
    if (est.corriendo) continue;
    const fallos = new Map<number, string>();
    for (const id of ids) {
      const r = est.resultados.find((x) => x.itemId === id);
      if (!r?.ok) fallos.set(id, r?.error ?? 'el servidor no llegó a terminarlo');
    }
    return fallos;
  }
}

const cuenta = (e?: { corriendo: boolean; hechos: number; total: number }) => (e?.corriendo && e.total > 1 ? `(${e.hechos}/${e.total})` : '');

type Eleccion = { tmdbId: number | null; incluir: boolean };

/** Formulario compacto para buscar manualmente una coincidencia por título, ID o URL */
function BuscarManual({
  fila,
  alEncontrar,
}: {
  fila: FilaNueva;
  alEncontrar: (p: Proposal[]) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState(fila.titulo);
  const [fuente, setFuente] = useState<'tmdb' | 'tvdb' | 'omdb' | 'todas'>('tmdb');
  const [aviso, setAviso] = useState('');

  const buscar = useMutation({
    mutationFn: async () => {
      if (fuente === 'tvdb') return api.scraperResolverTvdb(texto, fila.kind, null, true);
      if (fuente === 'omdb') return api.scraperResolverOmdb(texto, fila.kind, null, true);
      let r: { propuestas: Proposal[]; aviso?: string };
      try {
        r = await api.scraperResolver(texto, fila.kind, null);
      } catch (e) {
        if (fuente !== 'todas') throw e;
        r = { propuestas: [], aviso: (e as Error).message };
      }
      if (fuente === 'todas' && r.propuestas.length === 0) {
        const tv = await api.scraperResolverTvdb(texto, fila.kind, null, true).catch(() => null);
        if (tv && tv.propuestas.length) return tv;
        const om = await api.scraperResolverOmdb(texto, fila.kind, null, true).catch(() => null);
        if (om && om.propuestas.length) return om;
      }
      return r;
    },
    onSuccess: (r) => {
      alEncontrar(r.propuestas);
      setAviso(r.aviso ?? (r.propuestas.length ? '' : 'Sin resultados'));
    },
    onError: (e: Error) => setAviso(e.message),
  });

  if (!abierto) {
    return (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="text-[12px] font-medium text-accent hover:underline underline-offset-2 flex items-center gap-1"
      >
        <span>🔍 Buscar en otras BBDD…</span>
      </button>
    );
  }

  return (
    <div className="mt-2 rounded-xl bg-black/40 p-3 ring-1 ring-white/10 space-y-2">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (texto.trim()) buscar.mutate();
        }}
      >
        <select
          value={fuente}
          onChange={(e) => setFuente(e.target.value as any)}
          className="rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-[12px] font-medium text-mist-200 outline-none focus:border-accent"
        >
          <option value="tmdb" className="bg-ink-900">TMDb</option>
          <option value="tvdb" className="bg-ink-900">TheTVDB</option>
          <option value="omdb" className="bg-ink-900">OMDb</option>
          <option value="todas" className="bg-ink-900">Todas</option>
        </select>
        <TextInput
          value={texto}
          onChange={setTexto}
          placeholder="Título, ID o enlace web…"
          className="w-64 max-w-full text-[13px]"
        />
        <Button
          variant="primary"
          onClick={() => texto.trim() && buscar.mutate()}
          disabled={buscar.isPending}
        >
          {buscar.isPending ? 'Buscando…' : 'Buscar'}
        </Button>
        <Button variant="ghost" onClick={() => setAbierto(false)}>
          Cerrar
        </Button>
      </form>
      {aviso && <p className="text-[11.5px] text-amber-300">{aviso}</p>}
    </div>
  );
}

export default function AsistenteNuevos() {
  const qc = useQueryClient();

  // Filtros superiores
  const [fuente, setFuente] = useState('');
  const [textoFiltro, setTextoFiltro] = useState('');
  const [filtroTipo, setFiltroTipo] = useState<'todos' | 'movie' | 'show' | 'nuevos'>('todos');
  const [mostrarTodos, setMostrarTodos] = useState(false);

  // Opciones de procesado
  const [organizarNombres, setOrganizarNombres] = useState(true);
  const [copiarArte, setCopiarArte] = useState(true);
  const [escribirNfo, setEscribirNfo] = useState(true);
  // No caben junto a los botones: se abren al pedirlos.
  const [verOpciones, setVerOpciones] = useState(false);
  const [verFiltros, setVerFiltros] = useState(false);
  const [seguroQuitar, setSeguroQuitar] = useState(false);

  // Selección de ítems y propuestas
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [eleccion, setEleccion] = useState<Record<number, Eleccion>>({});
  const [extras, setExtras] = useState<Record<number, Proposal[]>>({});
  const [arteAbierto, setArteAbierto] = useState<number | null>(null);
  // Al abrir o cerrar las imágenes de un título, su fila queda arriba: la galería mide varias pantallas y sin esto se perdía el sitio.
  const abrirArte = (abierto: number | null, id: number) => {
    setArteAbierto(abierto);
    requestAnimationFrame(() => document.getElementById(`ficha-${id}`)?.scrollIntoView({ block: 'start' }));
  };

  // Estado del pipeline de ejecución
  const [fasePipeline, setFasePipeline] = useState<
    'inactivo' | 'identificando' | 'aplicando' | 'renombrando' | 'enviando' | 'exito' | 'error'
  >('inactivo');
  const [mensajeError, setMensajeError] = useState<string | null>(null);
  // El fallo de búsqueda que ya no se enseña: el que se cerró, o el que venía de antes de abrir esta página. Nulo hasta saberlo.
  const [errorVisto, setErrorVisto] = useState<string | null>(null);
  const cajaError = useRef<HTMLDivElement>(null);
  // ¿El último proceso llegó a enviar a la biblioteca? «Escrapear aquí» y el proceso sin envío no mueven nada fuera de su carpeta.
  const [enviado, setEnviado] = useState(false);
  const [sustituida, setSustituida] = useState('');

  // Consultas principales
  const { data: estadoNuevos } = useQuery({
    queryKey: ['scraper-nuevos'],
    queryFn: api.scraperNuevos,
    refetchInterval: (q) =>
      fasePipeline === 'aplicando' || fasePipeline === 'renombrando' || (q.state.data &&
      (q.state.data.busqueda.corriendo ||
        q.state.data.aplicacion.corriendo ||
        q.state.data.renombrado.corriendo))
        ? 1200
        : false,
    refetchIntervalInBackground: true,
  });

  const { data: listaData, isFetching: listaCargando, refetch: refetchLista } = useQuery({
    queryKey: ['scraper-nuevos-lista', fuente, textoFiltro, mostrarTodos],
    queryFn: () => api.scraperNuevosLista({ biblioteca: fuente, q: textoFiltro, todos: mostrarTodos }),
    placeholderData: (p) => p,
  });

  const { data: destinosData } = useQuery({
    queryKey: ['scraper-destinos'],
    queryFn: api.scraperDestinos,
  });

  const { data: estadoEnvio } = useQuery({
    queryKey: ['scraper-envio'],
    queryFn: api.scraperEnvio,
    enabled: fasePipeline === 'enviando',
    refetchInterval: 1000,
  });

  const items = listaData?.items ?? [];
  const sinRegistrar = listaData?.sinRegistrar ?? [];
  const fuentes = listaData?.fuentes ?? [];
  const entradas = fuentes.filter((f) => f.entrada);
  const filasBusqueda = estadoNuevos?.busqueda.resultados ?? [];

  // Al llegar resultados de búsqueda, marcar por defecto los que tengan coincidencia razonable
  useEffect(() => {
    setEleccion((prev) => {
      const sig = { ...prev };
      for (const f of filasBusqueda) {
        if (!(f.itemId in sig)) {
          sig[f.itemId] = {
            tmdbId: f.propuesta?.tmdbId ?? null,
            incluir: f.confianza === 'segura' || f.confianza === 'probable',
          };
        }
      }
      return sig;
    });
  }, [estadoNuevos?.busqueda.resultados]); // eslint-disable-line react-hooks/exhaustive-deps

  // Inicializar marcados con todos los ítems visibles si está vacío
  useEffect(() => {
    if (items.length > 0 && marcados.size === 0) {
      setMarcados(new Set(items.map((i) => `i:${i.id}`)));
    }
  }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const refrescarTodo = () => {
    qc.invalidateQueries({ queryKey: ['scraper-nuevos'] });
    refetchLista();
  };

  // Mutación para cambiar entre Película y Serie con re-búsqueda automática
  const cambiarTipoMutation = useMutation({
    mutationFn: async ({ ids, kind }: { ids: number[]; kind: 'movie' | 'show' }) => {
      for (const id of ids) await api.scraperCambiarTipo(id, kind);
      await api.scraperNuevosBuscar(ids, []);
    },
    onMutate: () => setErrorVisto(''),
    // El id de TMDb elegido era de una película y ya no vale para la serie (ni al revés): se olvida y manda la propuesta nueva.
    onSuccess: (_r, { ids }) => {
      const sin = <T,>(o: Record<number, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => !ids.includes(Number(k)))) as Record<number, T>;
      setEleccion(sin);
      setExtras(sin);
      setMarcados((m) => new Set([...m, ...ids.map((i) => `i:${i}`)]));
    },
    onSettled: () => refrescarTodo(),
  });

  // Mutación para limpiar lote
  const limpiarMutation = useMutation({
    mutationFn: api.scraperNuevosLimpiar,
    onSuccess: () => {
      setMarcados(new Set());
      setEleccion({});
      setExtras({});
      setFasePipeline('inactivo');
      refrescarTodo();
    },
  });

  // Búsqueda inicial para ítems que aún no tienen propuesta
  const buscarTMDbMutation = useMutation({
    mutationFn: (ids: number[]) => api.scraperNuevosBuscar(ids, []),
    onMutate: () => setErrorVisto(''),
    onSettled: () => refrescarTodo(),
  });

  // Analizar lo que acaba de llegar al disco: se escanea solo eso y se busca en TMDb.
  const analizarMutation = useMutation({
    mutationFn: (rutas: string[]) => api.scraperNuevosBuscar([], rutas),
    onMutate: () => setErrorVisto(''),
    onSettled: () => refrescarTodo(),
  });
  const ignorarMutation = useMutation({ mutationFn: (ids: number[]) => api.scraperIgnorar(ids), onSettled: () => refrescarTodo() });
  const buscando = estadoNuevos?.busqueda.corriendo === true;

  // Al acabar una búsqueda, la lista ha cambiado: lo que era «nuevo en disco» ya es un título con su propuesta.
  const buscaba = useRef(false);
  useEffect(() => {
    if (buscaba.current && !buscando) refetchLista();
    buscaba.current = buscando;
  }, [buscando]); // eslint-disable-line react-hooks/exhaustive-deps

  // Un fallo se dice siempre: el de la orden (respuesta del servidor) y el de la búsqueda, que ocurre después y queda apuntado en su estado.
  const pedidoFallido = [analizarMutation, buscarTMDbMutation, cambiarTipoMutation, ignorarMutation, limpiarMutation].find((m) => m.isError);
  const errorBusqueda = !buscando && estadoNuevos?.busqueda.error ? estadoNuevos.busqueda.error : '';
  const claveError = errorBusqueda && `${errorBusqueda}|${estadoNuevos?.busqueda.terminado ?? ''}`;
  const fallo = mensajeError
    ? { titulo: 'Error en el procesado', texto: mensajeError }
    : pedidoFallido
      ? { titulo: 'No se pudo hacer', texto: (pedidoFallido.error as Error).message }
      : errorBusqueda && errorVisto !== null && claveError !== errorVisto
        ? { titulo: 'No se pudo buscar', texto: errorBusqueda }
        : null;
  useEffect(() => {
    if (estadoNuevos && errorVisto === null) setErrorVisto(buscando ? '' : claveError);
  }, [estadoNuevos, errorVisto]); // eslint-disable-line react-hooks/exhaustive-deps
  const cerrarFallo = () => {
    setMensajeError(null);
    for (const m of [analizarMutation, buscarTMDbMutation, cambiarTipoMutation, ignorarMutation, limpiarMutation]) if (m.isError) m.reset();
    setErrorVisto(claveError);
  };
  useEffect(() => { if (fallo) cajaError.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [fallo?.texto]); // eslint-disable-line react-hooks/exhaustive-deps

  // Se ha tocado el aviso de un título nuevo: se analiza si hace falta y se lleva la pantalla hasta él.
  const [pedido, setPedido] = useState('');
  const analizado = useRef('');
  const llevado = useRef('');
  useEffect(() => nuevoPedido.alLlegar((carpeta) => {
    setFuente(''); setTextoFiltro(''); setFiltroTipo('todos');
    analizado.current = '';
    llevado.current = '';
    setPedido(carpeta);
    refrescarTodo();
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!pedido || !listaData || listaCargando || !estadoNuevos) return;
    const nuevo = sinRegistrar.find((s) => s.carpeta === pedido);
    if (nuevo && !buscando && analizado.current !== pedido) {
      analizado.current = pedido;
      analizarMutation.mutate([nuevo.ruta]);
    }
    // Una vez al llegar y otra cuando ya es una ficha, no en cada refresco. Si ha fallado, lo que hay que ver es el motivo.
    const paso = `${pedido}|${nuevo ? 'disco' : 'ficha'}`;
    const caja = document.getElementById(`entrada-${pedido}`);
    if (fallo || !caja || llevado.current === paso) return;
    llevado.current = paso;
    caja.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [pedido, listaData, listaCargando, buscando, estadoNuevos]); // eslint-disable-line react-hooks/exhaustive-deps

  // Filtrado de la cola según pestañas
  const itemsFiltrados = useMemo(() => {
    return items.filter((it) => {
      if (filtroTipo === 'movie' && it.kind !== 'movie') return false;
      if (filtroTipo === 'show' && it.kind !== 'show') return false;
      if (textoFiltro && !it.carpeta.toLowerCase().includes(textoFiltro.toLowerCase()) && !it.titulo.toLowerCase().includes(textoFiltro.toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [items, filtroTipo, textoFiltro]);

  const sinRegistrarFiltrados = useMemo(() => {
    if (filtroTipo === 'movie' || filtroTipo === 'show') return [];
    return sinRegistrar.filter((s) => {
      if (textoFiltro && !s.carpeta.toLowerCase().includes(textoFiltro.toLowerCase())) return false;
      return true;
    });
  }, [sinRegistrar, filtroTipo, textoFiltro]);

  // Contadores
  const numPelis = items.filter((i) => i.kind === 'movie').length;
  const numSeries = items.filter((i) => i.kind === 'show').length;

  // Ítems elegidos para procesar
  const elegidosParaProcesar = useMemo(() => {
    return items.filter((it) => {
      const e = eleccion[it.id];
      if (e) return e.incluir;
      return marcados.has(`i:${it.id}`);
    });
  }, [items, eleccion, marcados]);

  // Todo lo marcado: guardar datos, poner nombres, .nfo y arte, y (con `enviar`) llevarlo a la biblioteca. Sin enviar se queda en su carpeta.
  const ejecutarPipeline = async (enviar: boolean) => {
    if (elegidosParaProcesar.length === 0) return;
    setMensajeError(null);
    // Un título que falla en una fase no pasa a la siguiente (no se envía a medias), pero no frena a los demás.
    let ids = elegidosParaProcesar.map((i) => i.id);
    const problemas: string[] = [];
    const apartar = (fallos: Map<number, string>) => {
      for (const [id, error] of fallos) problemas.push(`${elegidosParaProcesar.find((i) => i.id === id)?.titulo ?? id}: ${error}`);
      ids = ids.filter((id) => !fallos.has(id));
      if (ids.length === 0) throw new Error(problemas.join('; '));
    };
    try {
      // 1. Si hay propuestas seleccionadas, aplicarlas a la base de datos
      setFasePipeline('aplicando');
      const paraAplicar = elegidosParaProcesar
        .map((it) => {
          const tmdbId = eleccion[it.id]?.tmdbId ?? filasBusqueda.find((f) => f.itemId === it.id)?.propuesta?.tmdbId;
          return tmdbId ? { itemId: it.id, tmdbId } : null;
        })
        .filter((x): x is { itemId: number; tmdbId: number } => Boolean(x));

      // Sin id de TMDb y sin estar ya escrapeado no hay con qué nombrarlo: se deja como está y se sigue con los demás.
      const sinId = elegidosParaProcesar.filter((it) => !it.escrapeado && !paraAplicar.some((p) => p.itemId === it.id));
      if (sinId.length > 0) {
        apartar(new Map(sinId.map((it) => [it.id, 'sin coincidencia de TMDb, elige una'])));
      }

      if (paraAplicar.length > 0) {
        await api.scraperNuevosAplicar(paraAplicar);
        apartar(await esperarFase('aplicacion', paraAplicar.map((p) => p.itemId)));
      }

      // 2. Si se solicitó organizar, generar NFO o copiar arte
      if (organizarNombres || escribirNfo || copiarArte) {
        setFasePipeline('renombrando');
        await api.scraperLoteAplicar(ids, copiarArte, escribirNfo);
        apartar(await esperarFase('renombrado', ids));
      }

      // 3. Llevar cada uno a su biblioteca
      if (enviar) {
        setFasePipeline('enviando');
        await api.scraperEnviar(ids, '', true, 'rapida');
      } else {
        setEnviado(false); setFasePipeline('exito');
        refrescarTodo();
      }
      // El envío sigue solo (tiene su barra); lo que se quedó por el camino se dice ya.
      if (problemas.length > 0) setMensajeError(`${enviar ? 'No se han enviado' : 'Se han quedado sin hacer'}: ${problemas.join('; ')}`);
    } catch (err) {
      setFasePipeline('error');
      setMensajeError((err as Error).message);
      refrescarTodo();
    }
  };

  const idsMarcados = elegidosParaProcesar.map((i) => i.id);
  // Solo los que no tienen coincidencia: volver a buscar los demás pisaría lo elegido a mano.
  const sinPropuesta = idsMarcados.filter((id) => !eleccion[id]?.tmdbId && !filasBusqueda.find((f) => f.itemId === id)?.propuesta);
  const ocupadoLote = buscando || buscarTMDbMutation.isPending || cambiarTipoMutation.isPending || ignorarMutation.isPending;

  // Procesar un solo ítem dejándolo en su carpeta actual
  const procesarIndividualAqui = async (it: Candidato, tmdbId: number) => {
    setMensajeError(null);
    try {
      setFasePipeline('aplicando');
      await api.scraperNuevosAplicar([{ itemId: it.id, tmdbId }]);
      const fallosDatos = await esperarFase('aplicacion', [it.id]);
      if (fallosDatos.size > 0) throw new Error(`${it.titulo}: ${fallosDatos.get(it.id)}`);
      if (organizarNombres || escribirNfo || copiarArte) {
        setFasePipeline('renombrando');
        await api.scraperLoteAplicar([it.id], copiarArte, escribirNfo);
        const fallosNombre = await esperarFase('renombrado', [it.id]);
        if (fallosNombre.size > 0) throw new Error(`${it.titulo}: ${fallosNombre.get(it.id)}`);
      }
      setEnviado(false); setFasePipeline('exito');
      refrescarTodo();
    } catch (err) {
      setFasePipeline('error');
      setMensajeError((err as Error).message);
    }
  };

  // Monitorizar progreso del envío
  useEffect(() => {
    if (fasePipeline === 'enviando' && estadoEnvio) {
      if (!estadoEnvio.corriendo && estadoEnvio.terminado) {
        const fallidos = (estadoEnvio.resultados ?? []).filter((r) => !r.ok);
        if (fallidos.length > 0) {
          setFasePipeline('error');
          setMensajeError(`Error al transferir: ${fallidos.map((f) => `${f.titulo} (${f.error})`).join('; ')}`);
        } else {
          setEnviado(true); setFasePipeline('exito');
        }
        refrescarTodo();
      }
    }
  }, [fasePipeline, estadoEnvio]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={EN_MWSCRAPER ? 'space-y-6 pb-32' : 'space-y-4'}>
      {/* 1. Header moderno & Filtros de control */}
      <section className={EN_MWSCRAPER ? '' : 'glass rounded-2xl px-4 py-3 border border-white/8'}>
        <div className={EN_MWSCRAPER ? 'hidden' : 'mb-3 flex flex-wrap items-center justify-between gap-3'}>
          <div>
            <h2 className="text-[15px] font-bold tracking-tight text-white">Bandeja de entrada</h2>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              onClick={refrescarTodo}
              disabled={listaCargando}
            >
              {listaCargando ? 'Mirando…' : '🔄 Actualizar lista'}
            </Button>
            {filasBusqueda.length > 0 && (
              <Button
                variant="ghost"
                onClick={() => limpiarMutation.mutate()}
                disabled={limpiarMutation.isPending}
              >
                Limpiar lote
              </Button>
            )}
          </div>
        </div>

        {/* Barra de herramientas y filtros */}
        <div className={`flex flex-wrap items-center justify-between gap-3 ${EN_MWSCRAPER ? '' : 'pt-2.5 border-t border-white/6'}`}>
          <div className={`flex flex-wrap items-center gap-2 ${EN_MWSCRAPER ? 'w-full' : ''}`}>
            {/* Selector de fuente */}
            {(!EN_MWSCRAPER || verFiltros) && <select
              value={fuente}
              onChange={(e) => setFuente(e.target.value)}
              className={`rounded-full border border-white/10 bg-black/40 px-3.5 py-1.5 text-[12.5px] font-medium text-mist-200 outline-none transition focus:border-accent ${EN_MWSCRAPER ? 'order-1 w-full' : ''}`}
            >
              <option value="" className="bg-ink-900">Todas las fuentes</option>
              {fuentes.map((f) => (
                <option key={f.ruta} value={f.ruta} className="bg-ink-900">
                  📁 {f.name} ({f.pendientes} pendientes)
                </option>
              ))}
            </select>}

            {/* Pestañas de tipo */}
            <div className="flex items-center gap-1 rounded-full bg-black/30 p-1 ring-1 ring-white/8 text-[12px]">
              <button
                type="button"
                onClick={() => setFiltroTipo('todos')}
                className={`rounded-full px-3 py-1 font-medium transition ${
                  filtroTipo === 'todos' ? 'bg-white/15 text-white shadow-sm' : 'text-mist-400 hover:text-white'
                }`}
              >
                Todos ({items.length + sinRegistrar.length})
              </button>
              <button
                type="button"
                onClick={() => setFiltroTipo('movie')}
                className={`rounded-full px-3 py-1 font-medium transition ${
                  filtroTipo === 'movie' ? 'bg-white/15 text-white shadow-sm' : 'text-mist-400 hover:text-white'
                }`}
              >
                {EN_MWSCRAPER ? 'Pelis' : '🎬 Películas'} ({numPelis})
              </button>
              <button
                type="button"
                onClick={() => setFiltroTipo('show')}
                className={`rounded-full px-3 py-1 font-medium transition ${
                  filtroTipo === 'show' ? 'bg-white/15 text-white shadow-sm' : 'text-mist-400 hover:text-white'
                }`}
              >
                {EN_MWSCRAPER ? '' : '📺 '}Series ({numSeries})
              </button>
            </div>

            {EN_MWSCRAPER && (
              <div className="ml-auto flex items-center">
                <button type="button" onClick={() => setVerFiltros((v) => !v)} aria-expanded={verFiltros} aria-label="Filtros y selección" className={`grid h-11 w-10 place-items-center rounded-full ${verFiltros || fuente || textoFiltro ? 'text-accent' : 'text-mist-300'} active:bg-white/10`}>
                  <svg viewBox="0 0 16 16" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M2 4h12M4.5 8h7M6.5 12h3" strokeLinecap="round" /></svg>
                </button>
                <button type="button" onClick={refrescarTodo} disabled={listaCargando} aria-label="Actualizar lista" className="grid h-11 w-10 place-items-center rounded-full text-mist-300 active:bg-white/10">
                  <svg viewBox="0 0 16 16" className={`h-5 w-5 ${listaCargando ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2v3h-3" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
              </div>
            )}

            {(!EN_MWSCRAPER || verFiltros) && <TextInput
              value={textoFiltro}
              onChange={setTextoFiltro}
              placeholder="Filtrar por nombre…"
              className={EN_MWSCRAPER ? 'order-2 w-full text-[13px]' : 'w-48 text-[12.5px]'}
            />}
          </div>

          <div className={`items-center gap-3 text-[12px] ${EN_MWSCRAPER && !verFiltros ? 'hidden' : 'flex'}`}>
            <button
              type="button"
              className="font-medium text-accent hover:underline"
              onClick={() => {
                const nuevosIds = itemsFiltrados.map((i) => `i:${i.id}`);
                setMarcados((s) => new Set([...s, ...nuevosIds]));
                setEleccion((prev) => {
                  const sig = { ...prev };
                  for (const it of itemsFiltrados) {
                    if (sig[it.id]) sig[it.id].incluir = true;
                  }
                  return sig;
                });
              }}
            >
              Marcar todos
            </button>
            <span className="text-white/20">|</span>
            <button
              type="button"
              className="text-mist-500 hover:underline"
              onClick={() => {
                setMarcados(new Set());
                setEleccion((prev) => {
                  const sig = { ...prev };
                  for (const k in sig) sig[k].incluir = false;
                  return sig;
                });
              }}
            >
              Desmarcar
            </button>
            {EN_MWSCRAPER && filasBusqueda.length > 0 && (
              <>
                <span className="text-white/20">|</span>
                <button type="button" className="text-mist-400" onClick={() => limpiarMutation.mutate()} disabled={limpiarMutation.isPending}>Limpiar lote</button>
              </>
            )}
          </div>
        </div>
      </section>

      {sustituida && <p role="status" className="break-words rounded-2xl bg-emerald-500/15 p-4 text-[13px] text-emerald-200 ring-1 ring-emerald-500/30">{sustituida}</p>}

      {/* 2. Banner de éxito o error tras procesar */}
      {fasePipeline === 'exito' && (
        <div className="rounded-2xl bg-emerald-500/15 p-4 ring-1 ring-emerald-500/30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-500/20 text-emerald-300 font-bold text-lg">
              ✓
            </span>
            <div>
              <div className="font-semibold text-emerald-200">
                {enviado ? '¡Títulos procesados y enviados a la biblioteca!' : '¡Títulos procesados en su carpeta!'}
              </div>
              <div className="text-[12px] text-emerald-300/80">
                {enviado
                  ? 'Se han generado sus archivos NFO, copiado el arte y reubicado en su carpeta definitiva.'
                  : 'Se han guardado sus datos y generado NFO y arte junto al vídeo. No se ha enviado a la biblioteca: sigue en su carpeta de entrada.'}
              </div>
            </div>
          </div>
          <Button variant="ghost" onClick={() => setFasePipeline('inactivo')}>
            Cerrar aviso
          </Button>
        </div>
      )}

      {fallo && (
        <div ref={cajaError} role="alert" className="rounded-2xl bg-rose-500/15 p-4 ring-1 ring-rose-500/30 flex items-center justify-between gap-4">
          <div className="min-w-0 break-words text-[13px] text-rose-200">
            <b>{fallo.titulo}:</b> {fallo.texto}
          </div>
          <Button variant="ghost" onClick={cerrarFallo}>
            Cerrar
          </Button>
        </div>
      )}

      {/* 3. Cola de títulos */}
      <div className={EN_MWSCRAPER ? 'space-y-3' : 'space-y-2'}>
        {/* Títulos sin registrar en el disco (aún no analizados) */}
        {sinRegistrarFiltrados.length > 1 && (
          <div className="flex items-center justify-between gap-3 px-1 text-[13px] text-mist-400">
            <span>{sinRegistrarFiltrados.length} nuevos en disco, sin analizar</span>
            <Button onClick={() => analizarMutation.mutate(sinRegistrarFiltrados.map((s) => s.ruta))} disabled={buscando || analizarMutation.isPending}>
              {buscando || analizarMutation.isPending ? 'Analizando…' : `Analizar los ${sinRegistrarFiltrados.length}`}
            </Button>
          </div>
        )}
        {sinRegistrarFiltrados.map((s) => (
          <div
            key={s.ruta}
            id={`entrada-${s.carpeta}`}
            className={`rounded-2xl bg-white/4 ring-1 flex items-center justify-between ${EN_MWSCRAPER ? 'p-3 gap-3' : 'px-3 py-2 gap-4'} ${pedido === s.carpeta ? 'ring-accent/60' : 'ring-white/8'}`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className={`${EN_MWSCRAPER ? 'hidden' : 'grid'} h-10 w-10 shrink-0 place-items-center rounded-xl bg-sky-500/15 text-sky-300 font-bold`}>
                ✨
              </span>
              <div className="min-w-0">
                <div className={`font-semibold text-[14px] text-white ${EN_MWSCRAPER ? 'line-clamp-2 break-all' : 'truncate'}`}>
                  {s.carpeta}
                </div>
                <div className="text-[11.5px] text-mist-500">
                  {s.biblioteca} · {s.tipo === 'video' ? 'Vídeo suelto' : 'Carpeta con archivos'} · nuevo en disco
                </div>
              </div>
            </div>
            <Button
              variant="primary"
              onClick={() => analizarMutation.mutate([s.ruta])}
              disabled={buscando || analizarMutation.isPending}
            >
              {(buscando || analizarMutation.isPending) && analizarMutation.variables?.includes(s.ruta) ? 'Analizando…' : EN_MWSCRAPER ? 'Analizar' : 'Analizar e identificar'}
            </Button>
          </div>
        ))}

        {/* Títulos en la cola */}
        {itemsFiltrados.map((it) => {
          const fila = filasBusqueda.find((f) => f.itemId === it.id);
          const e = eleccion[it.id];
          const opciones = [
            ...(fila?.propuesta ? [fila.propuesta] : []),
            ...(fila?.alternativas ?? []),
            ...(extras[it.id] ?? []),
          ].filter((o, idx, arr) => arr.findIndex((x) => x.tmdbId === o.tmdbId) === idx);

          const actual = opciones.find((o) => o.tmdbId === e?.tmdbId) ?? fila?.propuesta;
          const [confianzaLabel, confianzaTono] = CONFIANZA[fila?.confianza ?? 'ninguna'];
          const estaMarcado = Boolean(e ? e.incluir : marcados.has(`i:${it.id}`));

          // Destino resuelto
          const destino = destinosData?.find((d) => d.kind === it.kind)?.name ?? (it.kind === 'movie' ? 'Películas' : 'Series');
          const conAnio = (titulo: string, anio: number | null | undefined) => `${titulo}${anio ? ` (${anio})` : ''}`;
          const carpetaPrevista = actual ? conAnio(actual.title, actual.year) : it.escrapeado ? conAnio(it.titulo, it.anio) : it.carpeta;

          return (
            <div key={it.id} id={`ficha-${it.id}`} className="scroll-mt-20">
            <div
              id={`entrada-${it.carpeta}`}
              className={`rounded-2xl ${EN_MWSCRAPER ? 'p-3' : 'p-2.5'} transition-all duration-200 border ${
                estaMarcado
                  ? 'bg-gradient-to-r from-white/[0.08] via-white/[0.04] to-transparent border-accent/40 shadow-lg'
                  : 'bg-white/[0.02] border-white/6 opacity-75 hover:opacity-100'
              }`}
            >
              {/* Eligiendo arte, la ficha se queda en la franja fina del selector. */}
              <div className={`${arteAbierto === it.id ? 'hidden' : 'flex'} items-start ${EN_MWSCRAPER ? 'flex-wrap gap-3' : 'flex-wrap gap-x-4 gap-y-2 xl:flex-nowrap'}`}>
                {/* Póster / Thumbnail */}
                <div className={`${EN_MWSCRAPER ? 'h-[7.5rem] w-20' : 'h-[84px] w-14'} shrink-0 overflow-hidden rounded-lg bg-ink-900 ring-1 ring-white/12 shadow-md relative group`}>
                  {actual?.posterUrl ? (
                    <img
                      src={pequena(actual.posterUrl)!}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="grid h-full place-items-center text-center p-1 text-mist-600 text-[11px]">
                      Sin póster
                    </div>
                  )}
                </div>

                {/* Contenido Central */}
                <div className={EN_MWSCRAPER ? 'min-w-0 flex-1 space-y-2' : 'flex min-w-0 flex-1 basis-64 flex-wrap items-center gap-x-3 gap-y-1'}>
                  {/* Fila de insignias e interruptor de tipo */}
                  <div className={`flex flex-wrap items-center gap-2 ${EN_MWSCRAPER ? '' : 'order-2'}`}>
                    {/* Botón conmutador Película vs Serie */}
                    <button
                      type="button"
                      title="Haz clic para cambiar entre Película y Serie"
                      onClick={() =>
                        cambiarTipoMutation.mutate({
                          ids: [it.id],
                          kind: it.kind === 'movie' ? 'show' : 'movie',
                        })
                      }
                      disabled={cambiarTipoMutation.isPending}
                      className="group flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-accent hover:text-ink-950 ring-1 ring-white/15"
                    >
                      <span>{it.kind === 'movie' ? '🎬 Película' : '📺 Serie'}</span>
                      <span className="text-mist-400 group-hover:text-ink-950 text-[10px]">⇄</span>
                    </button>

                    {/* Origen */}
                    <span className="rounded-full bg-white/6 px-2 py-0.5 text-[10.5px] text-mist-400">
                      📁 {it.biblioteca}
                    </span>

                    {/* Confianza TMDb */}
                    <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ring-1 ${confianzaTono}`}>
                      {confianzaLabel}
                    </span>

                    {it.escrapeado && (
                      <span className="rounded-full bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40 px-2 py-0.5 text-[10.5px] font-bold">
                        ✓ Ya escrapeado en carpeta
                      </span>
                    )}
                  </div>

                  {/* Título identificado y nombre en disco */}
                  <div className={EN_MWSCRAPER ? 'space-y-0.5' : 'contents'}>
                    <div className="order-1 text-[16px] font-bold text-white tracking-tight flex items-center gap-2">
                      <span>{actual ? `${actual.title}` : it.titulo}</span>
                      {actual?.year && (
                        <span className="font-normal text-mist-400">({actual.year})</span>
                      )}
                    </div>
                    <div className={EN_MWSCRAPER ? 'contents' : 'order-3 w-full min-w-0 lg:grid lg:grid-cols-2 lg:gap-4'}>
                    <div className="text-[11.5px] font-mono text-mist-500 truncate" title={it.carpeta}>
                      Origen: {it.carpeta}
                    </div>
                    <div className="text-[11.5px] font-mono text-emerald-400/90 truncate flex items-center gap-1.5" title={`Carpeta destino prevista: ${destino}\\${carpetaPrevista}`}>
                      <span className="text-mist-400">→</span>
                      <span className="min-w-0 truncate font-semibold text-emerald-300">
                        {destino}\{carpetaPrevista}
                      </span>
                    </div>
                    </div>
                  </div>

                  <div className="order-4 max-w-full empty:hidden">
                    {it.kind === 'movie' && <SustituirVersion id={it.id} tmdb={actual?.tmdbId ?? null} alTerminar={(t) => { setSustituida(t); refrescarTodo(); }} />}
                  </div>

                  {/* Desplegable de alternativas si existen */}
                  {opciones.length > 1 && (
                    <div className={`flex min-w-0 items-center gap-2 ${EN_MWSCRAPER ? 'pt-1' : 'order-5'}`}>
                      <span className="text-[11.5px] text-mist-500">Coincidencia:</span>
                      <select
                        value={actual?.tmdbId ?? ''}
                        onChange={(ev) =>
                          setEleccion((p) => ({
                            ...p,
                            [it.id]: { tmdbId: Number(ev.target.value), incluir: true },
                          }))
                        }
                        className="min-w-0 rounded-full border border-white/10 bg-black/40 px-3 py-1 text-[11.5px] text-mist-200 outline-none focus:border-accent"
                      >
                        {opciones.map((o) => (
                          <option key={o.tmdbId} value={o.tmdbId} className="bg-ink-900">
                            {o.title} ({o.year ?? 's/f'}) · TMDb #{o.tmdbId}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Búsqueda manual de TMDb si la fila existe */}
                  {fila && (
                    <div className="order-6"><BuscarManual
                      fila={fila}
                      alEncontrar={(ps) => {
                        if (ps.length) {
                          setExtras((p) => ({ ...p, [it.id]: [...ps, ...(p[it.id] ?? [])] }));
                          setEleccion((p) => ({ ...p, [it.id]: { tmdbId: ps[0].tmdbId, incluir: true } }));
                        }
                      }}
                    /></div>
                  )}

                  {/* Botón para buscar en TMDb si aún no se ha buscado */}
                  {!fila && (
                    <button
                      type="button"
                      onClick={() => buscarTMDbMutation.mutate([it.id])}
                      disabled={buscarTMDbMutation.isPending}
                      className="order-6 text-[12px] text-accent hover:underline flex items-center gap-1 font-medium"
                    >
                      ⚡ Buscar coincidencia en TMDb
                    </button>
                  )}
                </div>

                {/* Columna Derecha: Casilla de selección y Acciones */}
                <div className={EN_MWSCRAPER ? 'flex w-full flex-wrap items-center gap-2 border-t border-white/6 pt-2' : 'flex w-full flex-wrap items-center gap-2 xl:w-auto xl:shrink-0 xl:self-center'}>
                  <label className="flex items-center gap-2 cursor-pointer p-1">
                    <span className="text-[12px] text-mist-400 font-medium">Incluir</span>
                    <Casilla
                      marcada={estaMarcado}
                      onChange={(v) => {
                        setEleccion((p) => ({
                          ...p,
                          [it.id]: {
                            tmdbId: p[it.id]?.tmdbId ?? actual?.tmdbId ?? null,
                            incluir: v,
                          },
                        }));
                        setMarcados((s) => {
                          const n = new Set(s);
                          if (v) n.add(`i:${it.id}`);
                          else n.delete(`i:${it.id}`);
                          return n;
                        });
                      }}
                    />
                  </label>

                  {actual?.tmdbId && (
                    <button
                      type="button"
                      title="Aplica la ficha, NFO y arte en su carpeta actual sin moverlo a otro disco"
                      onClick={() => procesarIndividualAqui(it, actual.tmdbId)}
                      className="rounded-full bg-emerald-500/15 px-3 py-1 text-[11.5px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/25 transition flex items-center gap-1"
                    >
                      <span>💾 Escrapear aquí</span>
                    </button>
                  )}

                  <button
                    type="button"
                    title="Marca este título como catalogado para sacarlo de la lista de pendientes"
                    onClick={() => ignorarMutation.mutate([it.id])}
                    className="rounded-full bg-white/6 px-3 py-1 text-[11.5px] font-medium text-mist-400 hover:text-white hover:bg-white/12 transition flex items-center gap-1"
                  >
                    <span>✓ Ya catalogado</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => abrirArte(it.id, it.id)}
                    className="rounded-full bg-white/6 px-3 py-1 text-[11.5px] font-medium text-mist-300 transition hover:bg-white/12"
                  >
                    🖼️ Imágenes
                  </button>
                </div>
              </div>

              {/* Panel expandible de Arte */}
              {arteAbierto === it.id && (
                <div>
                  <SelectorDeArte
                    alCerrar={() => abrirArte(null, it.id)}
                    itemId={it.id}
                    kind={it.kind}
                    titulo={actual?.title ?? it.titulo}
                    anio={actual?.year ?? it.anio}
                    tmdbId={actual?.tmdbId ?? null}
                  />
                </div>
              )}
            </div>
            </div>
          );
        })}

        {/* Estado vacío */}
        {!listaCargando && itemsFiltrados.length === 0 && sinRegistrarFiltrados.length === 0 && (
          <div className="glass rounded-2xl p-12 text-center space-y-3">
            <span className="text-3xl">🎉</span>
            <h3 className="text-[16px] font-semibold text-white">Bandeja de entrada al día</h3>
            <p className="text-[12.5px] text-mist-400 max-w-md mx-auto">
              {entradas.length
                ? <>No hay títulos pendientes en tus carpetas de entrada. Lo que llegue a <span className="break-all">{fuente || entradas.map((f) => f.ruta).join(' o ')}</span> aparecerá aquí.</>
                : 'Todavía no hay ninguna carpeta de entrada: añade en «Fuentes» la carpeta donde dejas las descargas.'}
            </p>
          </div>
        )}
      </div>

      {/*
       * 4. Barra de acciones. En la web va pegada abajo pero dentro de la columna (sticky): fija a la ventana se metía bajo el menú lateral y tapaba
       * el final de la lista. Mientras se elige arte se quita: ahí la barra que cuenta es la de confirmar la imagen.
       */}
      {items.length > 0 && (arteAbierto === null || !['inactivo', 'exito', 'error'].includes(fasePipeline)) && (
        <aside
          aria-label="Panel de acciones del scraper"
          className={`${EN_MWSCRAPER ? 'fixed bottom-[4.5rem] left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-5xl' : 'sticky bottom-3'} z-40 backdrop-blur-2xl bg-ink-950/85 border border-white/12 shadow-[0_20px_50px_rgba(0,0,0,0.85)] rounded-2xl px-3 py-2 transition-all`}
        >
          {fasePipeline !== 'inactivo' && fasePipeline !== 'exito' && fasePipeline !== 'error' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[13px] font-medium">
                <span className="flex items-center gap-2 text-accent">
                  <span className="inline-block animate-spin">⚡</span>
                  {fasePipeline === 'aplicando' && `Guardando metadatos y arte en el servidor… ${cuenta(estadoNuevos?.aplicacion)}`}
                  {fasePipeline === 'renombrando' && `Escribiendo NFO y organizando carpetas… ${cuenta(estadoNuevos?.renombrado)}`}
                  {fasePipeline === 'enviando' &&
                    `Transfiriendo a la biblioteca: ${estadoEnvio?.actual ?? ''} (${estadoEnvio?.hechos ?? 0}/${estadoEnvio?.total ?? elegidosParaProcesar.length})${estadoEnvio?.despacio ? " · más despacio: alguien está viendo algo" : ""}`}
                </span>
                {estadoEnvio && estadoEnvio.bytesTotal > 0 && (
                  <span className="font-mono text-mist-400 text-[12px]">
                    {(estadoEnvio.bytesHechos / 1e6).toFixed(1)} MB / {(estadoEnvio.bytesTotal / 1e6).toFixed(1)} MB
                  </span>
                )}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-accent to-accent-soft shadow-[0_0_12px_rgb(240_165_74/0.7)] transition-all duration-300"
                  style={{
                    width: `${
                      fasePipeline === 'aplicando'
                        ? 25
                        : fasePipeline === 'renombrando'
                        ? 50
                        : estadoEnvio && estadoEnvio.bytesTotal
                        ? Math.round((100 * estadoEnvio.bytesHechos) / estadoEnvio.bytesTotal)
                        : 75
                    }%`,
                  }}
                />
              </div>
            </div>
          ) : (
            <div className={`flex flex-wrap items-center justify-between ${EN_MWSCRAPER ? 'gap-x-2' : 'gap-x-4 gap-y-1'}`}>
              {/* Resumen de selección */}
              <div className={`min-w-0 ${EN_MWSCRAPER ? 'flex-1' : ''}`}>
                <div className="text-[14px] font-bold text-white flex items-center gap-2">
                  <span>{elegidosParaProcesar.length} {elegidosParaProcesar.length === 1 ? 'título' : 'títulos'}{EN_MWSCRAPER ? '' : elegidosParaProcesar.length === 1 ? ' seleccionado' : ' seleccionados'}</span>
                  <span className={`text-[12px] font-normal text-mist-400 ${EN_MWSCRAPER ? 'hidden' : ''}`}>
                    ({elegidosParaProcesar.filter((i) => i.kind === 'movie').length} pelis,{' '}
                    {elegidosParaProcesar.filter((i) => i.kind === 'show').length} series)
                  </span>
                </div>
                <div className="text-[11.5px] text-mist-400 flex flex-wrap items-center gap-x-3 mt-0.5">
                      {(['movie', 'show'] as const).filter((k) => elegidosParaProcesar.some((i) => i.kind === k)).map((k) => (
                        <span key={k} className={EN_MWSCRAPER ? 'max-w-full truncate' : 'break-all'}>→ <b>{destinosData?.find((d) => d.kind === k)?.path ?? 'sin biblioteca de destino'}</b></span>
                      ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => { setVerOpciones((v) => !v); setSeguroQuitar(false); }} aria-expanded={verOpciones} className="h-10 px-2 text-[12.5px] font-medium text-accent">
                  {EN_MWSCRAPER ? 'Más' : 'Más acciones'} {verOpciones ? '▾' : '▴'}
                </button>
                {!EN_MWSCRAPER && (
                  <Button variant="ghost" onClick={() => void ejecutarPipeline(false)} disabled={elegidosParaProcesar.length === 0}>
                    Escrapear aquí ({elegidosParaProcesar.length})
                  </Button>
                )}
                <Button onClick={() => void ejecutarPipeline(true)} disabled={elegidosParaProcesar.length === 0}>
                  {EN_MWSCRAPER ? 'Procesar y enviar' : `Procesar y enviar (${elegidosParaProcesar.length})`}
                </Button>
              </div>

              {verOpciones && (
                <div className="w-full space-y-2.5 border-t border-white/8 py-2.5 text-[12.5px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-full text-mist-500 sm:w-28">Con los marcados</span>
                    {EN_MWSCRAPER && <button type="button" className={BOTON_LOTE} disabled={!idsMarcados.length} onClick={() => void ejecutarPipeline(false)}>Escrapear aquí</button>}
                    <button type="button" className={BOTON_LOTE} disabled={!sinPropuesta.length || ocupadoLote} title="Busca los marcados que aún no tienen coincidencia" onClick={() => buscarTMDbMutation.mutate(sinPropuesta)}>{buscando ? 'Buscando…' : `Buscar en TMDb (${sinPropuesta.length})`}</button>
                    <button type="button" className={BOTON_LOTE} disabled={!elegidosParaProcesar.some((i) => i.kind === 'show') || ocupadoLote} onClick={() => cambiarTipoMutation.mutate({ ids: elegidosParaProcesar.filter((i) => i.kind === 'show').map((i) => i.id), kind: 'movie' })}>Son películas</button>
                    <button type="button" className={BOTON_LOTE} disabled={!elegidosParaProcesar.some((i) => i.kind === 'movie') || ocupadoLote} onClick={() => cambiarTipoMutation.mutate({ ids: elegidosParaProcesar.filter((i) => i.kind === 'movie').map((i) => i.id), kind: 'show' })}>Son series</button>
                    <button
                      type="button"
                      className={`${BOTON_LOTE} ${seguroQuitar ? 'text-red-300 ring-red-400/40' : ''}`}
                      disabled={!idsMarcados.length || ocupadoLote}
                      onClick={() => { if (seguroQuitar) ignorarMutation.mutate(idsMarcados); setSeguroQuitar(!seguroQuitar); }}
                    >
                      {seguroQuitar ? `Sí, sacar ${idsMarcados.length} de la lista` : 'Ya catalogados'}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-mist-300">
                    <span className="w-full text-mist-500 sm:w-28">Al escrapear</span>
                    {([['Renombrar', organizarNombres, setOrganizarNombres], ['Generar .nfo', escribirNfo, setEscribirNfo], ['Arte en carpeta', copiarArte, setCopiarArte]] as const).map(([texto, valor, poner]) => (
                      <label key={texto} className="flex cursor-pointer items-center gap-2 hover:text-white">
                        <Casilla marcada={valor} onChange={poner} />
                        <span>{texto}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      )}
    </div>
  );
}
