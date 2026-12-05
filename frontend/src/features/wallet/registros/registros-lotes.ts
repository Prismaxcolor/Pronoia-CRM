/** Envío de una selección grande en llamadas pequeñas (T9). Lógica pura (el envío se inyecta); se prueba en
 *  backend/tests/wallet-registros-seleccion-multiple.test.ts.
 *
 *  Cada llamada lleva su propio `clientRequestId` y se envían EN SERIE: así ninguna puede acercarse al límite de tiempo
 *  de la función del servidor y, si una se corta, se reintenta con el mismo identificador sin repetir las anteriores
 *  (sus informes se conservan). Un lote que el servidor rechazó por completo (409 sin ninguno aplicado) se cuenta como
 *  rechazado y se sigue con los demás; cualquier otro fallo detiene el proceso para que la persona decida. */

import type { OperacionMasiva, RespuestaMasiva, ResultadoItemMasivo } from '@shared/types/movimientos-masivo.js';

export const MENSAJE_PUEDE_ESTAR_GUARDADO =
  'No se pudo confirmar si este grupo de registros se guardó. Puede que ya se haya guardado: revisa Registros antes de reintentar.';

export type RespuestaEnvio = RespuestaMasiva | { error: string; desconocido: boolean; status?: number };

export interface OpcionesProceso {
  operacion: OperacionMasiva;
  lotes: ReadonlyArray<readonly string[]>;
  /** Informes ya obtenidos en intentos anteriores (mismo índice que `lotes`; null = pendiente). No se muta. */
  previos: ReadonlyArray<RespuestaMasiva | null>;
  idDe: (indice: number) => string;
  enviar: (ids: readonly string[], clientRequestId: string) => Promise<RespuestaEnvio>;
  alAvanzar?: (hechos: number, total: number) => void;
}

export interface ResultadoProceso {
  informes: Array<RespuestaMasiva | null>;
  /** Mensaje si el proceso se detuvo antes de terminar; null si se completó. */
  error: string | null;
}

/** Informe de un lote que el servidor rechazó entero: todos sus registros quedan como rechazados con el motivo recibido. */
export function informeDeLoteRechazado(operacion: OperacionMasiva, ids: readonly string[], motivo: string, codigo: number): RespuestaMasiva {
  const resultados: ResultadoItemMasivo[] = ids.map(id => ({ id, estado: 'rechazado', motivo, codigo }));
  return { operacion, solicitados: ids.length, aplicados: 0, rechazados: ids.length, resultados };
}

export async function procesarLotes(o: OpcionesProceso): Promise<ResultadoProceso> {
  const informes = [...o.previos];
  for (let i = 0; i < o.lotes.length; i += 1) {
    if (informes[i]) continue;
    const r = await o.enviar(o.lotes[i], o.idDe(i));
    if (!('error' in r)) {
      informes[i] = r;
    } else if (r.status === 409 && !r.desconocido) {
      informes[i] = informeDeLoteRechazado(o.operacion, o.lotes[i], r.error, 409);
    } else {
      return { informes, error: r.desconocido ? MENSAJE_PUEDE_ESTAR_GUARDADO : r.error };
    }
    o.alAvanzar?.(informes.filter(Boolean).length, o.lotes.length);
  }
  return { informes, error: null };
}
