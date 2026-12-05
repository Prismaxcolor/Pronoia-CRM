/** Libro de ingresos y gastos (EST-23, EST-24, C§6.3). Lógica pura; se prueba en backend/tests/wallet-estadisticas-t4.test.ts.
 *
 *  Reglas copiadas de la app:
 *  - Cada categoría muestra el NETO CON SIGNO de sus registros (ingresos suman, gastos restan). Por eso "Gastos" puede ser
 *    -31.780,16 y no -35.827,17: un ingreso registrado en una categoría de gasto (p. ej. +4.000 en "Inversiones") le resta
 *    al gasto de la sección.
 *  - La sección de una categoría la fija su tipo (INGRESO = Ingresos; EGRESO = Gastos); con tipo AMBOS o sin categoría
 *    manda el tipo del movimiento.
 *  - TODAS las categorías padre aparecen aunque valgan 0 (se puede ocultar con el interruptor extra del sistema).
 *  - La variación por fila compara contra el período anterior; en gastos se compara el GASTO (el neto con el signo cambiado),
 *    así que gastar menos es bajar (verde).
 *
 *  NO COPIAR (EST-24): la app muestra en la cabecera "+225%" para el mismo neto que Flujo marca "-57%". Aquí la cabecera usa
 *  EXACTAMENTE la fórmula de Flujo: (neto actual − neto anterior) / |neto anterior|, con los mismos totales (`totalesFlujo`). */

import type { CategoriaWallet } from '@shared/types/index.js';
import { COLOR_SIN_CATEGORIA, raizDe, redondear2, totalesFlujo, variacion, type FlujoPreparado, type MovUsd } from './estadisticas-logica';

export type SeccionClave = 'ingresos' | 'gastos';

/** Movimiento con su signo: `firmado` > 0 entra dinero, < 0 sale. */
export interface MovFirmado extends MovUsd {
  firmado: number;
  tipo: 'ingreso' | 'egreso';
}

export interface FilaLibro {
  clave: string;
  id: string | null;
  nombre: string;
  color: string;
  imagenUrl?: string;
  /** Neto con signo del período. */
  neto: number;
  cantidad: number;
  /** % contra el período anterior; null = sin base de comparación ("---"). */
  variacion: number | null;
  hijas: FilaLibro[];
  /** Movimientos de la fila (para el diálogo "Registros"): los propios y los de sus hijas. */
  movs: MovFirmado[];
}

export interface SeccionLibro {
  clave: SeccionClave;
  titulo: string;
  neto: number;
  variacion: number | null;
  filas: FilaLibro[];
}

export interface Libro {
  ingresos: SeccionLibro;
  gastos: SeccionLibro;
  /** Neto del período (ingresos − gastos): el MISMO número que el flujo de caja. */
  neto: number;
  /** null = no hay período anterior con datos. */
  netoAnterior: number | null;
  /** Variación del neto: la MISMA fórmula que Flujo de caja (EST-24). */
  variacionNeto: number | null;
}

/** Variación del flujo neto (única para Flujo de caja, Libro y Comparación): (actual − anterior) / |anterior|. */
export const variacionNeto = (neto: number, netoAnterior: number | null): number | null =>
  netoAnterior === null ? null : variacion(neto, netoAnterior);

export const firmar = (flujo: Pick<FlujoPreparado, 'ingresos' | 'egresos'>): MovFirmado[] => [
  ...flujo.ingresos.map(m => ({ ...m, firmado: m.usd, tipo: 'ingreso' as const })),
  ...flujo.egresos.map(m => ({ ...m, firmado: -m.usd, tipo: 'egreso' as const })),
];

function seccionDe(m: MovFirmado, indice: ReadonlyMap<string, CategoriaWallet>): SeccionClave {
  const tipoCategoria = raizDe(m.categoriaId, indice).raiz?.tipo;
  if (tipoCategoria === 'INGRESO') return 'ingresos';
  if (tipoCategoria === 'EGRESO') return 'gastos';
  return m.tipo === 'ingreso' ? 'ingresos' : 'gastos';
}

const sumar = (movs: readonly MovFirmado[]): number => redondear2(movs.reduce((s, m) => s + m.firmado, 0));
const porMagnitud = (a: FilaLibro, b: FilaLibro): number => Math.abs(b.neto) - Math.abs(a.neto) || a.nombre.localeCompare(b.nombre, 'es');

function filaDe(clave: string, id: string | null, nombre: string, color: string, imagenUrl: string | null | undefined, movs: MovFirmado[], hijas: FilaLibro[]): FilaLibro {
  return { clave, id, nombre, color, ...(imagenUrl ? { imagenUrl } : {}), neto: sumar(movs), cantidad: movs.length, variacion: null, hijas, movs };
}

interface GrupoLibro { raiz: CategoriaWallet | null; clave: string; movs: MovFirmado[] }

function construirFila(g: GrupoLibro, indice: ReadonlyMap<string, CategoriaWallet>): FilaLibro {
  const nombre = g.raiz?.nombre ?? (g.clave === 'sin' ? 'Sin categoría' : 'Otra categoría');
  const porHija = new Map<string, MovFirmado[]>();
  const directos: MovFirmado[] = [];
  for (const m of g.movs) {
    const hoja = m.categoriaId ? indice.get(m.categoriaId) : undefined;
    if (hoja && g.raiz && hoja.id !== g.raiz.id) porHija.set(hoja.id, [...(porHija.get(hoja.id) ?? []), m]);
    else directos.push(m);
  }
  const hijas = [...porHija.entries()].map(([id, movs]) => {
    const h = indice.get(id) as CategoriaWallet;
    return filaDe(id, id, h.nombre, h.color, h.imagenUrl, movs, []);
  });
  if (hijas.length > 0 && directos.length > 0) hijas.push(filaDe(`${g.clave}:directo`, g.raiz?.id ?? null, `${nombre} (sin subcategoría)`, g.raiz?.color ?? COLOR_SIN_CATEGORIA, g.raiz?.imagenUrl, directos, []));
  return filaDe(g.clave, g.raiz?.id ?? null, nombre, g.raiz?.color ?? COLOR_SIN_CATEGORIA, g.raiz?.imagenUrl, g.movs, hijas.sort(porMagnitud));
}

function filasDeSeccion(movs: readonly MovFirmado[], indice: ReadonlyMap<string, CategoriaWallet>): FilaLibro[] {
  const grupos = new Map<string, GrupoLibro>();
  for (const m of movs) {
    const { raiz, clave } = raizDe(m.categoriaId, indice);
    const g = grupos.get(clave) ?? { raiz, clave, movs: [] };
    grupos.set(clave, { ...g, movs: [...g.movs, m] });
  }
  return [...grupos.values()].map(g => construirFila(g, indice)).sort(porMagnitud);
}

const aceptaSeccion = (c: CategoriaWallet, s: SeccionClave): boolean => c.tipo === 'AMBOS' || c.tipo === (s === 'ingresos' ? 'INGRESO' : 'EGRESO');

/** Subcategorías activas de la categoría que todavía no tienen fila: aparecen en 0 al expandir (como en la app). */
function hijasVacias(padre: CategoriaWallet, existentes: readonly FilaLibro[], indice: ReadonlyMap<string, CategoriaWallet>): FilaLibro[] {
  const usadas = new Set(existentes.map(h => h.clave));
  return [...indice.values()]
    .filter(c => c.padreId === padre.id && c.activo && !usadas.has(c.id))
    .map(c => filaDe(c.id, c.id, c.nombre, c.color, c.imagenUrl, [], []))
    .sort(porMagnitud);
}

/** Completa con las categorías padre sin movimiento (en 0) y las subcategorías vacías de cada una. */
function conVacias(filas: readonly FilaLibro[], seccion: SeccionClave, indice: ReadonlyMap<string, CategoriaWallet>): FilaLibro[] {
  const usadas = new Set(filas.map(f => f.clave));
  const vacias = [...indice.values()]
    .filter(c => c.padreId === null && c.activo && !usadas.has(c.id) && aceptaSeccion(c, seccion))
    .map(c => filaDe(c.id, c.id, c.nombre, c.color, c.imagenUrl, [], []));
  return [...filas, ...vacias].map(conHijasVacias(indice)).sort(porMagnitud);
}

/** Agrega las subcategorías vacías a una categoría padre. Si el padre tenía movimientos propios y ninguna subcategoría usada,
 *  esos movimientos pasan a la fila "(sin subcategoría)": así las hijas siempre suman al padre y cada monto se puede abrir. */
const conHijasVacias = (indice: ReadonlyMap<string, CategoriaWallet>) => (f: FilaLibro): FilaLibro => {
  const padre = f.id ? indice.get(f.id) : undefined;
  if (!padre || padre.padreId !== null) return f;
  const vacias = hijasVacias(padre, f.hijas, indice);
  if (vacias.length === 0) return f;
  const directa = f.hijas.length === 0 && f.cantidad > 0
    ? [filaDe(`${f.clave}:directo`, f.id, `${f.nombre} (sin subcategoría)`, f.color, f.imagenUrl, f.movs, [])]
    : [];
  return { ...f, hijas: [...directa, ...f.hijas, ...vacias] };
};

/** Variación de una fila: en gastos se compara el gasto (neto con el signo cambiado); null si el período anterior no la tenía. */
function variacionFila(neto: number, previo: number | undefined, seccion: SeccionClave): number | null {
  if (previo === undefined) return null;
  return seccion === 'gastos' ? variacion(-neto, -previo) : variacion(neto, previo);
}

function conVariaciones(filas: readonly FilaLibro[], previas: ReadonlyMap<string, number> | null, seccion: SeccionClave): FilaLibro[] {
  return filas.map(f => ({
    ...f,
    variacion: previas ? variacionFila(f.neto, previas.get(f.clave), seccion) : null,
    hijas: conVariaciones(f.hijas, previas, seccion),
  }));
}

function netosPorClave(filas: readonly FilaLibro[], destino = new Map<string, number>()): Map<string, number> {
  for (const f of filas) { destino.set(f.clave, f.neto); netosPorClave(f.hijas, destino); }
  return destino;
}

function armarSeccion(
  clave: SeccionClave, titulo: string, actual: readonly MovFirmado[], anterior: readonly MovFirmado[] | null,
  indice: ReadonlyMap<string, CategoriaWallet>, mostrarVacias: boolean,
): SeccionLibro {
  const previas = anterior ? netosPorClave(filasDeSeccion(anterior, indice)) : null;
  const base = filasDeSeccion(actual, indice);
  const filas = conVariaciones(mostrarVacias ? conVacias(base, clave, indice) : base, previas, clave);
  const neto = sumar(actual);
  return { clave, titulo, neto, variacion: anterior ? variacionFila(neto, sumar(anterior), clave) : null, filas };
}

/** Arma el Libro. `mostrarVacias` (por defecto sí, como la app) agrega las categorías sin movimiento en 0. */
export function construirLibro(
  actual: FlujoPreparado,
  anterior: FlujoPreparado | null,
  indice: ReadonlyMap<string, CategoriaWallet>,
  mostrarVacias = true,
): Libro {
  const dividir = (f: FlujoPreparado | null): { ingresos: MovFirmado[]; gastos: MovFirmado[] } | null => {
    if (!f) return null;
    const todos = firmar(f);
    return { ingresos: todos.filter(m => seccionDe(m, indice) === 'ingresos'), gastos: todos.filter(m => seccionDe(m, indice) === 'gastos') };
  };
  const act = dividir(actual) as { ingresos: MovFirmado[]; gastos: MovFirmado[] };
  const ant = dividir(anterior);
  const neto = totalesFlujo(actual).neto;
  const netoAnterior = anterior ? totalesFlujo(anterior).neto : null;
  return {
    ingresos: armarSeccion('ingresos', 'Ingresos', act.ingresos, ant?.ingresos ?? null, indice, mostrarVacias),
    gastos: armarSeccion('gastos', 'Gastos', act.gastos, ant?.gastos ?? null, indice, mostrarVacias),
    neto,
    netoAnterior,
    variacionNeto: variacionNeto(neto, netoAnterior),
  };
}
