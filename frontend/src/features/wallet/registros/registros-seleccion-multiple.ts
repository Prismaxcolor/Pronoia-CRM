/** Selección múltiple de Registros (REG-47, T9 fase 1). Lógica pura; se prueba en backend/tests/wallet-registros-seleccion-multiple.test.ts.
 *  Se selecciona por MOVIMIENTO (una transferencia sale en dos filas pero es un solo registro). Las reglas de aquí solo
 *  deciden qué botones se ofrecen: el servidor vuelve a comprobar todo, movimiento por movimiento. */

import type { Movimiento } from '@shared/types/index.js';
import {
  MAX_MASIVO_CATEGORIA, MAX_MASIVO_POR_ITEM, MAX_SELECCION_CATEGORIA, MAX_SELECCION_MASIVA,
  type OperacionMasiva, type RespuestaMasiva,
} from '@shared/types/movimientos-masivo.js';
import { formatearMonto } from '../wallet-grupos';
import { accionesPosibles, type ContextoAcciones } from './registros-acciones';
import type { FilaVirtual } from './registros-patas';

/** Mantener pulsada una fila este tiempo activa la selección (como la app de referencia). */
export const MS_PULSACION_LARGA = 900;
/** Si el dedo se mueve más que esto mientras se mantiene pulsado, es un desplazamiento y no una pulsación larga. */
export const PX_MOVIMIENTO_CANCELA = 10;
/** Tope de registros que se pueden elegir para anular o cambiar la nota (se envían en llamadas de TAMANO_LOTE_ANULAR). */
export const MAX_ANULAR_SELECCION = MAX_SELECCION_MASIVA;
/** Tope de registros que se pueden elegir para cambiar la categoría (se envían en llamadas de TAMANO_LOTE_CATEGORIA). */
export const MAX_CATEGORIA_SELECCION = MAX_SELECCION_CATEGORIA;
/** Registros por llamada al servidor: ninguna llamada puede acercarse al límite de tiempo de la función. */
export const TAMANO_LOTE_ANULAR = MAX_MASIVO_POR_ITEM;
export const TAMANO_LOTE_CATEGORIA = MAX_MASIVO_CATEGORIA;

export const cancelaPorMovimiento = (dx: number, dy: number): boolean => Math.hypot(dx, dy) > PX_MOVIMIENTO_CANCELA;

export function alternarId(seleccion: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const nueva = new Set(seleccion);
  if (!nueva.delete(id)) nueva.add(id);
  return nueva;
}

/** Ids de movimiento sin repetir (una transferencia son dos filas) en el orden de la lista. */
export function idsUnicosDeFilas(filas: readonly FilaVirtual[]): string[] {
  return [...new Set(filas.map(f => f.movimiento.id))];
}

export const seleccionarTodo = (filas: readonly FilaVirtual[]): ReadonlySet<string> => new Set(idsUnicosDeFilas(filas));

/** Quita de la selección lo que ya no está visible (cambió un filtro). Devuelve el mismo objeto si nada cambia. */
export function depurarSeleccion(seleccion: ReadonlySet<string>, visibles: ReadonlySet<string>): ReadonlySet<string> {
  if ([...seleccion].every(id => visibles.has(id))) return seleccion;
  return new Set([...seleccion].filter(id => visibles.has(id)));
}

export const textoConteo = (n: number): string => `${n} ${n === 1 ? 'registro' : 'registros'}`;

export interface EvaluacionSeleccion {
  /** Movimientos a los que se puede cambiar la categoría (ingresos/egresos manuales vigentes de cuentas editables). */
  categoria: Movimiento[];
  /** Movimientos que se pueden anular en masa (vacío si no es superadmin o se pasa el tope). */
  anular: Movimiento[];
  nota: Movimiento[];
  /** Tipo común de los que llevan categoría; 'mixto' si hay ingresos y egresos (hay que elegir uno). */
  tipoCategoria: 'ingreso' | 'egreso' | 'mixto' | null;
  /** Seleccionados que no admiten ninguna acción (anulados, comisiones, pagos, cuentas sin autorización). */
  excluidos: number;
  /** Por qué no se ofrece anular/nota (null si sí o si no hay nada que explicar). */
  motivoSinAnular: string | null;
  /** Por qué no se ofrece cambiar la categoría aun habiendo candidatos (tope); null si no aplica. */
  motivoSinCategoria: string | null;
}

const MOTIVO_SOLO_SUPERADMIN =
  'Anular o cambiar la nota de varios registros a la vez es solo del superadmin. Hazlo uno por uno desde el menú de cada registro, con su llave de edición.';

/** ¿Se puede editar este movimiento (manual vigente, no comisión, cuentas con autorización)? Reutiliza las reglas del menú de cada fila. */
function editable(m: Movimiento, ctx: ContextoAcciones): boolean {
  const editar = accionesPosibles(m, ctx).acciones.find(a => a.clave === 'editar');
  return editar !== undefined && !editar.desactivada;
}

function tipoComun(movs: readonly Movimiento[]): EvaluacionSeleccion['tipoCategoria'] {
  const tipos = new Set(movs.map(m => m.tipo));
  if (tipos.size === 0) return null;
  return tipos.size === 1 ? (movs[0].tipo === 'ingreso' ? 'ingreso' : 'egreso') : 'mixto';
}

export function evaluarSeleccion(movs: readonly Movimiento[], ctx: ContextoAcciones, esSuperadmin: boolean): EvaluacionSeleccion {
  const editables = movs.filter(m => editable(m, ctx));
  const candidatas = ctx.puedeEditar && ctx.hayCategorias ? editables.filter(m => m.tipo !== 'transferencia') : [];
  const categoriaConTope = candidatas.length > MAX_CATEGORIA_SELECCION;
  const categoria = categoriaConTope ? [] : candidatas;
  const pasaElTope = editables.length > MAX_ANULAR_SELECCION;
  const puedeMasivo = esSuperadmin && ctx.puedeEditar && !pasaElTope;
  let motivoSinAnular: string | null = null;
  if (!esSuperadmin) motivoSinAnular = MOTIVO_SOLO_SUPERADMIN;
  else if (pasaElTope) motivoSinAnular = `Se pueden anular o cambiar hasta ${MAX_ANULAR_SELECCION} registros a la vez: quita algunos de la selección.`;
  return {
    categoria,
    anular: puedeMasivo ? editables : [],
    nota: puedeMasivo ? editables : [],
    tipoCategoria: tipoComun(categoria),
    excluidos: movs.length - editables.length,
    motivoSinAnular,
    motivoSinCategoria: categoriaConTope ? `Se puede cambiar la categoría de hasta ${MAX_CATEGORIA_SELECCION} registros a la vez: quita algunos de la selección.` : null,
  };
}

/** "Vas a anular 12 registros por un total de USD 120,00 · Bs 1.500,00." Cada moneda por separado, a centavos exactos. */
export function resumenAnulacion(movs: readonly Movimiento[], ocultarCantidades: boolean): string {
  const inicio = `Vas a anular ${textoConteo(movs.length)}`;
  if (ocultarCantidades) return `${inicio}.`;
  const centavos = new Map<string, number>();
  for (const m of movs) centavos.set(m.moneda, (centavos.get(m.moneda) ?? 0) + Math.round(m.monto * 100));
  const totales = [...centavos.entries()].map(([moneda, c]) => formatearMonto(c / 100, moneda)).join(' · ');
  return totales ? `${inicio} por un total de ${totales}.` : `${inicio}.`;
}

/** Mismo identificador de lote mientras el contenido no cambie (un doble clic o un reintento no repite el lote);
 *  si cambia la firma (otros registros, otro motivo) se genera uno nuevo. */
export function crearGestorIdLote(generar: () => string) {
  let actual: { firma: string; id: string } | null = null;
  return {
    para(firma: string): string {
      if (actual?.firma !== firma) actual = { firma, id: generar() };
      return actual.id;
    },
    olvidar(): void { actual = null; },
  };
}

/** Parte una lista en tandas de `tamano` (en orden, sin mutar la original). */
export function dividirEnLotes<T>(items: readonly T[], tamano: number): T[][] {
  if (!Number.isInteger(tamano) || tamano < 1) throw new Error('El tamaño del lote debe ser un entero positivo.');
  const lotes: T[][] = [];
  for (let i = 0; i < items.length; i += tamano) lotes.push(items.slice(i, i + tamano));
  return lotes;
}

/** Une los informes de varias llamadas en uno solo (en orden). */
export function combinarInformes(operacion: OperacionMasiva, informes: readonly RespuestaMasiva[]): RespuestaMasiva {
  const resultados = informes.flatMap(i => i.resultados);
  const aplicados = resultados.filter(r => r.estado === 'aplicado').length;
  const advertencia = informes.map(i => i.advertencia).find((a): a is string => !!a);
  return { operacion, solicitados: resultados.length, aplicados, rechazados: resultados.length - aplicados, resultados, ...(advertencia ? { advertencia } : {}) };
}

/** Copia inmutable de los movimientos que se van a confirmar: lo que se resume en pantalla es EXACTAMENTE lo que se envía. */
export const congelarMovimientos = (movs: readonly Movimiento[]): readonly Movimiento[] => Object.freeze([...movs]);

/** ¿Es la misma lista (sin importar el orden)? Compara también monto, moneda y estado: el resumen mostrado incluye el total. */
export function mismosIds(a: readonly Movimiento[], b: readonly Movimiento[]): boolean {
  if (a.length !== b.length) return false;
  const firma = (m: Movimiento): string => `${m.monto}|${m.moneda}|${m.anulado}`;
  const porId = new Map(a.map(m => [m.id, firma(m)]));
  return b.every(m => porId.get(m.id) === firma(m));
}

/** Ids de los registros realmente aplicados en los informes ya obtenidos (null = lote pendiente). */
export const idsAplicados = (informes: ReadonlyArray<RespuestaMasiva | null>): string[] =>
  informes.flatMap(i => (i ? i.resultados.filter(r => r.estado === 'aplicado').map(r => r.id) : []));

/** La selección sin esos ids (no muta). */
export function quitarIds(seleccion: ReadonlySet<string>, ids: readonly string[]): ReadonlySet<string> {
  const quitar = new Set(ids);
  return new Set([...seleccion].filter(id => !quitar.has(id)));
}

/** Aviso al usuario: cada llamada genera su propio aviso al grupo de Telegram. null si cabe en una sola llamada. */
export function textoAvisosPorGrupo(cantidad: number, tamano: number): string | null {
  const llamadas = Math.ceil(cantidad / tamano);
  return llamadas > 1 ? `Se enviará en ${llamadas} grupos de hasta ${tamano} registros: el grupo de Telegram recibirá ${llamadas} avisos.` : null;
}

/** Oculta toda cifra de un texto del servidor (los motivos de las RPC pueden traer saldos y montos). */
export const enmascararNumeros = (texto: string): string => texto.replace(/\d[\d.,]*/g, '••');
