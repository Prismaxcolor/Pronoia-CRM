/** Pestaña Activos como la app (EST-25, C§7.1). Lógica pura; se prueba en backend/tests/wallet-estadisticas-saldo-historico.test.ts.
 *  TOCA DINERO (lectura).
 *
 *  - Total de activos financieros = suma de TODAS las cuentas que no son de tipo Préstamo, con sus saldos negativos (la app:
 *    $254.675,58 = 14 cuentas). Las cuentas de terceros (proveedores y clientes con saldo) no son cuentas propias y no entran.
 *  - Inversiones = suma de las cuentas del grupo Inversión (puede ser negativa).
 *  - Porcentaje = inversiones / total. D-19: si es negativo (o pasa de 100) se muestra como TEXTO, sin arco (la app dibuja un
 *    arco verde con -19 %: no se copia).
 *  - Dos grupos: "INVERSIONES" y "OTROS ACTIVOS FINANCIEROS".
 *  Si la columna `tipo_wallet` todavía no existe en la base (migración sin aplicar) ninguna cuenta trae tipo: se calcula con lo
 *  que hay y `tipoDisponible` es false para avisarlo. */

import type { Banca } from '@shared/types/index.js';
import { esCuentaPrestamo } from '../wallet-tipos-cuenta';
import { redondear2 } from './estadisticas-logica';
import { saldosPorCuenta, type SaldoCuenta } from './estadisticas-saldos';

export type ClaveGrupoActivo = 'inversiones' | 'otros';

export interface GrupoActivoApp {
  clave: ClaveGrupoActivo;
  titulo: string;
  /** Suma en USD de sus cuentas convertibles (puede ser negativa). */
  totalUsd: number;
  /** De mayor a menor saldo en USD; las que no se pueden convertir al final. */
  cuentas: SaldoCuenta[];
}

export interface ResumenActivosApp {
  totalUsd: number;
  inversionesUsd: number;
  /** inversiones / total × 100; null si el total no es positivo (no hay con qué comparar). Puede ser negativo. */
  pctInversiones: number | null;
  /** false = mostrar solo el texto del porcentaje (negativo o mayor a 100: D-19). */
  mostrarArco: boolean;
  grupos: GrupoActivoApp[];
  /** Cuentas sin equivalente en USD (Bs sin tasa u otra moneda): no entran en ningún total. */
  omitidas: number;
  /** Cuentas de tipo Préstamo que se dejaron fuera. */
  prestamosExcluidos: number;
  /** false = ninguna cuenta trae `tipoWallet`: no se pudo separar Préstamo (la columna puede no existir todavía). */
  tipoDisponible: boolean;
}

const sumaUsd = (cuentas: readonly SaldoCuenta[]): number => redondear2(cuentas.reduce((s, c) => s + (c.usd ?? 0), 0));

export function resumenActivosApp(bancas: readonly Banca[], tasa: number | null | undefined): ResumenActivosApp {
  const propias = bancas.filter(b => !b.archivada);
  const prestamos = propias.filter(esCuentaPrestamo);
  const activos = propias.filter(b => !esCuentaPrestamo(b));
  const filas = saldosPorCuenta(activos, tasa);
  const inv = filas.filter(f => f.grupo === 'inversiones');
  const otras = filas.filter(f => f.grupo !== 'inversiones');
  const totalUsd = sumaUsd(filas);
  const inversionesUsd = sumaUsd(inv);
  const pct = totalUsd > 0 ? (inversionesUsd / totalUsd) * 100 : null;
  return {
    totalUsd,
    inversionesUsd,
    pctInversiones: pct,
    mostrarArco: pct !== null && pct >= 0 && pct <= 100,
    grupos: [
      { clave: 'inversiones', titulo: 'INVERSIONES', totalUsd: inversionesUsd, cuentas: inv },
      { clave: 'otros', titulo: 'OTROS ACTIVOS FINANCIEROS', totalUsd: sumaUsd(otras), cuentas: otras },
    ],
    omitidas: filas.filter(f => f.usd === null).length,
    prestamosExcluidos: prestamos.length,
    tipoDisponible: propias.some(b => b.tipoWallet != null),
  };
}
