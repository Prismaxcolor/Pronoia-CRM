import { useCallback, useState } from 'react';
import { FILAS_POR_TANDA } from './registros-grupos';

/** Cuántas filas se pintan y cómo pedir más. `clave` cambia con los filtros: al cambiar, se vuelve a la primera tanda. */
export function useFilasVisibles(clave: string) {
  const [tanda, setTanda] = useState<{ clave: string; filas: number }>({ clave: '', filas: FILAS_POR_TANDA });
  const filas = tanda.clave === clave ? tanda.filas : FILAS_POR_TANDA;
  const pedirMas = useCallback(() => setTanda({ clave, filas: filas + FILAS_POR_TANDA }), [clave, filas]);
  return { filas, pedirMas };
}
