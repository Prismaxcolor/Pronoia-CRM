/** Filtros de Registros en la URL (lógica pura). Se prueba en backend/tests/wallet-registros-filtros.test.ts.
 *  Reutiliza los de la Wallet clásica (filtrarMovimientos / resolverFiltroCategoria) para no duplicar reglas.
 *
 *  Parámetros: p (7D…1A, TODO), cal+off (calendario), desde+hasta (rango personalizado), banca (ids separados por coma),
 *  tipo, subtipo (pago/adelanto), categoria y subcategoria (como la clásica), `cats` (varias categorías, ids separados por
 *  coma; "sin" = Sin categoría), `cat` (id de categoría o subcategoría: el enlace corto que usa Estadísticas), `rapido`
 *  (Solo desconocido / Con adjuntos), `transf` (Excluir / Mostrar solo transferencias), `moneda` (USD / VES).
 *  `sinanulados=1` oculta los anulados (por defecto se ven tachados). */

import type { CategoriaWallet, Movimiento } from '@shared/types/index.js';
import { SUBTIPOS_EGRESO, TIPOS_MOVIMIENTO, filtrarMovimientos, type NombreContraparte } from '../../../lib/cochinito-kpis';
import { VALOR_SIN_CATEGORIA, resolverFiltroCategoria } from '../../cochinito/categorias/categorias-logica';
import { UNIDADES_CALENDARIO } from '../wallet-periodos';
import { filtrarPorCuentas, parsearCuentas, serializarCuentas } from './registros-logica';
import type { FilaVirtual } from './registros-patas';

export const FILTROS_RAPIDOS = ['desconocido', 'adjuntos'] as const;
export const OPCIONES_TRANSFERENCIAS = ['excluir', 'solo'] as const;
export const MONEDAS_FILTRO = ['USD', 'VES'] as const;

export type FiltroRapido = (typeof FILTROS_RAPIDOS)[number];
export type FiltroTransferencias = (typeof OPCIONES_TRANSFERENCIAS)[number];
export type FiltroMoneda = (typeof MONEDAS_FILTRO)[number];

export const ESQUEMA_REGISTROS = {
  campos: {
    p: { tipo: 'texto' },
    cal: { tipo: 'opcion', opciones: UNIDADES_CALENDARIO.map(u => u.clave) },
    off: { tipo: 'texto' },
    desde: { tipo: 'fecha' },
    hasta: { tipo: 'fecha' },
    banca: { tipo: 'texto' },
    tipo: { tipo: 'opcion', opciones: TIPOS_MOVIMIENTO },
    subtipo: { tipo: 'opcion', opciones: SUBTIPOS_EGRESO },
    categoria: { tipo: 'texto' },
    subcategoria: { tipo: 'texto' },
    cats: { tipo: 'texto' },
    personas: { tipo: 'texto' },
    cat: { tipo: 'texto' },
    rapido: { tipo: 'opcion', opciones: FILTROS_RAPIDOS },
    transf: { tipo: 'opcion', opciones: OPCIONES_TRANSFERENCIAS },
    moneda: { tipo: 'opcion', opciones: MONEDAS_FILTRO },
    sinanulados: { tipo: 'bandera' },
  },
  rangos: [['desde', 'hasta']],
} as const;

/** Ids de una lista de la URL ("id1,id2"), sin vacíos ni repetidos. */
export const parsearIds = parsearCuentas;
export const serializarIds = serializarCuentas;

export interface EleccionCategoriaUrl {
  categoria?: string;
  subcategoria?: string;
}

/** Categoría/subcategoría efectivas: las explícitas mandan; si solo hay `cat` se deduce si es raíz o subcategoría. */
export function eleccionCategoriaDeUrl(
  v: { cat?: string; categoria?: string; subcategoria?: string },
  categorias: readonly CategoriaWallet[],
): EleccionCategoriaUrl {
  if (v.categoria || v.subcategoria) return { categoria: v.categoria, subcategoria: v.subcategoria };
  if (!v.cat) return {};
  if (v.cat === VALOR_SIN_CATEGORIA) return { categoria: VALOR_SIN_CATEGORIA };
  const c = categorias.find(x => x.id === v.cat);
  if (!c) return {};
  return c.padreId ? { categoria: c.padreId, subcategoria: c.id } : { categoria: c.id };
}

export interface FiltrosRegistros extends EleccionCategoriaUrl {
  q: string;
  desde: string;
  hasta: string;
  tipo?: string;
  subtipo?: string;
  cuentas: readonly string[];
  incluirAnulados: boolean;
  categorias: readonly CategoriaWallet[];
  /** Varias categorías a la vez (ids; "sin" = Sin categoría). Si hay alguna, manda sobre categoria/subcategoria. */
  cats?: readonly string[];
  rapido?: FiltroRapido;
  transf?: FiltroTransferencias;
  /** Texto extra buscable por movimiento (cuenta, categoría, monto, persona). */
  textoExtra?: (m: Movimiento) => string;
  /** Filtro "Personas" (etiquetas por persona): sin él no cambia nada. */
  personas?: (m: Movimiento) => boolean;
}

const esSinCategoria = (m: Movimiento): boolean => m.tipo !== 'transferencia' && !m.categoriaId;

function pasaCategorias(m: Movimiento, ids: ReadonlySet<string>, incluyeSin: boolean): boolean {
  if (m.categoriaId && ids.has(m.categoriaId)) return true;
  return incluyeSin && esSinCategoria(m);
}

function pasaRapido(m: Movimiento, rapido: FiltroRapido | undefined): boolean {
  if (rapido === 'desconocido') return esSinCategoria(m);
  if (rapido === 'adjuntos') return (m.comprobantes?.length ?? 0) > 0;
  return true;
}

function pasaTransferencias(m: Movimiento, transf: FiltroTransferencias | undefined): boolean {
  if (transf === 'excluir') return m.tipo !== 'transferencia';
  if (transf === 'solo') return m.tipo === 'transferencia';
  return true;
}

/** Movimientos que cumplen todos los filtros (se combinan con "y"). Devuelve un arreglo nuevo. */
export function filtrarRegistros(movimientos: readonly Movimiento[], f: FiltrosRegistros, nombreContraparte?: NombreContraparte): Movimiento[] {
  const varias = f.cats ?? [];
  const idsVarias = new Set(varias.filter(id => id !== VALOR_SIN_CATEGORIA));
  const incluyeSin = varias.includes(VALOR_SIN_CATEGORIA);
  const base = filtrarMovimientos(
    movimientos,
    {
      q: f.q, desde: f.desde, hasta: f.hasta, tipo: f.tipo, subtipo: f.subtipo,
      ...(varias.length > 0 ? {} : resolverFiltroCategoria({ categoria: f.categoria, subcategoria: f.subcategoria }, f.categorias)),
    },
    nombreContraparte,
    f.textoExtra,
  );
  return filtrarPorCuentas(base, f.cuentas).filter(m =>
    (f.incluirAnulados || !m.anulado)
    && (varias.length === 0 || pasaCategorias(m, idsVarias, incluyeSin))
    && pasaRapido(m, f.rapido)
    && pasaTransferencias(m, f.transf)
    && (f.personas ? f.personas(m) : true));
}

/** Filas de la moneda elegida (cada pata de una transferencia va en la moneda de su cuenta). Sin moneda deja todo. */
export function filtrarFilasPorMoneda(filas: readonly FilaVirtual[], moneda: FiltroMoneda | undefined): FilaVirtual[] {
  return moneda ? filas.filter(f => f.moneda === moneda) : [...filas];
}

type ValoresUrl = Partial<Record<keyof typeof ESQUEMA_REGISTROS.campos, string | boolean | undefined>>;

/** Filtros del diálogo "Filtros" activos: personas, tipo, pago/adelanto, categorías (`cats` cuenta 1; si no, categoría y subcategoría
 *  explícitas o `cat`), rápido, transferencias, moneda y anulados. */
export function contarFiltrosAvanzados(v: ValoresUrl): number {
  const categorias = v.cats
    ? 1
    : v.categoria || v.subcategoria
      ? [v.categoria, v.subcategoria].filter(Boolean).length
      : v.cat ? 1 : 0;
  const simples = [v.tipo, v.subtipo, v.rapido, v.transf, v.moneda, v.personas].filter(Boolean).length;
  return simples + categorias + (v.sinanulados ? 1 : 0);
}

/** `cat` de la URL que ya no corresponde a ninguna categoría (borrada, enlace viejo). Si hay categoría o subcategoría
 *  explícitas, `cat` se ignora. Llamar solo cuando las categorías ya cargaron. */
export function categoriaUrlDesconocida(
  v: { cat?: string; categoria?: string; subcategoria?: string },
  categorias: readonly CategoriaWallet[],
): boolean {
  if (!v.cat || v.categoria || v.subcategoria || v.cat === VALOR_SIN_CATEGORIA) return false;
  return !categorias.some(c => c.id === v.cat);
}

export function hayFiltrosActivos(o: { q: string; cuentas: number; avanzados: number }): boolean {
  return o.q !== '' || o.cuentas > 0 || o.avanzados > 0;
}
