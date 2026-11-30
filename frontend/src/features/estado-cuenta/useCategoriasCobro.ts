import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CategoriaWallet } from '@shared/types/index.js';
import { obtenerCategoriasCobro } from '../../services/cobro-service';
import { obtenerCategoriasPago } from '../../services/pago-service';
import { opcionesDeCobro, opcionesDePago } from './categoria-cobro';

export interface CategoriasCobro {
  opciones: CategoriaWallet[];
  cargando: boolean;
  /** true si la petición falló: no se sabe qué categorías hay, así que no se debe registrar un cobro con dinero. */
  fallo: boolean;
  reintentar: () => void;
}

const SIN_OPCIONES: CategoriaWallet[] = [];

/**
 * Carga las categorías entre las que se elige al registrar un cobro. Si no hay ninguna configurada la lista queda
 * vacía y el cobro no pide categoría; si la petición falla, `fallo` es true y la pantalla ofrece reintentar.
 * Con `uso = 'pago'` carga las de un pago a proveedor (egresos): son opcionales, sin elección el servidor usa la fija.
 * `habilitado = false` no hace la petición.
 */
export function useCategoriasCobro(habilitado: boolean, uso: 'cobro' | 'pago' = 'cobro'): CategoriasCobro {
  const [intento, setIntento] = useState(0);
  const solicitud = useMemo(() => ({ habilitado, uso, intento }), [habilitado, uso, intento]);
  const [resultado, setResultado] = useState<{
    solicitud: typeof solicitud;
    opciones: CategoriaWallet[];
    fallo: boolean;
  } | null>(null);

  useEffect(() => {
    if (!solicitud.habilitado) return;
    let cancelado = false;
    const { uso } = solicitud;
    const registrarFallo = () => {
      if (!cancelado) setResultado({ solicitud, opciones: SIN_OPCIONES, fallo: true });
    };
    (uso === 'pago' ? obtenerCategoriasPago() : obtenerCategoriasCobro())
      .then(r => {
        if (cancelado) return;
        if ('error' in r) return registrarFallo();
        const opciones = (uso === 'pago' ? opcionesDePago : opcionesDeCobro)(r.categorias);
        setResultado({ solicitud, opciones, fallo: false });
      })
      .catch(registrarFallo);
    return () => { cancelado = true; };
  }, [solicitud]);

  const reintentar = useCallback(() => setIntento(n => n + 1), []);
  const actual = resultado?.solicitud === solicitud ? resultado : null;
  return {
    opciones: actual?.opciones ?? SIN_OPCIONES,
    cargando: habilitado && actual === null,
    fallo: actual?.fallo ?? false,
    reintentar,
  };
}
