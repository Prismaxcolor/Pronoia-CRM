import { apiFetch, ApiError } from './api-client';
import type { Banca, GrupoWallet, TipoBanca } from '@shared/types/index.js';
import type { TipoWallet } from '../../../shared/types/banca-wallet.js';

/** Resultado de una escritura: o salió bien, o trae el mensaje del servidor (p. ej. "falta aplicar la migración"). */
export type ResultadoEscritura<T> = { ok: true; dato: T } | { ok: false; error: string; status?: number };

function falla(err: unknown, porDefecto: string): { ok: false; error: string; status?: number } {
  if (err instanceof ApiError) return { ok: false, error: err.message || porDefecto, status: err.status };
  return { ok: false, error: porDefecto };
}

/** Campos de la Wallet nueva que se agregan al alta y a la edición de una cuenta. */
export interface CamposWalletCuenta {
  tipoWallet?: TipoWallet | null;
  numeroCuenta?: string | null;
  saldoMinimo?: number | null;
  saldoMaximo?: number | null;
}

export interface AltaCuentaWallet extends CamposWalletCuenta {
  nombre: string;
  tipo: TipoBanca;
  moneda: string;
  descripcion: string;
  color?: string | null;
  imagenUrl?: string | null;
  telegramChatId?: string | null;
  telegramReportesActivos?: boolean;
  grupoWallet?: GrupoWallet | null;
}

export interface EdicionCuentaWallet extends CamposWalletCuenta {
  nombre?: string;
  tipo?: TipoBanca;
  descripcion?: string;
  color?: string | null;
  imagenUrl?: string | null;
  telegramChatId?: string | null;
  telegramReportesActivos?: boolean;
  grupoWallet?: GrupoWallet | null;
}

export async function crearCuentaWallet(input: AltaCuentaWallet): Promise<ResultadoEscritura<Banca>> {
  try {
    const { banca } = await apiFetch<{ banca: Banca }>('/api/cochinito/bancas', { method: 'POST', body: input });
    return { ok: true, dato: banca };
  } catch (err) {
    return falla(err, 'No se pudo crear la cuenta. Intenta de nuevo.');
  }
}

export async function actualizarCuentaWallet(id: string, campos: EdicionCuentaWallet): Promise<ResultadoEscritura<null>> {
  try {
    await apiFetch(`/api/cochinito/bancas/${encodeURIComponent(id)}`, { method: 'PATCH', body: campos });
    return { ok: true, dato: null };
  } catch (err) {
    return falla(err, 'No se pudo actualizar la cuenta. Intenta de nuevo.');
  }
}

export interface EntradaAjusteSaldo {
  saldoObjetivo: number;
  /** Saldo que la persona vio: si ya cambió, el servidor rechaza el ajuste. */
  saldoActual: number;
  motivo: string;
  /** UUID del intento: un reintento con el mismo id no registra el ajuste dos veces. */
  clientRequestId: string;
}

export interface AjusteRegistrado {
  saldoAnterior: number;
  saldoResultante: number;
  advertencia?: string;
  repetida?: boolean;
}

/** "Ajustar saldo": crea un ingreso o egreso por la diferencia. TOCA DINERO; `status` permite distinguir rechazo claro de duda. */
export async function ajustarSaldoCuenta(id: string, entrada: EntradaAjusteSaldo): Promise<ResultadoEscritura<AjusteRegistrado>> {
  try {
    const r = await apiFetch<AjusteRegistrado>(`/api/cochinito/bancas/${encodeURIComponent(id)}/ajustar-saldo`, { method: 'POST', body: entrada });
    return { ok: true, dato: r };
  } catch (err) {
    return falla(err, 'No se pudo ajustar el saldo. Revisa tu conexión y vuelve a intentarlo.');
  }
}

/** Guarda el orden GLOBAL de las cuentas (D-11 b): `ids` en el orden deseado. */
export async function guardarOrdenCuentas(ids: readonly string[]): Promise<ResultadoEscritura<string[]>> {
  try {
    const r = await apiFetch<{ ids: string[] }>('/api/cochinito/bancas/orden', { method: 'PUT', body: { ids } });
    return { ok: true, dato: r.ids };
  } catch (err) {
    return falla(err, 'No se pudo guardar el orden de las cuentas.');
  }
}
