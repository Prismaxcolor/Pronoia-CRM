/**
 * Orden GLOBAL de las cuentas (D-11 b). Reglas puras, sin BD.
 *
 * El reacomodo al guardar (las cuentas indicadas ocupan solo las posiciones que ya tenían) lo hace la función SQL
 * `public.reordenar_bancas` en una sola sentencia atómica; aquí solo vive el orden con el que se LISTA.
 */

export interface CuentaOrdenable {
  id: string;
  /** Posición guardada; null o ausente = sin orden. */
  orden?: number | null;
  nombre: string;
}

/** Cuentas en el orden global vigente: primero las que tienen posición (de menor a mayor), luego las demás por nombre. No muta la entrada. */
export function ordenarCuentasGlobal<T extends CuentaOrdenable>(cuentas: readonly T[]): T[] {
  return [...cuentas].sort((a, b) => {
    const [pa, pb] = [a.orden ?? null, b.orden ?? null];
    if (pa === null && pb === null) return a.nombre.localeCompare(b.nombre, 'es');
    if (pa === null) return 1;
    if (pb === null) return -1;
    return pa - pb || a.nombre.localeCompare(b.nombre, 'es');
  });
}
