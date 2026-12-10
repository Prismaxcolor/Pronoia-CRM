/** Enlaces de Estadísticas hacia otras pantallas de la Wallet nueva. Lógica pura; se prueba en backend/tests/wallet-estadisticas-enlaces.test.ts. */

import { paramsDeSeleccion, type ClavePeriodo, type SeleccionPeriodo } from '../wallet-periodos';
import { parsearCuentas, serializarCuentas } from '../registros/registros-logica';

export const RUTA_ESTADISTICAS = '/wallet/estadisticas';
const RUTA_REGISTROS = '/wallet/registros';

/** Todo lo que un enlace de Estadísticas a Registros debe conservar de la hoja: período (rápido, calendario o rango), cuentas
 *  que vienen del parámetro `?banca=` (la selección global ya la lee Registros por su cuenta) y filtro rápido. */
export interface ContextoEnlace {
  periodo: ClavePeriodo | SeleccionPeriodo;
  cuentas?: readonly string[];
  rapido?: 'desconocido' | 'adjuntos';
}

/** Lo que aceptan los constructores de enlaces: una clave de período suelta (uso histórico), una selección o el contexto completo. */
export type OrigenEnlace = ClavePeriodo | SeleccionPeriodo | ContextoEnlace;

export function normalizarEnlace(o: OrigenEnlace): ContextoEnlace {
  if (typeof o === 'string') return { periodo: o };
  return 'periodo' in o ? o : { periodo: o };
}

export interface FiltroRegistros {
  periodo: OrigenEnlace;
  /** Id de categoría o subcategoría. */
  cat?: string;
  /** Id de cuenta (manda sobre las cuentas del contexto). */
  banca?: string;
  tipo?: 'ingreso' | 'egreso';
}

function paramsPeriodo(periodo: ClavePeriodo | SeleccionPeriodo): [string, string][] {
  if (typeof periodo === 'string') return [['p', periodo]];
  const p = paramsDeSeleccion(periodo);
  return (['p', 'desde', 'hasta', 'cal', 'off'] as const).flatMap(k => (p[k] === undefined ? [] : [[k, p[k] as string] as [string, string]]));
}

/** Ruta de Registros con el filtro y el período (`?cat=<id>&tipo=egreso&sinanulados=1&p=30D`). Siempre oculta los anulados:
 *  Estadísticas no los cuenta, así que "N registros" coincide con las filas. El orden es filtro, anulados y período; las
 *  cuentas del contexto y el filtro rápido, si los hay, van al final. */
export function rutaRegistros(f: FiltroRegistros): string {
  const ctx = normalizarEnlace(f.periodo);
  const params = new URLSearchParams();
  if (f.cat) params.set('cat', f.cat);
  const banca = f.banca ?? serializarCuentas(ctx.cuentas ?? []);
  if (banca) params.set('banca', banca);
  if (f.tipo) params.set('tipo', f.tipo);
  params.set('sinanulados', '1');
  for (const [k, v] of paramsPeriodo(ctx.periodo)) params.set(k, v);
  if (ctx.rapido) params.set('rapido', ctx.rapido);
  return `${RUTA_REGISTROS}?${params.toString()}`;
}

/** Estadísticas > Gastos con las MISMAS cuentas que se ven en el Inicio (INI-19: "Ir más profundo" de la dona). Sin cuentas
 *  elegidas no agrega nada (rige la selección global y, por defecto, todas). `ids` se limpia: sin vacíos ni repetidos. */
export function rutaEstadisticasGastos(ids: readonly string[]): string {
  const banca = serializarCuentas(parsearCuentas(ids.join(',')));
  return banca ? `${RUTA_ESTADISTICAS}?${new URLSearchParams({ t: 'gastos', banca }).toString()}` : `${RUTA_ESTADISTICAS}?t=gastos`;
}

/** Estado de navegación hacia el detalle de un movimiento: la lista de ids (para anterior/siguiente) y la pantalla de origen,
 *  de modo que "volver" regrese a Estadísticas con su pestaña y período. */
export interface EstadoDetalleDesdeEstadisticas {
  navegacion: string[];
  origen: string;
}

/** `search` es el de la URL actual ("?t=gastos&p=7D" o ""). */
export function estadoDetalle(ids: readonly string[], search: string): EstadoDetalleDesdeEstadisticas {
  return { navegacion: [...ids], origen: `${RUTA_ESTADISTICAS}${search}` };
}
