/** Dona de Gastos con "Ir más profundo" (EST-14, C§5.1). Lógica pura; se prueba en backend/tests/wallet-estadisticas-t4.test.ts.
 *
 *  Comportamiento copiado de la app: una porción por categoría padre (la mayor viene seleccionada); tocar una porción la
 *  selecciona y cambia el centro; "Ir más profundo" baja a las hijas de la porción seleccionada y el botón pasa a "Atrás";
 *  la Tendencia y el Top de gastos se filtran a la porción seleccionada. Un solo nivel de profundidad (D-09: 2 niveles). */

import type { CategoriaWallet } from '@shared/types/index.js';
import { formatearNumero } from '../../../lib/formato';
import { MAX_PORCIONES_DONA_W } from './estadisticas-dona';
import { raizDe, type FilaCategoria, type MovUsd } from './estadisticas-logica';

/** Clave de la porción que agrupa lo que sobra del tope de porciones (la misma que dibuja `porcionesDonaW`). */
export const CLAVE_OTROS = 'otros';

export interface EstadoDonaProfunda {
  /** Clave de la categoría padre a la que se bajó con "Ir más profundo"; null = nivel de categorías. */
  padre: string | null;
  /** Clave de la porción seleccionada; null = la mayor. */
  seleccion: string | null;
}

export const ESTADO_DONA_INICIAL: EstadoDonaProfunda = { padre: null, seleccion: null };

/** Filas que dibuja la dona: las categorías o, tras "Ir más profundo", las hijas del padre. Si el padre ya no existe
 *  (cambió el período o el filtro) vuelve al nivel de categorías. */
export function filasDelNivel(filasRaiz: readonly FilaCategoria[], padre: string | null): FilaCategoria[] {
  if (padre === null) return [...filasRaiz];
  const p = filasRaiz.find(f => f.clave === padre);
  return p && p.hijas.length > 0 ? [...p.hijas] : [...filasRaiz];
}

/** El nivel realmente vigente: `padre` solo si todavía tiene hijas que mostrar. */
export const padreVigente = (filasRaiz: readonly FilaCategoria[], padre: string | null): string | null =>
  padre !== null && filasRaiz.find(f => f.clave === padre)?.hijas.length ? padre : null;

/** Filas que la dona realmente dibuja: la dona descarta las porciones con importe ≤ 0 (o no finito), así que la selección y
 *  "Otros" cuentan solo estas (si no, "Otros" se contaría con filas que no existen en pantalla). */
export const filasConPeso = (filas: readonly FilaCategoria[]): FilaCategoria[] => filas.filter(f => Number.isFinite(f.usd) && f.usd > 0);

/** Clave seleccionada válida: la elegida si sigue en la dona (o es "Otros" y existe); si no, la mayor. null si no hay filas. */
export function seleccionVigente(todas: readonly FilaCategoria[], seleccion: string | null, max = MAX_PORCIONES_DONA_W): string | null {
  const filas = filasConPeso(todas);
  if (filas.length === 0) return null;
  const hayOtros = filas.length > max;
  if (seleccion === CLAVE_OTROS && hayOtros) return CLAVE_OTROS;
  const visibles = hayOtros ? filas.slice(0, max) : filas;
  return visibles.find(f => f.clave === seleccion)?.clave ?? filas[0].clave;
}

/** "Ir más profundo" solo existe en el nivel de categorías y con una porción que tenga hijas ("Otros" no baja). */
export function puedeIrMasProfundo(filasRaiz: readonly FilaCategoria[], estado: EstadoDonaProfunda, max = MAX_PORCIONES_DONA_W): boolean {
  if (estado.padre !== null) return false;
  const clave = seleccionVigente(filasRaiz, estado.seleccion, max);
  return clave !== null && clave !== CLAVE_OTROS && (filasRaiz.find(f => f.clave === clave)?.hijas.length ?? 0) > 0;
}

/** Claves de las filas que cubre la porción seleccionada ("Otros" cubre todas las que sobran del tope). */
export function clavesDeSeleccion(filas: readonly FilaCategoria[], seleccion: string | null, max = MAX_PORCIONES_DONA_W): ReadonlySet<string> {
  const clave = seleccionVigente(filas, seleccion, max);
  if (clave === null) return new Set();
  return clave === CLAVE_OTROS ? new Set(filasConPeso(filas).slice(max).map(f => f.clave)) : new Set([clave]);
}

/** Clave que agruparPorCategoria le dio al gasto en el nivel pedido: la de la categoría padre (nivel 1) o la de su
 *  subcategoría / "sin subcategoría" (nivel 2). */
function claveEnNivel(categoriaId: string | null, indice: ReadonlyMap<string, CategoriaWallet>, padre: string | null): { raiz: string; hija: string } {
  const { raiz, hoja, clave } = raizDe(categoriaId, indice);
  if (!raiz || !hoja) return { raiz: clave, hija: clave };
  return { raiz: clave, hija: hoja.id !== raiz.id ? hoja.id : `${padre ?? raiz.id}:directo` };
}

/** Gastos que pertenecen a la porción seleccionada (para filtrar Tendencia y Top). Sin filas devuelve todos. */
export function egresosDeSeleccion(
  egresos: readonly MovUsd[],
  indice: ReadonlyMap<string, CategoriaWallet>,
  filasRaiz: readonly FilaCategoria[],
  estado: EstadoDonaProfunda,
  max = MAX_PORCIONES_DONA_W,
): MovUsd[] {
  const padre = padreVigente(filasRaiz, estado.padre);
  const filas = filasDelNivel(filasRaiz, padre);
  if (filas.length === 0) return [...egresos];
  const claves = clavesDeSeleccion(filas, estado.seleccion, max);
  return egresos.filter(e => {
    const c = claveEnNivel(e.categoriaId, indice, padre);
    return padre === null ? claves.has(c.raiz) : c.raiz === padre && claves.has(c.hija);
  });
}

/** Nombre de la selección para rotular Tendencia y Top ("de Gastos financieros"); null si no hay filas. */
export function nombreSeleccion(filas: readonly FilaCategoria[], seleccion: string | null, max = MAX_PORCIONES_DONA_W): string | null {
  const clave = seleccionVigente(filas, seleccion, max);
  if (clave === null) return null;
  return clave === CLAVE_OTROS ? 'Otros' : filas.find(f => f.clave === clave)?.nombre ?? null;
}

/** Importe del centro de la dona: dólares sin decimales ("$25.684") como la app; el total de la lista sí lleva centavos.
 *  El signo menos solo aparece si el redondeo no lo deja en cero. */
export function formatearUsdEntero(usd: number): string {
  const entero = Math.round(Math.abs(usd));
  return `${usd < 0 && entero !== 0 ? '-' : ''}$${formatearNumero(entero, 0)}`;
}

/** Estado de la dona guardado junto a la clave del período con el que se guardó. */
export interface EstadoGuardado {
  clave: string;
  estado: EstadoDonaProfunda;
}

/** El estado solo vale para el rango con el que se guardó: al cambiar el período la dona vuelve al nivel de categorías (sin
 *  quedarse "profunda" sin avisar). */
export const estadoVigenteParaRango = (guardado: EstadoGuardado | null, claveRango: string): EstadoDonaProfunda =>
  guardado !== null && guardado.clave === claveRango ? guardado.estado : ESTADO_DONA_INICIAL;
