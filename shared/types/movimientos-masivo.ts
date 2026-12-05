/**
 * Acciones masivas sobre movimientos de Registros (T9, fase 1). Espejo de backend/src/utils/movimientos-masivo.ts
 * (el backend no importa valores de shared; un test compara los topes).
 *
 * Reglas: nunca cambia montos, cuentas ni fechas en masa; "Anular" es siempre una anulación con motivo (nunca se borra)
 * y solo la hace un superadmin (la llave de edición es de un solo uso por documento). Cada movimiento se evalúa y se
 * aplica por separado y la respuesta dice cuáles se aplicaron y cuáles se rechazaron, y por qué.
 */

/** Tope por llamada de anulación o nota (cada uno se escribe con su propia función de la base). */
export const MAX_MASIVO_POR_ITEM = 10;
/** Tope por llamada de cambio de categoría. */
export const MAX_MASIVO_CATEGORIA = 50;
/** Tope de registros que se pueden elegir para anular o cambiar la nota (el cliente los envía en varias llamadas). */
export const MAX_SELECCION_MASIVA = 100;
/** Tope de registros que se pueden elegir para cambiar la categoría. */
export const MAX_SELECCION_CATEGORIA = 300;
/** Largo máximo de la nota (igual que el concepto de un movimiento). */
export const MAX_LARGO_NOTA_MASIVA = 200;
/** Largo máximo del motivo de anulación (igual que la anulación individual). */
export const MAX_LARGO_MOTIVO_MASIVO = 300;

export type OperacionMasiva = 'anular' | 'categoria' | 'nota';

export interface ResultadoItemMasivo {
  id: string;
  estado: 'aplicado' | 'rechazado';
  /** Por qué se rechazó (null si se aplicó). */
  motivo: string | null;
  /** Código HTTP equivalente del rechazo (404, 403, 409...). */
  codigo: number | null;
  /** El cambio se aplicó, pero algo secundario falló (p. ej. no quedó en el historial de ediciones). */
  advertencia?: string;
}

export interface RespuestaMasiva {
  operacion: OperacionMasiva;
  solicitados: number;
  aplicados: number;
  rechazados: number;
  resultados: ResultadoItemMasivo[];
  advertencia?: string;
}

export interface CuerpoAnularMasivo { clientRequestId: string; ids: string[]; motivo: string }
export interface CuerpoCategoriaMasiva { clientRequestId: string; ids: string[]; categoriaId: string | null }
export interface CuerpoNotaMasiva { clientRequestId: string; ids: string[]; nota: string }
