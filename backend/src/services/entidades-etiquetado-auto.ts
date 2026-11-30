import type { Request } from 'express';
import { supabaseAdmin } from '../config/supabase.js';
import { reqTienePermiso } from '../middlewares/require-auth.js';
import { logger } from '../utils/logger.js';
import { ejecutarEnSegundoPlano } from '../utils/segundo-plano.js';
import type { Actor } from '../utils/entidades-acceso.js';
import { esFallo, MENSAJE_ENTIDADES_PENDIENTE } from './entidades-wallet-datos.js';
import { reevaluarMovimientos } from './entidades-etiquetado-service.js';

/**
 * Etiquetado automático DESPUÉS de crear movimientos (puesto en las rutas que crean dinero, tras responder).
 *
 * Garantías para no estorbar al dinero:
 *  - Se llama solo cuando el movimiento ya está confirmado en la base y NO es una repetición idempotente.
 *  - `programarEtiquetadoAutomatico` es síncrona, no espera nada y NUNCA lanza; el trabajo corre en segundo plano
 *    (waitUntil en Vercel) con un límite de tiempo corto.
 *  - Solo clasifica: usa el motor y sus reglas (no crea personas, no pisa lo confirmado, no actúa sobre anulados ni
 *    sobre cuentas donde la persona no puede editar).
 *  - Interruptor `ETIQUETADO_AUTOMATICO=off` (ver .env.example). Si la migración no está aplicada no hace nada y avisa
 *    UNA vez por proceso; reintenta cada cierto tiempo por si se aplicó después.
 */

/** Tiempo máximo que se espera al motor (el trabajo ya va tras la respuesta; esto acota lo que retiene waitUntil). */
export const TIEMPO_MAXIMO_ETIQUETADO_MS = 5000;
/** Mientras falte la migración no se vuelve a intentar antes de este plazo. */
export const ESPERA_REINTENTO_MIGRACION_MS = 5 * 60 * 1000;
/** Tope de movimientos por pasada (el mismo que acepta la reevaluación). */
const MAX_MOVIMIENTOS_POR_PASADA = 100;
const VALORES_APAGADO = new Set(['false', '0', 'off', 'no', 'apagado', 'desactivado']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIEMPO_AGOTADO = Symbol('tiempo_agotado');

/** Estado por proceso: cuándo se detectó la migración pendiente (null = no pendiente) y si ya se avisó. */
const estado: { pendienteDesde: number | null; avisado: boolean } = { pendienteDesde: null, avisado: false };

export function reiniciarEstadoEtiquetadoAutomatico(): void {
  estado.pendienteDesde = null;
  estado.avisado = false;
}

/** Activado por defecto; se apaga con ETIQUETADO_AUTOMATICO=off|false|0|no. */
export function etiquetadoAutomaticoActivo(env: NodeJS.ProcessEnv = process.env): boolean {
  const valor = (env.ETIQUETADO_AUTOMATICO ?? '').trim().toLowerCase();
  return !VALORES_APAGADO.has(valor);
}

export function actorDeRequest(req: Request): Actor {
  return { userId: req.user!.sub, rol: req.user!.rol, puede: (recurso, accion) => reqTienePermiso(req, recurso, accion) };
}

function migracionEnEspera(ahora: number): boolean {
  return estado.pendienteDesde !== null && ahora - estado.pendienteDesde < ESPERA_REINTENTO_MIGRACION_MS;
}

function marcarMigracionPendiente(ahora: number): void {
  estado.pendienteDesde = ahora;
  if (estado.avisado) return;
  estado.avisado = true;
  logger.warn({ evento: 'etiquetado_automatico_migracion_pendiente', mensaje: 'Etiquetado automático en pausa: falta aplicar migration_entidades_wallet.sql' });
}

function idsValidos(ids: ReadonlyArray<string | null | undefined>): string[] {
  const limpios = ids.filter((id): id is string => typeof id === 'string' && UUID_RE.test(id));
  return [...new Set(limpios)].slice(0, MAX_MOVIMIENTOS_POR_PASADA);
}

/** Suma las comisiones hijas (no anuladas) para que hereden la persona de su movimiento. Best-effort. */
async function conHijas(ids: readonly string[]): Promise<string[]> {
  try {
    const lista = ids.join(',');
    const { data } = await supabaseAdmin.from('movimientos').select('id')
      .or(`comision_de_id.in.(${lista}),mesa_comision_de_id.in.(${lista})`).eq('anulado', false).limit(MAX_MOVIMIENTOS_POR_PASADA);
    const hijas = ((data as Array<{ id?: unknown }> | null) ?? []).map(h => h.id);
    return idsValidos([...ids, ...(hijas as Array<string | null | undefined>)]);
  } catch {
    return [...ids];
  }
}

async function evaluar(actor: Actor, ids: readonly string[]): Promise<void> {
  const todos = await conHijas(ids);
  const r = await reevaluarMovimientos(actor, todos);
  if (!esFallo(r)) {
    estado.pendienteDesde = null;
    estado.avisado = false;
    return;
  }
  if (r.error === MENSAJE_ENTIDADES_PENDIENTE) { marcarMigracionPendiente(Date.now()); return; }
  logger.warn({ evento: 'entidades_etiquetado_automatico_omitido', codigo: r.codigo });
}

function conLimite(trabajo: Promise<void>, ms: number): Promise<void | typeof TIEMPO_AGOTADO> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<typeof TIEMPO_AGOTADO>(resolver => { temporizador = setTimeout(() => resolver(TIEMPO_AGOTADO), ms); });
  return Promise.race([trabajo, limite]).finally(() => clearTimeout(temporizador));
}

/**
 * Corre el motor sobre los movimientos recién creados. NUNCA lanza ni rechaza: cualquier error, tiempo agotado o tabla
 * inexistente se absorbe (con un aviso o ninguno). Expuesta para pruebas; las rutas usan `programarEtiquetadoAutomatico`.
 */
export async function ejecutarEtiquetadoAutomatico(actor: Actor, ids: ReadonlyArray<string | null | undefined>): Promise<void> {
  try {
    if (!etiquetadoAutomaticoActivo() || migracionEnEspera(Date.now())) return;
    const validos = idsValidos(ids);
    if (validos.length === 0) return;
    const trabajo = evaluar(actor, validos);
    trabajo.catch(() => undefined); // si vence el plazo, un rechazo tardío no debe quedar sin atender
    const r = await conLimite(trabajo, TIEMPO_MAXIMO_ETIQUETADO_MS);
    if (r === TIEMPO_AGOTADO) logger.warn({ evento: 'entidades_etiquetado_automatico_tiempo_agotado', movimientos: validos.length });
  } catch (e) {
    logger.error({ evento: 'entidades_etiquetado_automatico_error', mensaje: e instanceof Error ? e.message : String(e) });
  }
}

/** Agenda el etiquetado tras la respuesta. Síncrona, sin esperar y sin lanzar jamás. */
export function programarEtiquetadoAutomatico(actor: Actor, ids: ReadonlyArray<string | null | undefined>): void {
  try {
    if (!etiquetadoAutomaticoActivo()) return;
    ejecutarEnSegundoPlano(() => ejecutarEtiquetadoAutomatico(actor, ids), 'etiquetado_automatico');
  } catch (e) {
    logger.error({ evento: 'entidades_etiquetado_automatico_no_agendado', mensaje: e instanceof Error ? e.message : String(e) });
  }
}

type IdsMovimientos = ReadonlyArray<string | null | undefined>;

/**
 * Igual que `programarEtiquetadoAutomatico`, tomando el actor de la petición. Los ids pueden venir como función: se
 * evalúan aquí dentro, así que una respuesta con forma inesperada tampoco puede romper la ruta que ya respondió.
 */
export function programarEtiquetadoDeRequest(req: Request, ids: IdsMovimientos | (() => IdsMovimientos)): void {
  try {
    if (!etiquetadoAutomaticoActivo()) return;
    programarEtiquetadoAutomatico(actorDeRequest(req), typeof ids === 'function' ? ids() : ids);
  } catch (e) {
    logger.error({ evento: 'entidades_etiquetado_automatico_no_agendado', mensaje: e instanceof Error ? e.message : String(e) });
  }
}
