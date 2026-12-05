import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/config/supabase.js', () => ({ supabaseAdmin: {} }));

import {
  construirEstadoCuenta,
  type DatosCruce,
  type FacturaCruda,
  type PagoCrudo,
} from '../src/services/estado-cuenta-service';

const prov = { id: 'p1', tipo: 'proveedor' as const, nombre: 'Prov' };
const cli = { id: 'c1', tipo: 'cliente' as const, nombre: 'Cli' };

const factura = (id: string, total: number, fecha = '2026-09-20'): FacturaCruda =>
  ({ id, total, descripcion: null, fecha, codigo: `C-${id}` });
const adelanto = (grupoId: string, monto: number, numero = 1, fecha = '2026-09-21'): PagoCrudo =>
  ({ id: `m-${grupoId}`, monto, descripcion: 'Adelanto', referencia: null, fecha, subtipo: 'adelanto', numero, grupoId });

const sinCruce: DatosCruce = { adelantoAplicadoPorId: new Map() };

describe('estado de cuenta: adelantos aplicados a facturas (dato interno, sin filas de cruce)', () => {
  it('factura 80 con adelanto 80 queda en 0 con o sin datos de aplicación', () => {
    const antes = construirEstadoCuenta(prov, [factura('1', 80)], [adelanto('g1', 80)], [], sinCruce);
    const despues = construirEstadoCuenta(prov, [factura('1', 80)], [adelanto('g1', 80)], [], { adelantoAplicadoPorId: new Map([['g1', 80]]) });

    expect(antes.totales.saldo).toBe(0);
    expect(despues.totales).toEqual(antes.totales);
  });

  it('nunca lista filas de cruce, ni en proveedor ni en cliente', () => {
    for (const entidad of [prov, cli]) {
      const e = construirEstadoCuenta(entidad, [factura('1', 80)], [adelanto('g1', 80)], [], { adelantoAplicadoPorId: new Map([['g1', 80]]) });
      expect(e.entradas.map(x => x.tipo).sort()).toEqual(['adelanto', 'factura']);
    }
  });

  it('el adelanto conserva lo aplicado y lo que sigue disponible (lo usan las listas de saldos)', () => {
    const e = construirEstadoCuenta(prov, [], [adelanto('g1', 100)], [], { adelantoAplicadoPorId: new Map([['g1', 35.5]]) });
    expect(e.entradas[0]).toMatchObject({ tipo: 'adelanto', adelantoAplicado: 35.5, adelantoDisponible: 64.5 });
  });

  it('adelanto sin aplicar: disponible = monto completo; nunca negativo', () => {
    const sin = construirEstadoCuenta(prov, [], [adelanto('g1', 100)], [], sinCruce);
    expect(sin.entradas[0].adelantoDisponible).toBe(100);

    const sobre = construirEstadoCuenta(prov, [], [adelanto('g1', 100)], [], { adelantoAplicadoPorId: new Map([['g1', 100.004]]) });
    expect(sobre.entradas[0].adelantoDisponible).toBe(0);
  });

  it('sin el parámetro de aplicaciones el resultado es el de siempre (retrocompatible)', () => {
    const e = construirEstadoCuenta(prov, [factura('1', 100)], [adelanto('g1', 30)]);
    expect(e.totales).toEqual({ facturado: 100, pagado: 30, saldo: 70 });
  });
});

describe('construirEstadoCuenta con datos de aplicación incompletos', () => {
  it('marca datosCruceIncompletos cuando falló la carga de aplicaciones', () => {
    const r = construirEstadoCuenta(prov, [], [], [], { adelantoAplicadoPorId: new Map(), incompleto: true });
    expect(r.datosCruceIncompletos).toBe(true);
  });
  it('no incluye la marca cuando los datos están completos', () => {
    const r = construirEstadoCuenta(prov, [], [], [], { adelantoAplicadoPorId: new Map() });
    expect('datosCruceIncompletos' in r).toBe(false);
  });
});
