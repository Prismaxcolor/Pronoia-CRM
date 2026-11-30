/**
 * Reglas puras de "Ajustar saldo" (D-07 b). TOCA DINERO. Sin BD: el servicio lee la cuenta, esto decide qué movimiento
 * (ingreso o egreso) lleva el saldo real al saldo objetivo, y rechaza todo lo que no debe ajustarse.
 *
 * Todo se compara en CENTAVOS enteros para que 0.1 + 0.2 y similares no produzcan diferencias fantasma.
 */

export const NOMBRE_CATEGORIA_AJUSTE_SALDO = 'Ajuste de saldo';
export const PREFIJO_DESCRIPCION_AJUSTE = 'Ajuste de saldo: ';

export const MENSAJE_AJUSTE_ARCHIVADA = 'La cuenta está archivada: restáurala antes de ajustar su saldo.';
export const MENSAJE_AJUSTE_SIN_DIFERENCIA = 'La cuenta ya tiene ese saldo: no hay nada que ajustar.';
export const MENSAJE_AJUSTE_SALDO_CAMBIO = 'El saldo de la cuenta cambió mientras lo ajustabas. Actualiza la pantalla y vuelve a intentarlo.';
export const MENSAJE_AJUSTE_NEGATIVO = 'El saldo de esta cuenta no puede quedar negativo (solo tarjeta de crédito, préstamo e hipoteca admiten saldo negativo).';

/**
 * Tipos de cuenta de DEUDA: son los únicos que pueden quedar con saldo negativo tras un ajuste (decisión por defecto,
 * pendiente de confirmar por Julio). Espejo de la función SQL y de frontend/src/features/wallet/wallet-tipos-cuenta.ts.
 */
export const TIPOS_WALLET_DEUDA = ['tarjeta_credito', 'prestamo', 'hipoteca'] as const;
export const permiteSaldoNegativo = (tipoWallet: string | null | undefined): boolean =>
  typeof tipoWallet === 'string' && (TIPOS_WALLET_DEUDA as readonly string[]).includes(tipoWallet);
export const MENSAJE_AJUSTE_DECIMALES = 'El saldo admite como máximo 2 decimales.';
export const MENSAJE_AJUSTE_ID_REUSADO = 'Ese identificador de operación ya se usó para un ajuste con otro saldo. Actualiza la pantalla e inténtalo de nuevo.';
export const MENSAJE_SOLO_ADMIN_AJUSTE_SALDO = 'Solo un superadmin puede ajustar el saldo de una cuenta.';
export const MENSAJE_AJUSTE_INVALIDO = 'El saldo indicado no es un número válido.';

export const aCentavos = (n: number): number => Math.round((n + Number.EPSILON) * 100);
export const deCentavos = (c: number): number => c / 100;

export interface EntradaAjuste {
  /** Saldo real de la cuenta, leído de la BD. */
  saldoActual: number;
  /** Saldo que la persona vio al escribir el ajuste (anti-carrera). */
  saldoEsperado: number;
  /** Saldo correcto que la persona escribió. */
  saldoObjetivo: number;
  archivada: boolean;
  /** true si el tipo de cuenta admite saldo negativo (tarjeta de crédito, préstamo, hipoteca). */
  permiteNegativo?: boolean;
}

export type PlanAjuste =
  | { ok: true; tipo: 'ingreso' | 'egreso'; monto: number; saldoAntes: number; saldoDespues: number }
  | { ok: false; codigo: 400 | 409; error: string };

const rechazo = (codigo: 400 | 409, error: string): PlanAjuste => ({ ok: false, codigo, error });

/** true si el número tiene más de 2 decimales reales (tolera el ruido de coma flotante). */
export function tieneMasDeDosDecimales(n: number): boolean {
  return Math.abs(n * 100 - Math.round(n * 100)) > 1e-6;
}

/** Decide el movimiento del ajuste o el motivo del rechazo. No muta nada. */
export function planificarAjusteSaldo(e: EntradaAjuste): PlanAjuste {
  const numeros = [e.saldoActual, e.saldoEsperado, e.saldoObjetivo];
  if (numeros.some(n => typeof n !== 'number' || !Number.isFinite(n))) return rechazo(400, MENSAJE_AJUSTE_INVALIDO);
  if (tieneMasDeDosDecimales(e.saldoObjetivo)) return rechazo(400, MENSAJE_AJUSTE_DECIMALES);
  const objetivo = aCentavos(e.saldoObjetivo);
  if (objetivo < 0 && !e.permiteNegativo) return rechazo(400, MENSAJE_AJUSTE_NEGATIVO);
  if (e.archivada) return rechazo(409, MENSAJE_AJUSTE_ARCHIVADA);
  const actual = aCentavos(e.saldoActual);
  if (aCentavos(e.saldoEsperado) !== actual) return rechazo(409, MENSAJE_AJUSTE_SALDO_CAMBIO);
  const diferencia = objetivo - actual;
  if (diferencia === 0) return rechazo(409, MENSAJE_AJUSTE_SIN_DIFERENCIA);
  return {
    ok: true,
    tipo: diferencia > 0 ? 'ingreso' : 'egreso',
    monto: deCentavos(Math.abs(diferencia)),
    saldoAntes: deCentavos(actual),
    saldoDespues: deCentavos(objetivo),
  };
}

/** Texto del movimiento: el motivo ya recortado va tras el prefijo (cabe en los 200 caracteres de `descripcion`). */
export function descripcionDeAjuste(motivo: string): string {
  return `${PREFIJO_DESCRIPCION_AJUSTE}${motivo.trim()}`;
}

/** ¿El saldo que quedó en la BD coincide con el objetivo (a centavos)? */
export const saldoCoincide = (saldoFinal: number, objetivo: number): boolean => aCentavos(saldoFinal) === aCentavos(objetivo);

/** ¿El objetivo guardado en una operación repetida es el mismo que trae la nueva petición (a centavos)? */
export const mismoObjetivo = (guardado: unknown, pedido: number): boolean =>
  typeof guardado === 'number' && Number.isFinite(guardado) && aCentavos(guardado) === aCentavos(pedido);
