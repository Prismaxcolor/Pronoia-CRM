import { localOperacion } from '../../../lib/operacion-galpon';
import { useCallback, useEffect, useState } from 'react';
import type { EntidadWallet } from '@shared/types/entidades-wallet.js';
import { esFalloEtiquetas, obtenerEntidades, type FalloEtiquetas } from '../../../services/entidades-wallet-service';
import { claveRecientes, leerRecientes, registrarReciente } from './etiquetas-logica';

interface Estado {
  entidades: EntidadWallet[];
  cargando: boolean;
  fallo: FalloEtiquetas | null;
}

/** Catálogo cerrado de personas que el usuario puede ver. `fallo.status === 503` = la migración aún no está aplicada. */
export function useCatalogoPersonas(incluirArchivadas = false, activo = true) {
  const [estado, setEstado] = useState<Estado>({ entidades: [], cargando: activo, fallo: null });
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    if (!activo) return;
    let vigente = true;
    obtenerEntidades({ incluirArchivadas }).then(r => {
      if (!vigente) return;
      setEstado(esFalloEtiquetas(r) ? { entidades: [], cargando: false, fallo: r } : { entidades: r.entidades, cargando: false, fallo: null });
    });
    return () => { vigente = false; };
  }, [incluirArchivadas, activo, intento]);

  const recargar = useCallback(() => {
    setEstado(e => ({ ...e, cargando: true, fallo: null }));
    setIntento(n => n + 1);
  }, []);

  return { ...estado, recargar };
}

function leerAlmacenados(clave: string): string[] {
  try { return leerRecientes(localOperacion.getItem(clave)); } catch { return []; }
}

/** Últimas personas elegidas por ESTE usuario en este equipo (nada se envía al servidor). */
export function useRecientesPersonas(usuarioId: string | undefined) {
  const clave = claveRecientes(usuarioId);
  // Cada lectura queda atada a su clave: si cambia el usuario se vuelve a leer (nunca se ven los recientes de otro).
  const [guardado, setGuardado] = useState<{ clave: string; ids: string[] } | null>(null);
  const ids = guardado?.clave === clave ? guardado.ids : leerAlmacenados(clave);
  const recordar = (id: string) => {
    const nuevos = registrarReciente(ids, id);
    try { localOperacion.setItem(clave, JSON.stringify(nuevos)); } catch { /* sin almacenamiento: solo no se recuerdan */ }
    setGuardado({ clave, ids: nuevos });
  };
  return { recientesIds: ids, recordar };
}
