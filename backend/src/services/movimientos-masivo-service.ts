import type { Response } from 'express';
import { supabaseAdmin } from '../config/supabase.js';
import type { ActorEdicion } from './edicion-autorizada-service.js';
import { anularMovimientoBanca, editarMovimientoBanca } from './movimiento-edicion-service.js';
import { listarCategorias, type Categoria } from './categoria-service.js';
import { accesoBancas } from './banca-acceso-service.js';
import { leerIdsOcultosDeTabla } from './proveedor-oculto.js';
import { nombreDeUsuario, registrarAuditoria } from './auditoria-service.js';
import { ejecutarIdempotente, responderErrorIdempotencia } from './idempotencia-service.js';
import { calcularCambios } from '../utils/auditoria.js';
import { esMensajeDeNegocio } from '../utils/errores-bd.js';
import { validarCategoriaParaMovimiento } from '../utils/categoria-wallet.js';
import {
  aplicadoItem, armarRespuesta, mensajeSinAplicados, rechazadoItem, rechazoParaCategoria,
  type FilaMasiva, type OperacionMasiva, type RespuestaMasiva, type ResultadoItemMasivo,
} from '../utils/movimientos-masivo.js';
import type { RolUsuario } from '../utils/permisos.js';
import { logger } from '../utils/logger.js';

/**
 * Acciones masivas de Registros (T9, fase 1).
 *
 * Decisión de transaccionalidad: NO hay transacción única. Anular y editar la nota usan, por movimiento, las MISMAS
 * funciones del flujo individual (RPC de la base: saldos, mesa de cambio, comisión, auditoría), que ya son atómicas
 * por movimiento y no se pueden agrupar desde el cliente. Cambiar categoría es una sola sentencia UPDATE (atómica para
 * todo el lote). En todos los casos la respuesta dice, POR MOVIMIENTO, cuáles se aplicaron y cuáles se rechazaron y por
 * qué; nada queda a medias de forma opaca. Con `clientRequestId` un reintento devuelve el mismo informe y, si el
 * servidor se cortó a mitad, el reintento vuelve a evaluar cada movimiento (los ya aplicados salen como rechazados
 * "ya anulado"; nunca se aplica dos veces).
 */

export interface ActorMasivo {
  userId: string;
  email?: string;
  /** Rol del JWT: solo informativo; las decisiones usan el rol releído de la base. */
  rol: RolUsuario;
}

/** Fallo de todo el lote (o lote sin ningún aplicado: entonces lleva el informe por ítem en `informe`). */
export type FalloMasivo = { error: string; codigo: number; informe?: RespuestaMasiva };

/** Tiempo máximo por llamada (se mide entre movimientos): la función serverless puede tener un límite de 10 s. Lo que no
 *  alcance se informa como no procesado y el cliente lo reintenta. */
export const PRESUPUESTO_LOTE_MS = 8_000;

const MSG_SOLO_SUPERADMIN_ANULAR =
  'Solo un superadmin puede anular varios registros a la vez. Los demás usuarios anulan uno por uno, con su llave de edición.';
const MSG_SOLO_SUPERADMIN_NOTA =
  'Solo un superadmin puede cambiar la nota de varios registros a la vez. Los demás usuarios la editan uno por uno, con su llave de edición.';
const MSG_USUARIO_INACTIVO = 'Usuario no encontrado o inactivo.';
const MSG_NO_PROCESADO = 'No se alcanzó a procesar este registro por el tamaño del lote. Vuelve a intentarlo con los que faltan.';
const MSG_FALLO_ITEM = 'No se pudo confirmar el resultado de este registro. Revísalo antes de reintentar.';
const MSG_LECTURA = 'No se pudieron leer los registros. Inténtalo de nuevo.';
const MSG_VISIBILIDAD = 'No se pudo verificar la visibilidad de los registros. Inténtalo de nuevo.';
const MSG_ESCRITURA = 'No se pudo guardar el cambio de este registro. Inténtalo de nuevo.';
const MSG_CAMBIO_CONCURRENTE = 'El registro cambió mientras se procesaba el lote (ya no está vigente).';
const AUDITORIAS_EN_PARALELO = 10;
const COLUMNAS_FILA = 'id, tipo, anulado, subtipo, grupo_id, banca_origen_id, banca_destino_id, proveedor_id, categoria_id, comision_de_id, mesa_comision_de_id';

type Respuesta = RespuestaMasiva | FalloMasivo;

const MSG_USUARIO_NO_VERIFICABLE = 'No se pudo verificar tu usuario. Inténtalo de nuevo.';

/** Usuario vigente (rol y estado releídos de la base). Inactivo o inexistente = 403; si la lectura falla = 503 (no es un rechazo). */
async function usuarioActivo(actor: ActorMasivo): Promise<{ rol: RolUsuario } | FalloMasivo> {
  const { data, error } = await supabaseAdmin.from('users').select('rol, activo').eq('id', actor.userId).maybeSingle();
  if (error) {
    logger.error({ evento: 'masivo_usuario_no_verificable', userId: actor.userId, mensaje: error.message });
    return { error: MSG_USUARIO_NO_VERIFICABLE, codigo: 503 };
  }
  if (!data || !data.activo) return { error: MSG_USUARIO_INACTIVO, codigo: 403 };
  return { rol: data.rol as RolUsuario };
}

/** Procesa los ids uno por uno, en orden, hasta agotar el presupuesto de tiempo. Nunca lanza: informa por movimiento. */
async function procesarEnOrden(
  ids: readonly string[],
  ahora: () => number,
  aplicar: (id: string) => Promise<ResultadoItemMasivo>,
): Promise<ResultadoItemMasivo[]> {
  const limite = ahora() + PRESUPUESTO_LOTE_MS;
  const resultados: ResultadoItemMasivo[] = [];
  for (const id of ids) {
    if (ahora() > limite) {
      resultados.push(rechazadoItem(id, MSG_NO_PROCESADO, 503));
      continue;
    }
    try {
      resultados.push(await aplicar(id));
    } catch (e) {
      logger.error({ evento: 'masivo_item_fallido', movimientoId: id, mensaje: e instanceof Error ? e.message : String(e) });
      resultados.push(rechazadoItem(id, MSG_FALLO_ITEM, 500));
    }
  }
  return resultados;
}

function aResultado(id: string, r: { error: string; codigo: number } | { advertencia?: string }): ResultadoItemMasivo {
  return 'error' in r ? rechazadoItem(id, r.error, r.codigo) : aplicadoItem(id, r.advertencia);
}

/** Al reintentar un envío cortado: ¿este movimiento ya lo anuló el mismo usuario con el mismo motivo (el intento anterior)? */
async function anuladoPorEsteLote(id: string, userId: string, motivo: string): Promise<boolean> {
  const { data } = await supabaseAdmin.from('movimientos').select('anulado, anulado_por, anulado_motivo').eq('id', id).maybeSingle();
  const f = data as { anulado: boolean; anulado_por: string | null; anulado_motivo: string | null } | null;
  return !!f && f.anulado === true && f.anulado_por === userId && f.anulado_motivo === motivo;
}

/**
 * Anula varios movimientos manuales con un motivo común. SOLO superadmin: la llave de edición es de un solo uso y
 * de un solo documento, así que no sirve para un lote. Cada movimiento pasa por el mismo camino que la anulación
 * individual (mesa de cambio, comisión bancaria, saldo, auditoría): una transferencia es UNA fila y se anula entera.
 */
export async function anularMasivo(
  input: { ids: readonly string[]; motivo: string },
  actor: ActorMasivo,
  opciones: { puedeMesaCambio: boolean; ahora?: () => number; /** true si este envío retoma uno anterior cortado (mismo clientRequestId). */ retomada?: () => boolean },
): Promise<Respuesta> {
  const usuario = await usuarioActivo(actor);
  if ('error' in usuario) return usuario;
  if (usuario.rol !== 'superadmin') return { error: MSG_SOLO_SUPERADMIN_ANULAR, codigo: 403 };
  const actorEdicion: ActorEdicion = { userId: actor.userId, email: actor.email, rol: usuario.rol };
  const resultados = await procesarEnOrden(input.ids, opciones.ahora ?? Date.now, async id => {
    const r = await anularMovimientoBanca(id, input.motivo, actorEdicion, { puedeMesaCambio: opciones.puedeMesaCambio });
    if ('error' in r && opciones.retomada?.() && r.codigo === 409 && /ya fue anulado/i.test(r.error) && await anuladoPorEsteLote(id, actor.userId, input.motivo)) {
      return aplicadoItem(id);
    }
    return aResultado(id, r);
  });
  return armarRespuesta('anular', resultados);
}

/**
 * Reemplaza la nota (concepto) de varios movimientos. SOLO superadmin, por la misma razón que anular: editar el
 * concepto de un movimiento exige llave de edición. Usa la edición individual (mismo camino y misma auditoría).
 */
export async function cambiarNotaMasivo(
  input: { ids: readonly string[]; nota: string },
  actor: ActorMasivo,
  opciones: { ahora?: () => number } = {},
): Promise<Respuesta> {
  const usuario = await usuarioActivo(actor);
  if ('error' in usuario) return usuario;
  if (usuario.rol !== 'superadmin') return { error: MSG_SOLO_SUPERADMIN_NOTA, codigo: 403 };
  const actorEdicion: ActorEdicion = { userId: actor.userId, email: actor.email, rol: usuario.rol };
  const resultados = await procesarEnOrden(input.ids, opciones.ahora ?? Date.now, async id =>
    aResultado(id, await editarMovimientoBanca(id, { descripcion: input.nota }, actorEdicion)));
  return armarRespuesta('nota', resultados);
}

async function leerFilas(ids: readonly string[]): Promise<Map<string, FilaMasiva> | FalloMasivo> {
  const { data, error } = await supabaseAdmin.from('movimientos').select(COLUMNAS_FILA).in('id', [...ids]);
  if (error) {
    logger.error({ evento: 'masivo_lectura_fallida', mensaje: error.message });
    return { error: MSG_LECTURA, codigo: 503 };
  }
  return new Map(((data ?? []) as unknown as FilaMasiva[]).map(f => [f.id, f]));
}

async function proveedoresOcultosPara(rol: RolUsuario): Promise<ReadonlySet<string> | FalloMasivo> {
  if (rol === 'superadmin') return new Set();
  try {
    return new Set(await leerIdsOcultosDeTabla('proveedores'));
  } catch (e) {
    logger.error({ evento: 'masivo_visibilidad_fallida', mensaje: e instanceof Error ? e.message : String(e) });
    return { error: MSG_VISIBILIDAD, codigo: 503 };
  }
}

/** Rechazo de un movimiento antes de escribir: reglas del flujo individual + la categoría elegida frente a su tipo. */
function rechazoDeItem(
  id: string,
  filas: ReadonlyMap<string, FilaMasiva>,
  categoriaId: string | null,
  categorias: readonly Categoria[],
  ctx: Parameters<typeof rechazoParaCategoria>[1],
): ResultadoItemMasivo | null {
  const fila = filas.get(id);
  const rechazo = rechazoParaCategoria(fila, ctx);
  if (rechazo) return rechazadoItem(id, rechazo.motivo, rechazo.codigo);
  const invalida = fila ? validarCategoriaParaMovimiento(categoriaId, categorias, fila.tipo) : null;
  return invalida ? rechazadoItem(id, invalida, 400) : null;
}

async function registrarCambiosDeCategoria(
  aplicados: readonly FilaMasiva[],
  categoriaId: string | null,
  categorias: readonly Categoria[],
  actor: ActorMasivo,
): Promise<Set<string>> {
  const nombre = (id: string | null): string | null => (id ? categorias.find(c => c.id === id)?.nombre ?? id : null);
  const usuarioNombre = (await nombreDeUsuario(actor.userId)) ?? actor.email ?? 'desconocido';
  const sinHistorial = new Set<string>();
  for (let i = 0; i < aplicados.length; i += AUDITORIAS_EN_PARALELO) {
    const tanda = aplicados.slice(i, i + AUDITORIAS_EN_PARALELO);
    const registradas = await Promise.all(tanda.map(f => registrarAuditoria({
      entidadTipo: 'movimiento_banca', entidadId: f.id, accion: 'cambiar_categoria_masivo',
      usuarioId: actor.userId, usuarioNombre, usuarioEmail: actor.email, autorizadoPor: null,
      cambios: calcularCambios({ categoria: nombre(f.categoria_id) }, { categoria: nombre(categoriaId) }),
    })));
    tanda.forEach((f, k) => { if (!registradas[k]) sinHistorial.add(f.id); });
  }
  return sinHistorial;
}

interface EscrituraCategoria { escritos: Set<string>; fallos: Map<string, ResultadoItemMasivo> }

/** UPDATE de categoría con las MISMAS condiciones con que se evaluó (vigente, manual, no transferencia ni comisión). */
function actualizarCategoria(ids: readonly string[], categoriaId: string | null) {
  return supabaseAdmin
    .from('movimientos').update({ categoria_id: categoriaId }).in('id', [...ids])
    .eq('anulado', false).is('subtipo', null).is('grupo_id', null).is('comision_de_id', null).is('mesa_comision_de_id', null)
    .neq('tipo', 'transferencia').select('id');
}

/**
 * Escribe la categoría de los elegibles en UNA sentencia. Si la base la rechaza (p. ej. el trigger de categoría por tipo
 * rechaza una fila), reintenta movimiento por movimiento para que el rechazo sea de ESE movimiento y no de todo el lote.
 */
async function escribirCategoria(elegibles: readonly string[], categoriaId: string | null): Promise<EscrituraCategoria> {
  const lote = await actualizarCategoria(elegibles, categoriaId);
  if (!lote.error) return { escritos: new Set(((lote.data ?? []) as Array<{ id: string }>).map(f => f.id)), fallos: new Map() };
  logger.warn({ evento: 'masivo_categoria_lote_rechazado', mensaje: lote.error.message });
  const escritos = new Set<string>();
  const fallos = new Map<string, ResultadoItemMasivo>();
  for (const id of elegibles) {
    const r = await actualizarCategoria([id], categoriaId);
    if (!r.error) {
      if (((r.data ?? []) as Array<{ id: string }>).length > 0) escritos.add(id);
    } else if (esMensajeDeNegocio(r.error)) {
      fallos.set(id, rechazadoItem(id, r.error.message, 409));
    } else {
      logger.error({ evento: 'masivo_categoria_escritura_fallida', movimientoId: id, mensaje: r.error.message });
      fallos.set(id, rechazadoItem(id, MSG_ESCRITURA, 500));
    }
  }
  return { escritos, fallos };
}

/**
 * Cambia (o quita, con null) la categoría de varios ingresos/egresos manuales vigentes. Respeta el acceso por cuenta
 * (puede_editar) y los proveedores ocultos de CADA movimiento. No toca montos ni saldos. Una sola sentencia para todo
 * el lote y una entrada de auditoría por movimiento.
 */
export async function cambiarCategoriaMasivo(
  input: { ids: readonly string[]; categoriaId: string | null },
  actor: ActorMasivo,
): Promise<Respuesta> {
  const usuario = await usuarioActivo(actor);
  if ('error' in usuario) return usuario;
  const [filas, ocultos, acceso, lista] = await Promise.all([
    leerFilas(input.ids), proveedoresOcultosPara(usuario.rol), accesoBancas(actor.userId, usuario.rol), listarCategorias(),
  ]);
  if ('error' in filas) return filas;
  if ('error' in ocultos) return ocultos;
  if ('error' in lista) return { error: lista.error, codigo: lista.codigo };

  const ctx = { acceso, ocultos };
  const rechazos = new Map<string, ResultadoItemMasivo>();
  for (const id of input.ids) {
    const r = rechazoDeItem(id, filas, input.categoriaId, lista.categorias, ctx);
    if (r) rechazos.set(id, r);
  }
  const elegibles = input.ids.filter(id => !rechazos.has(id));
  const vacio: EscrituraCategoria = { escritos: new Set<string>(), fallos: new Map<string, ResultadoItemMasivo>() };
  const { escritos, fallos } = elegibles.length > 0 ? await escribirCategoria(elegibles, input.categoriaId) : vacio;
  const aplicadas = elegibles.map(id => filas.get(id)).filter((f): f is FilaMasiva => !!f && escritos.has(f.id));
  const sinHistorial = await registrarCambiosDeCategoria(aplicadas, input.categoriaId, lista.categorias, actor);
  const resultados = input.ids.map(id => rechazos.get(id) ?? fallos.get(id)
    ?? (escritos.has(id)
      ? aplicadoItem(id, sinHistorial.has(id) ? 'No quedó en el historial de ediciones.' : undefined)
      : rechazadoItem(id, MSG_CAMBIO_CONCURRENTE, 409)));
  return armarRespuesta('categoria', resultados);
}

/**
 * Ejecuta un lote una sola vez por `clientRequestId` (doble clic o reintento no repite nada). Un fallo del lote completo
 * o un lote SIN NINGÚN aplicado se guarda como error (reintentable): el usuario puede arreglar la causa (p. ej. el saldo)
 * y reintentar con el mismo identificador sin recibir el rechazo viejo. `fn` recibe `retomada()`: true si este envío
 * retoma uno anterior que se cortó a medias.
 */
export async function ejecutarLoteIdempotente(
  res: Response,
  operacion: OperacionMasiva,
  clientRequestId: string,
  userId: string,
  fn: (retomada: () => boolean) => Promise<Respuesta>,
): Promise<{ resultado: Respuesta; repetida: boolean } | null> {
  let retomada = false;
  const ejecutar = async (): Promise<Respuesta> => {
    const r = await fn(() => retomada);
    if ('error' in r || r.aplicados > 0) return r;
    return { error: mensajeSinAplicados(operacion, r.resultados), codigo: 409, informe: r };
  };
  try {
    return await ejecutarIdempotente(clientRequestId, `wallet_masivo_${operacion}`, userId, ejecutar, {
      // Solo se consulta cuando el envío retoma uno anterior: sirve para saberlo; devuelve null para que se ejecute igual.
      buscarExistente: async () => { retomada = true; return null; },
    });
  } catch (e) {
    if (responderErrorIdempotencia(res, e)) return null;
    throw e;
  }
}
