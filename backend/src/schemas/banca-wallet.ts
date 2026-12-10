import { z } from 'zod';
import { actualizarBancaSchema, crearBancaSchema } from './cochinito.js';
import { clienteOperacionCampos } from './cliente-operacion.js';

/** Espejo de shared/types/banca-wallet.ts (el backend no importa valores de shared; un test compara las dos listas). */
export const TIPOS_WALLET = [
  'cuenta_general', 'efectivo', 'cuenta_corriente', 'tarjeta_credito', 'cuenta_ahorros',
  'bono', 'seguro', 'inversion', 'prestamo', 'hipoteca',
] as const;
export type TipoWallet = (typeof TIPOS_WALLET)[number];

/** Tope de un umbral o de un saldo objetivo: coincide con el rango sano de numeric(18,2) y evita cifras absurdas. */
export const TOPE_MONTO_CUENTA = 1_000_000_000_000;
export const MAX_NUMERO_CUENTA = 40;
export const MAX_MOTIVO_AJUSTE = 150;
export const MIN_MOTIVO_AJUSTE = 3;
const MENSAJE_MINIMO_MAYOR = 'El saldo mínimo debe ser menor que el saldo máximo.';

const redondear2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

const tipoWalletSchema = z.enum(TIPOS_WALLET).nullable().optional();

const numeroCuentaSchema = z
  .string()
  .trim()
  .max(MAX_NUMERO_CUENTA, `El número de cuenta admite hasta ${MAX_NUMERO_CUENTA} caracteres.`)
  .nullable()
  .optional()
  .transform(v => (v === undefined ? undefined : v && v.length > 0 ? v : null));

/** Umbral de aviso: null = apagado. Se redondea a centavos. */
const umbralSchema = z
  .number({ error: 'El valor debe ser un número.' })
  .finite('El valor debe ser un número.')
  .min(-TOPE_MONTO_CUENTA, 'El valor es demasiado grande.')
  .max(TOPE_MONTO_CUENTA, 'El valor es demasiado grande.')
  .transform(redondear2)
  .nullable()
  .optional();

const camposWallet = {
  tipoWallet: tipoWalletSchema,
  numeroCuenta: numeroCuentaSchema,
  saldoMinimo: umbralSchema,
  saldoMaximo: umbralSchema,
};

type ConUmbrales = { saldoMinimo?: number | null; saldoMaximo?: number | null };

/** Con los dos umbrales encendidos, el mínimo debe quedar por debajo del máximo. */
function umbralesCoherentes(v: ConUmbrales): boolean {
  return v.saldoMinimo == null || v.saldoMaximo == null || v.saldoMinimo < v.saldoMaximo;
}

export const crearBancaWalletSchema = crearBancaSchema
  .extend(camposWallet)
  .refine(umbralesCoherentes, { message: MENSAJE_MINIMO_MAYOR, path: ['saldoMinimo'] });

export const actualizarBancaWalletSchema = actualizarBancaSchema
  .extend(camposWallet)
  .refine(umbralesCoherentes, { message: MENSAJE_MINIMO_MAYOR, path: ['saldoMinimo'] });

export type CrearBancaWalletInput = z.infer<typeof crearBancaWalletSchema>;
export type ActualizarBancaWalletInput = z.infer<typeof actualizarBancaWalletSchema>;

/**
 * "Ajustar saldo" (D-07 b): la persona escribe el saldo CORRECTO; el servidor calcula la diferencia contra el saldo real
 * y crea un ingreso o egreso con categoría "Ajuste de saldo". `saldoActual` es el saldo que la persona vio: si ya
 * cambió, se rechaza para no ajustar contra una cifra distinta. El motivo es obligatorio y queda auditado.
 */
export const ajustarSaldoSchema = z.object({
  saldoObjetivo: z.number({ error: 'El saldo debe ser un número.' })
    .finite('El saldo debe ser un número.')
    // El signo se decide en el servicio según el tipo de cuenta (solo las de deuda admiten negativo).
    .min(-TOPE_MONTO_CUENTA, 'El saldo es demasiado grande.')
    .max(TOPE_MONTO_CUENTA, 'El saldo es demasiado grande.'),
  saldoActual: z.number({ error: 'El saldo actual debe ser un número.' }).finite('El saldo actual debe ser un número.'),
  motivo: z.string().trim()
    .min(MIN_MOTIVO_AJUSTE, 'Escribe el motivo del ajuste.')
    .max(MAX_MOTIVO_AJUSTE, `El motivo admite hasta ${MAX_MOTIVO_AJUSTE} caracteres.`),
  ...clienteOperacionCampos,
});
export type AjustarSaldoInput = z.infer<typeof ajustarSaldoSchema>;

/** Orden global de las cuentas (D-11 b): ids en el orden nuevo, sin repetir. */
export const ordenCuentasSchema = z.object({
  ids: z.array(z.string().uuid('Cuenta inválida.')).min(1, 'Indica al menos una cuenta.').max(500, 'Demasiadas cuentas.'),
}).refine(v => new Set(v.ids).size === v.ids.length, { message: 'Hay cuentas repetidas en el orden.', path: ['ids'] });
export type OrdenCuentasInput = z.infer<typeof ordenCuentasSchema>;
