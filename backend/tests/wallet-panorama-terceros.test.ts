import { describe, it, expect } from 'vitest';
import { construirTerceros, rutaEstadoCuenta, tomarTop } from '../../frontend/src/features/wallet/panorama/panorama-terceros';
import type { RespuestaSaldos, SaldoEntidad } from '../../shared/types/saldos.js';

const ent = (id: string, nombre: string, saldo: number, extra: Partial<SaldoEntidad> = {}): SaldoEntidad => ({
  entidadId: id, nombre, activo: true, facturado: 0, pagado: 0, saldo, adelantado: 0, adelantoDisponible: 0,
  notasCreditoDisponibles: 0, ultimaOperacion: null, cantidadFacturasPendientes: 0, antiguedadMasVieja: null, ...extra,
});

const resp = (tipo: 'proveedor' | 'cliente', saldos: SaldoEntidad[]): RespuestaSaldos => ({
  tipo, saldos, calculadoEn: '2026-11-20T12:00:00Z',
  totales: { facturado: 0, pagado: 0, saldo: 0, aFavor: 0, adelantado: 0, adelantoDisponible: 0 },
});

describe('Panorama: nos deben / debemos', () => {
  it('cliente con saldo positivo nos debe; proveedor con saldo positivo se le debe', () => {
    const r = construirTerceros({
      clientes: resp('cliente', [ent('c1', 'Cliente A', 100)]),
      proveedores: resp('proveedor', [ent('p1', 'Proveedor A', 250.5)]),
    });
    expect(r.nosDeben.filas.map(f => [f.nombre, f.montoUsd, f.motivo])).toEqual([['Cliente A', 100, 'factura_pendiente']]);
    expect(r.debemos.filas.map(f => [f.nombre, f.montoUsd, f.motivo])).toEqual([['Proveedor A', 250.5, 'por_pagar']]);
    expect(r.fuentesFaltantes).toEqual([]);
  });

  it('invierte el signo: proveedor con adelanto (saldo negativo) nos debe; cliente con anticipo (negativo) se le debe', () => {
    const r = construirTerceros({
      clientes: resp('cliente', [ent('c1', 'Pacific', -519)]),
      proveedores: resp('proveedor', [ent('p1', 'Prov adelanto', -40)]),
    });
    expect(r.nosDeben.filas).toMatchObject([{ nombre: 'Prov adelanto', montoUsd: 40, motivo: 'saldo_a_favor', origen: 'proveedor' }]);
    expect(r.debemos.filas).toMatchObject([{ nombre: 'Pacific', montoUsd: 519, motivo: 'anticipo_cliente', origen: 'cliente' }]);
  });

  it('todos los montos de las listas son positivos', () => {
    const r = construirTerceros({
      clientes: resp('cliente', [ent('c1', 'A', -10), ent('c2', 'B', 20)]),
      proveedores: resp('proveedor', [ent('p1', 'C', -5), ent('p2', 'D', 7)]),
    });
    for (const f of [...r.nosDeben.filas, ...r.debemos.filas]) expect(f.montoUsd).toBeGreaterThan(0);
  });

  it('ignora saldos en cero y por debajo de medio centavo', () => {
    const r = construirTerceros({
      clientes: resp('cliente', [ent('c1', 'Cero', 0), ent('c2', 'Ruido', 0.004), ent('c3', 'Ruido neg', -0.004), ent('c4', 'Real', 0.01)]),
      proveedores: null,
    });
    expect(r.nosDeben.filas.map(f => f.nombre)).toEqual(['Real']);
    expect(r.debemos.filas).toHaveLength(0);
  });

  it('suma a centavos sin error de coma flotante (0,1 + 0,2)', () => {
    const r = construirTerceros({
      clientes: resp('cliente', [ent('c1', 'A', 0.1), ent('c2', 'B', 0.2)]),
      proveedores: null,
    });
    expect(r.nosDeben.totalUsd).toBe(0.3);
  });

  it('ordena de mayor a menor y desempata por nombre', () => {
    const r = construirTerceros({
      clientes: resp('cliente', [ent('c1', 'Beta', 50), ent('c2', 'Alfa', 50), ent('c3', 'Gamma', 500)]),
      proveedores: null,
    });
    expect(r.nosDeben.filas.map(f => f.nombre)).toEqual(['Gamma', 'Alfa', 'Beta']);
  });

  it('un tercero que es cliente y proveedor son dos filas que NO se compensan', () => {
    const r = construirTerceros({
      clientes: resp('cliente', [ent('c1', 'Tres Mundos', 1000)]),
      proveedores: resp('proveedor', [ent('p1', 'Tres Mundos', 1000)]),
    });
    expect(r.nosDeben.totalUsd).toBe(1000);
    expect(r.debemos.totalUsd).toBe(1000);
  });

  it('fuente ausente se declara como faltante y sus terceros no entran', () => {
    const r = construirTerceros({ clientes: null, proveedores: resp('proveedor', [ent('p1', 'P', 10)]) });
    expect(r.fuentesFaltantes).toEqual(['cliente']);
    expect(r.debemos.totalUsd).toBe(10);
    expect(construirTerceros({ clientes: null, proveedores: null }).fuentesFaltantes).toEqual(['cliente', 'proveedor']);
  });

  it('descarta saldos no finitos y los cuenta', () => {
    const r = construirTerceros({ clientes: resp('cliente', [ent('c1', 'NaN', NaN), ent('c2', 'Inf', Infinity), ent('c3', 'Ok', 5)]), proveedores: null });
    expect(r.descartados).toBe(2);
    expect(r.nosDeben.totalUsd).toBe(5);
  });

  it('conserva antigüedad, última operación y enlace al estado de cuenta; incluye inactivos con saldo', () => {
    const r = construirTerceros({
      clientes: resp('cliente', [ent('c1', 'Inactivo', 9, { activo: false, antiguedadMasVieja: 45, ultimaOperacion: '2026-10-01' })]),
      proveedores: null,
    });
    expect(r.nosDeben.filas[0]).toMatchObject({ antiguedadDias: 45, ultimaOperacion: '2026-10-01', rutaEstadoCuenta: '/clientes/c1/estado-cuenta' });
    expect(rutaEstadoCuenta('proveedor', 'p9')).toBe('/proveedores/p9/estado-cuenta');
  });

  it('no muta las respuestas recibidas', () => {
    const clientes = resp('cliente', [ent('c1', 'B', 1), ent('c2', 'A', 2)]);
    const copia = JSON.stringify(clientes);
    construirTerceros({ clientes, proveedores: null });
    expect(JSON.stringify(clientes)).toBe(copia);
  });

  it('tomarTop devuelve los primeros N y cuántos quedan fuera; N inválido = ninguno', () => {
    const r = construirTerceros({ clientes: resp('cliente', [1, 2, 3, 4].map(i => ent(`c${i}`, `C${i}`, i * 10))), proveedores: null });
    const top = tomarTop(r.nosDeben, 3);
    expect(top.visibles.map(f => f.nombre)).toEqual(['C4', 'C3', 'C2']);
    expect(top.ocultas).toBe(1);
    expect(tomarTop(r.nosDeben, -1)).toEqual({ visibles: [], ocultas: 4 });
    expect(tomarTop(r.nosDeben, NaN).visibles).toEqual([]);
    expect(tomarTop(r.nosDeben, 99).ocultas).toBe(0);
  });
});
