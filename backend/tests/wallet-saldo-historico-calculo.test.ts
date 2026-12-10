import { describe, it, expect } from 'vitest';
import {
  calcularSaldoHistorico, diasDelRango, efectosDeMovimiento, calcularVariacion, tasasPorDia, aMs,
  type MovimientoSaldo, type CuentaEntrada, type TasaCaptura,
} from '../src/utils/saldo-historico.js';

/**
 * Saldo histórico (T7, TOCA DINERO): la serie sale de los movimientos con la MISMA regla que
 * reconciliar_saldo_banca (docs/migration_mesa_cambio_cobro_parcial.sql). El último punto debe ser bancas.saldo.
 */

let n = 0;
const mov = (o: Partial<MovimientoSaldo>): MovimientoSaldo => ({
  id: `m${++n}`, tipo: 'ingreso', monto: 100, montoDestino: null, fecha: '2026-11-10', bancaOrigenId: 'usd', bancaDestinoId: null,
  anulado: false, mesaEstado: null, mesaMontoCobrado: null, ...o,
});
const usd: CuentaEntrada = { id: 'usd', nombre: 'Caja USD', moneda: 'USD', archivada: false, saldoActual: 0 };
const bs: CuentaEntrada = { id: 'bs', nombre: 'Caja Bs', moneda: 'VES', archivada: false, saldoActual: 0 };
const tasa = (t: number, fecha: string, fuente = 'Binance'): TasaCaptura => ({ tasa: t, fecha, fuente });

/** Reimplementación literal del SQL de reconciliar_saldo_banca para contrastar (oráculo independiente). */
function oraculoSql(bancaId: string, movs: readonly MovimientoSaldo[]): number {
  let s = 0;
  for (const m of movs.filter(x => !x.anulado)) {
    if (m.tipo === 'ingreso' && m.bancaOrigenId === bancaId) s += m.monto;
    else if (m.tipo === 'egreso' && m.bancaOrigenId === bancaId) s -= m.monto;
    else if (m.tipo === 'transferencia' && m.bancaOrigenId === bancaId) s -= m.monto;
    else if (m.tipo === 'transferencia' && m.bancaDestinoId === bancaId && m.mesaEstado === 'en_proceso') s += 0;
    else if (m.tipo === 'transferencia' && m.bancaDestinoId === bancaId && m.mesaEstado === 'parcial') s += m.mesaMontoCobrado ?? 0;
    else if (m.tipo === 'transferencia' && m.bancaDestinoId === bancaId) s += m.montoDestino ?? m.monto;
  }
  return Math.round(s * 100) / 100;
}

const serie = (r: ReturnType<typeof calcularSaldoHistorico>, id: string) => r.cuentas.find(c => c.bancaId === id)!;

describe('efectosDeMovimiento (regla de reconciliar_saldo_banca)', () => {
  it('ingreso suma y egreso resta en la cuenta de origen', () => {
    expect(efectosDeMovimiento(mov({ tipo: 'ingreso', monto: 12.5 }))).toEqual([['usd', 1250]]);
    expect(efectosDeMovimiento(mov({ tipo: 'egreso', monto: 12.5 }))).toEqual([['usd', -1250]]);
  });
  it('transferencia: resta monto del origen y suma monto_destino al destino (USD a Bs)', () => {
    const m = mov({ tipo: 'transferencia', monto: 100, montoDestino: 36000, bancaDestinoId: 'bs' });
    expect(efectosDeMovimiento(m)).toEqual([['usd', -10000], ['bs', 3600000]]);
  });
  it('transferencia sin monto_destino acredita el mismo monto', () => {
    expect(efectosDeMovimiento(mov({ tipo: 'transferencia', monto: 40, bancaDestinoId: 'b2' }))).toEqual([['usd', -4000], ['b2', 4000]]);
  });
  it('mesa en_proceso no acredita al destino; parcial solo lo cobrado; completada lo acreditado', () => {
    const base = { tipo: 'transferencia' as const, monto: 100, montoDestino: 95, bancaDestinoId: 'b2' };
    expect(efectosDeMovimiento(mov({ ...base, mesaEstado: 'en_proceso' }))).toEqual([['usd', -10000]]);
    expect(efectosDeMovimiento(mov({ ...base, mesaEstado: 'parcial', mesaMontoCobrado: 30 }))).toEqual([['usd', -10000], ['b2', 3000]]);
    expect(efectosDeMovimiento(mov({ ...base, mesaEstado: 'parcial', mesaMontoCobrado: null }))).toEqual([['usd', -10000]]);
    expect(efectosDeMovimiento(mov({ ...base, mesaEstado: 'completada' }))).toEqual([['usd', -10000], ['b2', 9500]]);
  });
  it('un movimiento anulado no deja efecto', () => {
    expect(efectosDeMovimiento(mov({ anulado: true }))).toEqual([]);
  });
  it('transferencia con destino igual al origen (dato corrupto) no duplica un efecto neto distinto del SQL', () => {
    const m = mov({ tipo: 'transferencia', monto: 10, bancaDestinoId: 'usd' });
    const neto = efectosDeMovimiento(m).reduce((s, [, c]) => s + c, 0);
    expect(neto / 100).toBe(oraculoSql('usd', [m]));
  });
});

describe('diasDelRango', () => {
  it('incluye ambos extremos', () => {
    expect(diasDelRango('2026-11-28', '2026-12-02')).toEqual(['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
  });
  it('un solo día', () => { expect(diasDelRango('2026-11-10', '2026-11-10')).toEqual(['2026-11-10']); });
  it('cruza un año bisiesto', () => { expect(diasDelRango('2028-02-28', '2028-03-01')).toHaveLength(3); });
});

describe('calcularSaldoHistorico: serie diaria en moneda nativa', () => {
  it('cuenta sin movimientos: serie en 0 y variación sin base', () => {
    const r = calcularSaldoHistorico({ desde: '2026-11-08', hasta: '2026-11-10', cuentas: [usd], movimientos: [], tasas: [] });
    expect(serie(r, 'usd').serie.map(p => p.saldo)).toEqual([0, 0, 0]);
    expect(serie(r, 'usd').variacion).toMatchObject({ base: 0, actual: 0, porcentaje: null });
  });

  it('SALDO INICIAL como ingreso anterior al rango es la base; los días sin movimiento arrastran el saldo', () => {
    const movs = [mov({ monto: 1000, fecha: '2026-09-17' }), mov({ tipo: 'egreso', monto: 50, fecha: '2026-11-09' })];
    const r = calcularSaldoHistorico({ desde: '2026-11-08', hasta: '2026-11-10', cuentas: [usd], movimientos: movs, tasas: [] });
    const c = serie(r, 'usd');
    expect(c.serie.map(p => p.saldo)).toEqual([1000, 950, 950]);
    expect(c.variacion).toEqual({ fechaBase: '2026-11-07', base: 1000, actual: 950, porcentaje: -5 });
  });

  it('fecha límite: movimiento del día "hasta" cuenta; el del día siguiente no', () => {
    const movs = [mov({ monto: 10, fecha: '2026-11-10' }), mov({ monto: 999, fecha: '2026-11-11' })];
    const r = calcularSaldoHistorico({ desde: '2026-11-10', hasta: '2026-11-10', cuentas: [usd], movimientos: movs, tasas: [] });
    expect(serie(r, 'usd').serie.map(p => p.saldo)).toEqual([10]);
  });

  it('movimiento del primer día del rango no entra en la base de la variación', () => {
    const movs = [mov({ monto: 100, fecha: '2026-11-08' })];
    const r = calcularSaldoHistorico({ desde: '2026-11-08', hasta: '2026-11-09', cuentas: [usd], movimientos: movs, tasas: [] });
    expect(serie(r, 'usd').variacion.base).toBe(0);
    expect(serie(r, 'usd').serie[0].saldo).toBe(100);
  });

  it('anulado el mismo día no cuenta (aunque venga en la lectura)', () => {
    const movs = [mov({ monto: 500, fecha: '2026-11-10' }), mov({ monto: 300, fecha: '2026-11-10', anulado: true })];
    const r = calcularSaldoHistorico({ desde: '2026-11-10', hasta: '2026-11-10', cuentas: [usd], movimientos: movs, tasas: [] });
    expect(serie(r, 'usd').serie[0].saldo).toBe(500);
  });

  it('saldo negativo se conserva y la variación usa |base|', () => {
    const movs = [mov({ tipo: 'egreso', monto: 100, fecha: '2026-11-01' }), mov({ monto: 50, fecha: '2026-11-10' })];
    const r = calcularSaldoHistorico({ desde: '2026-11-09', hasta: '2026-11-10', cuentas: [usd], movimientos: movs, tasas: [] });
    const c = serie(r, 'usd');
    expect(c.serie.map(p => p.saldo)).toEqual([-100, -50]);
    expect(c.variacion.porcentaje).toBe(50);
  });

  it('centavos: 0.1 + 0.2 no arrastra coma flotante', () => {
    const movs = [mov({ monto: 0.1 }), mov({ monto: 0.2 })];
    const r = calcularSaldoHistorico({ desde: '2026-11-10', hasta: '2026-11-10', cuentas: [usd], movimientos: movs, tasas: [] });
    expect(serie(r, 'usd').serie[0].saldo).toBe(0.3);
  });

  it('ignora movimientos de cuentas fuera de la selección (permisos): sin efecto ni error', () => {
    const movs = [mov({ bancaOrigenId: 'otra', monto: 777 }), mov({ monto: 5 })];
    const r = calcularSaldoHistorico({ desde: '2026-11-10', hasta: '2026-11-10', cuentas: [usd], movimientos: movs, tasas: [] });
    expect(r.cuentas).toHaveLength(1);
    expect(serie(r, 'usd').serie[0].saldo).toBe(5);
  });

  it('transferencia con la contraparte fuera de la selección solo afecta a la cuenta visible', () => {
    const movs = [mov({ tipo: 'transferencia', monto: 40, bancaDestinoId: 'otra' }), mov({ monto: 100, fecha: '2026-11-01' })];
    const r = calcularSaldoHistorico({ desde: '2026-11-10', hasta: '2026-11-10', cuentas: [usd], movimientos: movs, tasas: [] });
    expect(serie(r, 'usd').serie[0].saldo).toBe(60);
  });

  it('diferenciaConSaldoActual = último punto - bancas.saldo', () => {
    const r = calcularSaldoHistorico({ desde: '2026-11-10', hasta: '2026-11-10', cuentas: [{ ...usd, saldoActual: 70 }], movimientos: [mov({ monto: 100 })], tasas: [] });
    expect(serie(r, 'usd').diferenciaConSaldoActual).toBe(30);
  });
});

describe('invariante: último punto = bancas.saldo (misma lógica que reconciliar_saldo_banca)', () => {
  it('escenario mixto: ingresos, egresos, transferencias USD<->Bs, mesa en proceso/parcial/completada y anulados', () => {
    const movs: MovimientoSaldo[] = [
      mov({ monto: 5000, fecha: '2026-09-17' }),
      mov({ tipo: 'egreso', monto: 120.35, fecha: '2026-10-01' }),
      mov({ tipo: 'transferencia', monto: 200, montoDestino: 7200, bancaDestinoId: 'bs', fecha: '2026-10-05' }),
      mov({ tipo: 'transferencia', monto: 100, montoDestino: 98, bancaDestinoId: 'usd2', fecha: '2026-10-06', mesaEstado: 'en_proceso' }),
      mov({ tipo: 'transferencia', monto: 100, montoDestino: 98, bancaDestinoId: 'usd2', fecha: '2026-10-07', mesaEstado: 'parcial', mesaMontoCobrado: 40 }),
      mov({ tipo: 'transferencia', monto: 100, montoDestino: 97, bancaDestinoId: 'usd2', fecha: '2026-10-08', mesaEstado: 'completada' }),
      mov({ tipo: 'egreso', monto: 33, fecha: '2026-10-09', anulado: true }),
      mov({ tipo: 'ingreso', monto: 9000, fecha: '2026-10-10', bancaOrigenId: 'bs' }),
      mov({ tipo: 'egreso', monto: 1000.5, fecha: '2026-10-11', bancaOrigenId: 'bs' }),
      mov({ tipo: 'transferencia', monto: 50, bancaDestinoId: 'usd', bancaOrigenId: 'usd2', fecha: '2026-10-12' }),
    ];
    const usd2: CuentaEntrada = { ...usd, id: 'usd2', nombre: 'Caja USD2' };
    const cuentas = [usd, bs, usd2].map(c => ({ ...c, saldoActual: oraculoSql(c.id, movs) }));
    const r = calcularSaldoHistorico({ desde: '2026-09-01', hasta: '2026-11-20', cuentas, movimientos: movs, tasas: [] });
    for (const c of r.cuentas) {
      expect(c.serie.at(-1)!.saldo).toBe(oraculoSql(c.bancaId, movs));
      expect(c.diferenciaConSaldoActual).toBe(0);
    }
    // El destino de la mesa en proceso no recibe nada: usd2 = 40 (parcial) + 97 (completada) - 50 = 87
    expect(serie(r, 'usd2').serie.at(-1)!.saldo).toBe(87);
  });

  it('prueba por propiedad: muchas combinaciones aleatorias reproducen el oráculo SQL', () => {
    let semilla = 12345;
    const azar = () => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };
    const ids = ['a', 'b', 'c'];
    const estados = [null, null, 'en_proceso', 'parcial', 'completada'] as const;
    const movs: MovimientoSaldo[] = Array.from({ length: 400 }, () => {
      const tipo = (['ingreso', 'egreso', 'transferencia'] as const)[Math.floor(azar() * 3)];
      const origen = ids[Math.floor(azar() * 3)];
      const destino = ids[Math.floor(azar() * 3)];
      const dia = 1 + Math.floor(azar() * 28);
      const monto = Math.round(azar() * 100000) / 100;
      return mov({
        tipo, bancaOrigenId: origen, bancaDestinoId: tipo === 'transferencia' ? destino : null, monto,
        montoDestino: azar() > 0.5 ? Math.round(azar() * 100000) / 100 : null, fecha: `2026-10-${String(dia).padStart(2, '0')}`,
        anulado: azar() > 0.9, mesaEstado: tipo === 'transferencia' ? estados[Math.floor(azar() * 5)] : null,
        mesaMontoCobrado: azar() > 0.5 ? Math.round(azar() * 5000) / 100 : null,
      });
    });
    const cuentas = ids.map(id => ({ ...usd, id, nombre: id }));
    const r = calcularSaldoHistorico({ desde: '2026-10-01', hasta: '2026-10-31', cuentas, movimientos: movs, tasas: [] });
    for (const id of ids) expect(serie(r, id).serie.at(-1)!.saldo).toBe(oraculoSql(id, movs));
  });
});

describe('tasasPorDia (D-06 a)', () => {
  const dias = ['2026-11-09', '2026-11-10', '2026-11-11'];
  it('usa la última captura del día (Binance) y no marca sinTasaDelDia', () => {
    const t = tasasPorDia(dias, [tasa(1000, '2026-11-10T15:00:00Z'), tasa(1010, '2026-11-10T20:00:00Z')]);
    expect(t.get('2026-11-10')).toMatchObject({ tasa: 1010, delDia: true });
  });
  it('si el día no tiene captura usa la última anterior y lo marca', () => {
    const t = tasasPorDia(dias, [tasa(1000, '2026-11-09T15:00:00Z')]);
    expect(t.get('2026-11-11')).toMatchObject({ tasa: 1000, delDia: false });
  });
  it('sin ninguna captura anterior: tasa null (nunca se inventa)', () => {
    const t = tasasPorDia(dias, [tasa(1000, '2026-11-10T15:00:00Z')]);
    expect(t.get('2026-11-09')).toMatchObject({ tasa: null, delDia: false });
  });
  it('prefiere Binance aunque exista BCV más reciente; BCV si no hay Binance', () => {
    const t = tasasPorDia(dias, [tasa(1000, '2026-11-09T10:00:00Z', 'Binance'), tasa(900, '2026-11-10T10:00:00Z', 'BCV')]);
    expect(t.get('2026-11-10')?.tasa).toBe(1000);
    const t2 = tasasPorDia(dias, [tasa(900, '2026-11-10T10:00:00Z', 'BCV')]);
    expect(t2.get('2026-11-10')).toMatchObject({ tasa: 900, delDia: true });
  });
  it('el día de Caracas termina a las 04:00 UTC del siguiente: 03:00 UTC del 11 pertenece al 10', () => {
    const t = tasasPorDia(dias, [tasa(1000, '2026-11-11T03:00:00Z')]);
    expect(t.get('2026-11-10')).toMatchObject({ tasa: 1000, delDia: true });
    expect(t.get('2026-11-11')).toMatchObject({ tasa: 1000, delDia: false });
  });
  it('descarta tasas inválidas (0, negativas, NaN, fecha ilegible)', () => {
    const t = tasasPorDia(dias, [tasa(0, '2026-11-10T10:00:00Z'), tasa(-5, '2026-11-10T11:00:00Z'), tasa(NaN, '2026-11-10T12:00:00Z'), tasa(7, 'ayer')]);
    expect(t.get('2026-11-10')?.tasa).toBeNull();
  });
  it('acepta el formato de fecha de Postgres con espacio y zona +00', () => {
    expect(aMs('2026-11-10 13:47:49.940389+00')).toBe(Date.parse('2026-11-10T13:47:49.940Z'));
    expect(aMs('basura')).toBeNaN();
  });
});

describe('calcularSaldoHistorico: bolívares y USD (D-06 a)', () => {
  const movs = [
    mov({ bancaOrigenId: 'bs', monto: 36000, fecha: '2026-11-08' }),
    mov({ bancaOrigenId: 'usd', monto: 100, fecha: '2026-11-08' }),
  ];
  const tasas = [tasa(1000, '2026-11-09T15:00:00Z'), tasa(1200, '2026-11-10T15:00:00Z')];
  const r = calcularSaldoHistorico({ desde: '2026-11-08', hasta: '2026-11-10', cuentas: [usd, bs], movimientos: movs, tasas });

  it('convierte cada día con su propia tasa y marca los días sin captura propia', () => {
    const p = serie(r, 'bs').serie;
    expect(p[0]).toMatchObject({ fecha: '2026-11-08', saldo: 36000, saldoUsd: null });
    expect(p[0].sinTasaDelDia).toBe(true);
    expect(p[1]).toMatchObject({ saldo: 36000, saldoUsd: 36 });
    expect(p[1].sinTasaDelDia).toBeUndefined();
    expect(p[2]).toMatchObject({ saldo: 36000, saldoUsd: 30 });
  });
  it('en cuentas USD el saldoUsd es el saldo y nunca lleva sinTasaDelDia', () => {
    expect(serie(r, 'usd').serie.every(p => p.saldoUsd === p.saldo && p.sinTasaDelDia === undefined)).toBe(true);
  });
  it('el total suma USD convertibles, deja fuera lo no convertible y avisa', () => {
    expect(r.total.serie[0]).toMatchObject({ fecha: '2026-11-08', saldoUsd: 100, sinTasaDelDia: true, cuentasSinConversion: 1 });
    expect(r.total.serie[1]).toEqual({ fecha: '2026-11-09', saldoUsd: 136 });
    expect(r.total.serie[2]).toEqual({ fecha: '2026-11-10', saldoUsd: 130 });
  });
  it('la tasa de la app (3,6 millones) NO se usa: sin tasas de la BD no hay saldoUsd en Bs', () => {
    const sin = calcularSaldoHistorico({ desde: '2026-11-10', hasta: '2026-11-10', cuentas: [bs], movimientos: movs, tasas: [] });
    expect(serie(sin, 'bs').serie[0].saldoUsd).toBeNull();
  });
  it('variación en USD usa la tasa de cada extremo (base = día anterior al desde)', () => {
    const v = serie(r, 'bs').variacionUsd;
    // base: cierre 2026-11-07 = 0 Bs; actual: 36000 / 1200 = 30
    expect(v).toEqual({ fechaBase: '2026-11-07', base: 0, actual: 30, porcentaje: null });
  });
  it('variación USD de una cuenta Bs es null si falta la tasa en un extremo', () => {
    const sin = calcularSaldoHistorico({ desde: '2026-11-10', hasta: '2026-11-10', cuentas: [bs], movimientos: movs, tasas: [tasa(1200, '2026-11-10T15:00:00Z')] });
    expect(serie(sin, 'bs').variacionUsd).toBeNull();
  });
  it('moneda distinta de USD y VES no se convierte', () => {
    const eur: CuentaEntrada = { ...usd, id: 'eur', moneda: 'EUR' };
    const e = calcularSaldoHistorico({ desde: '2026-11-10', hasta: '2026-11-10', cuentas: [eur], movimientos: [mov({ bancaOrigenId: 'eur' })], tasas });
    expect(serie(e, 'eur').serie[0]).toMatchObject({ saldo: 100, saldoUsd: null });
    expect(e.total.serie[0]).toMatchObject({ saldoUsd: 0, cuentasSinConversion: 1 });
  });
  it('transferencia USD a Bs: el origen baja en USD y el destino sube en Bs el mismo día', () => {
    const t = [mov({ tipo: 'transferencia', monto: 10, montoDestino: 12000, bancaDestinoId: 'bs', bancaOrigenId: 'usd', fecha: '2026-11-10' })];
    const x = calcularSaldoHistorico({ desde: '2026-11-10', hasta: '2026-11-10', cuentas: [usd, bs], movimientos: t, tasas });
    expect(serie(x, 'usd').serie[0].saldo).toBe(-10);
    expect(serie(x, 'bs').serie[0]).toMatchObject({ saldo: 12000, saldoUsd: 10 });
    expect(x.total.serie[0].saldoUsd).toBe(0);
  });
});

describe('calcularVariacion (fórmula de la app)', () => {
  it('(actual - base) / |base| en porcentaje', () => {
    expect(calcularVariacion('2026-10-20', 182239.12, 161977.38).porcentaje).toBeCloseTo(-11.1182, 3);
  });
  it('base 0 devuelve null', () => { expect(calcularVariacion('x', 0, 5).porcentaje).toBeNull(); });
  it('base negativa usa su valor absoluto (de -100 a -50 es +50%)', () => { expect(calcularVariacion('x', -100, -50).porcentaje).toBe(50); });
  it('base 0.004 (menos de un centavo tras redondeo) cuenta como 0', () => { expect(calcularVariacion('x', 0.004, 5).porcentaje).toBeNull(); });
});

describe('rendimiento', () => {
  it('50.000 movimientos y 366 días se resuelven en una pasada (menos de 1 s)', () => {
    const cuentas = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'].map(id => ({ ...usd, id, nombre: id }));
    const movs = Array.from({ length: 50000 }, (_, i) =>
      mov({ tipo: i % 3 === 0 ? 'egreso' : 'ingreso', bancaOrigenId: cuentas[i % 11].id, monto: (i % 97) + 0.25, fecha: `2026-${String(1 + (i % 11)).padStart(2, '0')}-${String(1 + (i % 19)).padStart(2, '0')}` }));
    const t0 = Date.now();
    const r = calcularSaldoHistorico({ desde: '2025-11-20', hasta: '2026-11-20', cuentas, movimientos: movs, tasas: [] });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(r.dias).toHaveLength(366);
    for (const c of r.cuentas) expect(c.serie.at(-1)!.saldo).toBe(oraculoSql(c.bancaId, movs));
  });
});
