import { apiFetch, ApiError } from './api-client';
import { avisarAsignaciones } from '../features/wallet/etiquetas/asignaciones-eventos';
import type {
  AsignarEntidadesBody, EntidadWallet, ListadoEntidades, PaginaColaSinIdentificar, RespuestaAsignaciones, ResultadoAsignacion,
  SugerenciaParaBorrador,
} from '@shared/types/entidades-wallet.js';

/**
 * Cliente de las etiquetas por persona (/api/cochinito/entidades*). Solo clasifica: nunca toca montos. Ninguna función
 * lanza: un fallo vuelve como `{ error, status }` (status 503 = falta aplicar la migración en la base).
 */
export interface FalloEtiquetas { error: string; status?: number }
export type Resultado<T> = T | FalloEtiquetas;

export const esFalloEtiquetas = (x: unknown): x is FalloEtiquetas => typeof x === 'object' && x !== null && 'error' in x;

const BASE = '/api/cochinito';

async function ejecutar<T>(accion: () => Promise<T>, porDefecto: string): Promise<Resultado<T>> {
  try {
    return await accion();
  } catch (e) {
    return { error: e instanceof Error && e.message ? e.message : porDefecto, status: e instanceof ApiError ? e.status : undefined };
  }
}

const consulta = (params: Record<string, string | number | boolean | undefined>): string => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v));
  const texto = q.toString();
  return texto ? `?${texto}` : '';
};

/** Catálogo cerrado de personas (solo las que el usuario puede ver). */
export const obtenerEntidades = (p: { busqueda?: string; incluirArchivadas?: boolean; limite?: number; desplazamiento?: number } = {}) =>
  ejecutar(() => apiFetch<ListadoEntidades>(`${BASE}/entidades${consulta({ ...p, limite: p.limite ?? 200 })}`), 'No se pudo cargar la lista de personas.');

export const crearEntidad = (cuerpo: { nombre: string; clase?: EntidadWallet['clase']; color?: string | null; roles?: string[] }) =>
  ejecutar(
    () => apiFetch<{ entidad: EntidadWallet; repetida: boolean }>(`${BASE}/entidades`, { method: 'POST', body: cuerpo }),
    'No se pudo agregar la persona.',
  );

/** Archivar (`activo: false`) o restaurar (`true`). Las personas nunca se borran. */
export const cambiarActivoEntidad = (id: string, activo: boolean) =>
  ejecutar(
    () => apiFetch<{ entidad: EntidadWallet }>(`${BASE}/entidades/${id}`, { method: 'PATCH', body: { activo } }),
    'No se pudo actualizar la persona.',
  );

export const obtenerSugerencias = (params: Record<string, string>) =>
  ejecutar(() => apiFetch<SugerenciaParaBorrador>(`${BASE}/entidades/sugerencias${consulta(params)}`), 'No se pudieron cargar las sugerencias.');

export const obtenerCola = (p: { limite?: number; desplazamiento?: number; incluirPospuestas?: boolean } = {}) =>
  ejecutar(() => apiFetch<PaginaColaSinIdentificar>(`${BASE}/entidades/cola${consulta(p)}`), 'No se pudo cargar la bandeja.');

/** Asignaciones de un rango de fechas (y cuentas), una página de hasta 200 movimientos. */
export const obtenerAsignacionesRango = (p: { desde: string; hasta: string; bancaIds?: readonly string[]; limite?: number; desplazamiento?: number }) =>
  ejecutar(
    () => apiFetch<RespuestaAsignaciones>(`${BASE}/entidades/asignaciones${consulta({
      desde: p.desde, hasta: p.hasta, bancaIds: p.bancaIds && p.bancaIds.length > 0 ? p.bancaIds.join(',') : undefined,
      limite: p.limite, desplazamiento: p.desplazamiento,
    })}`),
    'No se pudieron cargar las personas de los movimientos.',
  );

/** Elegir, confirmar o corregir la persona de un movimiento (o "No aplica"). Idempotente. */
export const asignarEntidades = (movimientoId: string, cuerpo: AsignarEntidadesBody) =>
  ejecutar(async () => {
    const r = await apiFetch<ResultadoAsignacion>(`${BASE}/movimientos/${movimientoId}/entidades`, { method: 'PUT', body: cuerpo });
    avisarAsignaciones(r.asignaciones ?? []);
    return r;
  }, 'No se pudo asignar la persona.');

export const posponerEnCola = (movimientoId: string) =>
  ejecutar(() => apiFetch<{ ok: true }>(`${BASE}/entidades/cola/${movimientoId}/posponer`, { method: 'POST', body: {} }), 'No se pudo omitir el movimiento.');

/** Deja el movimiento sin persona (lo vuelve a poner en «Sin identificar»). */
export const quitarEntidades = (movimientoId: string) =>
  ejecutar(() => apiFetch<{ ok: true; cambio: boolean }>(`${BASE}/movimientos/${movimientoId}/entidades/quitar`, { method: 'POST', body: {} }), 'No se pudo deshacer.');
