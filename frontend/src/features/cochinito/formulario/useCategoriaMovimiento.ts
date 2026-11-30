import { useCallback, useState } from 'react';
import { useCategorias } from '../categorias/useCategorias';
import { hayOpcionesCategoria } from '../categorias/categorias-logica';
import { movimientoDeTipo, recordarUltimaCategoria, type CategoriaElegida } from './categoria-rapida-logica';
import { tipoCategoriaDe, type TipoMovimiento } from './movimiento-logica';

/**
 * La categoría de ingresos y gastos se elige de nuevo en cada registro.
 */
export function useCategoriaMovimiento(tipo: TipoMovimiento, usuarioId: string | undefined) {
  const { categorias, indice, cargando } = useCategorias();
  const [elegida, setElegida] = useState<CategoriaElegida | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tipoCat = tipoCategoriaDe(tipo);
  const mostrar = tipoCat !== null && hayOpcionesCategoria(categorias, movimientoDeTipo(tipoCat));
  const actual = mostrar ? elegida : null;

  const elegir = useCallback((c: CategoriaElegida) => { setElegida(c); setError(null); }, []);
  const reiniciar = useCallback(() => { setElegida(null); setError(null); }, []);
  const recordar = () => { if (tipoCat && actual) recordarUltimaCategoria(tipoCat, actual.id, usuarioId); };

  return { categorias, indice, cargando, tipoCat, mostrar, actual, elegir, reiniciar, recordar, error, setError };
}
