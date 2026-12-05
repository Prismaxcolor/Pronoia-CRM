import { useCallback, useEffect, useState } from 'react';
import type { SaldoHistorico } from '@shared/types/saldo-historico.js';
import { obtenerSaldoHistorico, type FiltroSaldoHistorico } from '../../../services/saldo-historico-service';

export interface EstadoSaldoHistorico {
  datos: SaldoHistorico | null;
  /** Pidiendo datos nuevos (con `datos` de la petición anterior ya descartados). */
  cargando: boolean;
  error: string | null;
  recargar: () => void;
}

/** Peticiones en curso por consulta: dos pantallas que piden lo mismo a la vez comparten UNA sola lectura (no se guarda nada al terminar). */
const enCurso = new Map<string, ReturnType<typeof obtenerSaldoHistorico>>();
function pedirCompartido(filtro: FiltroSaldoHistorico, clave: string): ReturnType<typeof obtenerSaldoHistorico> {
  const previa = enCurso.get(clave);
  if (previa) return previa;
  const nueva = obtenerSaldoHistorico(filtro).finally(() => { enCurso.delete(clave); });
  enCurso.set(clave, nueva);
  return nueva;
}

type Resultado = { clave: string; datos: SaldoHistorico } | { clave: string; error: string };

/** Clave estable de una consulta: cambia solo si cambia el rango, las cuentas o las archivadas. */
export const claveFiltroSaldo = (f: FiltroSaldoHistorico): string =>
  `${f.desde}|${f.hasta}|${[...(f.bancas ?? [])].sort().join(',')}|${f.incluirArchivadas ? 1 : 0}`;

/**
 * Saldo histórico (solo lectura) de GET /api/cochinito/saldo-historico. `filtro` null = no pedir nada.
 * `version` sube cuando la pantalla cambió datos (crear o anular un registro) y obliga a pedirlo de nuevo.
 * Una respuesta vieja nunca pisa a una nueva: se descarta por clave.
 */
export function useSaldoHistorico(filtro: FiltroSaldoHistorico | null, version = 0): EstadoSaldoHistorico {
  const [reintento, setReintento] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const clave = filtro ? `${claveFiltroSaldo(filtro)}|${version}|${reintento}` : null;

  useEffect(() => {
    if (!filtro || clave === null) return;
    let vigente = true;
    void pedirCompartido(filtro, `${claveFiltroSaldo(filtro)}|${version}`).then(r => {
      if (!vigente) return;
      setResultado('error' in r ? { clave, error: r.error } : { clave, datos: r });
    });
    return () => { vigente = false; };
    // `filtro` se recrea en cada render; la clave ya resume todo lo que cambia la petición.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);

  const recargar = useCallback(() => setReintento(n => n + 1), []);
  if (!filtro || !resultado || resultado.clave !== clave) return { datos: null, cargando: filtro !== null, error: null, recargar };
  return 'error' in resultado
    ? { datos: null, cargando: false, error: resultado.error, recargar }
    : { datos: resultado.datos, cargando: false, error: null, recargar };
}
