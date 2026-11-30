/**
 * Lógica pura de la bandeja "Sin identificar" (sin React ni red): estado de la pantalla, tandas de 10 tarjetas, orden,
 * atajos de teclado y mensajes. Solo mueve etiquetas: nunca dinero. Se prueba en backend/tests/wallet-etiquetas-logica.test.ts.
 */
import type { ItemColaSinIdentificar, SugerenciaEntidad } from '@shared/types/entidades-wallet.js';
import { agruparSugerencias } from './etiquetas-logica';

/** Tarjetas por tanda (diseño 3.4): la bandeja no abruma con cientos de pendientes a la vez. */
export const TAMANO_TANDA = 10;
/** Un pendiente de más de 24 h ya merece un aviso en Registros. */
export const HORAS_AVISO_PENDIENTE = 24;
const MS_HORA = 3_600_000;

export type EstadoBandeja = 'cargando' | 'error' | 'vacio' | 'lista';

export function estadoDeBandeja(e: { cargando: boolean; error: string | null; items: readonly unknown[] }): EstadoBandeja {
  if (e.cargando && e.items.length === 0) return 'cargando';
  if (e.error && e.items.length === 0) return 'error';
  return e.items.length === 0 ? 'vacio' : 'lista';
}

/** Quita una tarjeta resuelta (sin mutar la lista). */
export function quitarItem<T extends ItemColaSinIdentificar>(items: readonly T[], movimientoId: string): T[] {
  return items.filter(i => i.movimiento.id !== movimientoId);
}

/** Suma una tanda nueva a la lista sin repetir tarjetas (la bandeja cambia mientras se trabaja). */
export function anexarTanda<T extends ItemColaSinIdentificar>(actuales: readonly T[], nuevas: readonly T[]): T[] {
  const vistos = new Set(actuales.map(i => i.movimiento.id));
  return [...actuales, ...nuevas.filter(i => !vistos.has(i.movimiento.id))];
}

export type OrdenBandeja = 'reciente' | 'monto';

/** "Más reciente primero" respeta el orden del servidor; "monto" ordena de mayor a menor por importe absoluto. */
export function ordenarItems<T extends ItemColaSinIdentificar>(items: readonly T[], orden: OrdenBandeja): T[] {
  if (orden === 'reciente') return [...items];
  return [...items].sort((a, b) => Math.abs(b.movimiento.monto) - Math.abs(a.movimiento.monto));
}

/** Hay más tarjetas en el servidor que las ya cargadas. */
export const hayMasTarjetas = (cargadas: number, total: number): boolean => cargadas < total;

export type DecisionTarjeta =
  | { tipo: 'persona'; entidadId: string; nombre: string }
  | { tipo: 'no_aplica' }
  | { tipo: 'omitir' };

/** Atajos: 1 a 3 eligen la sugerencia correspondiente, N = "No aplica". Cualquier otra tecla (o con Ctrl/Alt/Meta) no hace nada. */
export function decisionDeTecla(
  tecla: string, sugerencias: readonly SugerenciaEntidad[], modificadores = false,
): DecisionTarjeta | null {
  if (modificadores) return null;
  if (tecla === 'n' || tecla === 'N') return { tipo: 'no_aplica' };
  if (!/^[1-3]$/.test(tecla)) return null;
  const s = agruparSugerencias(sugerencias).personas[Number(tecla) - 1];
  return s?.entidadId ? { tipo: 'persona', entidadId: s.entidadId, nombre: s.nombre } : null;
}

/** ¿Un atajo de teclado debe ignorarse porque quien escribe está en un campo de texto? */
export function escribiendoEnCampo(etiqueta: string | undefined, editable: boolean): boolean {
  return editable || ['INPUT', 'TEXTAREA', 'SELECT'].includes((etiqueta ?? '').toUpperCase());
}

export function textoPendientes(total: number): string {
  if (total === 0) return 'Todo identificado';
  return total === 1 ? '1 movimiento sin persona' : `${total} movimientos sin persona`;
}

/** Cuántas tarjetas llevan más de 24 h esperando (para el aviso discreto de Registros). */
export function contarAntiguos(items: readonly ItemColaSinIdentificar[], ahoraMs: number): number {
  return items.filter(i => {
    const t = Date.parse(i.creadoEn);
    return Number.isFinite(t) && ahoraMs - t > HORAS_AVISO_PENDIENTE * MS_HORA;
  }).length;
}

export const MENSAJE_MIGRACION_PENDIENTE = 'Las etiquetas por persona aún no están habilitadas. Avisa a quien administra el sistema.';

/** Mensaje claro para el usuario según el fallo; nunca muestra detalles internos. */
export function mensajeDeFallo(status: number | undefined, mensaje: string): string {
  if (status === 503) return MENSAJE_MIGRACION_PENDIENTE;
  if (status === 403) return 'No tienes permiso para esta acción.';
  if (status === 404) return 'Ese movimiento ya no está disponible. Actualiza la lista.';
  if (status === 429) return 'Demasiadas acciones seguidas. Espera un momento.';
  return mensaje !== '' && status !== undefined && status < 500 ? mensaje : 'No se pudo guardar. Intenta de nuevo.';
}
