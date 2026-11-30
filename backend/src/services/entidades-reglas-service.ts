import { supabaseAdmin } from '../config/supabase.js';
import { logger } from '../utils/logger.js';
import { NOMBRE_NO_APLICA, puedeAdministrarCatalogo, type Actor } from '../utils/entidades-acceso.js';
import { mapRegla, cargarCatalogo, esFallo, falloBd, type FalloEntidades } from './entidades-wallet-datos.js';
import { calcularVisibilidades } from './entidades-wallet-service.js';
import type { AccionRegla, FiltroReglas } from '../schemas/entidades-reglas.js';

/**
 * Administración de lo que el sistema aprendió (reglas) y sincronización del catálogo. Solo superadmin y administración.
 * Las reglas NUNCA se borran: se desactivan, reactivan o aprueban, y cada cambio queda en la auditoría (en la base,
 * dentro de la misma transacción que el cambio).
 */

export interface ReglaApi {
  id: string; tipo: 'alias' | 'categoria' | 'cuenta' | 'patron'; patron: string; categoriaId: string | null; bancaId: string | null;
  accion: 'asignar' | 'no_aplica'; entidadId: string | null; entidadNombre: string | null;
  aciertos: number; desaciertos: number; origen: 'siembra' | 'manual' | 'aprendida';
  activa: boolean; pendienteDeAprobacion: boolean; confirmadoPorUsuarios: number; corregidoPorUsuarios: number;
}

const SIN_PERMISO: FalloEntidades = { error: 'Solo superadmin y administración pueden administrar lo que el sistema aprendió.', codigo: 403 };
const NO_ENCONTRADA: FalloEntidades = { error: 'Regla no encontrada.', codigo: 404 };
const LIMITE_REGLAS_LEIDAS = 5000;

export async function listarReglas(actor: Actor, filtro: FiltroReglas): Promise<{ reglas: ReglaApi[]; total: number; limite: number; desplazamiento: number } | FalloEntidades> {
  if (!puedeAdministrarCatalogo(actor.rol)) return SIN_PERMISO;
  const [cat, crudas] = await Promise.all([cargarCatalogo(), supabaseAdmin.from('entidad_reglas').select('*').order('created_at', { ascending: false }).limit(LIMITE_REGLAS_LEIDAS)]);
  if (esFallo(cat)) return cat;
  if (crudas.error) return falloBd(crudas.error, 'reglas_listar');
  const niveles = calcularVisibilidades(cat, actor);
  const nombres = new Map(cat.filas.map(f => [f.id, f.nombre] as const));
  const todas = ((crudas.data as Array<Record<string, unknown>> | null) ?? [])
    // Una regla de una entidad oculta o sin permiso no se muestra: delataría que existe.
    .filter(r => r.entidad_id === null || r.entidad_id === undefined || niveles.get(r.entidad_id as string) === 'visible')
    .map(r => ({ r, m: mapRegla(r) }))
    .filter(({ m }) => (!filtro.tipo || m.tipo === filtro.tipo)
      && (filtro.estado === undefined || (filtro.estado === 'pendiente' ? m.aprobada === false : filtro.estado === 'activa' ? m.activa : !m.activa)));
  const pagina = todas.slice(filtro.desplazamiento, filtro.desplazamiento + filtro.limite).map(({ m }): ReglaApi => ({
    id: m.id, tipo: m.tipo, patron: m.patronNorm, categoriaId: m.categoriaId, bancaId: m.bancaId, accion: m.accion, entidadId: m.entidadId,
    entidadNombre: m.accion === 'no_aplica' ? NOMBRE_NO_APLICA : m.entidadId ? nombres.get(m.entidadId) ?? null : null,
    aciertos: m.aciertos, desaciertos: m.desaciertos, origen: m.origen, activa: m.activa, pendienteDeAprobacion: m.aprobada === false,
    confirmadoPorUsuarios: m.confirmadores?.length ?? 0, corregidoPorUsuarios: m.desactivadores?.length ?? 0,
  }));
  return { reglas: pagina, total: todas.length, limite: filtro.limite, desplazamiento: filtro.desplazamiento };
}

/** Desactiva, reactiva o aprueba una regla. Idempotente: repetir la acción devuelve cambio:false sin auditar otra vez. */
export async function cambiarRegla(actor: Actor, reglaId: string, accion: AccionRegla): Promise<{ ok: true; cambio: boolean } | FalloEntidades> {
  if (!puedeAdministrarCatalogo(actor.rol)) return SIN_PERMISO;
  const [cat, regla] = await Promise.all([cargarCatalogo(), supabaseAdmin.from('entidad_reglas').select('id, entidad_id').eq('id', reglaId).maybeSingle()]);
  if (esFallo(cat)) return cat;
  if (regla.error) return falloBd(regla.error, 'regla_leer');
  const fila = regla.data as { id: string; entidad_id: string | null } | null;
  if (!fila || (fila.entidad_id !== null && calcularVisibilidades(cat, actor).get(fila.entidad_id) !== 'visible')) return NO_ENCONTRADA;
  const { data, error } = await supabaseAdmin.rpc('etiquetado_regla_cambiar', { p_regla_id: reglaId, p_accion: accion, p_usuario: actor.userId });
  if (error) return falloBd(error, 'regla_cambiar');
  const r = (data ?? {}) as { existe?: boolean; cambio?: boolean };
  if (r.existe === false) return NO_ENCONTRADA;
  logger.info({ evento: 'entidad_regla_cambiada', userId: actor.userId, reglaId, accion, cambio: r.cambio === true });
  return { ok: true, cambio: r.cambio === true };
}

/** Crea las entidades que falten desde las fichas activas y actualiza nombre/estado de las ya vinculadas. Idempotente. */
export async function sincronizarCatalogo(actor: Actor): Promise<{ creadas: number; actualizadas: number; omitidasPorNombreRepetido: number } | FalloEntidades> {
  if (!puedeAdministrarCatalogo(actor.rol)) return SIN_PERMISO;
  const { data, error } = await supabaseAdmin.rpc('entidades_wallet_sincronizar');
  if (error) return falloBd(error, 'sincronizar');
  const r = (data ?? {}) as { creadas?: number; actualizadas?: number; omitidas_por_nombre_repetido?: number };
  logger.info({ evento: 'entidades_sincronizadas', userId: actor.userId, creadas: r.creadas ?? 0, actualizadas: r.actualizadas ?? 0 });
  return { creadas: r.creadas ?? 0, actualizadas: r.actualizadas ?? 0, omitidasPorNombreRepetido: r.omitidas_por_nombre_repetido ?? 0 };
}
