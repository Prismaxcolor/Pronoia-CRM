/** Texto buscable extra de una fila de Registros (lógica pura): nombre de cuenta, de categoría y monto, como la app de
 *  referencia (A-registros §1.12: busca nota, cuenta, categoría y monto; NO etiquetas). Se suma al texto que ya busca
 *  `filtrarMovimientos` (descripción, referencia, correlativo y proveedor/cliente). Se prueba en wallet-registros-busqueda.test.ts. */

import type { CategoriaWallet, Movimiento } from '@shared/types/index.js';
import { formatearNumero } from '../../../lib/formato';
import { tituloMovimiento } from './registros-logica';

/** Formas en que una persona puede escribir un monto: "4500", "4500.00", "4500,00", "4.500,00". */
export function textosDeMonto(monto: number | null | undefined): string[] {
  if (monto == null || !Number.isFinite(monto)) return [];
  const abs = Math.abs(monto);
  return [String(abs), abs.toFixed(2), abs.toFixed(2).replace('.', ','), formatearNumero(abs, 2)];
}

/** Nombre de la categoría y, si es subcategoría, el de su padre (buscar "Vehículos" encuentra sus subcategorías). */
function nombresDeCategoria(id: string | null | undefined, indice: ReadonlyMap<string, CategoriaWallet>): string[] {
  const c = id ? indice.get(id) : undefined;
  if (!c) return [];
  const padre = c.padreId ? indice.get(c.padreId) : undefined;
  return padre ? [c.nombre, padre.nombre] : [c.nombre];
}

/** Texto que se suma a la búsqueda de un movimiento: cuentas (origen y destino), categoría, título que se ve en la fila y montos.
 *  Con `ocultarCantidades` NO se indexan los montos: buscar "4500" no puede revelar qué movimiento tiene ese importe mientras
 *  las cantidades están enmascaradas (la búsqueda por cuenta, categoría y nota sigue igual). */
export function textoBusquedaExtra(
  m: Movimiento,
  nombresCuentas: ReadonlyMap<string, string>,
  indiceCategorias: ReadonlyMap<string, CategoriaWallet>,
  ocultarCantidades = false,
  textoPersonas?: (m: Movimiento) => string,
): string {
  const categoria = nombresDeCategoria(m.categoriaId, indiceCategorias);
  const partes = [
    nombresCuentas.get(m.bancaOrigenId),
    m.bancaDestinoId ? nombresCuentas.get(m.bancaDestinoId) : undefined,
    ...categoria,
    tituloMovimiento(m, categoria[0] ?? null),
    ...(ocultarCantidades ? [] : [...textosDeMonto(m.monto), ...textosDeMonto(m.montoDestino)]),
    textoPersonas?.(m),
  ];
  return partes.filter((p): p is string => Boolean(p)).join(' ');
}

/** Los nombres de las personas (etiquetas) se buscan igual que la cuenta o la categoría: sin tildes ni mayúsculas.
 *  Índice id → texto buscable, calculado UNA vez por carga de datos (no en cada tecla). */
export function construirIndiceBusqueda(
  movimientos: readonly Movimiento[],
  nombresCuentas: ReadonlyMap<string, string>,
  indiceCategorias: ReadonlyMap<string, CategoriaWallet>,
  ocultarCantidades = false,
  textoPersonas?: (m: Movimiento) => string,
): ReadonlyMap<string, string> {
  return new Map(movimientos.map(m => [m.id, textoBusquedaExtra(m, nombresCuentas, indiceCategorias, ocultarCantidades, textoPersonas)]));
}
