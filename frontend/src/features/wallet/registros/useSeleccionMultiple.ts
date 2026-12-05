import { useCallback, useMemo, useState } from 'react';
import { alternarId, depurarSeleccion, quitarIds } from './registros-seleccion-multiple';

/** Selección múltiple de Registros. `visibles` = ids de lo que hay en pantalla: lo que sale por un filtro sale de la selección. */
export function useSeleccionMultiple(visibles: ReadonlySet<string>) {
  const [guardada, setGuardada] = useState<ReadonlySet<string>>(new Set());
  const seleccion = useMemo(() => depurarSeleccion(guardada, visibles), [guardada, visibles]);
  const alternar = useCallback((id: string) => setGuardada(prev => alternarId(prev, id)), []);
  const reemplazar = useCallback((ids: ReadonlySet<string>) => setGuardada(ids), []);
  const quitar = useCallback((ids: readonly string[]) => setGuardada(prev => quitarIds(prev, ids)), []);
  const limpiar = useCallback(() => setGuardada(new Set()), []);
  return { seleccion, activa: seleccion.size > 0, alternar, reemplazar, quitar, limpiar };
}
