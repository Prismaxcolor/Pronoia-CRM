import { describe, it, expect } from 'vitest';
import { normalizarCategoria, resumirInventario } from '../../frontend/src/features/wallet/panorama/panorama-inventario';
import type { CostoProductoInventario, CostosInventario } from '../../shared/types/inventario-pantalla.js';

const prod = (nombre: string, categoria: string, kg: number, valorUsd: number | null): CostoProductoInventario => ({
  productoId: nombre, nombre, categoria, categoriaClave: categoria, vista: 'exportacion', kg,
  costoFacturasKg: valorUsd === null ? null : valorUsd / kg, costoReferenciaKg: null,
  costoEfectivoKg: valorUsd === null ? null : valorUsd / kg, fuente: valorUsd === null ? null : 'facturas', valorUsd,
});

const costos = (productos: CostoProductoInventario[]): CostosInventario => ({
  productos, totales: { valorUsd: null, kgSinCosto: 0, productosSinCosto: 0 },
});

describe('Panorama: inventario valorizado a costo', () => {
  it('agrupa por categoría y separa la chatarra electrónica configurada', () => {
    const r = resumirInventario(costos([
      prod('Tarjeta A', 'PCB', 100, 500), prod('Tarjeta B', 'PCB', 50, 250),
      prod('CPU', 'PROCESADORES', 1, 149), prod('Cobre', 'No Ferroso', 1000, 4670),
    ]));
    expect(r.grupos.find(g => g.categoria === 'PCB')).toMatchObject({ kg: 150, valorUsd: 750, esElectronica: true });
    expect(r.electronica).toEqual({ valorUsd: 899, kg: 151, kgSinCosto: 0 });
    expect(r.total.valorUsd).toBe(5569);
    expect(r.estado).toBe('completo');
  });

  it('compara categorías sin importar mayúsculas ni acentos', () => {
    expect(normalizarCategoria(' Procesadóres ')).toBe('PROCESADORES');
    const r = resumirInventario(costos([prod('x', 'procesadores', 2, 10)]), ['PROCESADORES']);
    expect(r.electronica.valorUsd).toBe(10);
  });

  it('la lista de categorías es configurable', () => {
    const r = resumirInventario(costos([prod('x', 'PCB', 1, 10), prod('y', 'Ferroso', 1, 3)]), ['Ferroso']);
    expect(r.electronica.valorUsd).toBe(3);
  });

  it('producto sin costo NO suma cero: va a "sin costo" y el estado es parcial', () => {
    const r = resumirInventario(costos([prod('a', 'PCB', 10, 100), prod('b', 'PCB', 5, null)]));
    expect(r.total).toMatchObject({ valorUsd: 100, kgSinCosto: 5, productosSinCosto: 1 });
    expect(r.estado).toBe('parcial');
    expect(r.grupos[0]).toMatchObject({ kg: 15, kgSinCosto: 5 });
  });

  it('si nada tiene costo el estado es sinCosto (no "0 dólares")', () => {
    const r = resumirInventario(costos([prod('a', 'PCB', 10, null)]));
    expect(r.estado).toBe('sinCosto');
    expect(r.total.productosSinCosto).toBe(1);
  });

  it('sin stock el estado es vacio', () => {
    expect(resumirInventario(costos([])).estado).toBe('vacio');
    expect(resumirInventario(costos([prod('a', 'PCB', 0, 0)])).estado).toBe('vacio');
  });

  it('un costo de cero con stock es costo real (cuenta como con costo)', () => {
    const r = resumirInventario(costos([prod('a', 'PCB', 10, 0)]));
    expect(r.estado).toBe('completo');
    expect(r.total.valorUsd).toBe(0);
  });

  it('ignora kg no finitos o negativos y valores no finitos cuentan como sin costo', () => {
    const r = resumirInventario(costos([prod('a', 'PCB', NaN, 5), prod('b', 'PCB', -3, 5), prod('c', 'PCB', 2, NaN)]));
    expect(r.total.kg).toBe(2);
    expect(r.total.productosSinCosto).toBe(1);
  });

  it('suma a centavos sin error de coma flotante y ordena por valor', () => {
    const r = resumirInventario(costos([prod('a', 'X', 1, 0.1), prod('b', 'X', 1, 0.2), prod('c', 'Y', 1, 5)]));
    expect(r.grupos.map(g => g.categoria)).toEqual(['Y', 'X']);
    expect(r.grupos[1].valorUsd).toBe(0.3);
    expect(r.total.valorUsd).toBe(5.3);
  });

  it('no muta la entrada', () => {
    const c = costos([prod('a', 'PCB', 1, 1), prod('b', 'Cobre', 2, 2)]);
    const copia = JSON.stringify(c);
    resumirInventario(c);
    expect(JSON.stringify(c)).toBe(copia);
  });
});
