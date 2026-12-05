import SelectLegible from '../../../components/SelectLegible';
import { useEffect, useMemo, useRef } from 'react';
import { X } from 'lucide-react';
import Modal from '../../../components/Modal';
import AvisoSinCategorias from '../../cochinito/categorias/AvisoSinCategorias';
import { VALOR_SIN_CATEGORIA, armarArbol, filtrosCategoriaDeshabilitados, type NodoCategoria } from '../../cochinito/categorias/categorias-logica';
import type { CategoriaWallet } from '@shared/types/index.js';
import { alternarHija, alternarNodo, alternarSinCategoria, estadoNodo } from './registros-categorias-filtro';
import { serializarIds } from './registros-filtros';
import FiltroPersonas from '../etiquetas/FiltroPersonas';

export interface ValoresAvanzados {
  tipo?: string;
  subtipo?: string;
  categoria?: string;
  subcategoria?: string;
  incluirAnulados: boolean;
  /** Categorías marcadas en el árbol (ids; "sin" = Sin categoría). */
  cats: readonly string[];
  rapido?: string;
  transf?: string;
  moneda?: string;
  /** Personas del filtro (ids; "sin" = Sin identificar, "noaplica" = No aplica). */
  personas: readonly string[];
}

export interface CambiosFiltros {
  tipo?: string | undefined;
  subtipo?: string | undefined;
  categoria?: string | undefined;
  subcategoria?: string | undefined;
  cats?: string | undefined;
  rapido?: string | undefined;
  transf?: string | undefined;
  moneda?: string | undefined;
  personas?: string | undefined;
  sinanulados?: boolean;
}

interface Props {
  valores: ValoresAvanzados;
  categorias: readonly CategoriaWallet[];
  onCambiar: (cambios: CambiosFiltros) => void;
  onLimpiar: () => void;
  onCerrar: () => void;
}

const CLASE_SELECT = 'w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50';

interface CampoSelectProps {
  etiqueta: string;
  valor: string | undefined;
  opciones: ReadonlyArray<{ valor: string; etiqueta: string }>;
  textoTodas: string;
  deshabilitado?: boolean;
  onCambiar: (valor: string | undefined) => void;
}

function CampoSelect({ etiqueta, valor, opciones, textoTodas, deshabilitado, onCambiar }: CampoSelectProps) {
  return (
    <label className="block text-sm font-medium text-text-primary">
      {etiqueta}
      <SelectLegible value={valor ?? ''} disabled={deshabilitado} onChange={e => onCambiar(e.target.value || undefined)} className={`mt-1 ${CLASE_SELECT}`}>
        <option value="">{textoTodas}</option>
        {opciones.map(o => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
      </SelectLegible>
    </label>
  );
}

const OPCIONES_TIPO = [
  { valor: 'ingreso', etiqueta: 'Ingresos' },
  { valor: 'egreso', etiqueta: 'Egresos' },
  { valor: 'transferencia', etiqueta: 'Transferencias' },
];
const OPCIONES_SUBTIPO = [
  { valor: 'pago', etiqueta: 'Pagos' },
  { valor: 'adelanto', etiqueta: 'Adelantos' },
];
const OPCIONES_RAPIDO = [
  { valor: 'desconocido', etiqueta: 'Solo desconocido (sin categoría)' },
  { valor: 'adjuntos', etiqueta: 'Con adjuntos' },
];
const OPCIONES_TRANSFERENCIAS = [
  { valor: 'excluir', etiqueta: 'Excluir' },
  { valor: 'solo', etiqueta: 'Mostrar solo transferencias' },
];
const OPCIONES_MONEDA = [
  { valor: 'USD', etiqueta: 'USD' },
  { valor: 'VES', etiqueta: 'Bs (VES)' },
];

function Casilla({ marcada, parcial, etiqueta, sangria, onCambiar }: { marcada: boolean; parcial?: boolean; etiqueta: string; sangria?: boolean; onCambiar: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = Boolean(parcial) && !marcada; }, [parcial, marcada]);
  return (
    <label className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm text-text-primary hover:bg-surface-hover ${sangria ? 'pl-7' : 'font-medium'}`}>
      <input ref={ref} type="checkbox" checked={marcada} onChange={onCambiar} className="h-4 w-4 accent-brand-600" />
      <span className="truncate">{etiqueta}</span>
    </label>
  );
}

interface ArbolProps {
  arbol: readonly NodoCategoria[];
  seleccion: readonly string[];
  onCambiar: (ids: string[]) => void;
}

/** Árbol de categorías con casillas (2 niveles): marcar una categoría marca sus subcategorías. */
function ArbolCategorias({ arbol, seleccion, onCambiar }: ArbolProps) {
  return (
    <fieldset className="rounded-lg border border-border">
      <legend className="px-1 text-sm font-medium text-text-primary">Categorías</legend>
      <div className="max-h-56 overflow-y-auto p-1">
        <Casilla marcada={seleccion.includes(VALOR_SIN_CATEGORIA)} etiqueta="Sin categoría" onCambiar={() => onCambiar(alternarSinCategoria(seleccion))} />
        {arbol.map(nodo => {
          const estado = estadoNodo(seleccion, nodo);
          return (
            <div key={nodo.categoria.id}>
              <Casilla marcada={estado === 'todo'} parcial={estado === 'parcial'} etiqueta={nodo.categoria.nombre} onCambiar={() => onCambiar(alternarNodo(seleccion, nodo))} />
              {nodo.hijas.map(h => (
                <Casilla key={h.id} sangria marcada={seleccion.includes(h.id)} etiqueta={h.nombre} onCambiar={() => onCambiar(alternarHija(seleccion, nodo, h))} />
              ))}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Diálogo "Filtros" de Registros: filtros de la Wallet clásica y los de la app (categorías múltiples, filtro rápido,
 *  transferencias y moneda), aplicados al instante. */
function FiltrosAvanzadosDialogo({ valores, categorias, onCambiar, onLimpiar, onCerrar }: Props) {
  const arbol = useMemo(() => armarArbol(categorias, true), [categorias]);
  const sinCategorias = filtrosCategoriaDeshabilitados(categorias);
  const elegirCategorias = (ids: string[]) => onCambiar({ cats: serializarIds(ids) });
  const elegirPersonas = (ids: string[]) => onCambiar({ personas: ids.length > 0 ? serializarIds(ids) : undefined });

  return (
    <Modal onClose={onCerrar} cerrarAlClicFondo ariaLabel="Filtros de registros" panelClassName="bg-surface rounded-2xl shadow-xl w-full max-w-md">
      <div className="flex items-center justify-between border-b border-border p-5">
        <h2 className="text-lg font-bold text-text-primary">Filtros</h2>
        <button type="button" onClick={onCerrar} aria-label="Cerrar" className="rounded text-text-muted hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"><X size={20} /></button>
      </div>
      <div className="max-h-[70vh] space-y-4 overflow-y-auto p-5">
        <CampoSelect etiqueta="Tipo de movimiento" valor={valores.tipo} opciones={OPCIONES_TIPO} textoTodas="Todos" onCambiar={tipo => onCambiar({ tipo })} />
        <CampoSelect etiqueta="Filtro rápido" valor={valores.rapido} opciones={OPCIONES_RAPIDO} textoTodas="Ninguno" onCambiar={rapido => onCambiar({ rapido })} />
        <CampoSelect etiqueta="Monedas" valor={valores.moneda} opciones={OPCIONES_MONEDA} textoTodas="Todas" onCambiar={moneda => onCambiar({ moneda })} />
        <CampoSelect etiqueta="Transferencias" valor={valores.transf} opciones={OPCIONES_TRANSFERENCIAS} textoTodas="Incluir" onCambiar={transf => onCambiar({ transf })} />
        {sinCategorias ? <AvisoSinCategorias /> : <ArbolCategorias arbol={arbol} seleccion={valores.cats} onCambiar={elegirCategorias} />}
        <FiltroPersonas valores={valores.personas} onCambiar={elegirPersonas} />
        <CampoSelect etiqueta="Pago o adelanto" valor={valores.subtipo} opciones={OPCIONES_SUBTIPO} textoTodas="Todos" onCambiar={subtipo => onCambiar({ subtipo })} />
        <label className="flex cursor-pointer items-center gap-2 text-sm text-text-primary">
          <input type="checkbox" checked={valores.incluirAnulados} onChange={e => onCambiar({ sinanulados: !e.target.checked })} className="h-4 w-4 accent-brand-600" />
          Incluir anulados (se muestran tachados y no suman)
        </label>
        <div className="flex gap-3 pt-1">
          <button type="button" onClick={onLimpiar} className="flex-1 rounded-lg border border-border py-2.5 text-sm font-medium text-text-secondary hover:bg-surface-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">Limpiar filtros</button>
          <button type="button" onClick={onCerrar} className="flex-1 rounded-lg bg-brand-600 py-2.5 text-sm font-medium text-white hover:bg-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">Listo</button>
        </div>
      </div>
    </Modal>
  );
}

export default FiltrosAvanzadosDialogo;
