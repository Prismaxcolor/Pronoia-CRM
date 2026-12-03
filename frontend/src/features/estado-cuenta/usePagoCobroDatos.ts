import { useCallback, useEffect, useState } from 'react';
import type { Banca } from '@shared/types/index.js';
import { obtenerBancasOError } from '../../services/banca-service';
import { obtenerTasaOficial } from '../../services/tasa-service';
import { bancasEditables } from '../usuarios/acceso-bancas';
import { faseDeCarga, mensajeErrorCarga, type FaseCarga } from './pago-cobro-carga';

export interface DatosPagoCobro {
  bancas: Banca[];
  /** Bs por USD (BCV); null si no se pudo obtener (no bloquea: solo importa si se cobra a una cuenta en Bs). */
  tasa: number | null;
}

const SIN_DATOS: DatosPagoCobro = { bancas: [], tasa: null };

export interface PagoCobroDatos extends DatosPagoCobro {
  fase: FaseCarga;
  /** Texto del aviso cuando `fase` es 'error'. */
  mensajeError: string | null;
  reintentar: () => void;
}

export function usePagoCobroDatos(alCargar: (bancas: Banca[]) => void): PagoCobroDatos {
  const [datos, setDatos] = useState<DatosPagoCobro>(SIN_DATOS);
  const [fase, setFase] = useState<FaseCarga>('cargando');
  const [mensajeError, setMensajeError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    let cancelado = false;
    Promise.allSettled([
      obtenerBancasOError(),
      obtenerTasaOficial(),
    ]).then(([bancas, tasa]) => {
      if (cancelado) return;
      const esenciales = [bancas];
      if (faseDeCarga(esenciales) === 'error') {
        setMensajeError(mensajeErrorCarga(esenciales));
        setFase('error');
        return;
      }
      const bancasOk = bancas.status === 'fulfilled' ? bancasEditables(bancas.value) : [];
      setDatos({
        bancas: bancasOk,
        tasa: tasa.status === 'fulfilled' ? (tasa.value?.tasa ?? null) : null,
      });
      alCargar(bancasOk);
      setMensajeError(null);
      setFase('listo');
    });
    return () => { cancelado = true; };
  }, [intento, alCargar]);

  const reintentar = useCallback(() => { setFase('cargando'); setMensajeError(null); setIntento(n => n + 1); }, []);
  return { ...datos, fase, mensajeError, reintentar };
}
