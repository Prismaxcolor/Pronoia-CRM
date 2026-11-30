/**
 * Totales de un estado de cuenta (proveedor o cliente). Fuente de verdad del servidor (totales del servicio, PDF de portal/Telegram). Espejo (duplicado intencional,
 * porque el backend no puede importar en runtime desde shared/) en shared/types/estado-cuenta-totales.ts, que usa el
 * frontend; backend/tests/estado-cuenta-totales.test.ts verifica que ambos den lo mismo.
 *
 * Convención del sistema: `cargo` aumenta el saldo (facturas de compra/venta y notas de débito vigentes) y
 * `abono` lo reduce (pagos/cobros, adelantos y notas de crédito vigentes). Las notas anuladas ya
 * llegan con cargo = abono = 0, así que no suman. En el lenguaje del estado de cuenta simple: `cargo` es lo que "salió"
 * (facturas) y `abono` lo que "entró" (pagos/cobros y adelantos/anticipos). El estado de cuenta se lleva en una sola moneda (USD): todo
 * monto se convierte a USD antes de llegar acá, por eso hay un único juego de totales.
 *
 * Se suma en centavos enteros para que el resultado no arrastre error de coma flotante.
 */

export interface FilaConImporte {
  cargo: number;
  abono: number;
}

export interface TotalesEstadoCuenta {
  /** Moneda de los importes (el estado de cuenta es siempre USD). */
  moneda: 'USD';
  /** Cantidad de filas sumadas. */
  filas: number;
  totalCargos: number;
  totalAbonos: number;
  /** totalCargos - totalAbonos. Positivo = se le debe pagar (proveedor) o nos debe (cliente); negativo = saldo a favor. */
  saldoFinal: number;
}

export type TipoCuentaTercero = 'proveedor' | 'cliente';

/** Quién debe a quién según el saldo (saldoFinal = salió - entró). */
export interface LecturaSaldo {
  situacion: 'nos_debe' | 'le_debemos' | 'al_dia';
  /** "Nos debe" / "Le debemos" / "Cuenta al día". */
  texto: string;
  /** Importe sin signo (0 si la cuenta está al día). */
  monto: number;
}

/** Menos de medio centavo se considera cuenta al día. */
const UMBRAL_AL_DIA = 0.005;

/**
 * Lectura del saldo para proveedores (a quienes compramos) y clientes (a quienes vendemos). "Salió" son las facturas
 * y "Entró" los pagos/cobros y adelantos/anticipos; el saldo positivo es lo facturado que aún no se cubrió:
 * proveedor → le debemos; cliente → nos debe. Negativo (se entregó de más): al revés.
 */
export function lecturaSaldo(tipo: TipoCuentaTercero, saldo: number): LecturaSaldo {
  if (Math.abs(saldo) < UMBRAL_AL_DIA) return { situacion: 'al_dia', texto: 'Cuenta al día', monto: 0 };
  const monto = Math.round(Math.abs(saldo) * 100) / 100;
  const leDebemos = tipo === 'proveedor' ? saldo > 0 : saldo < 0;
  return leDebemos
    ? { situacion: 'le_debemos', texto: 'Le debemos', monto }
    : { situacion: 'nos_debe', texto: 'Nos debe', monto };
}

const aCentavos = (n: number): number => Math.round((Number(n) || 0) * 100);

export function totalesEstadoCuenta(filas: readonly FilaConImporte[]): TotalesEstadoCuenta {
  let cargos = 0;
  let abonos = 0;
  for (const f of filas) {
    cargos += aCentavos(f.cargo);
    abonos += aCentavos(f.abono);
  }
  return { moneda: 'USD', filas: filas.length, totalCargos: cargos / 100, totalAbonos: abonos / 100, saldoFinal: (cargos - abonos) / 100 };
}
