import { ApiError, apiFetch } from './api-client';
import { leerGet } from './lectura-service';
import { obtenerCostosInventario } from './inventario-pantalla-service';
import { obtenerBancasOError } from './banca-service';
import type { Banca } from '@shared/types/index.js';
import type { CostosInventario } from '@shared/types/inventario-pantalla.js';
import type { CambistaConSaldo } from '@shared/types/mesa-cambio.js';
import {
  MENSAJE_INVERSIONES_SIN_MIGRACION, type Inversion, type RespuestaInversiones, type ValoracionInversion,
} from '@shared/types/panorama.js';

/** Datos de las inversiones o el aviso de que la tabla aún no existe (migración sin aplicar). */
export type DatosInversiones = { sinMigracion: true } | ({ sinMigracion: false } & RespuestaInversiones);

export interface EntradaInversion {
  nombre: string;
  tipoActivo: string;
  valorUsd: number;
  fechaValoracion: string;
  nota: string | null;
}

/** Cambistas con su saldo (misma lectura que la Mesa de cambio, con caché offline). */
export const cargarCambistasPanorama = (): Promise<CambistaConSaldo[]> =>
  leerGet<{ cambistas: CambistaConSaldo[] }>('/api/mesa-cambio/cambistas').then(r => r.cambistas);

/** Inventario a costo; convierte el `{ error }` del servicio en una excepción para el estado de error del bloque. */
export async function cargarCostosPanorama(): Promise<CostosInventario> {
  const r = await obtenerCostosInventario();
  if ('error' in r) throw new Error(r.error);
  return r.dato;
}

/** Cuentas incluidas las archivadas: una archivada con saldo sigue siendo dinero. */
export const cargarCuentasPanorama = (): Promise<Banca[]> => obtenerBancasOError({ incluirArchivadas: true });

const esSinMigracion = (e: unknown): boolean => e instanceof ApiError && e.status === 503 && e.message === MENSAJE_INVERSIONES_SIN_MIGRACION;

export async function cargarInversiones(): Promise<DatosInversiones> {
  try {
    const r = await leerGet<RespuestaInversiones>('/api/panorama/inversiones');
    return { sinMigracion: false, ...r };
  } catch (e) {
    if (esSinMigracion(e)) return { sinMigracion: true };
    throw e;
  }
}

export const crearInversion = (input: EntradaInversion) =>
  apiFetch<{ inversion: Inversion }>('/api/panorama/inversiones', { method: 'POST', body: input });

export const actualizarInversion = (id: string, input: Partial<EntradaInversion>) =>
  apiFetch<{ inversion: Inversion }>(`/api/panorama/inversiones/${id}`, { method: 'PATCH', body: input });

export const archivarInversion = (id: string) =>
  apiFetch<{ ok: true }>(`/api/panorama/inversiones/${id}`, { method: 'DELETE' });

export const obtenerHistorialInversion = (id: string) =>
  apiFetch<{ valoraciones: ValoracionInversion[] }>(`/api/panorama/inversiones/${id}/historial`).then(r => r.valoraciones);
