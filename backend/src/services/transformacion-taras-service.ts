import { supabaseAdmin } from '../config/supabase.js';
import { logger } from '../utils/logger.js';
import type { TaraDetallePublico } from '../utils/taras-detalle.js';
import {
  emparejarTarasConFilas,
  tarasDetalleDeSalidasBd,
  type FilaSalidaBd,
  type SalidaConTaras,
} from '../utils/transformacion-taras-salidas.js';

export const MENSAJE_TARAS_NO_GUARDADAS =
  'La transformación se completó, pero el desglose de taras no se pudo guardar (falta aplicar migration_transformacion_salida_taras_detalle.sql).';

const CODIGO_COLUMNA_AUSENTE = '42703';

type ErrorBd = { code?: string; message: string };

/** Columna taras_detalle inexistente (migración sin aplicar): código Postgres 42703 o mensaje equivalente. */
export function esColumnaAusente(error: ErrorBd): boolean {
  return error.code === CODIGO_COLUMNA_AUSENTE || /column .* does not exist/i.test(error.message);
}

/** Advertencia según el resultado del guardado: undefined si todo se guardó. */
export function mensajeTarasNoGuardadas(guardadas: number, fallidas: number, columnaAusente: boolean): string | undefined {
  if (fallidas === 0) return undefined;
  if (columnaAusente) return MENSAJE_TARAS_NO_GUARDADAS;
  const base = `La transformación se completó, pero no se pudo guardar el desglose de taras de ${fallidas} ${fallidas === 1 ? 'salida' : 'salidas'}`;
  return guardadas > 0 ? `${base} (se guardó el de ${guardadas}).` : `${base}.`;
}

/** Guarda el desglose de taras de las salidas recién completadas. Mejor esfuerzo, como la observación de
 *  cierre: la transformación ya está completa, así que un fallo solo devuelve una advertencia. Intenta
 *  guardar todas las salidas (un fallo no corta las demás). `tara` de cada salida no cambia. */
export async function guardarTarasSalidas(
  transformacionId: string,
  salidas: ReadonlyArray<SalidaConTaras>
): Promise<string | undefined> {
  const pedidas = salidas.filter(s => s.tarasDetalle && s.tarasDetalle.length > 0).length;
  if (pedidas === 0) return undefined;

  const { data, error } = await supabaseAdmin
    .from('transformacion_salida_detalle')
    .select('id, producto_id, lote_destino_id, peso_bruto, tara, created_at')
    .eq('transformacion_id', transformacionId);
  if (error) {
    registrarFalloTaras(transformacionId, error);
    return mensajeTarasNoGuardadas(0, pedidas, esColumnaAusente(error));
  }

  const asignaciones = emparejarTarasConFilas((data ?? []) as FilaSalidaBd[], salidas);
  let guardadas = 0;
  let columnaAusente = false;
  for (const a of asignaciones) {
    const { error: errorFila } = await supabaseAdmin
      .from('transformacion_salida_detalle')
      .update({ taras_detalle: a.tarasDetalle })
      .eq('id', a.id);
    if (!errorFila) { guardadas++; continue; }
    registrarFalloTaras(transformacionId, errorFila);
    columnaAusente = columnaAusente || esColumnaAusente(errorFila);
  }
  // Las salidas con desglose que no se pudieron emparejar con una fila también cuentan como no guardadas.
  return mensajeTarasNoGuardadas(guardadas, pedidas - guardadas, columnaAusente);
}

function registrarFalloTaras(transformacionId: string, error: ErrorBd): void {
  logger.warn({ evento: 'transformacion_taras_no_guardadas', transformacionId, code: error.code, mensaje: error.message });
}

/** Desglose de taras por id de salida. Tolerante: si la columna no existe (migración sin aplicar)
 *  o la lectura falla, devuelve vacío y la transformación se ve como antes. */
export async function leerTarasSalidas(transformacionId: string): Promise<Map<string, TaraDetallePublico[]>> {
  try {
    const { data, error } = await supabaseAdmin
      .from('transformacion_salida_detalle')
      .select('id, taras_detalle, tara')
      .eq('transformacion_id', transformacionId);
    if (error) {
      if (!esColumnaAusente(error)) logger.warn({ evento: 'transformacion_taras_no_leidas', transformacionId, code: error.code, mensaje: error.message });
      return new Map();
    }
    return tarasDetalleDeSalidasBd(data as Array<{ id: string; taras_detalle?: unknown; tara?: number | string | null }> | null);
  } catch (e) {
    logger.warn({ evento: 'transformacion_taras_no_leidas', transformacionId, mensaje: e instanceof Error ? e.message : String(e) });
    return new Map();
  }
}
