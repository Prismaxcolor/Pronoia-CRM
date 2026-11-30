import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { Check, Search, X } from 'lucide-react';
import Modal from '../../../components/Modal';
import type { EntidadWallet, SugerenciaEntidad } from '@shared/types/entidades-wallet.js';
import type { FalloEtiquetas } from '../../../services/entidades-wallet-service';
import { mensajeDeFallo } from './bandeja-logica';
import { armarSecciones, moverActivo } from './etiquetas-logica';

const OVERLAY = 'bg-black/50 flex items-stretch justify-center sm:items-center sm:p-4 z-[60]';
const PANEL = 'bg-surface w-full h-[100dvh] sm:h-[min(80dvh,640px)] sm:max-w-md sm:rounded-2xl shadow-xl flex flex-col overflow-hidden';
const FOCO = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400';

/** Una opción que no es una persona del catálogo ("No aplica", "Dejar sin identificar", "Sin identificar" del filtro). */
export interface OpcionFija { valor: string; etiqueta: string; descripcion?: string; marcada?: boolean }

interface Props {
  titulo: string;
  entidades: readonly EntidadWallet[];
  cargando: boolean;
  fallo: FalloEtiquetas | null;
  onReintentar: () => void;
  /** Sugerencias del sistema (con su motivo): la primera va resaltada como "Sugerida". */
  sugeridas?: readonly SugerenciaEntidad[];
  recientesIds: readonly string[];
  /** 'una': al elegir se cierra (lo hace quien llama). 'varias': marca y desmarca; el botón "Listo" cierra. */
  modo: 'una' | 'varias';
  seleccionadas?: ReadonlySet<string>;
  excluirIds?: readonly string[];
  opcionesFijas?: readonly OpcionFija[];
  /** Administración puede agregar personas nuevas (en su pantalla); el resto debe pedirlas. */
  puedeAgregar: boolean;
  onElegir: (entidad: EntidadWallet) => void;
  onElegirFija?: (valor: string) => void;
  onCerrar: () => void;
}

type Opcion =
  | { clave: string; tipo: 'persona'; entidad: EntidadWallet; motivo?: string; sugerida: boolean }
  | { clave: string; tipo: 'fija'; fija: OpcionFija };

interface Seccion { titulo: string; opciones: Opcion[] }

function armarOpciones(p: Pick<Props, 'entidades' | 'sugeridas' | 'recientesIds' | 'excluirIds' | 'opcionesFijas'>, busqueda: string): Seccion[] {
  const motivos = new Map((p.sugeridas ?? []).filter(s => s.entidadId).map(s => [s.entidadId as string, s.motivo] as const));
  const orden = [...(p.sugeridas ?? [])].sort((a, b) => b.puntaje - a.puntaje).flatMap(s => (s.entidadId ? [s.entidadId] : []));
  const sec = armarSecciones({ entidades: p.entidades, sugeridasIds: orden, recientesIds: p.recientesIds, busqueda, excluirIds: p.excluirIds });
  const persona = (e: EntidadWallet, sugerida: boolean): Opcion => ({ clave: `p-${e.id}`, tipo: 'persona', entidad: e, motivo: motivos.get(e.id), sugerida });
  const fijas: Opcion[] = (p.opcionesFijas ?? []).map(f => ({ clave: `f-${f.valor}`, tipo: 'fija', fija: f }));
  return [
    { titulo: 'Sugerida', opciones: sec.sugeridas.map(e => persona(e, true)) },
    { titulo: 'Recientes', opciones: sec.recientes.map(e => persona(e, false)) },
    { titulo: sec.sugeridas.length + sec.recientes.length > 0 ? 'Todas' : 'Personas y entidades', opciones: sec.todas.map(e => persona(e, false)) },
    { titulo: 'Otras opciones', opciones: busqueda.trim() === '' ? fijas : [] },
  ].filter(s => s.opciones.length > 0);
}

function Fila({ opcion, indice, activa, marcada, alElegir }: { opcion: Opcion; indice: number; activa: boolean; marcada: boolean; alElegir: () => void }) {
  const esPersona = opcion.tipo === 'persona';
  const nombre = esPersona ? opcion.entidad.nombre : opcion.fija.etiqueta;
  const detalle = esPersona ? [opcion.motivo, opcion.entidad.roles.join(' · ')].filter(Boolean).join(' — ') : opcion.fija.descripcion;
  return (
    <div
      id={`opcion-persona-${indice}`}
      role="option"
      aria-selected={marcada}
      tabIndex={-1}
      onClick={alElegir}
      className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-text-primary ${activa ? 'bg-surface-hover ring-2 ring-inset ring-brand-400' : 'hover:bg-surface-hover'}`}
    >
      {esPersona && <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full border border-border" style={opcion.entidad.color ? { backgroundColor: opcion.entidad.color } : undefined} />}
      <span className="min-w-0 flex-1">
        <span className="block break-words font-medium">{nombre}</span>
        {detalle && <span className="block break-words text-xs text-text-secondary">{detalle}</span>}
      </span>
      {esPersona && opcion.sugerida && <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">Sugerida por el sistema</span>}
      {marcada && <Check size={18} aria-hidden="true" className="shrink-0 text-brand-600" />}
    </div>
  );
}

function Mensaje({ children, rol = 'status' }: { children: React.ReactNode; rol?: 'status' | 'alert' }) {
  return <p role={rol} className="px-4 py-8 text-center text-sm text-text-secondary">{children}</p>;
}

/**
 * Selector de persona de LISTA CERRADA (sin texto libre): buscador, "Sugerida", "Recientes" y "Todas". Patrón combobox/listbox:
 * el foco queda en el buscador y las flechas mueven la opción activa; Enter elige; Escape cierra. Objetivos táctiles de 44 px.
 */
function SelectorPersonaDialogo(p: Props) {
  const [busqueda, setBusqueda] = useState('');
  const [activa, setActiva] = useState(-1);
  const listaId = useId();
  const entradaRef = useRef<HTMLInputElement>(null);
  const secciones = useMemo(() => armarOpciones(p, busqueda), [p, busqueda]);
  const planas = useMemo(() => secciones.flatMap(s => s.opciones), [secciones]);
  const inicios = useMemo(() => secciones.map((_, i) => secciones.slice(0, i).reduce((n, s) => n + s.opciones.length, 0)), [secciones]);
  const marcada = (o: Opcion): boolean => (o.tipo === 'persona' ? p.seleccionadas?.has(o.entidad.id) === true : o.fija.marcada === true);
  const elegir = (o: Opcion) => (o.tipo === 'persona' ? p.onElegir(o.entidad) : p.onElegirFija?.(o.fija.valor));

  const alTeclear = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const siguiente = moverActivo(activa, e.key === 'ArrowDown' ? 1 : -1, planas.length);
      setActiva(siguiente);
      document.getElementById(`opcion-persona-${siguiente}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const o = planas[activa] ?? (planas.length === 1 ? planas[0] : undefined);
      if (o) elegir(o);
    }
  };

  const sinCatalogo = !p.cargando && !p.fallo && p.entidades.length === 0;
  return (
    <Modal onClose={p.onCerrar} cerrarAlClicFondo ariaLabel={p.titulo} overlayClassName={OVERLAY} panelClassName={PANEL}>
      <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
        <h2 className="text-base font-bold text-text-primary">{p.titulo}</h2>
        <button type="button" onClick={p.onCerrar} aria-label="Cerrar" className={`flex h-11 w-11 items-center justify-center rounded text-text-muted hover:text-text-primary ${FOCO}`}><X size={20} aria-hidden="true" /></button>
      </div>
      <div className="relative shrink-0 border-b border-border p-3">
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-6 top-1/2 -translate-y-1/2 text-text-muted" />
        <input
          ref={entradaRef}
          autoFocus
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls={listaId}
          aria-activedescendant={activa >= 0 ? `opcion-persona-${activa}` : undefined}
          aria-label="Buscar persona o entidad"
          autoComplete="off"
          value={busqueda}
          onChange={e => { setBusqueda(e.target.value); setActiva(-1); }}
          onKeyDown={alTeclear}
          placeholder="Buscar en la lista…"
          maxLength={80}
          className="w-full rounded-lg border border-border bg-surface py-2.5 pl-9 pr-3 text-sm text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {p.cargando && <Mensaje>Cargando personas…</Mensaje>}
        {p.fallo && (
          <div role="alert" className="px-4 py-8 text-center text-sm text-text-secondary">
            <p>{mensajeDeFallo(p.fallo.status, p.fallo.error)}</p>
            {p.fallo.status !== 503 && <button type="button" onClick={p.onReintentar} className={`mt-3 min-h-[44px] rounded-lg border border-border px-4 text-sm font-medium text-text-primary hover:bg-surface-hover ${FOCO}`}>Reintentar</button>}
          </div>
        )}
        {sinCatalogo && <Mensaje>Aún no hay personas en la lista. Pide a administración que las agregue.</Mensaje>}
        {!p.cargando && !p.fallo && !sinCatalogo && planas.length === 0 && <Mensaje>No hay coincidencias con «{busqueda}».</Mensaje>}
        <div id={listaId} role="listbox" aria-label={p.titulo} aria-multiselectable={p.modo === 'varias' || undefined}>
          {secciones.map((s, n) => (
            <div key={s.titulo} role="group" aria-label={s.titulo} className="mb-2">
              <p aria-hidden="true" className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-text-muted">{s.titulo}</p>
              {s.opciones.map((o, k) => <Fila key={o.clave} opcion={o} indice={inicios[n] + k} activa={activa === inicios[n] + k} marcada={marcada(o)} alElegir={() => elegir(o)} />)}
            </div>
          ))}
        </div>
      </div>
      <div className="shrink-0 space-y-2 border-t border-border bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <p className="text-xs text-text-secondary">
          ¿No está en la lista? {p.puedeAgregar
            ? <Link to="/wallet/personas" className="font-medium text-brand-700 underline">Agrégala en el catálogo de personas</Link>
            : 'Pide a administración que la agregue; mientras tanto déjalo sin identificar.'}
        </p>
        {p.modo === 'varias' && <button type="button" onClick={p.onCerrar} className={`min-h-[44px] w-full rounded-lg bg-brand-600 text-sm font-medium text-white hover:bg-brand-700 ${FOCO}`}>Listo</button>}
      </div>
    </Modal>
  );
}

export default SelectorPersonaDialogo;
