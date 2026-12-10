import type { AsignacionMovimiento } from '@shared/types/entidades-wallet.js';

/**
 * Aviso interno «se acaba de asignar una persona»: lo dispara el servicio cuando el servidor confirma una asignación y lo escucha
 * Registros para mostrar el chip al instante, aunque su lectura de la lista haya llegado ANTES de que se guardara la asignación
 * (el formulario "+" asigna sin esperar y recarga la lista al cerrarse).
 */
export const EVENTO_ASIGNACIONES = 'wallet:personas-asignadas';

export function avisarAsignaciones(asignaciones: readonly AsignacionMovimiento[]): void {
  if (typeof window === 'undefined' || asignaciones.length === 0) return;
  window.dispatchEvent(new CustomEvent<readonly AsignacionMovimiento[]>(EVENTO_ASIGNACIONES, { detail: asignaciones }));
}

/** Se suscribe a los avisos; devuelve la función que cancela la suscripción. */
export function escucharAsignaciones(alRecibir: (a: readonly AsignacionMovimiento[]) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const manejador = (e: Event) => alRecibir((e as CustomEvent<readonly AsignacionMovimiento[]>).detail);
  window.addEventListener(EVENTO_ASIGNACIONES, manejador);
  return () => window.removeEventListener(EVENTO_ASIGNACIONES, manejador);
}
