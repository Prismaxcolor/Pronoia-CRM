import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../../services/api-client';
import { consultaSaldoHistorico } from '../../../services/saldo-historico-service';
import { unirTramos, type ConsultaSaldo, type RespuestaSaldo, type SaldoUnido } from './estadisticas-saldo-historico';

export type EstadoSaldoHistorico =
  | { estado: 'cargando' }
  | { estado: 'error'; mensaje: string; recargar: () => void }
  | { estado: 'listo'; datos: SaldoUnido };

interface Resultado {
  clave: string;
  datos: RespuestaSaldo[] | null;
  error: string | null;
}

/** Peticiones recientes por su consulta exacta: Saldo y Activos (o volver a una pestaña) no repiten la misma petición. Se guarda
 *  la promesa, así dos pestañas que piden lo mismo a la vez comparten UNA llamada. Solo lectura; caduca a los pocos segundos y
 *  una petición fallida se olvida en el acto para poder reintentar. */
const VIGENCIA_MS = 15_000;
const recientes = new Map<string, Promise<RespuestaSaldo>>();

function pedir(c: ConsultaSaldo, bancas: readonly string[]): Promise<RespuestaSaldo> {
  const query = `${consultaSaldoHistorico({ desde: c.desde, hasta: c.hasta, bancas })}${c.puntos?.length ? `&puntos=${c.puntos.join(',')}` : ''}`;
  const previa = recientes.get(query);
  if (previa) return previa;
  const nueva = apiFetch<RespuestaSaldo>(`/api/cochinito/saldo-historico?${query}`);
  recientes.set(query, nueva);
  nueva.then(() => { setTimeout(() => recientes.delete(query), VIGENCIA_MS); }, () => { recientes.delete(query); });
  return nueva;
}

const mensajeDe = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'No se pudo cargar el saldo histórico.');

/** Pide el saldo histórico (solo lectura) de varias consultas a la vez y las une en un mapa por día. Cada pestaña tiene su
 *  propio estado de carga y de error: un fallo aquí no tumba el resto de Estadísticas. `bancas` vacío = todas las que el
 *  usuario puede ver. Mientras la respuesta no corresponde a los parámetros actuales se reporta "cargando". */
export function useSaldoHistorico(consultas: readonly ConsultaSaldo[], bancas: readonly string[], ref: string): EstadoSaldoHistorico {
  const clave = JSON.stringify([consultas, bancas]);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    const [cs, ids] = JSON.parse(clave) as [ConsultaSaldo[], string[]];
    let vigente = true;
    Promise.all(cs.map(c => pedir(c, ids)))
      .then(datos => { if (vigente) setResultado({ clave, datos, error: null }); })
      .catch((e: unknown) => { if (vigente) setResultado({ clave, datos: null, error: mensajeDe(e) }); });
    return () => { vigente = false; };
  }, [clave, intento]);

  const recargar = useCallback(() => { setResultado(null); setIntento(n => n + 1); }, []);
  const datos = resultado?.clave === clave ? resultado.datos : null;
  const unido = useMemo(() => (datos ? unirTramos(datos, ref) : null), [datos, ref]);
  if (resultado?.clave !== clave) return { estado: 'cargando' };
  if (!unido) return { estado: 'error', mensaje: resultado.error ?? 'No se pudo cargar el saldo histórico.', recargar };
  return { estado: 'listo', datos: unido };
}
