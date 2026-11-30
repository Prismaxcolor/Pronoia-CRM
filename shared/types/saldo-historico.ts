/**
 * Saldo histórico por cuenta (Wallet espejo, tanda T7). Contrato de GET /api/cochinito/saldo-historico.
 * Solo lectura. Espejo en backend/src/utils/saldo-historico.ts (cálculo) y backend/src/services/saldo-historico-service.ts.
 *
 * Parámetros: desde, hasta (YYYY-MM-DD, desde <= hasta, máximo 367 días contando ambos extremos),
 * bancas (opcional, ids separados por coma; omitida = todas las que el usuario puede ver),
 * incluirArchivadas (opcional, 'true'; por omisión las archivadas no entran salvo que vengan en `bancas`),
 * puntos (opcional, hasta 60 días YYYY-MM-DD separados por coma): devuelve SOLO esos días en `dias` y en cada serie, en UNA
 * petición. Con `puntos` no hacen falta desde/hasta (el rango se deduce del primer y último punto; si vienen, se ignoran).
 * La variación es contra el cierre del día anterior al primer punto (para una base distinta, incluirla como punto).
 * La respuesta se guarda en caché ~30 s por usuario, permisos y parámetros: un movimiento recién registrado puede tardar
 * hasta ese tiempo en reflejarse.
 *
 * Reglas del cálculo (las mismas que la función SQL reconciliar_saldo_banca):
 *  - cuentan solo movimientos vigentes (no anulados);
 *  - ingreso suma y egreso resta en banca_origen_id; la transferencia resta `monto` en el origen;
 *  - el destino de una transferencia recibe coalesce(monto_destino, monto), salvo mesa de cambio
 *    en_proceso (nada) y parcial (solo mesa_monto_cobrado);
 *  - el saldo de un día es el saldo AL CIERRE de ese día.
 * El último punto de cada cuenta es igual a bancas.saldo cuando `hasta` alcanza la fecha del último movimiento
 * (y el usuario no tiene proveedores ocultos que excluir); `diferenciaConSaldoActual` lo deja verificable.
 *
 * Movimientos ocultos (proveedores ocultos): para quien no los ve (`ocultaMovimientos: true`) la serie se calcula SIN
 * ellos y por diseño no cuadra con bancas.saldo; para que la diferencia no revele su neto, en ese caso
 * `saldoActual` es el último punto de la serie (saldo visible, nunca bancas.saldo) y `diferenciaConSaldoActual` es null.
 *
 * Moneda: `saldo` en la moneda nativa de la cuenta; `saldoUsd` en USD. En cuentas en bolívares usa la tasa de
 * cada día de tasas_cambio (última captura <= fin del día en Caracas, preferida Binance y si no BCV). Si la
 * última captura no es de ese mismo día, el punto lleva `sinTasaDelDia: true`; si no existe ninguna, `saldoUsd` es
 * null. Nunca se inventa una tasa. Monedas distintas de USD y VES no se convierten (`saldoUsd: null`).
 */

export interface PuntoSaldoCuenta {
  /** Día YYYY-MM-DD. */
  fecha: string;
  /** Saldo al cierre del día, en la moneda de la cuenta. */
  saldo: number;
  /** Equivalente en USD con la tasa del día; null si no se puede convertir. */
  saldoUsd: number | null;
  /** Solo en cuentas en bolívares: la tasa usada no es de ese día (es una anterior) o no hay ninguna. */
  sinTasaDelDia?: true;
  /** Solo en cuentas en bolívares con tasa: de dónde salió (Binance si tiene <= 3 días; si no, BCV). */
  fuenteTasa?: 'binance' | 'bcv';
}

/** Variación "vs período anterior": (actual - base) / |base|; base = cierre del día anterior a `desde`. */
export interface VariacionSaldo {
  /** Día de la base (desde - 1 día). */
  fechaBase: string;
  base: number;
  actual: number;
  /** Porcentaje sin redondear (p. ej. -11.4); null si la base es 0 (la pantalla muestra "---"). */
  porcentaje: number | null;
}

export interface CuentaSaldoHistorico {
  bancaId: string;
  nombre: string;
  moneda: string;
  archivada: boolean;
  /** bancas.saldo hoy; si `ocultaMovimientos`, el último punto de la serie (saldo visible para este usuario). */
  saldoActual: number;
  /** Último punto menos bancas.saldo (0 = cuadra); null cuando `ocultaMovimientos` (no se puede revelar el neto oculto). */
  diferenciaConSaldoActual: number | null;
  /** Un punto por día de `dias`, en el mismo orden. */
  serie: PuntoSaldoCuenta[];
  /** Variación en moneda nativa. */
  variacion: VariacionSaldo;
  /** Variación en USD (con la tasa de cada extremo); null si falta la conversión en algún extremo. */
  variacionUsd: VariacionSaldo | null;
}

export interface PuntoSaldoTotal {
  fecha: string;
  /** Suma en USD de las cuentas convertibles. */
  saldoUsd: number;
  /** Alguna cuenta en bolívares usó una tasa que no es del día. */
  sinTasaDelDia?: true;
  /** Cuentas que no se pudieron convertir a USD este día y quedan fuera de la suma. */
  cuentasSinConversion?: number;
}

export interface SaldoHistorico {
  /** true si esta petición no ve los movimientos de proveedores ocultos: la serie no cuadra con bancas.saldo por diseño. */
  ocultaMovimientos: boolean;
  /** true si falló o faltó la lectura de tasas y hay cuentas en bolívares sin convertir (ver cuentasSinConversion). */
  tasasNoDisponibles: boolean;
  desde: string;
  hasta: string;
  /** Todos los días del rango, ascendente. */
  dias: string[];
  cuentas: CuentaSaldoHistorico[];
  total: {
    serie: PuntoSaldoTotal[];
    /** null si en la base o en el último día hay cuentas sin convertir (la comparación no sería homogénea). */
    variacion: VariacionSaldo | null;
  };
}
