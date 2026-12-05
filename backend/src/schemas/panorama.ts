import { z } from 'zod';

const VALOR_MAXIMO_USD = 999_999_999_999;
/** Margen de un día por la diferencia de zona horaria entre el navegador y el servidor. */
const MARGEN_FUTURO_MS = 24 * 60 * 60 * 1000;

const textoOpcional = (max: number) =>
  z.string().trim().max(max).optional().nullable().transform(v => (v && v.length > 0 ? v : null));

const nombreInversion = z.string().trim().min(1, 'El nombre es obligatorio.').max(120, 'El nombre es demasiado largo.');

/** BTC, ORO, XRP...: se guarda en mayúsculas; solo letras, números, espacio, punto, guion y guion bajo. */
const tipoActivo = z.string().trim().min(1, 'El tipo de activo es obligatorio.').max(20, 'El tipo de activo es demasiado largo.')
  .transform(v => v.toUpperCase())
  .refine(v => /^[A-Z0-9][A-Z0-9 ._-]*$/.test(v), 'El tipo de activo solo admite letras, números, espacio, punto y guiones.');

/** Valor manual en USD: finito, entre 0 y el máximo, redondeado a centavos. */
const valorUsd = z.number({ message: 'El valor en USD es obligatorio.' })
  .finite('El valor en USD no es válido.')
  .min(0, 'El valor no puede ser negativo.')
  .max(VALOR_MAXIMO_USD, 'El valor es demasiado grande.')
  .transform(v => Math.round((v + Number.EPSILON) * 100) / 100);

/** Fecha de negocio YYYY-MM-DD que existe en el calendario y no está en el futuro. */
export function esFechaValoracionValida(texto: string, ahoraMs: number = Date.now()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const [a, m, d] = texto.split('-').map(Number);
  const fecha = new Date(Date.UTC(a, m - 1, d));
  if (fecha.getUTCFullYear() !== a || fecha.getUTCMonth() !== m - 1 || fecha.getUTCDate() !== d) return false;
  return fecha.getTime() <= ahoraMs + MARGEN_FUTURO_MS;
}

const fechaValoracion = z.string().refine(v => esFechaValoracionValida(v), 'Fecha de valoración inválida (YYYY-MM-DD, no futura).');

export const crearInversionSchema = z.object({
  nombre: nombreInversion,
  tipoActivo,
  valorUsd,
  fechaValoracion,
  nota: textoOpcional(500),
});
export type CrearInversionInput = z.infer<typeof crearInversionSchema>;

/** Valor y fecha viajan juntos: una valoración sin su fecha no se puede leer después. */
export const actualizarInversionSchema = z.object({
  nombre: nombreInversion.optional(),
  tipoActivo: tipoActivo.optional(),
  valorUsd: valorUsd.optional(),
  fechaValoracion: fechaValoracion.optional(),
  nota: textoOpcional(500).optional(),
}).superRefine((d, ctx) => {
  if ((d.valorUsd === undefined) !== (d.fechaValoracion === undefined)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['fechaValoracion'], message: 'El valor y la fecha de valoración se envían juntos.' });
  }
  if (Object.values(d).every(v => v === undefined)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: [], message: 'No hay nada que actualizar.' });
  }
});
export type ActualizarInversionInput = z.infer<typeof actualizarInversionSchema>;
