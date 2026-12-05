import { supabaseAdmin } from '../config/supabase.js';
import { logger } from '../utils/logger.js';
import { MAX_USUARIOS_RASTREADOS, type Propuesta, type ReglaMotor } from '../utils/entidades-motor.js';
import {
  debeCrearReglaDeCategoria, planearAprendizaje, reglaDebeDesactivarse, type NuevaReglaPlan,
} from '../utils/entidades-aprendizaje.js';
import { enTrozos } from './entidades-etiquetado-contexto.js';

/**
 * Aplica en la base lo que dicta el plan de aprendizaje (utils/entidades-aprendizaje.ts) tras una decisión HUMANA.
 * Es "lo mejor posible": un fallo aquí NUNCA deshace ni bloquea la asignación (se registra y se sigue). Los contadores
 * usan bloqueo optimista (solo se actualizan si no cambiaron entre la lectura y la escritura); un choque se pierde
 * a propósito: son estadísticas, no dinero.
 */

export interface ResumenAprendizaje { reforzadas: number; penalizadas: number; creadas: number; desactivadas: number }

const MAX_MOVIMIENTOS_POR_CATEGORIA = 500;

/** Suma `userId` a la lista de quienes confirmaron/corrigieron, sin repetir y con tope (no crece sin límite). */
export function conUsuario(lista: readonly string[] | undefined, userId: string): string[] {
  const actual = lista ?? [];
  if (actual.includes(userId) || actual.length >= MAX_USUARIOS_RASTREADOS) return [...actual];
  return [...actual, userId];
}

async function ajustarContador(r: ReglaMotor, campo: 'aciertos' | 'desaciertos', userId: string): Promise<{ ok: boolean; desactivada: boolean }> {
  const lista = campo === 'aciertos' ? 'confirmadores' : 'desactivadores';
  const usuarios = conUsuario(campo === 'aciertos' ? r.confirmadores : r.desactivadores, userId);
  const nueva = {
    aciertos: r.aciertos + (campo === 'aciertos' ? 1 : 0),
    desaciertos: r.desaciertos + (campo === 'desaciertos' ? 1 : 0),
    origen: r.origen,
    desactivadores: campo === 'desaciertos' ? usuarios : r.desactivadores,
  };
  // Solo se desactiva con correcciones de 2+ usuarios distintos (reglaDebeDesactivarse lo comprueba).
  const desactivar = campo === 'desaciertos' && reglaDebeDesactivarse(nueva);
  const { data, error } = await supabaseAdmin.from('entidad_reglas')
    .update({ [campo]: r[campo] + 1, [lista]: usuarios, ultima_vez: new Date().toISOString(), ...(desactivar ? { activa: false } : {}) })
    .eq('id', r.id).eq(campo, r[campo]).select('id');
  return { ok: !error && (data?.length ?? 0) > 0, desactivada: desactivar };
}

async function crearRegla(nueva: NuevaReglaPlan, userId: string): Promise<boolean> {
  const { error } = await supabaseAdmin.from('entidad_reglas').insert({
    tipo: nueva.tipo, patron_norm: nueva.patronNorm, banca_id: nueva.bancaId, categoria_id: nueva.categoriaId,
    entidad_id: nueva.entidadId, accion: nueva.accion, aciertos: 1, desaciertos: 0, origen: 'aprendida',
    confirmadores: [userId], desactivadores: [], aprobada: true, creada_por: userId, ultima_vez: new Date().toISOString(),
  });
  // 23505 = otra confirmación creó la misma regla a la vez: no es un error.
  return !error || error.code === '23505';
}

type Humana = { entidad_id: string | null };

/** Confirmaciones humanas del mismo movimiento-categoría: [misma meta, total]. */
async function confirmacionesDeCategoria(categoriaId: string, entidadId: string | null): Promise<[number, number]> {
  const { data: movs } = await supabaseAdmin.from('movimientos').select('id').eq('categoria_id', categoriaId).eq('anulado', false).limit(MAX_MOVIMIENTOS_POR_CATEGORIA);
  const ids = ((movs as Array<{ id: string }> | null) ?? []).map(m => m.id);
  const humanas: Humana[] = [];
  for (const trozo of enTrozos(ids)) {
    const { data } = await supabaseAdmin.from('movimiento_entidades').select('entidad_id, confirmado_por').eq('rol', 'principal').in('movimiento_id', trozo);
    humanas.push(...((data as Array<Humana & { confirmado_por: string | null }> | null) ?? []).filter(f => f.confirmado_por !== null));
  }
  return [humanas.filter(h => h.entidad_id === entidadId).length, humanas.length];
}

async function evaluarReglaDeCategoria(categoriaId: string | null, entidadId: string | null, reglas: readonly ReglaMotor[], userId: string): Promise<boolean> {
  if (!categoriaId) return false;
  const yaExiste = reglas.some(r => r.tipo === 'categoria' && r.categoriaId === categoriaId && (r.accion === 'no_aplica' ? null : r.entidadId) === entidadId);
  if (yaExiste) return false;
  const [misma, total] = await confirmacionesDeCategoria(categoriaId, entidadId);
  if (!debeCrearReglaDeCategoria(misma, total)) return false;
  const { error } = await supabaseAdmin.from('entidad_reglas').insert({
    tipo: 'categoria', patron_norm: '', categoria_id: categoriaId, entidad_id: entidadId,
    accion: entidadId === null ? 'no_aplica' : 'asignar', aciertos: misma, desaciertos: 0, origen: 'aprendida',
    // Una regla de categoría decide por TODA la categoría: nace pendiente hasta que un administrador la apruebe.
    confirmadores: [userId], desactivadores: [], aprobada: false, creada_por: userId,
  });
  return !error;
}

export async function aplicarAprendizaje(args: {
  userId: string;
  movimiento: { descripcion: string | null; categoriaId: string | null; anulado: boolean };
  entidadId: string | null;
  propuesta: Propuesta | null;
  reglas: readonly ReglaMotor[];
}): Promise<ResumenAprendizaje> {
  const resumen = { reforzadas: 0, penalizadas: 0, creadas: 0, desactivadas: 0 };
  try {
    const plan = planearAprendizaje({
      movimiento: args.movimiento, eleccion: { entidadId: args.entidadId, origen: 'manual' }, propuesta: args.propuesta, reglas: args.reglas,
    });
    const porId = new Map(args.reglas.map(r => [r.id, r] as const));
    for (const id of plan.reforzar) {
      const r = porId.get(id);
      if (r && (await ajustarContador(r, 'aciertos', args.userId)).ok) resumen.reforzadas += 1;
    }
    for (const id of plan.penalizar) {
      const r = porId.get(id);
      const res = r ? await ajustarContador(r, 'desaciertos', args.userId) : null;
      if (res?.ok) { resumen.penalizadas += 1; if (res.desactivada) resumen.desactivadas += 1; }
    }
    for (const nueva of plan.crear) if (await crearRegla(nueva, args.userId)) resumen.creadas += 1;
    if (!args.movimiento.anulado) await evaluarReglaDeCategoria(args.movimiento.categoriaId, args.entidadId, args.reglas, args.userId);
  } catch (e) {
    logger.warn({ evento: 'entidades_aprendizaje_fallido', userId: args.userId, mensaje: e instanceof Error ? e.message : String(e) });
  }
  return resumen;
}
