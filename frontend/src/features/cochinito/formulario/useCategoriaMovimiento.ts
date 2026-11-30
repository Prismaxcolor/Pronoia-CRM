import { useCallback, useMemo, useState } from 'react';
import { useCategorias } from '../categorias/useCategorias';
import { hayOpcionesCategoria } from '../categorias/categorias-logica';
import { movimientoDeTipo, recordarUltimaCategoria, ultimaCategoriaDisponible, type CategoriaElegida } from './categoria-rapida-logica';
import { tipoCategoriaDe, type TipoMovimiento } from './movimiento-logica';

/**
 * Categoría del movimiento (solo ingreso y gasto). La última usada para ese tipo viene marcada (FRM-09) si sigue disponible;
 * una elección explícita manda sobre ella. Sin categorías creadas no se exige ninguna.
 */
export function useCategoriaMovimiento(tipo: TipoMovimiento, usuarioId: string | undefined) {
  const { categorias, indice, cargando } = useCategorias();
  const [elegida, setElegida] = useState<CategoriaElegida | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tipoCat = tipoCategoriaDe(tipo);
  const mostrar = tipoCat !== null && hayOpcionesCategoria(categorias, movimientoDeTipo(tipoCat));
  const sugerida = useMemo(
    () => (mostrar && tipoCat ? ultimaCategoriaDisponible(categorias, tipoCat, usuarioId) : null),
    [mostrar, tipoCat, categorias, usuarioId],
  );
  const actual = mostrar ? elegida ?? sugerida : null;

  const elegir = useCallback((c: CategoriaElegida) => { setElegida(c); setError(null); }, []);
  const reiniciar = useCallback(() => { setElegida(null); setError(null); }, []);
  const recordar = () => { if (tipoCat && actual) recordarUltimaCategoria(tipoCat, actual.id, usuarioId); };

  return { categorias, indice, cargando, tipoCat, mostrar, actual, elegir, reiniciar, recordar, error, setError };
}
