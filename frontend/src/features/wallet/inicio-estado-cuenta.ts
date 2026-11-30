/** Presentación de una cuenta según la selección global (lógica pura, sin React).
 *  Se prueba en backend/tests/wallet-seleccion-cuentas.test.ts. Solo presentación: no toca saldos. */

import type { EstadoCuentaSeleccion } from './wallet-prefs';
import type { ColorCuenta } from './wallet-cuentas-logica';

/** Gris con el que la app de Wallet pinta las cuentas que NO están seleccionadas. */
export const GRIS_NO_SELECCIONADA: ColorCuenta = { color: '#6F6F6F', textoOscuro: false };

/** Color del cuadro de la cuenta: el suyo si no hay selección o es una de las elegidas; gris si quedó fuera de la selección. */
export function colorSegunSeleccion(color: ColorCuenta, estado: EstadoCuentaSeleccion): ColorCuenta {
  return estado === 'gris' ? GRIS_NO_SELECCIONADA : color;
}

/** Texto accesible del botón-ojo de una cuenta. Dice qué hace (seleccionar), nunca "ocultar": el enmascarado es "Ocultar cantidades". */
export function etiquetaOjoCuenta(nombre: string, estado: EstadoCuentaSeleccion, modoMultiple: boolean): string {
  if (estado === 'seleccionada') return modoMultiple ? `Quitar ${nombre} de la selección` : `${nombre} está seleccionada`;
  return modoMultiple ? `Sumar ${nombre} a la selección` : `Seleccionar solo ${nombre}`;
}

export type ClaveAtajo = 'cuentas' | 'saldo' | 'tasas';

export interface AtajoInicio {
  clave: ClaveAtajo;
  etiqueta: string;
  to: string;
}

/** Chips del Inicio. De los seis de la app solo estos existen en Pronoia (Pagos planificados, Metas y Deudas están fuera de alcance). */
export const ATAJOS_INICIO: readonly AtajoInicio[] = [
  { clave: 'cuentas', etiqueta: 'Cuentas', to: '/wallet/cuentas' },
  { clave: 'saldo', etiqueta: 'Saldo', to: '/wallet/estadisticas?t=saldo' },
  { clave: 'tasas', etiqueta: 'Tipos de cambio', to: '/wallet/tasas' },
];
