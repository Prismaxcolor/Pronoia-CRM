/** Qué cuentas filtran Registros (REG-29, lógica pura). Se prueba en backend/tests/wallet-registros-seleccion-global.test.ts.
 *  Precedencia: el parámetro `?banca=` de la URL (si trae cuentas) manda; sin él se usa la selección global de la Wallet
 *  (D-04); sin ninguno, no hay filtro ("Todo"). */

import { depurarSeleccion } from '../wallet-prefs';
import { parsearCuentas, serializarCuentas } from './registros-logica';

export type OrigenCuentas = 'url' | 'global' | 'ninguna';

export interface CuentasEfectivas {
  ids: string[];
  origen: OrigenCuentas;
}

/**
 * @param bancaUrl valor crudo del parámetro `banca` (undefined si no está).
 * @param seleccionGlobal ids de la selección global de cuentas.
 * @param disponibles ids de las cuentas que existen; si se da, la selección global se depura contra ellas (cuentas
 *   archivadas, sin permiso o borradas no deben filtrar a ciegas). Si no se conocen todavía, no se depura. El parámetro
 *   de la URL nunca se depura: es una elección explícita (p. ej. un enlace desde Estadísticas).
 */
export function cuentasEfectivas(
  bancaUrl: string | undefined,
  seleccionGlobal: readonly string[],
  disponibles?: readonly string[],
): CuentasEfectivas {
  const enUrl = parsearCuentas(bancaUrl);
  if (enUrl.length > 0) return { ids: enUrl, origen: 'url' };
  const global = disponibles ? depurarSeleccion(seleccionGlobal, disponibles) : [...seleccionGlobal];
  return global.length > 0 ? { ids: global, origen: 'global' } : { ids: [], origen: 'ninguna' };
}

/** Cuentas que cuentan como filtro PROPIO de Registros (las que vienen del parámetro `?banca=`). La selección global es
 *  de toda la Wallet: no la borra "Limpiar filtros", se quita con su píldora. */
export const cuentasComoFiltroPropio = (efectivas: CuentasEfectivas): number => (efectivas.origen === 'url' ? efectivas.ids.length : 0);

export interface ReparticionCuentas {
  /** Nueva selección global; null = no se toca. */
  global: string[] | null;
  /** Valor del parámetro `banca` (undefined = quitarlo). */
  banca: string | undefined;
}

/**
 * Dónde se guarda lo que la persona elige en el filtro de cuentas de Registros.
 * - La selección global solo admite cuentas no archivadas (`admisibles`): si TODO lo elegido es admisible, se escribe en la
 *   global y se quita `?banca=`.
 * - Si incluye una archivada (u otra no admisible) la elección va solo al parámetro de la URL y la global no se toca.
 * - Vaciar el filtro cuando lo activo viene de la URL solo quita el parámetro (no borra la global); si venía de la global, la vacía.
 * `admisibles` indefinido (aún no se conocen las cuentas) = todas.
 */
export function repartirEleccionCuentas(
  elegidas: readonly string[],
  admisibles: readonly string[] | undefined,
  origenActual: OrigenCuentas,
): ReparticionCuentas {
  const ids = [...new Set(elegidas)];
  if (ids.length === 0) return { global: origenActual === 'url' ? null : [], banca: undefined };
  const permitidas = admisibles ? new Set(admisibles) : null;
  if (!permitidas || ids.every(id => permitidas.has(id))) return { global: ids, banca: undefined };
  return { global: null, banca: serializarCuentas(ids) };
}
