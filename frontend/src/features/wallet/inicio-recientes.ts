/** Registros recientes del Inicio de la Wallet nueva (lógica pura, sin React). Se prueba en backend/tests/wallet-inicio-recientes.test.ts.
 *  Reutiliza filtros, orden y patas de Registros para no duplicar reglas. Solo presentación: no toca saldos.
 *
 *  Regla: se muestran al menos los últimos MINIMO_RECIENTES registros o, si hoy hay más que eso, todos los de hoy;
 *  cada "Ver más" agrega TANDA_RECIENTES filas hasta llegar a todos los movimientos. Se cuenta por fila de la lista
 *  (una transferencia son dos filas, igual que en Registros). */

import type { Movimiento } from '@shared/types/index.js';
import { diaDe } from '../../lib/cochinito-kpis';
import { agruparPorSemana, filtrarPorCuentas } from './registros/registros-logica';
import { expandirPatas, ordenarEntrantePrimero, type FilaVirtual } from './registros/registros-patas';

export const MINIMO_RECIENTES = 10;
export const TANDA_RECIENTES = 20;
/** Registros que muestra el detalle de una cuenta (la app muestra hasta 5 y un "Mostrar más"). */
export const MAXIMO_DETALLE_CUENTA = 5;

/** Filas de la lista de recientes, de la más nueva a la más vieja. `ids` = cuentas elegidas o, sin elección, las visibles. */
export function filasRecientes(
  movimientos: readonly Movimiento[],
  monedasCuentas: ReadonlyMap<string, string>,
  ids: readonly string[],
): FilaVirtual[] {
  const ordenados = agruparPorSemana(filtrarPorCuentas(movimientos, ids)).flatMap(g => g.movimientos);
  // Igual que Registros: de las dos patas de una transferencia sale primero la entrante (verde).
  return ordenarEntrantePrimero(expandirPatas(ordenados, monedasCuentas, ids));
}

export interface RecientesVisibles {
  visibles: FilaVirtual[];
  /** Filas que aún no se muestran. */
  restantes: number;
  total: number;
}

/** Recorta la lista: mínimo o todo lo de hoy, más `tandasExtra` veces TANDA_RECIENTES. `hoy` es "AAAA-MM-DD". */
export function recientesVisibles(filas: readonly FilaVirtual[], hoy: string, tandasExtra: number): RecientesVisibles {
  const deHoy = filas.filter(f => diaDe(f.movimiento) === hoy).length;
  const limite = Math.max(MINIMO_RECIENTES, deHoy) + Math.max(0, tandasExtra) * TANDA_RECIENTES;
  const visibles = filas.slice(0, limite);
  return { visibles, restantes: filas.length - visibles.length, total: filas.length };
}

/** Solo los `maximo` más recientes (detalle de una cuenta). Un máximo menor que 1 no muestra nada. */
export function ultimasFilas(filas: readonly FilaVirtual[], maximo: number): RecientesVisibles {
  const visibles = filas.slice(0, Math.max(0, Math.floor(maximo)));
  return { visibles, restantes: filas.length - visibles.length, total: filas.length };
}

/** Contador bajo la lista. Con datos de caché (recortados) el total no es el real: no se muestra. */
export function textoContador(visibles: number, total: number, deCache: boolean): string {
  return deCache ? `Mostrando ${visibles} registros` : `Mostrando ${visibles} de ${total} registros`;
}

/** Aviso cuando los movimientos vienen de la copia guardada (recortada a los más recientes); null si no aplica. */
export function avisoRecorteOffline(deCache: boolean, guardados: number): string | null {
  if (!deCache || guardados <= 0) return null;
  return guardados === 1
    ? 'Sin conexión: se muestra solo el último registro'
    : `Sin conexión: se muestran solo los últimos ${guardados} registros`;
}
