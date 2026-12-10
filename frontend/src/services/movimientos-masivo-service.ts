import { apiFetch } from './api-client';
import { estadoDeError, resultadoDesconocido } from './resultado-desconocido';
import type { CuerpoAnularMasivo, CuerpoCategoriaMasiva, CuerpoNotaMasiva, RespuestaMasiva } from '@shared/types/movimientos-masivo.js';

/** Acciones masivas de Registros (T9). Cada llamada lleva su `clientRequestId`: un doble envío o un reintento no repite nada. */

const BASE = '/api/cochinito/masivo/movimientos';

/** `desconocido`: no hubo respuesta o fue 5xx/408 (pudo guardarse); `status`: código HTTP si el servidor respondió. */
export type ResultadoMasivo = RespuestaMasiva | { error: string; desconocido: boolean; status?: number };

async function enviar(ruta: string, cuerpo: object, porDefecto: string): Promise<ResultadoMasivo> {
  try {
    return await apiFetch<RespuestaMasiva>(`${BASE}/${ruta}`, { method: 'POST', body: cuerpo });
  } catch (e) {
    return {
      error: e instanceof Error && e.message ? e.message : porDefecto,
      desconocido: resultadoDesconocido(e),
      status: estadoDeError(e),
    };
  }
}

export const anularMasivo = (c: CuerpoAnularMasivo) => enviar('anular', c, 'No se pudieron anular los registros.');
export const cambiarCategoriaMasiva = (c: CuerpoCategoriaMasiva) => enviar('categoria', c, 'No se pudo cambiar la categoría de los registros.');
export const cambiarNotaMasiva = (c: CuerpoNotaMasiva) => enviar('nota', c, 'No se pudo cambiar la nota de los registros.');
