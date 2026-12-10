import { z } from 'zod';

/** Días máximos del rango (contando ambos extremos): 366 de diferencia + 1, un año bisiesto completo más el día de hoy. */
export const MAX_DIAS_SALDO_HISTORICO = 367;
const MAX_CUENTAS = 200;
const MS_POR_DIA = 86_400_000;

const esDiaReal = (d: string): boolean => {
  const ms = Date.parse(`${d}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === d;
};

const fechaSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (YYYY-MM-DD).')
  .refine(esDiaReal, 'Fecha inválida (YYYY-MM-DD).');

const listaCuentas = z
  .string()
  .optional()
  .transform(v => (v ? [...new Set(v.split(',').map(x => x.trim()).filter(Boolean))] : []))
  .pipe(z.array(z.string().uuid('Cuenta inválida.')).max(MAX_CUENTAS, 'Demasiadas cuentas.'));

const MAX_PUNTOS = 60;

const listaPuntos = z
  .string()
  .optional()
  .transform(v => (v ? [...new Set(v.split(',').map(x => x.trim()).filter(Boolean))].sort() : []))
  .pipe(z.array(fechaSchema).max(MAX_PUNTOS, `Máximo ${MAX_PUNTOS} puntos.`));

const diasEntre = (desde: string, hasta: string): number =>
  Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / MS_POR_DIA) + 1;

/**
 * GET /api/cochinito/saldo-historico?desde=&hasta=&bancas=a,b&incluirArchivadas=true&puntos=f1,f2
 * Con `puntos` el rango se deduce de ellos (desde/hasta se ignoran) y la respuesta trae solo esos días.
 */
export const filtroSaldoHistoricoSchema = z
  .object({
    desde: fechaSchema.optional(),
    hasta: fechaSchema.optional(),
    bancas: listaCuentas,
    incluirArchivadas: z.enum(['true', 'false']).optional().transform(v => v === 'true'),
    puntos: listaPuntos,
  })
  .superRefine((d, ctx) => {
    const conPuntos = d.puntos.length > 0;
    if (!conPuntos && (!d.desde || !d.hasta)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['desde'], message: 'Indica "desde" y "hasta" (o "puntos").' });
      return;
    }
    const desde = conPuntos ? d.puntos[0] : d.desde as string;
    const hasta = conPuntos ? d.puntos[d.puntos.length - 1] : d.hasta as string;
    if (desde > hasta) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['desde'], message: 'La fecha "desde" no puede ser posterior a "hasta".' });
    } else if (diasEntre(desde, hasta) > MAX_DIAS_SALDO_HISTORICO) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['hasta'], message: `El rango puede abarcar como máximo ${MAX_DIAS_SALDO_HISTORICO} días.` });
    }
  })
  .transform(d => ({
    desde: d.puntos[0] ?? d.desde ?? '',
    hasta: d.puntos[d.puntos.length - 1] ?? d.hasta ?? '',
    bancas: d.bancas,
    incluirArchivadas: d.incluirArchivadas,
    puntos: d.puntos.length > 0 ? d.puntos : undefined,
  }));

export type FiltroSaldoHistorico = z.output<typeof filtroSaldoHistoricoSchema>;
