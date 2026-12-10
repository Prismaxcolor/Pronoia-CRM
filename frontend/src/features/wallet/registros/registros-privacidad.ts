/** Privacidad de Registros (lógica pura). Se prueba en backend/tests/wallet-registros-patas.test.ts y
 *  backend/tests/wallet-registros-correcciones.test.ts.
 *  Decisión (D-04): el único enmascarado de montos es "Ocultar cantidades" (global). El enmascarado por cuenta
 *  (`cuentasOcultas`) se retiró: el ojo de cada cuenta ahora es el selector global. Los importes escritos dentro de la
 *  descripción se enmascaran igual que el monto de la fila. */

import { MONTO_OCULTO } from '../wallet-grupos';
import type { PrefsLectura } from '../wallet-prefs';

/** El texto del monto, o el enmascarado si se ocultan todas las cantidades. */
export function enmascararSiOculto(texto: string, ocultarCantidades: boolean): string {
  return ocultarCantidades ? MONTO_OCULTO : texto;
}

const NUMERO = String.raw`\d[\d.,]*\d|\d`;
const CODIGO_MONEDA = String.raw`(?:USD|VEF|VES|Bs)(?![\p{L}\d])`;
const ANTES = String.raw`(?:US\$|\$|(?<![\p{L}\d])(?:USD|VEF|VES|Bs)(?![\p{L}\d])\.?)\s*(?:${NUMERO})`;
const DESPUES = String.raw`(?<![\d.,])(?:${NUMERO})\s*(?:\$|(?<![\p{L}])${CODIGO_MONEDA})`;
const PATRON_IMPORTE = new RegExp(`${ANTES}|${DESPUES}`, 'giu');

/** Reemplaza los importes con símbolo o moneda ($, US$, USD, Bs, Bs., VEF, VES; delante o detrás) por el texto enmascarado.
 *  Números sueltos (facturas "C-0068", "#35", fechas) no se tocan. */
export function enmascararImportesEnTexto(texto: string): string {
  return texto.replace(PATRON_IMPORTE, MONTO_OCULTO);
}

/** Texto libre (descripción, nota) con sus importes enmascarados cuando corresponde. */
export function textoLibreSegunPrivacidad(texto: string, ocultar: boolean): string {
  return ocultar ? enmascararImportesEnTexto(texto) : texto;
}

/** ¿Se enmascaran los montos de este movimiento? Solo con "Ocultar cantidades". */
export function movimientoConMontoOculto(prefs: PrefsLectura): boolean {
  return prefs.ocultarCantidades;
}
