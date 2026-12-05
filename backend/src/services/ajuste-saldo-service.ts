import { supabaseAdmin } from '../config/supabase.js';
import { logger } from '../utils/logger.js';
import { hoyNegocio } from '../utils/fecha-negocio.js';
import { buscarCategoriaPorNombre } from '../utils/categoria-comision.js';
import { MENSAJE_ERROR_GENERICO, esMensajeDeNegocio } from '../utils/errores-bd.js';
import { esFuncionInexistente } from '../utils/transaccion-edicion.js';
import {
  NOMBRE_CATEGORIA_AJUSTE_SALDO, descripcionDeAjuste, permiteSaldoNegativo, planificarAjusteSaldo, saldoCoincide,
} from '../utils/ajuste-saldo.js';
import type { AjustarSaldoInput } from '../schemas/banca-wallet.js';
import { obtenerMovimiento, type Movimiento } from './banca-service.js';
import { listarCategorias, validarCategoriaDeMovimiento } from './categoria-service.js';

/**
 * "Ajustar saldo" (D-07 b). TOCA DINERO. NO edita `bancas.saldo`: crea un ingreso o egreso por la DIFERENCIA entre el
 * saldo real y el saldo correcto que escribió la persona, con la categoría "Ajuste de saldo", el motivo en la descripción
 * y la auditoría, TODO en una sola transacción SQL (`public.ajustar_saldo_banca`, docs/migration_cuentas_tipos_orden_umbrales.sql):
 * bloquea la fila de la cuenta, comprueba que el saldo es el que la persona vio (si no, conflicto SIN insertar), inserta el
 * movimiento con el mismo insert de `crearMovimiento` (el trigger de saldo existente lo aplica) y verifica el saldo final.
 *
 * La comprobación de este archivo (`planificarAjusteSaldo`) es solo la primera barrera: da el mensaje claro y evita llamar
 * a la BD con datos que se sabe inválidos; la garantía contra la concurrencia la da la función SQL.
 * Un ajuste es una corrección, no una salida bancaria: no lleva comisión bancaria ni la regla de comisión automática.
 */

type Fallo = { error: string; codigo: number };

export interface AjusteRealizado {
  movimiento: Movimiento;
  saldoAnterior: number;
  /** Saldo leído de la BD en la misma transacción que el ajuste. */
  saldoResultante: number;
  /** Saldo objetivo pedido: lo usa la ruta para detectar el mismo `clientRequestId` reusado con otro objetivo. */
  saldoObjetivo: number;
  advertencia?: string;
}

export const MENSAJE_AJUSTE_SALDO_CAMBIO_SQL = 'El saldo cambió mientras lo ajustabas, vuelve a leerlo (actualiza la pantalla) e inténtalo de nuevo.';
export const MENSAJE_AJUSTE_SIN_CATEGORIA =
  'No existe la categoría "Ajuste de saldo": falta aplicar docs/migration_cuentas_tipos_orden_umbrales.sql. No se registró ningún ajuste.';
export const MENSAJE_AJUSTE_PENDIENTE =
  'El ajuste de saldo aún no está habilitado en la base de datos (falta aplicar docs/migration_cuentas_tipos_orden_umbrales.sql).';
export const MENSAJE_AJUSTE_OCUPADA = 'La cuenta está ocupada con otra operación en este momento. No se registró nada: vuelve a leer el saldo e inténtalo de nuevo.';
const MENSAJE_SIN_LECTURA_MOVIMIENTO = 'El ajuste se registró, pero no se pudo leer de vuelta. Actualiza la pantalla y revisa la cuenta antes de repetirlo.';
const MENSAJE_CUENTA_INEXISTENTE = 'La cuenta no existe.';
const MENSAJE_SIN_LECTURA = 'No se pudo leer la cuenta. Intenta de nuevo.';

interface FilaCuenta { saldo: number; moneda: string; archivada: boolean; tipoWallet: string | null }

async function leerCuenta(id: string): Promise<FilaCuenta | 'inexistente' | 'error'> {
  const { data, error } = await supabaseAdmin.from('bancas').select('saldo, moneda, archivada, tipo_wallet').eq('id', id).maybeSingle();
  if (error) return 'error';
  if (!data) return 'inexistente';
  const fila = data as { saldo: number | string; moneda: string; archivada: boolean | null; tipo_wallet?: string | null };
  return { saldo: Number(fila.saldo), moneda: fila.moneda, archivada: Boolean(fila.archivada), tipoWallet: fila.tipo_wallet ?? null };
}

/**
 * Id de la categoría "Ajuste de saldo" (raíz, activa, que acepta este tipo de movimiento). Falla CERRADO: sin ella no se
 * registra ningún ajuste (409 que nombra la migración); un ajuste sin categoría no se podría distinguir de un ingreso común.
 */
async function categoriaDeAjuste(tipo: 'ingreso' | 'egreso'): Promise<string | null> {
  const lista = await listarCategorias();
  if ('error' in lista) {
    logger.warn({ evento: 'ajuste_saldo_categoria_no_leida', mensaje: lista.error });
    return null;
  }
  const encontrada = buscarCategoriaPorNombre(lista.categorias.filter(c => c.activo && c.padreId === null), NOMBRE_CATEGORIA_AJUSTE_SALDO);
  if (!encontrada) return null;
  const invalida = await validarCategoriaDeMovimiento(encontrada.id, tipo);
  return invalida ? null : encontrada.id;
}

interface RespuestaSql { conflicto?: boolean; movimientoId?: string; saldoAnterior?: number; saldoResultante?: number }

/** Traduce el error de la función SQL: función ausente = migración pendiente; `raise exception` de negocio = 409. */
function falloDeRpc(error: { code?: string; message?: string }): Fallo {
  if (esFuncionInexistente(error)) return { error: MENSAJE_AJUSTE_PENDIENTE, codigo: 503 };
  // 55P03 = lock_timeout: otra operación tiene la cuenta ocupada; no se insertó nada.
  if (error.code === '55P03') return { error: MENSAJE_AJUSTE_OCUPADA, codigo: 409 };
  if (esMensajeDeNegocio(error)) return { error: error.message as string, codigo: 409 };
  logger.error({ evento: 'ajuste_saldo_rpc_fallida', code: error.code, mensaje: error.message });
  return { error: MENSAJE_ERROR_GENERICO, codigo: 500 };
}

/** Ajusta el saldo de una cuenta al objetivo indicado. Devuelve el movimiento creado o un fallo con su código HTTP. */
export async function ajustarSaldoBanca(bancaId: string, input: AjustarSaldoInput, userId: string): Promise<AjusteRealizado | Fallo> {
  const cuenta = await leerCuenta(bancaId);
  if (cuenta === 'inexistente') return { error: MENSAJE_CUENTA_INEXISTENTE, codigo: 404 };
  if (cuenta === 'error') return { error: MENSAJE_SIN_LECTURA, codigo: 503 };

  const plan = planificarAjusteSaldo({
    saldoActual: cuenta.saldo, saldoEsperado: input.saldoActual, saldoObjetivo: input.saldoObjetivo, archivada: cuenta.archivada,
    permiteNegativo: permiteSaldoNegativo(cuenta.tipoWallet),
  });
  if (!plan.ok) return { error: plan.error, codigo: plan.codigo };

  const categoriaId = await categoriaDeAjuste(plan.tipo);
  if (!categoriaId) return { error: MENSAJE_AJUSTE_SIN_CATEGORIA, codigo: 409 };

  const { data, error } = await supabaseAdmin.rpc('ajustar_saldo_banca', {
    p_banca_id: bancaId,
    p_saldo_esperado: input.saldoActual,
    p_saldo_objetivo: input.saldoObjetivo,
    p_motivo: input.motivo,
    p_descripcion: descripcionDeAjuste(input.motivo),
    p_usuario: userId,
    p_fecha: hoyNegocio(),
    p_categoria_id: categoriaId,
  });
  if (error) return falloDeRpc(error);

  const r = (data ?? {}) as RespuestaSql;
  if (r.conflicto) return { error: MENSAJE_AJUSTE_SALDO_CAMBIO_SQL, codigo: 409 };
  const saldoResultante = Number(r.saldoResultante);
  if (!r.movimientoId || !Number.isFinite(saldoResultante) || !saldoCoincide(saldoResultante, plan.saldoDespues)) {
    // La función ya verifica esto y revierte; llegar aquí es una respuesta inesperada: no se afirma éxito.
    logger.error({ evento: 'ajuste_saldo_respuesta_inesperada', bancaId, userId });
    return { error: MENSAJE_ERROR_GENERICO, codigo: 500 };
  }
  const movimiento = await obtenerMovimiento(r.movimientoId);
  if (!movimiento) return { error: MENSAJE_SIN_LECTURA_MOVIMIENTO, codigo: 500 };
  logger.info({ evento: 'ajuste_saldo_creado', userId, bancaId, movimientoId: movimiento.id, tipo: plan.tipo });
  return { movimiento, saldoAnterior: plan.saldoAntes, saldoResultante, saldoObjetivo: plan.saldoDespues };
}
