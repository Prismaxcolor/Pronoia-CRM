import { describe, it, expect } from 'vitest';
import {
  MAX_TRAMOS_SALDO, indexarSaldos, rangoSaldoLista, resolverSaldoGrupo, tramosDeRango, ultimoDiaDelGrupo,
} from '../../frontend/src/features/wallet/registros/registros-saldo-grupo';
import { MONTO_OCULTO } from '../../frontend/src/features/wallet/wallet-grupos';
import type { SaldoHistorico } from '../../shared/types/saldo-historico.js';

const HOY = '2026-11-20';

function serie(extra: Partial<SaldoHistorico> = {}): SaldoHistorico {
  return {
    ocultaMovimientos: false, tasasNoDisponibles: false, desde: '2026-11-09', hasta: HOY,
    dias: ['2026-11-15', '2026-11-16'],
    cuentas: [
      { bancaId: 'usd', nombre: 'Caja USD', moneda: 'USD', archivada: false, saldoActual: 10, diferenciaConSaldoActual: 0,
        serie: [{ fecha: '2026-11-15', saldo: 100, saldoUsd: 100 }, { fecha: '2026-11-16', saldo: -5.5, saldoUsd: -5.5 }],
        variacion: { fechaBase: '2026-11-14', base: 0, actual: 0, porcentaje: null }, variacionUsd: null },
      { bancaId: 'bs', nombre: 'Caja Bs', moneda: 'VES', archivada: false, saldoActual: 0, diferenciaConSaldoActual: 0,
        serie: [{ fecha: '2026-11-15', saldo: 36000, saldoUsd: 1000 }, { fecha: '2026-11-16', saldo: 0, saldoUsd: 0 }],
        variacion: { fechaBase: '2026-11-14', base: 0, actual: 0, porcentaje: null }, variacionUsd: null },
    ],
    total: {
      serie: [{ fecha: '2026-11-15', saldoUsd: 1100 }, { fecha: '2026-11-16', saldoUsd: 1234.5 }],
      variacion: null,
    },
    ...extra,
  };
}
const ctx = (extra = {}) => ({ cuentasIds: [] as string[], ocultar: false, ...extra });

describe('ultimoDiaDelGrupo', () => {
  it('día: el mismo día; semana: domingo; mes: último día', () => {
    expect(ultimoDiaDelGrupo('2026-11-10', 'dia', HOY)).toBe('2026-11-10');
    expect(ultimoDiaDelGrupo('2026-11-09', 'semana', HOY)).toBe('2026-11-15');
    expect(ultimoDiaDelGrupo('2026-10', 'mes', HOY)).toBe('2026-10-31');
    expect(ultimoDiaDelGrupo('2024-02', 'mes', HOY)).toBe('2024-02-29');
  });
  it('el grupo en curso se corta en hoy (no hay serie futura)', () => {
    expect(ultimoDiaDelGrupo('2026-11-16', 'semana', HOY)).toBe(HOY);
    expect(ultimoDiaDelGrupo('2026-11', 'mes', HOY)).toBe(HOY);
  });
});

describe('rangoSaldoLista', () => {
  it('sin grupos no pide nada', () => expect(rangoSaldoLista([], 'semana', HOY)).toBeNull());
  it('desde el primer día del grupo más antiguo hasta hoy', () => {
    expect(rangoSaldoLista(['2026-11-16', '2026-11-09'], 'semana', HOY)).toEqual({ desde: '2026-11-09', hasta: HOY });
    expect(rangoSaldoLista(['2026-11', '2026-09'], 'mes', HOY)).toEqual({ desde: '2026-09-01', hasta: HOY });
    expect(rangoSaldoLista(['2026-11-19'], 'dia', HOY)).toEqual({ desde: '2026-11-19', hasta: HOY });
  });
  it('un grupo futuro no pide nada', () => {
    expect(rangoSaldoLista(['2026-12-01'], 'dia', HOY)).toBeNull();
  });
});

describe('tramosDeRango', () => {
  it('un solo tramo si cabe en 367 días', () => {
    expect(tramosDeRango('2026-01-01', '2026-01-10')).toEqual([{ desde: '2026-01-01', hasta: '2026-01-10' }]);
    expect(tramosDeRango('2025-11-19', HOY)).toHaveLength(1);
  });
  it('rango largo: tramos contiguos sin solapar ni dejar huecos', () => {
    const t = tramosDeRango('2024-01-01', '2026-11-20');
    expect(t.length).toBeGreaterThan(2);
    expect(t[0].desde).toBe('2024-01-01');
    expect(t[t.length - 1].hasta).toBe('2026-11-20');
    for (let i = 1; i < t.length; i += 1) {
      const sig = new Date(new Date(`${t[i - 1].hasta}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10);
      expect(t[i].desde).toBe(sig);
    }
    for (const x of t) expect((Date.parse(x.hasta) - Date.parse(x.desde)) / 86400000 + 1).toBeLessThanOrEqual(367);
  });
  it('desde > hasta o fechas inválidas: sin tramos', () => {
    expect(tramosDeRango('2026-11-20', '2026-11-01')).toEqual([]);
    expect(tramosDeRango('x', HOY)).toEqual([]);
  });
  it('expone un tope de tramos', () => expect(MAX_TRAMOS_SALDO).toBeGreaterThan(0));
});

describe('resolverSaldoGrupo: total en USD', () => {
  const idx = indexarSaldos([serie()]);
  it('muestra el saldo total al cierre del último día del grupo', () => {
    const r = resolverSaldoGrupo(idx, '2026-11-16', ctx());
    expect(r.estado).toBe('valor');
    expect(r.texto).toBe('$1.234,50');
  });
  it('día fuera de la serie: "—" con razón', () => {
    const r = resolverSaldoGrupo(idx, '2026-11-01', ctx());
    expect(r.estado).toBe('sin-dato');
    expect(r.texto).toBe('—');
    expect(r.tooltip.length).toBeGreaterThan(10);
  });
  it('sin serie (falló la carga): no se muestra nada', () => {
    expect(resolverSaldoGrupo(null, '2026-11-16', ctx()).estado).toBe('ausente');
  });
  it('tasasNoDisponibles: "—", nunca un total parcial', () => {
    const r = resolverSaldoGrupo(indexarSaldos([serie({ tasasNoDisponibles: true })]), '2026-11-16', ctx());
    expect(r.texto).toBe('—');
    expect(r.estado).toBe('sin-dato');
  });
  it('cuentas sin conversión ese día: "—" con el número en la razón', () => {
    const s = serie();
    const parcial = { ...s, total: { ...s.total, serie: [{ fecha: '2026-11-16', saldoUsd: 50, cuentasSinConversion: 2 }] } };
    const r = resolverSaldoGrupo(indexarSaldos([parcial]), '2026-11-16', ctx());
    expect(r.texto).toBe('—');
    expect(r.tooltip).toContain('2');
  });
  it('sin tasa del día: "—"', () => {
    const s = serie();
    const v = { ...s, total: { ...s.total, serie: [{ fecha: '2026-11-16', saldoUsd: 50, sinTasaDelDia: true as const }] } };
    expect(resolverSaldoGrupo(indexarSaldos([v]), '2026-11-16', ctx()).texto).toBe('—');
  });
  it('varias cuentas elegidas usan el total (la petición ya viene filtrada)', () => {
    expect(resolverSaldoGrupo(idx, '2026-11-16', ctx({ cuentasIds: ['usd', 'bs'] })).texto).toBe('$1.234,50');
  });
  it('saldo cero y negativo se formatean', () => {
    const s = serie();
    const n = { ...s, total: { ...s.total, serie: [{ fecha: '2026-11-15', saldoUsd: 0 }, { fecha: '2026-11-16', saldoUsd: -3 }] } };
    const i = indexarSaldos([n]);
    expect(resolverSaldoGrupo(i, '2026-11-15', ctx()).texto).toBe('$0,00');
    expect(resolverSaldoGrupo(i, '2026-11-16', ctx()).texto).toBe('-$3,00');
  });
});

describe('resolverSaldoGrupo: una sola cuenta (REG-61)', () => {
  const idx = indexarSaldos([serie()]);
  it('usa el saldo de esa cuenta en su moneda nativa', () => {
    expect(resolverSaldoGrupo(idx, '2026-11-16', ctx({ cuentasIds: ['usd'] })).texto).toBe('-$5,50');
    const bs = resolverSaldoGrupo(idx, '2026-11-15', ctx({ cuentasIds: ['bs'] }));
    expect(bs.texto).toContain('36.000,00');
    expect(bs.texto).not.toContain('$1');
  });
  it('en bolívares no depende de la tasa', () => {
    const r = resolverSaldoGrupo(indexarSaldos([serie({ tasasNoDisponibles: true })]), '2026-11-15', ctx({ cuentasIds: ['bs'] }));
    expect(r.estado).toBe('valor');
  });
  it('cuenta que no está en la respuesta o día sin punto: "—"', () => {
    expect(resolverSaldoGrupo(idx, '2026-11-16', ctx({ cuentasIds: ['zzz'] })).texto).toBe('—');
    expect(resolverSaldoGrupo(idx, '2026-11-01', ctx({ cuentasIds: ['usd'] })).texto).toBe('—');
  });
});

describe('resolverSaldoGrupo: Ocultar cantidades y privacidad', () => {
  const idx = indexarSaldos([serie({ ocultaMovimientos: true })]);
  it('enmascara el saldo y el tooltip no trae cifras', () => {
    const r = resolverSaldoGrupo(idx, '2026-11-16', ctx({ ocultar: true }));
    expect(r.texto).toBe(MONTO_OCULTO);
    expect(r.tooltip).not.toMatch(/1\.?234/);
    const c = resolverSaldoGrupo(idx, '2026-11-15', ctx({ ocultar: true, cuentasIds: ['bs'] }));
    expect(c.texto).toBe(MONTO_OCULTO);
    expect(c.tooltip).not.toMatch(/36\.?000/);
  });
  it('con ocultaMovimientos no aparece ningún aviso que lo delate', () => {
    const r = resolverSaldoGrupo(idx, '2026-11-16', ctx());
    expect(r.tooltip.toLowerCase()).not.toMatch(/oculto|oculta|proveedor|excluid/);
    expect(r.texto).toBe('$1.234,50');
  });
});

describe('indexarSaldos: varios tramos', () => {
  it('une los tramos y conserva banderas', () => {
    const a = serie();
    const b = serie({
      tasasNoDisponibles: true, dias: ['2026-12-01'], total: { serie: [{ fecha: '2026-12-01', saldoUsd: 7 }], variacion: null },
      cuentas: [{ ...serie().cuentas[0], serie: [{ fecha: '2026-12-01', saldo: 7, saldoUsd: 7 }] }],
    });
    const i = indexarSaldos([a, b]);
    expect(i.tasasNoDisponibles).toBe(true);
    expect(i.total.get('2026-12-01')?.saldoUsd).toBe(7);
    expect(i.total.get('2026-11-16')?.saldoUsd).toBe(1234.5);
    expect(i.cuentas.get('usd')?.puntos.size).toBe(3);
  });
  it('lista vacía: índice vacío', () => expect(indexarSaldos([]).total.size).toBe(0));
});
