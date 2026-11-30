/** Filas del diálogo "Registros" de Estadísticas (EST-17 "Mostrar más" de Top gastos y EST-23 subcategoría del Libro).
 *  Lógica pura; se prueba en backend/tests/wallet-estadisticas-t4.test.ts. */

import type { MovFirmado } from './estadisticas-libro';
import type { MovUsd } from './estadisticas-logica';

/** Filas que se pintan de golpe; el resto se pide con "Mostrar más" (el diálogo puede traer cientos de gastos). */
export const FILAS_POR_TANDA = 50;

export interface FilaDialogo {
  id: string;
  dia: string;
  /** Monto en USD con signo: los gastos salen negativos. */
  firmado: number;
  bancaId: string;
  descripcion: string;
  categoriaId: string | null;
}

export const filaDeGasto = (m: MovUsd): FilaDialogo => ({ id: m.id, dia: m.dia, firmado: -m.usd, bancaId: m.bancaId, descripcion: m.descripcion, categoriaId: m.categoriaId });
export const filaDeMovimiento = (m: MovFirmado): FilaDialogo => ({ id: m.id, dia: m.dia, firmado: m.firmado, bancaId: m.bancaId, descripcion: m.descripcion, categoriaId: m.categoriaId });

/** Mayor monto (en valor absoluto) primero, como la app ordena por equivalente en USD; a igual monto, el más reciente y luego por id (igual que `topGastos`). */
export function ordenarFilasDialogo(filas: readonly FilaDialogo[]): FilaDialogo[] {
  return [...filas].sort((a, b) => Math.abs(b.firmado) - Math.abs(a.firmado) || (a.dia < b.dia ? 1 : a.dia > b.dia ? -1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Cuántas filas mostrar tras pedir `tandas` tandas (nunca más de las que hay). */
export const filasVisibles = (total: number, tandas: number): number => Math.min(total, Math.max(1, tandas) * FILAS_POR_TANDA);
