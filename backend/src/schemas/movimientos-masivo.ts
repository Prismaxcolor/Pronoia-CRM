import { z } from 'zod';
import {
  MAX_LARGO_MOTIVO_MASIVO, MAX_LARGO_NOTA_MASIVA, MAX_MASIVO_CATEGORIA, MAX_MASIVO_POR_ITEM,
} from '../utils/movimientos-masivo.js';

/**
 * Cuerpos de las acciones masivas de Registros (T9). Todos son `strict`: no admiten llave de edición (la anulación
 * masiva es solo del superadmin, que no la necesita) ni montos, cuentas o fechas (nada contable cambia en masa).
 * Cada lote exige `clientRequestId`: un doble envío o un reintento no repite el lote.
 */

const clientRequestId = z.string().uuid('Identificador de operación inválido.');

/** Lista de ids única (sin repetidos, aunque cambien las mayúsculas), en minúsculas, entre 1 y `max`. */
function listaDeIds(max: number) {
  return z
    .array(z.string().uuid('Hay un identificador de registro inválido.'), { message: 'Envía la lista de registros.' })
    .min(1, 'Elige al menos un registro.')
    .max(max, `Máximo ${max} registros por lote.`)
    .transform(ids => ids.map(id => id.toLowerCase()))
    .refine(ids => new Set(ids).size === ids.length, 'Hay registros repetidos en la selección.');
}

export const anularMasivoSchema = z
  .object({
    clientRequestId,
    ids: listaDeIds(MAX_MASIVO_POR_ITEM),
    motivo: z.string().trim().min(1, 'El motivo de la anulación es obligatorio.').max(MAX_LARGO_MOTIVO_MASIVO),
  })
  .strict();
export type AnularMasivoInput = z.infer<typeof anularMasivoSchema>;

export const categoriaMasivaSchema = z
  .object({
    clientRequestId,
    ids: listaDeIds(MAX_MASIVO_CATEGORIA),
    /** null quita la categoría; no se puede omitir. */
    categoriaId: z.string().uuid('Categoría inválida.').nullable(),
  })
  .strict();
export type CategoriaMasivaInput = z.infer<typeof categoriaMasivaSchema>;

export const notaMasivaSchema = z
  .object({
    clientRequestId,
    ids: listaDeIds(MAX_MASIVO_POR_ITEM),
    nota: z.string().trim().min(1, 'Escribe la nota.').max(MAX_LARGO_NOTA_MASIVA),
  })
  .strict();
export type NotaMasivaInput = z.infer<typeof notaMasivaSchema>;
