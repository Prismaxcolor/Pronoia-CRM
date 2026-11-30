import { supabaseAdmin } from '../config/supabase.js';
import { logger } from '../utils/logger.js';
import { MENSAJE_ERROR_GENERICO, esMensajeDeNegocio } from '../utils/errores-bd.js';
import { esColumnaInexistente } from '../utils/migracion-pendiente.js';
import { esFuncionInexistente } from '../utils/transaccion-edicion.js';

/**
 * Orden GLOBAL de las cuentas (D-11 b): se guarda en `bancas.orden` y lo ven todos los usuarios y dispositivos.
 * Lo hace la función SQL `public.reordenar_bancas` (docs/migration_cuentas_tipos_orden_umbrales.sql) en UNA sentencia
 * atómica y serializada con un bloqueo consultivo: dos reordenamientos simultáneos no dejan posiciones repetidas.
 * Las cuentas indicadas se reacomodan solo en las posiciones que ya ocupaban (las que quien reordena no ve no se mueven).
 * Solo toca la columna `orden`: nunca saldos ni movimientos. Sin la migración responde 409 con el nombre del archivo.
 */

export const MENSAJE_ORDEN_PENDIENTE =
  'El orden global de las cuentas aún no está habilitado en la base de datos (falta aplicar migration_cuentas_tipos_orden_umbrales.sql).';

export type ResultadoOrden = { ids: string[] } | { error: string; codigo: 409 | 500 };

/** Guarda el orden indicado y devuelve SOLO los ids pedidos, en ese orden. */
export async function guardarOrdenCuentas(nuevoOrden: readonly string[]): Promise<ResultadoOrden> {
  const { data, error } = await supabaseAdmin.rpc('reordenar_bancas', { p_ids: [...nuevoOrden] });
  if (error) {
    if (esFuncionInexistente(error) || esColumnaInexistente(error, 'orden')) return { error: MENSAJE_ORDEN_PENDIENTE, codigo: 409 };
    if (error.code === '55P03') return { error: 'Otra operación tiene las cuentas ocupadas en este momento. Inténtalo de nuevo.', codigo: 409 };
    if (esMensajeDeNegocio(error)) return { error: error.message as string, codigo: 409 };
    logger.error({ evento: 'orden_cuentas_fallido', code: error.code, mensaje: error.message });
    return { error: MENSAJE_ERROR_GENERICO, codigo: 500 };
  }
  return { ids: Array.isArray(data) ? (data as string[]) : [...nuevoOrden] };
}
