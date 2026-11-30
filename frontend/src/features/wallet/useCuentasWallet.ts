import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Banca } from '@shared/types/index.js';
import { obtenerBancasOError } from '../../services/banca-service';
import { guardarOrdenCuentas } from '../../services/banca-wallet-service';
import { useAuth } from '../../hooks/use-auth-context';
import { ordenarBancas } from '../cochinito/orden-bancas';
import { secuenciaTrasMover } from './wallet-cuentas-logica';
import { useOrdenBancas } from '../cochinito/useOrdenBancas';
import { cuentasSoportanOrdenGlobal } from './wallet-tipos-cuenta';

/**
 * Cuentas de la Wallet nueva en el orden GLOBAL guardado en la base (D-11 b): todos los dispositivos ven el mismo.
 * Si la migración del orden aún no está aplicada, usa el orden personal de cada usuario (el de la Wallet clásica).
 * Con `incluirArchivadas` también trae las archivadas (se marcan con `archivada`).
 * Distingue "no se pudo cargar" de "no hay cuentas": `error` solo es true si la carga falló.
 */
export function useCuentasWallet(incluirArchivadas = false) {
  const { usuario } = useAuth();
  const [bancas, setBancas] = useState<Banca[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);
  const [intento, setIntento] = useState(0);
  // Orden recién movido, mientras el servidor confirma (se descarta al recargar).
  const [ordenPendiente, setOrdenPendiente] = useState<string[] | null>(null);
  const [errorOrden, setErrorOrden] = useState<string | null>(null);
  const personal = useOrdenBancas(usuario?.id, bancas);

  useEffect(() => {
    let vigente = true;
    obtenerBancasOError({ incluirArchivadas })
      .then(b => { if (vigente) { setBancas(b); setError(false); setOrdenPendiente(null); } })
      .catch(() => { if (vigente) setError(true); })
      .finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, [intento, incluirArchivadas]);

  const recargar = useCallback(() => { setCargando(true); setIntento(n => n + 1); }, []);
  const ordenGlobal = useMemo(() => cuentasSoportanOrdenGlobal(bancas), [bancas]);
  const cuentas = useMemo(
    () => (ordenGlobal ? (ordenPendiente ? ordenarBancas(bancas, ordenPendiente) : bancas) : personal.ordenadas),
    [ordenGlobal, ordenPendiente, bancas, personal.ordenadas],
  );

  const moverGlobal = useCallback(async (id: string, desplazamiento: number) => {
    const anterior = cuentas.map(c => c.id);
    const nuevo = secuenciaTrasMover(cuentas, id, desplazamiento);
    setErrorOrden(null);
    setOrdenPendiente(nuevo);
    const r = await guardarOrdenCuentas(nuevo);
    if (!r.ok) { setOrdenPendiente(anterior); setErrorOrden(r.error); }
  }, [cuentas]);

  const mover = useCallback((id: string, desplazamiento: number) => {
    if (ordenGlobal) void moverGlobal(id, desplazamiento); else personal.mover(id, desplazamiento);
  }, [ordenGlobal, moverGlobal, personal]);

  return {
    cuentas, cargando, error, recargar, mover,
    restablecer: personal.restablecer,
    /** Solo el orden personal (sin migración) se puede restablecer: el global es de todos. */
    ordenPersonalizado: !ordenGlobal && personal.personalizado,
    ordenGlobal,
    errorOrden,
  };
}
