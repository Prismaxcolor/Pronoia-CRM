/** Lógica pura de inversiones (sin BD): mapeo de filas, total a centavos y construcción del patch de actualización. */
import type { Inversion, ValoracionInversion } from '../../../shared/types/panorama.js';
import type { ActualizarInversionInput } from '../schemas/panorama.js';

export const MENSAJE_INVERSIONES_SIN_MIGRACION = 'Falta aplicar la migración de inversiones (docs/migration_inversiones.sql).';

const aCentavos = (n: number): number => Math.round((n + Number.EPSILON) * 100);

export function mapInversion(row: Record<string, unknown>): Inversion {
  return {
    id: String(row.id),
    nombre: String(row.nombre),
    tipoActivo: String(row.tipo_activo),
    valorUsd: Number(row.valor_usd),
    nota: (row.nota as string | null) ?? null,
    fechaValoracion: String(row.fecha_valoracion).slice(0, 10),
    creadoEn: String(row.created_at),
    actualizadoEn: String(row.updated_at),
  };
}

export function mapValoracion(row: Record<string, unknown>): ValoracionInversion {
  return {
    id: String(row.id),
    valorUsd: Number(row.valor_usd),
    fechaValoracion: String(row.fecha_valoracion).slice(0, 10),
    nota: (row.nota as string | null) ?? null,
    registradaEn: String(row.created_at),
  };
}

/** Suma en USD sumando centavos enteros (evita acumular error de coma flotante). Valores no finitos se ignoran. */
export function totalInversionesUsd(inversiones: ReadonlyArray<Pick<Inversion, 'valorUsd'>>): number {
  const centavos = inversiones.reduce((acc, i) => (Number.isFinite(i.valorUsd) ? acc + aCentavos(i.valorUsd) : acc), 0);
  return centavos / 100;
}

/** Columnas de BD a escribir en una actualización; solo las que vienen en la petición (sin mutar la entrada). */
export function parchePorActualizacion(input: ActualizarInversionInput, usuarioId: string): Record<string, unknown> {
  const parche: Record<string, unknown> = { actualizado_por: usuarioId };
  if (input.nombre !== undefined) parche.nombre = input.nombre;
  if (input.tipoActivo !== undefined) parche.tipo_activo = input.tipoActivo;
  if (input.valorUsd !== undefined) parche.valor_usd = input.valorUsd;
  if (input.fechaValoracion !== undefined) parche.fecha_valoracion = input.fechaValoracion;
  if (input.nota !== undefined) parche.nota = input.nota;
  return parche;
}
