/** Filtros de Estadísticas (EST-04, EST-05): cuentas y filtro rápido. Valen para TODAS las pestañas (C§0.3, C§8).
 *  Lógica pura; se prueba en backend/tests/wallet-estadisticas-periodo-filtros.test.ts.
 *
 *  Reglas del filtro rápido (copiadas de Registros, REG-30): "desconocido" = ingreso o egreso sin categoría (la transferencia
 *  no lleva categoría y no cuenta como desconocida); "adjuntos" = con al menos un comprobante; "sin-transferencias" quita las
 *  transferencias (no cambia Flujo, Gastos ni Informes porque estos ya las excluyen, C§8). */

import type { Banca, Movimiento } from '@shared/types/index.js';
import { filtrarPorCuentas } from '../registros/registros-logica';

export const FILTROS_RAPIDOS_EST = ['desconocido', 'adjuntos', 'sin-transferencias'] as const;
export type FiltroRapidoEst = (typeof FILTROS_RAPIDOS_EST)[number];

export const OPCIONES_FILTRO_RAPIDO: ReadonlyArray<{ valor: FiltroRapidoEst; etiqueta: string }> = [
  { valor: 'desconocido', etiqueta: 'Solo desconocido' },
  { valor: 'sin-transferencias', etiqueta: 'Sin transferencias' },
  { valor: 'adjuntos', etiqueta: 'Con adjuntos' },
];

export const etiquetaFiltroRapido = (r: FiltroRapidoEst): string => OPCIONES_FILTRO_RAPIDO.find(o => o.valor === r)?.etiqueta ?? '';

/** Citibank se incluye en el patrimonio de Panorama. Las cuentas no tienen un campo de institución. */
export function bancasFueraDelFlujo(cuentas: readonly Pick<Banca, 'id' | 'nombre'>[]): ReadonlySet<string> {
  return new Set(cuentas.filter(c => /^citi(?:\s*bank)?\b/i.test(c.nombre.trim())).map(c => c.id));
}

/** Filtro válido a partir del parámetro `rapido` de la URL; cualquier otra cosa = sin filtro. */
export function rapidoDesdeTexto(valor: string | null | undefined): FiltroRapidoEst | undefined {
  return FILTROS_RAPIDOS_EST.find(r => r === valor);
}

/** Filtro que Registros también entiende (su parámetro `rapido`); "sin-transferencias" allá es otro parámetro. */
export function rapidoParaRegistros(r: FiltroRapidoEst | undefined): 'desconocido' | 'adjuntos' | undefined {
  return r === 'desconocido' || r === 'adjuntos' ? r : undefined;
}

function pasaRapido(m: Movimiento, rapido: FiltroRapidoEst | undefined): boolean {
  switch (rapido) {
    case 'desconocido': return m.tipo !== 'transferencia' && !m.categoriaId;
    case 'adjuntos': return (m.comprobantes?.length ?? 0) > 0;
    case 'sin-transferencias': return m.tipo !== 'transferencia';
    default: return true;
  }
}

/** Movimientos que cumplen cuentas (origen o destino) y filtro rápido. Devuelve una lista nueva. */
export function filtrarMovimientosEstadisticas(
  movimientos: readonly Movimiento[],
  f: { cuentas: readonly string[]; rapido: FiltroRapidoEst | undefined },
): Movimiento[] {
  return filtrarPorCuentas(movimientos, f.cuentas).filter(m => pasaRapido(m, f.rapido));
}

/** Cuentas elegidas; sin selección deja todas. Devuelve una lista nueva. */
export function filtrarCuentasEstadisticas<T extends { id: string }>(cuentas: readonly T[], ids: readonly string[]): T[] {
  if (ids.length === 0) return [...cuentas];
  const elegidas = new Set(ids);
  return cuentas.filter(c => elegidas.has(c.id));
}

/** Movimientos que sirven para saber si hay historial del período anterior: las cuentas elegidas, SIN filtro rápido (un filtro
 *  como "Con adjuntos" no borra el historial; una cuenta creada tarde sí tiene menos). */
export const movimientosParaHistorial = (movimientos: readonly Movimiento[], cuentas: readonly string[]): Movimiento[] =>
  filtrarMovimientosEstadisticas(movimientos, { cuentas, rapido: undefined });
