/** Lógica pura del diálogo "Ajustar saldo" (D-07 b), sin React. El servidor vuelve a calcular y validar todo: esto solo da la
 *  vista previa y evita enviar lo que se sabe inválido. TOCA DINERO; se prueba en backend/tests/wallet-cuentas-ajuste.test.ts. */
import { parsearNumero } from './wallet-tipos-cuenta';

export const MOTIVO_MINIMO = 3;
export const MOTIVO_MAXIMO = 150;
const TOPE_SALDO = 1_000_000_000_000;

const aCentavos = (n: number): number => Math.round((n + Number.EPSILON) * 100);

export type VistaAjuste =
  | { ok: true; tipo: 'ingreso' | 'egreso'; monto: number; objetivo: number }
  | { ok: false; error: string };

/** Qué movimiento crearía el ajuste para llevar `saldoActual` al saldo escrito. */
/** `permiteNegativo`: solo las cuentas de deuda (tarjeta de crédito, préstamo, hipoteca) pueden quedar en negativo. */
export function vistaPreviaAjuste(saldoActual: number, objetivoTexto: string, permiteNegativo = false): VistaAjuste {
  const objetivo = parsearNumero(objetivoTexto);
  if (objetivo === null) return { ok: false, error: 'Escribe el saldo correcto.' };
  if (Math.abs(objetivo * 100 - Math.round(objetivo * 100)) > 1e-6) return { ok: false, error: 'El saldo admite como máximo 2 decimales.' };
  if (objetivo < 0 && !permiteNegativo) return { ok: false, error: 'El saldo de esta cuenta no puede quedar negativo (solo tarjeta de crédito, préstamo e hipoteca admiten saldo negativo).' };
  if (Math.abs(objetivo) > TOPE_SALDO) return { ok: false, error: 'El saldo es demasiado grande.' };
  const diferencia = aCentavos(objetivo) - aCentavos(saldoActual);
  if (diferencia === 0) return { ok: false, error: 'La cuenta ya tiene ese saldo: no hay nada que ajustar.' };
  return { ok: true, tipo: diferencia > 0 ? 'ingreso' : 'egreso', monto: Math.abs(diferencia) / 100, objetivo: aCentavos(objetivo) / 100 };
}

/** Motivo válido (3 a 150 caracteres sin contar espacios de los bordes); si no, el mensaje a mostrar. */
export function errorDeMotivo(motivo: string): string | null {
  const m = motivo.trim();
  if (m.length < MOTIVO_MINIMO) return 'Escribe el motivo del ajuste.';
  if (m.length > MOTIVO_MAXIMO) return `El motivo admite hasta ${MOTIVO_MAXIMO} caracteres.`;
  return null;
}

/** Texto de la vista previa: "Se registrará un ingreso de $5,00." */
export function textoVistaPrevia(v: Extract<VistaAjuste, { ok: true }>, formatear: (n: number) => string): string {
  return `Se registrará ${v.tipo === 'ingreso' ? 'un ingreso' : 'un egreso'} de ${formatear(v.monto)} con la categoría "Ajuste de saldo".`;
}
