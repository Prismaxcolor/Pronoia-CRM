import { localOperacion } from '../../../lib/operacion-galpon';
/**
 * Lógica pura (y almacenamiento seguro) del selector rápido de categoría del formulario "+":
 * "Más frecuente", última categoría recordada y vista de dos niveles con color heredado del padre.
 * Se prueba en backend/tests/wallet-formulario-categoria.test.ts.
 */

import type { CategoriaWallet } from '@shared/types/index.js';
import { opcionesParaTipo } from '../categorias/categorias-logica';

export type TipoCategoriaRapida = 'GASTO' | 'INGRESO';

export interface CategoriaElegida {
  id: string;
  nombre: string;
  padreId: string | null;
}

/** Cuántas categorías caben en "Más frecuente" (la app muestra 2 páginas de 4). */
export const CANTIDAD_MAS_FRECUENTES = 8;
/** Usos que se conservan en el historial (los más viejos se descartan). */
export const MAX_HISTORIAL = 60;

const PREFIJO_CLAVE = 'pronoia.formulario.categoria';

export const movimientoDeTipo = (tipo: TipoCategoriaRapida): 'ingreso' | 'egreso' => (tipo === 'INGRESO' ? 'ingreso' : 'egreso');

/**
 * Los ids más usados, de más a menos. `historial` va del uso MÁS RECIENTE al más antiguo; a igual cantidad de usos
 * gana el más reciente. Sin repetidos ni vacíos.
 */
export function masFrecuentes(historial: readonly string[], n: number): string[] {
  if (n <= 0) return [];
  const usos = new Map<string, { cantidad: number; posicion: number }>();
  historial.forEach((id, posicion) => {
    if (!id) return;
    const previo = usos.get(id);
    usos.set(id, { cantidad: (previo?.cantidad ?? 0) + 1, posicion: previo?.posicion ?? posicion });
  });
  return [...usos.entries()]
    .sort(([, a], [, b]) => b.cantidad - a.cantidad || a.posicion - b.posicion)
    .slice(0, n)
    .map(([id]) => id);
}

/** Historial con el nuevo uso al frente y acotado a `MAX_HISTORIAL` (no muta el original). */
export function agregarUso(historial: readonly string[], id: string): string[] {
  if (!id) return [...historial];
  return [id, ...historial].slice(0, MAX_HISTORIAL);
}

export interface Almacen {
  getItem(clave: string): string | null;
  setItem(clave: string, valor: string): void;
}

/** localOperacion si existe y funciona; null en modo privado, SSR o sitio bloqueado. */
function almacenDelNavegador(): Almacen | null {
  try {
    return typeof localStorage === 'undefined' ? null : localOperacion;
  } catch {
    return null;
  }
}

const clave = (que: 'historial' | 'ultima', tipo: TipoCategoriaRapida, usuarioId?: string): string =>
  `${PREFIJO_CLAVE}.${que}.${tipo}.${usuarioId ?? 'local'}`;

export function leerHistorial(tipo: TipoCategoriaRapida, usuarioId?: string, almacen: Almacen | null = almacenDelNavegador()): string[] {
  try {
    const crudo = almacen?.getItem(clave('historial', tipo, usuarioId));
    const dato: unknown = crudo ? JSON.parse(crudo) : [];
    return Array.isArray(dato) ? dato.filter((x): x is string => typeof x === 'string' && x !== '').slice(0, MAX_HISTORIAL) : [];
  } catch {
    return [];
  }
}

export function leerUltimaCategoria(tipo: TipoCategoriaRapida, usuarioId?: string, almacen: Almacen | null = almacenDelNavegador()): string | null {
  try {
    return almacen?.getItem(clave('ultima', tipo, usuarioId)) || null;
  } catch {
    return null;
  }
}

/** Anota la categoría elegida: la deja como última usada y la suma al historial de "Más frecuente". Nunca lanza. */
export function recordarUltimaCategoria(tipo: TipoCategoriaRapida, id: string, usuarioId?: string, almacen: Almacen | null = almacenDelNavegador()): void {
  if (!id || !almacen) return;
  try {
    almacen.setItem(clave('ultima', tipo, usuarioId), id);
    almacen.setItem(clave('historial', tipo, usuarioId), JSON.stringify(agregarUso(leerHistorial(tipo, usuarioId, almacen), id)));
  } catch {
    // Sin almacenamiento disponible: el formulario funciona igual, solo no recuerda.
  }
}

/** Color del padre para una subcategoría (D-09 / CAT-03: los hijos heredan el color); el propio si es categoría o no se halla el padre. */
export function colorHeredado(cat: CategoriaWallet, indice: ReadonlyMap<string, CategoriaWallet>): string {
  return (cat.padreId ? indice.get(cat.padreId)?.color : undefined) ?? cat.color;
}

export interface ItemCategoria {
  id: string;
  nombre: string;
  padreId: string | null;
  padreNombre: string | null;
  color: string;
  imagenUrl: string | null;
}

export interface GrupoCategoria {
  padre: ItemCategoria;
  hijas: ItemCategoria[];
}

/** Categorías activas que aceptan el tipo, en dos niveles, con el color del padre en las hijas. */
export function gruposParaTipo(categorias: readonly CategoriaWallet[], tipo: TipoCategoriaRapida): GrupoCategoria[] {
  return opcionesParaTipo(categorias, movimientoDeTipo(tipo)).map(({ categoria, hijas }) => {
    const aItem = (c: CategoriaWallet, padre: CategoriaWallet | null): ItemCategoria => ({
      id: c.id,
      nombre: c.nombre,
      padreId: padre?.id ?? null,
      padreNombre: padre?.nombre ?? null,
      color: padre?.color ?? c.color,
      imagenUrl: c.imagenUrl ?? null,
    });
    return { padre: aItem(categoria, null), hijas: hijas.map(h => aItem(h, categoria)) };
  });
}

/** Todos los items de los grupos, en una lista plana (categoría seguida de sus subcategorías). */
export const aplanarGrupos = (grupos: readonly GrupoCategoria[]): ItemCategoria[] => grupos.flatMap(g => [g.padre, ...g.hijas]);

const normalizar = (texto: string): string => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Búsqueda: lista plana alfabética por nombre; coincide con el nombre propio o el del padre, sin tildes ni mayúsculas. */
export function buscarCategorias(items: readonly ItemCategoria[], texto: string): ItemCategoria[] {
  const t = normalizar(texto);
  if (t === '') return [];
  return items
    .filter(i => normalizar(i.nombre).includes(t) || normalizar(i.padreNombre ?? '').includes(t))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** Items de "Más frecuente": solo los que siguen disponibles para este tipo, en el orden de frecuencia. */
export function itemsMasFrecuentes(items: readonly ItemCategoria[], historial: readonly string[], n: number = CANTIDAD_MAS_FRECUENTES): ItemCategoria[] {
  const porId = new Map(items.map(i => [i.id, i]));
  return masFrecuentes(historial, historial.length)
    .map(id => porId.get(id))
    .filter((i): i is ItemCategoria => i !== undefined)
    .slice(0, n);
}

export const aCategoriaElegida = (i: ItemCategoria): CategoriaElegida => ({ id: i.id, nombre: i.nombre, padreId: i.padreId });

/** Última categoría usada para ese tipo, si sigue disponible (activa y aceptando el tipo); null si no hay o ya no existe. */
export function ultimaCategoriaDisponible(
  categorias: readonly CategoriaWallet[],
  tipo: TipoCategoriaRapida,
  usuarioId?: string,
  almacen?: Almacen | null,
): CategoriaElegida | null {
  const id = almacen === undefined ? leerUltimaCategoria(tipo, usuarioId) : leerUltimaCategoria(tipo, usuarioId, almacen);
  const item = id ? aplanarGrupos(gruposParaTipo(categorias, tipo)).find(i => i.id === id) : undefined;
  return item ? aCategoriaElegida(item) : null;
}
