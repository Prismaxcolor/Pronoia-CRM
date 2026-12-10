/** Selección múltiple de categorías para el filtro de Registros (lógica pura): árbol de 2 niveles con casillas.
 *  La selección es una lista de ids; "sin" = Sin categoría. Marcar una categoría marca también sus subcategorías y
 *  desmarcar una subcategoría desmarca a su padre. Se prueba en backend/tests/wallet-registros-categorias-filtro.test.ts. */

import type { CategoriaWallet } from '@shared/types/index.js';
import { VALOR_SIN_CATEGORIA, type NodoCategoria } from '../../cochinito/categorias/categorias-logica';

export type EstadoCasilla = 'todo' | 'parcial' | 'nada';

const sinRepetidos = (ids: readonly string[]): string[] => [...new Set(ids)];

/** Estado de la casilla de una categoría: marcada, parcial (solo algunas subcategorías) o vacía. */
export function estadoNodo(seleccion: readonly string[], nodo: NodoCategoria): EstadoCasilla {
  const marcadas = nodo.hijas.filter(h => seleccion.includes(h.id)).length;
  if (nodo.hijas.length === 0) return seleccion.includes(nodo.categoria.id) ? 'todo' : 'nada';
  if (marcadas === nodo.hijas.length) return 'todo';
  return marcadas > 0 ? 'parcial' : 'nada';
}

/** Marca o desmarca una categoría completa (con todas sus subcategorías). Devuelve una lista nueva. */
export function alternarNodo(seleccion: readonly string[], nodo: NodoCategoria): string[] {
  const propios = [nodo.categoria.id, ...nodo.hijas.map(h => h.id)];
  if (estadoNodo(seleccion, nodo) === 'todo') return seleccion.filter(id => !propios.includes(id));
  return sinRepetidos([...seleccion, ...propios]);
}

/** Marca o desmarca una subcategoría; su padre queda marcado solo si todas las hermanas lo están. */
export function alternarHija(seleccion: readonly string[], nodo: NodoCategoria, hija: CategoriaWallet): string[] {
  const conCambio = seleccion.includes(hija.id) ? seleccion.filter(id => id !== hija.id) : [...seleccion, hija.id];
  const todas = nodo.hijas.every(h => conCambio.includes(h.id));
  const sinPadre = conCambio.filter(id => id !== nodo.categoria.id);
  return sinRepetidos(todas ? [...sinPadre, nodo.categoria.id] : sinPadre);
}

export function alternarSinCategoria(seleccion: readonly string[]): string[] {
  return seleccion.includes(VALOR_SIN_CATEGORIA) ? seleccion.filter(id => id !== VALOR_SIN_CATEGORIA) : [...seleccion, VALOR_SIN_CATEGORIA];
}

/** Ids equivalentes a la elección de una sola categoría/subcategoría (enlaces de Estadísticas y filtros viejos). */
export function idsDeEleccionUnica(
  e: { categoria?: string; subcategoria?: string },
  categorias: readonly CategoriaWallet[],
): string[] {
  if (e.categoria === VALOR_SIN_CATEGORIA) return [VALOR_SIN_CATEGORIA];
  if (e.subcategoria) return [e.subcategoria];
  if (!e.categoria) return [];
  return categorias.filter(c => c.id === e.categoria || c.padreId === e.categoria).map(c => c.id);
}
