/** Inventario valorizado a costo para el Panorama (lógica pura, TOCA DINERO).
 *  Valor = kg en galpón × costo efectivo (referencia manual o promedio de facturas de compra). Un producto sin costo
 *  NO suma cero: va aparte como "sin costo" y el resumen lo dice. */
import type { CostosInventario } from '@shared/types/inventario-pantalla.js';
import { CATEGORIAS_CHATARRA_ELECTRONICA } from './panorama-config';

export interface GrupoInventario {
  categoria: string;
  kg: number;
  /** Valor de los productos CON costo. */
  valorUsd: number;
  kgSinCosto: number;
  productosSinCosto: number;
  esElectronica: boolean;
}

/** vacio = sin stock; sinCosto = hay stock pero ningún producto tiene costo; parcial = algunos sin costo; completo. */
export type EstadoValoracion = 'vacio' | 'sinCosto' | 'parcial' | 'completo';

export interface ResumenInventario {
  estado: EstadoValoracion;
  grupos: readonly GrupoInventario[];
  electronica: { valorUsd: number; kg: number; kgSinCosto: number };
  total: { valorUsd: number; kg: number; kgSinCosto: number; productosSinCosto: number };
}

/** Mayúsculas sin acentos ni espacios sobrantes, para comparar nombres de categoría. */
export function normalizarCategoria(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
}

const aCentavos = (n: number): number => Math.round((n + Number.EPSILON) * 100);
const redondearKg = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;

interface Acumulado {
  kg: number;
  centavos: number;
  kgSinCosto: number;
  productosSinCosto: number;
}

const vacio = (): Acumulado => ({ kg: 0, centavos: 0, kgSinCosto: 0, productosSinCosto: 0 });

function estadoDe(total: ResumenInventario['total'], hayProductos: boolean, productosConCosto: number): EstadoValoracion {
  if (!hayProductos) return 'vacio';
  if (productosConCosto === 0) return 'sinCosto';
  return total.productosSinCosto > 0 ? 'parcial' : 'completo';
}

/** Agrupa por categoría y calcula el subtotal de la chatarra electrónica según la configuración. */
export function resumirInventario(
  costos: CostosInventario,
  categoriasElectronica: readonly string[] = CATEGORIAS_CHATARRA_ELECTRONICA,
): ResumenInventario {
  const claves = new Set(categoriasElectronica.map(normalizarCategoria));
  const porCategoria = new Map<string, Acumulado>();
  let productosConCosto = 0;
  for (const p of costos.productos) {
    if (!Number.isFinite(p.kg) || p.kg <= 0) continue;
    const previo = porCategoria.get(p.categoria) ?? vacio();
    const tieneCosto = p.valorUsd !== null && Number.isFinite(p.valorUsd);
    if (tieneCosto) productosConCosto += 1;
    porCategoria.set(p.categoria, {
      kg: previo.kg + p.kg,
      centavos: previo.centavos + (tieneCosto ? aCentavos(p.valorUsd as number) : 0),
      kgSinCosto: previo.kgSinCosto + (tieneCosto ? 0 : p.kg),
      productosSinCosto: previo.productosSinCosto + (tieneCosto ? 0 : 1),
    });
  }
  const grupos: GrupoInventario[] = [...porCategoria.entries()]
    .map(([categoria, a]) => ({
      categoria, kg: redondearKg(a.kg), valorUsd: a.centavos / 100, kgSinCosto: redondearKg(a.kgSinCosto),
      productosSinCosto: a.productosSinCosto, esElectronica: claves.has(normalizarCategoria(categoria)),
    }))
    .sort((a, b) => b.valorUsd - a.valorUsd || a.categoria.localeCompare(b.categoria, 'es'));
  return armar(grupos, productosConCosto);
}

function sumarGrupos(grupos: readonly GrupoInventario[]) {
  return grupos.reduce((acc, g) => ({
    kg: acc.kg + g.kg, centavos: acc.centavos + aCentavos(g.valorUsd),
    kgSinCosto: acc.kgSinCosto + g.kgSinCosto, productosSinCosto: acc.productosSinCosto + g.productosSinCosto,
  }), vacio());
}

function armar(grupos: GrupoInventario[], productosConCosto: number): ResumenInventario {
  const t = sumarGrupos(grupos);
  const e = sumarGrupos(grupos.filter(g => g.esElectronica));
  const total = { valorUsd: t.centavos / 100, kg: redondearKg(t.kg), kgSinCosto: redondearKg(t.kgSinCosto), productosSinCosto: t.productosSinCosto };
  return {
    estado: estadoDe(total, grupos.length > 0, productosConCosto),
    grupos,
    electronica: { valorUsd: e.centavos / 100, kg: redondearKg(e.kg), kgSinCosto: redondearKg(e.kgSinCosto) },
    total,
  };
}
