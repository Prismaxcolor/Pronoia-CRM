/**
 * Cobro (total o parcial) de una transferencia con mesa de cambio, sin base de datos.
 * Espejo de la aritmética de cobrar_transferencia_mesa_cambio (docs/migration_mesa_cambio_cobro_parcial.sql),
 * que es la autoridad. Todo en centavos; devuelve valores nuevos y nunca muta la entrada.
 *
 * Reglas: el neto (bruto - comisión) es lo que el cambista debe entregar. Cada cobro acredita ese importe al
 * destino y salda una parte proporcional del CARGO en USD; el cobro que completa toma el resto exacto del
 * CARGO, así la suma de los COBRO siempre iguala al CARGO y el saldo del cambista vuelve a 0.
 *
 * Comisión FIJA (docs/migration_mesa_cambio_comision_fija.sql): la comisión de la mesa NO se prorratea. En el primer
 * cobro se asienta completa (asiento COMISION, gasto a favor del cambista) y los COBRO saldan solo el neto en USD
 * (CARGO - COMISION). Las transferencias que ya tenían cobros sin asiento COMISION conservan el modelo anterior.
 */

export interface EntradaCobroMesa {
  /** Lo que el cambista debe entregar en total (bruto - comisión), moneda destino. */
  neto: number;
  /** Ya cobrado antes de este cobro (moneda destino). */
  cobrado: number;
  /** Importe del asiento CARGO vigente (USD). */
  cargoUsd: number;
  /** Suma de los COBRO vigentes ya registrados (USD). */
  usdYaCobrado: number;
  /** Monto de este cobro; null = todo lo pendiente. */
  monto: number | null;
  /** Comisión de la transferencia en USD (cargoUsd x comisión / bruto). Por defecto 0. */
  comisionUsd?: number;
  /** Suma de los asientos COMISION vigentes ya registrados (USD). Por defecto 0. */
  comisionAsentadaUsd?: number;
}

export type PlanCobroMesa =
  | { ok: true; cobro: number; pendiente: number; completa: boolean; usdCobro: number; comisionAsientoUsd: number }
  | { ok: false; error: string };

const redondear2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export function planificarCobroMesa(e: EntradaCobroMesa): PlanCobroMesa {
  const pendienteActual = redondear2(e.neto - e.cobrado);
  if (pendienteActual <= 0) return { ok: false, error: 'Esta transferencia ya fue cobrada por completo.' };
  const cobro = e.monto === null ? pendienteActual : redondear2(e.monto);
  if (!(cobro > 0)) return { ok: false, error: 'El monto a cobrar debe ser mayor a 0.' };
  if (cobro > pendienteActual) {
    return { ok: false, error: `El monto a cobrar supera lo pendiente (${pendienteActual.toFixed(2)}).` };
  }
  const pendiente = redondear2(pendienteActual - cobro);
  const completa = pendiente === 0;
  const { comisionAsientoUsd, comisionAplicadaUsd } = comisionDelCobro(e);
  const netoUsd = redondear2(e.cargoUsd - comisionAplicadaUsd);
  const usdCobro = completa ? redondear2(netoUsd - e.usdYaCobrado) : redondear2((netoUsd * cobro) / e.neto);
  // Mismas reglas que el SQL: parcial que redondea a 0 USD se rechaza; el que completa con USD < 0 es un descuadre
  // (cobros previos de más por redondeo) y se rechaza; el que completa con USD = 0 exacto es válido (sin asiento COBRO).
  if (!completa && !(usdCobro > 0)) {
    return { ok: false, error: 'El monto a cobrar es demasiado pequeño para registrarse en USD.' };
  }
  if (completa && usdCobro < 0) {
    return { ok: false, error: `Descuadre de redondeo: los cobros previos superan el neto en USD en ${Math.abs(usdCobro).toFixed(2)}.` };
  }
  return { ok: true, cobro, pendiente, completa, usdCobro, comisionAsientoUsd };
}

/**
 * Qué pasa con la comisión en este cobro: si ya hay asiento COMISION se descuenta del neto en USD; si no hay y es el
 * primer cobro, se asienta ahora (completa); si no hay y ya hubo cobros (histórico) no se toca.
 */
function comisionDelCobro(e: EntradaCobroMesa): { comisionAsientoUsd: number; comisionAplicadaUsd: number } {
  const asentada = redondear2(e.comisionAsentadaUsd ?? 0);
  if (asentada > 0) return { comisionAsientoUsd: 0, comisionAplicadaUsd: asentada };
  // Primer cobro = nada cobrado aún (monto total, no USD): un cobro histórico con USD 0 no cuenta como "primero".
  const nueva = e.cobrado === 0 ?redondear2(e.comisionUsd ?? 0) : 0;
  return { comisionAsientoUsd: nueva, comisionAplicadaUsd: nueva };
}
