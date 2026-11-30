import { bancaPermitida, mensajeDeEscritura, type AccesoBancas } from './banca-acceso.js';

/**
 * Acciones masivas sobre movimientos (T9). Lógica pura, sin BD. Espejo de shared/types/movimientos-masivo.ts
 * (el backend no importa valores de shared; un test compara los topes).
 */

/** Tope por LLAMADA de anulación o nota: cada movimiento se escribe con su propia función de la base y la función
 *  serverless es corta. El cliente divide selecciones mayores en varias llamadas, cada una con su clientRequestId. */
export const MAX_MASIVO_POR_ITEM = 10;
/** Tope por llamada de cambio de categoría: una sola sentencia (con respaldo por movimiento). */
export const MAX_MASIVO_CATEGORIA = 50;
export const MAX_LARGO_NOTA_MASIVA = 200;
export const MAX_LARGO_MOTIVO_MASIVO = 300;

export type OperacionMasiva = 'anular' | 'categoria' | 'nota';

export interface ResultadoItemMasivo {
  id: string;
  estado: 'aplicado' | 'rechazado';
  motivo: string | null;
  codigo: number | null;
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

export const aplicadoItem = (id: string, advertencia?: string): ResultadoItemMasivo =>
  ({ id, estado: 'aplicado', motivo: null, codigo: null, ...(advertencia ? { advertencia } : {}) });

export const rechazadoItem = (id: string, motivo: string, codigo: number): ResultadoItemMasivo =>
  ({ id, estado: 'rechazado', motivo, codigo });

/** Arma la respuesta de un lote. No muta `resultados`. */
export function armarRespuesta(operacion: OperacionMasiva, resultados: readonly ResultadoItemMasivo[]): RespuestaMasiva {
  const aplicados = resultados.filter(r => r.estado === 'aplicado').length;
  const sinHistorial = resultados.filter(r => r.advertencia).length;
  return {
    operacion,
    solicitados: resultados.length,
    aplicados,
    rechazados: resultados.length - aplicados,
    resultados: [...resultados],
    ...(sinHistorial > 0
      ? { advertencia: `El cambio se aplicó, pero en ${sinHistorial} de ${resultados.length} movimientos no se pudo registrar en el historial de ediciones. Avisa al administrador.` }
      : {}),
  };
}

const VERBO_NADA: Record<OperacionMasiva, string> = {
  anular: 'No se anuló ningún registro.',
  categoria: 'No se cambió la categoría de ningún registro.',
  nota: 'No se cambió la nota de ningún registro.',
};
const MAX_MOTIVOS_EN_MENSAJE = 3;

/** Texto del error cuando ningún movimiento se aplicó: los motivos distintos con su cantidad (máximo 3). */
export function mensajeSinAplicados(operacion: OperacionMasiva, resultados: readonly ResultadoItemMasivo[]): string {
  const cuenta = new Map<string, number>();
  for (const r of resultados) {
    const motivo = r.motivo ?? 'Sin detalle';
    cuenta.set(motivo, (cuenta.get(motivo) ?? 0) + 1);
  }
  const lista = [...cuenta.entries()].slice(0, MAX_MOTIVOS_EN_MENSAJE).map(([motivo, n]) => `${motivo} (${n})`).join(' · ');
  return lista ? `${VERBO_NADA[operacion]} Motivos: ${lista}` : VERBO_NADA[operacion];
}

/** Columnas de movimientos que se leen para decidir si un lote de categoría puede tocar cada fila. */
export interface FilaMasiva {
  id: string;
  tipo: 'ingreso' | 'egreso' | 'transferencia';
  anulado: boolean;
  subtipo: string | null;
  grupo_id: string | null;
  banca_origen_id: string | null;
  banca_destino_id: string | null;
  proveedor_id: string | null;
  categoria_id: string | null;
  comision_de_id: string | null;
  mesa_comision_de_id: string | null;
}

export interface ContextoRechazo {
  acceso: AccesoBancas;
  /** Proveedores ocultos para quien actúa (vacío para el superadmin). */
  ocultos: ReadonlySet<string>;
}

const NO_ENCONTRADO = { motivo: 'Movimiento no encontrado.', codigo: 404 } as const;

/** Rechazo (motivo y código) si el movimiento no admite cambiar su categoría para este usuario; null si sí. */
export function rechazoParaCategoria(fila: FilaMasiva | undefined, ctx: ContextoRechazo): { motivo: string; codigo: number } | null {
  if (!fila) return NO_ENCONTRADO;
  // Un movimiento de un proveedor oculto es inexistente para quien no lo puede ver (igual que exigirDocumentoVisible).
  if (fila.proveedor_id && ctx.ocultos.has(fila.proveedor_id)) return NO_ENCONTRADO;
  const sinPermiso = mensajeDeEscritura(ctx.acceso, [fila.banca_origen_id, fila.banca_destino_id]);
  if (sinPermiso) return { motivo: sinPermiso, codigo: 403 };
  if (fila.anulado) return { motivo: 'Este movimiento está anulado.', codigo: 409 };
  if (fila.tipo === 'transferencia') return { motivo: 'Las transferencias no llevan categoría.', codigo: 409 };
  if (fila.subtipo !== null || fila.grupo_id !== null) {
    return { motivo: 'La categoría de un pago o cobro se define al registrarlo; no se cambia desde el movimiento.', codigo: 409 };
  }
  if (fila.comision_de_id || fila.mesa_comision_de_id) {
    return { motivo: 'Es una comisión de otro movimiento: su categoría no se cambia por separado.', codigo: 409 };
  }
  return null;
}

/** Útil para pruebas y para el servicio: ¿la cuenta es editable por el acceso dado? */
export const cuentaEditable = (acceso: AccesoBancas, bancaId: string): boolean => bancaPermitida(acceso.editar, bancaId);
