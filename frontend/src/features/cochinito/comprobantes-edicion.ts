import type { FotoLocal } from '../../lib/foto-picker';

/**
 * ¿Las imágenes elegidas en el formulario de edición difieren de las que tenía el movimiento?
 * Hay cambio si se agregó una foto nueva, se quitó alguna o cambió la lista de las ya guardadas.
 */
export function comprobantesCambiaron(originales: readonly string[], fotos: readonly FotoLocal[]): boolean {
  if (fotos.some(f => f.tipo === 'nueva')) return true;
  const actuales = fotos.flatMap(f => (f.tipo === 'existente' ? [f.url] : []));
  return actuales.length !== originales.length || actuales.some((url, i) => url !== originales[i]);
}

export const MENSAJE_IMAGENES_BLOQUEADAS =
  'No puedes cambiar las imágenes porque este movimiento incluye una cuenta a la que no tienes acceso.';

/**
 * ¿Puede el usuario cambiar las imágenes del movimiento? El servidor enmascara los comprobantes (`[]`) a quien solo ve
 * una de las dos cuentas de una transferencia; guardar entonces reemplazaría la lista completa y perdería el vínculo
 * de las que no veía. Regla conservadora: en todo movimiento con cuenta destino hacen falta ambas cuentas visibles.
 */
export function imagenesEditables(
  m: { tipo: string; bancaOrigenId: string; bancaDestinoId: string | null },
  idsVisibles: readonly string[],
): boolean {
  if (m.tipo !== 'transferencia' && m.bancaDestinoId == null) return true;
  const visibles = new Set(idsVisibles);
  return visibles.has(m.bancaOrigenId) && m.bancaDestinoId != null && visibles.has(m.bancaDestinoId);
}
