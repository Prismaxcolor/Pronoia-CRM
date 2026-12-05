import { supabaseAdmin } from '../config/supabase.js';
import { esObjetoInexistente } from '../utils/migracion-pendiente.js';
import { logger } from '../utils/logger.js';
import type { Inversion, RespuestaInversiones, ValoracionInversion } from '../../../shared/types/panorama.js';
import type { ActualizarInversionInput, CrearInversionInput } from '../schemas/panorama.js';
import {
  MENSAJE_INVERSIONES_SIN_MIGRACION, mapInversion, mapValoracion, parchePorActualizacion, totalInversionesUsd,
} from '../utils/panorama-inversiones.js';

export type FalloPanorama = { error: string; codigo: number };

interface ErrorBd {
  code?: string;
  message?: string;
}

/** 503 si falta la migración, 409 por nombre repetido, 500 (mensaje genérico, detalle solo en el log) en el resto. */
export function falloInversiones(error: ErrorBd | null | undefined, operacion: string, porDefecto: string): FalloPanorama {
  if (esObjetoInexistente(error)) return { error: MENSAJE_INVERSIONES_SIN_MIGRACION, codigo: 503 };
  if (error?.code === '23505') return { error: 'Ya existe una inversión activa con ese nombre.', codigo: 409 };
  if (error?.code === '23514') return { error: 'Algún dato de la inversión no es válido.', codigo: 400 };
  logger.error({ evento: 'panorama_inversiones_error_bd', operacion, codigoBd: error?.code ?? null });
  return { error: porDefecto, codigo: 500 };
}

export async function listarInversiones(): Promise<RespuestaInversiones | FalloPanorama> {
  const { data, error } = await supabaseAdmin
    .from('inversiones')
    .select('*')
    .eq('activo', true)
    .order('nombre');
  if (error) return falloInversiones(error, 'listar', 'No se pudieron cargar las inversiones.');
  const inversiones = (data ?? []).map(mapInversion);
  return { inversiones, totalUsd: totalInversionesUsd(inversiones), calculadoEn: new Date().toISOString() };
}

export async function crearInversion(input: CrearInversionInput, usuarioId: string): Promise<{ inversion: Inversion } | FalloPanorama> {
  const { data, error } = await supabaseAdmin
    .from('inversiones')
    .insert({
      nombre: input.nombre,
      tipo_activo: input.tipoActivo,
      valor_usd: input.valorUsd,
      fecha_valoracion: input.fechaValoracion,
      nota: input.nota,
      creado_por: usuarioId,
      actualizado_por: usuarioId,
    })
    .select()
    .single();
  if (error || !data) return falloInversiones(error, 'crear', 'No se pudo crear la inversión.');
  return { inversion: mapInversion(data) };
}

export async function actualizarInversion(
  id: string, input: ActualizarInversionInput, usuarioId: string,
): Promise<{ inversion: Inversion } | FalloPanorama> {
  const { data, error } = await supabaseAdmin
    .from('inversiones')
    .update(parchePorActualizacion(input, usuarioId))
    .eq('id', id)
    .eq('activo', true)
    .select()
    .maybeSingle();
  if (error) return falloInversiones(error, 'actualizar', 'No se pudo actualizar la inversión.');
  if (!data) return { error: 'Inversión no encontrada.', codigo: 404 };
  return { inversion: mapInversion(data) };
}

/** Archiva (activo = false): el historial de valoraciones se conserva. Archivar una ya archivada responde 404. */
export async function archivarInversion(id: string, usuarioId: string): Promise<{ ok: true } | FalloPanorama> {
  const { data, error } = await supabaseAdmin
    .from('inversiones')
    .update({ activo: false, actualizado_por: usuarioId })
    .eq('id', id)
    .eq('activo', true)
    .select('id')
    .maybeSingle();
  if (error) return falloInversiones(error, 'archivar', 'No se pudo archivar la inversión.');
  if (!data) return { error: 'Inversión no encontrada.', codigo: 404 };
  return { ok: true };
}

/** Historial de valoraciones. 404 si la inversión no existe. Las ARCHIVADAS sí se consultan (su historial se conserva a propósito). */
export async function historialInversion(id: string): Promise<{ valoraciones: ValoracionInversion[] } | FalloPanorama> {
  const existe = await supabaseAdmin.from('inversiones').select('id').eq('id', id).maybeSingle();
  if (existe.error) return falloInversiones(existe.error, 'historial', 'No se pudo cargar el historial.');
  if (!existe.data) return { error: 'Inversión no encontrada.', codigo: 404 };
  const { data, error } = await supabaseAdmin
    .from('inversiones_valoraciones')
    .select('*')
    .eq('inversion_id', id)
    .order('fecha_valoracion', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) return falloInversiones(error, 'historial', 'No se pudo cargar el historial.');
  return { valoraciones: (data ?? []).map(mapValoracion) };
}
