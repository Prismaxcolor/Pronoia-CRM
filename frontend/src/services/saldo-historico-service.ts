import { apiFetch } from './api-client';
import type { SaldoHistorico } from '@shared/types/saldo-historico.js';

/** Cliente de GET /api/cochinito/saldo-historico (solo lectura). Contrato: shared/types/saldo-historico.ts. */

export type ResultadoSaldoHistorico = SaldoHistorico | { error: string };

export interface FiltroSaldoHistorico {
  /** YYYY-MM-DD (no hace falta con `puntos`). */
  desde?: string;
  /** YYYY-MM-DD; el rango admite como máximo 367 días contando ambos extremos (no hace falta con `puntos`). */
  hasta?: string;
  /** Hasta 60 días puntuales en UNA petición: la respuesta trae solo esos días (rango deducido; desde/hasta se ignoran). */
  puntos?: readonly string[];
  /** Vacío u omitido = todas las cuentas que el usuario puede ver. */
  bancas?: readonly string[];
  incluirArchivadas?: boolean;
}

export const MAX_DIAS_SALDO_HISTORICO = 367;

/** Arma la query string con los parámetros que el servidor entiende (puro, para poder probarlo). */
export function consultaSaldoHistorico(f: FiltroSaldoHistorico): string {
  const q = new URLSearchParams();
  if (f.desde) q.set('desde', f.desde);
  if (f.hasta) q.set('hasta', f.hasta);
  if (f.puntos && f.puntos.length > 0) q.set('puntos', f.puntos.join(','));
  if (f.bancas && f.bancas.length > 0) q.set('bancas', f.bancas.join(','));
  if (f.incluirArchivadas) q.set('incluirArchivadas', 'true');
  return q.toString();
}

export async function obtenerSaldoHistorico(f: FiltroSaldoHistorico): Promise<ResultadoSaldoHistorico> {
  try {
    return await apiFetch<SaldoHistorico>(`/api/cochinito/saldo-historico?${consultaSaldoHistorico(f)}`);
  } catch (e) {
    return { error: e instanceof Error && e.message ? e.message : 'No se pudo cargar el saldo histórico.' };
  }
}

/** Saldo total en USD al cierre de `fecha` (Registros: "Saldo $…" de cada cabecera de grupo); null si el día no está en la serie. */
export function saldoTotalUsdEn(s: SaldoHistorico, fecha: string): number | null {
  return s.total.serie.find(p => p.fecha === fecha)?.saldoUsd ?? null;
}

/** Saldo de una cuenta, en su moneda, al cierre de `fecha` (Registros por cuenta, REG-61); null si no hay dato. */
export function saldoCuentaEn(s: SaldoHistorico, bancaId: string, fecha: string): number | null {
  return s.cuentas.find(c => c.bancaId === bancaId)?.serie.find(p => p.fecha === fecha)?.saldo ?? null;
}
