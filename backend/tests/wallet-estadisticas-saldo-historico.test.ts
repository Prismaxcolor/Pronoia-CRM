import { describe, it, expect } from 'vitest';
import {
  MAX_DIAS_CONSULTA, consultasDeSaldo, cuentasDescuadradas, ejeAutoescala, fechasDeComparacion, mismoDiaHaceMeses, tendenciaDeSaldo,
  tramosDeRango, unirTramos, variacionDeGrupo, variacionSaldo, variacionesPorCuenta,
} from '../../frontend/src/features/wallet/estadisticas/estadisticas-saldo-historico';
import { resumenActivosApp } from '../../frontend/src/features/wallet/estadisticas/estadisticas-activos';
import { resolverSeleccionPeriodo, type SeleccionPeriodo } from '../../frontend/src/features/wallet/wallet-periodos';
import type { Banca } from '../../shared/types/index.js';
import type { RespuestaSaldo } from '../../frontend/src/features/wallet/estadisticas/estadisticas-saldo-historico';
import type { CuentaSaldoHistorico, PuntoSaldoCuenta } from '../../shared/types/saldo-historico.js';

const hoy = new Date('2026-11-20T00:00:00Z');
const HOY = '2026-11-20';
const rangoDe = (sel: SeleccionPeriodo) => resolverSeleccionPeriodo(sel, hoy).rango;

describe('fechas de comparación (C§0.6)', () => {
  it('7D: base = hoy - 8 días (12 nov); 30D: hoy - 31 (20 oct); 12S: hoy - 85 (27 ago)', () => {
    const f = (clave: '7D' | '30D' | '12S') => fechasDeComparacion({ tipo: 'rapido', clave }, rangoDe({ tipo: 'rapido', clave }), HOY);
    expect(f('7D')).toEqual({ ref: HOY, base: '2026-11-12' });
    expect(f('30D')).toEqual({ ref: HOY, base: '2026-10-20' });
    expect(f('12S')).toEqual({ ref: HOY, base: '2026-08-27' });
  });
  it('calendario: "Esta semana" = mismo día de la semana pasada (13 nov), "Este mes" = mismo día del mes anterior (20 oct)', () => {
    const sem: SeleccionPeriodo = { tipo: 'calendario', unidad: 'semana', desplazamiento: 0 };
    const mes: SeleccionPeriodo = { tipo: 'calendario', unidad: 'mes', desplazamiento: 0 };
    expect(fechasDeComparacion(sem, rangoDe(sem), HOY)).toEqual({ ref: HOY, base: '2026-11-13' });
    expect(fechasDeComparacion(mes, rangoDe(mes), HOY)).toEqual({ ref: HOY, base: '2026-10-20' });
  });
  it('calendario terminado: la referencia es su último día, no hoy', () => {
    const mes: SeleccionPeriodo = { tipo: 'calendario', unidad: 'mes', desplazamiento: -1 };
    expect(fechasDeComparacion(mes, rangoDe(mes), HOY)).toEqual({ ref: '2026-10-31', base: '2026-09-30' });
  });
  it('"Este año" y "Hoy"', () => {
    const anio: SeleccionPeriodo = { tipo: 'calendario', unidad: 'anio', desplazamiento: 0 };
    const dia: SeleccionPeriodo = { tipo: 'calendario', unidad: 'hoy', desplazamiento: 0 };
    expect(fechasDeComparacion(anio, rangoDe(anio), HOY).base).toBe('2025-11-20');
    expect(fechasDeComparacion(dia, rangoDe(dia), HOY)).toEqual({ ref: HOY, base: '2026-11-19' });
  });
  it('rango personalizado en el pasado: base = día anterior al inicio', () => {
    const sel: SeleccionPeriodo = { tipo: 'personalizado', rango: { desde: '2026-10-01', hasta: '2026-10-10' } };
    expect(fechasDeComparacion(sel, rangoDe(sel), HOY)).toEqual({ ref: '2026-10-10', base: '2026-09-30' });
  });
  it('mismo día del mes anterior sin desbordar (31 de marzo → 28 de febrero)', () => {
    expect(mismoDiaHaceMeses('2026-03-31', 1)).toBe('2026-02-28');
    expect(mismoDiaHaceMeses('2026-01-15', 1)).toBe('2025-12-15');
    expect(mismoDiaHaceMeses('2028-02-29', 12)).toBe('2027-02-28');
  });
});

describe('consultas por tramos (máximo 367 días)', () => {
  it('un rango corto o de exactamente 367 días es un solo tramo', () => {
    expect(tramosDeRango({ desde: '2026-10-21', hasta: HOY })).toHaveLength(1);
    expect(tramosDeRango({ desde: '2025-11-19', hasta: HOY })).toHaveLength(1); // 367 días
    expect(MAX_DIAS_CONSULTA).toBe(367);
  });
  it('368 días son dos tramos y un rango largo se parte sin huecos ni solapes', () => {
    const t = tramosDeRango({ desde: '2025-11-18', hasta: HOY });
    expect(t).toHaveLength(2);
    expect(t[1].desde).toBe('2026-11-20');
    const largo = tramosDeRango({ desde: '2023-01-01', hasta: '2026-11-20' });
    expect(largo.length).toBe(4);
    largo.forEach((x, i) => { if (i > 0) expect(x.desde > largo[i - 1].hasta).toBe(true); });
    expect(largo[0].desde).toBe('2023-01-01');
    expect(largo.at(-1)?.hasta).toBe('2026-11-20');
  });
  it('rango inválido no genera consultas', () => {
    expect(tramosDeRango({ desde: '2026-11-20', hasta: '2026-11-01' })).toEqual([]);
    expect(tramosDeRango({ desde: 'x', hasta: 'y' })).toEqual([]);
  });
  it('modo serie: el período más el día base aparte; modo puntos: solo hoy y la base', () => {
    const sel: SeleccionPeriodo = { tipo: 'rapido', clave: '30D' };
    const serie = consultasDeSaldo(sel, rangoDe(sel), HOY, 'serie');
    expect(serie.consultas).toEqual([{ desde: '2026-10-20', hasta: '2026-10-20' }, { desde: '2026-10-21', hasta: HOY }]);
    // Cambio de expectativa: antes eran dos peticiones de un día; ahora UNA con `puntos=` (base y hoy). Un servidor que ignore
    // `puntos` devuelve el rango entero y el resultado sigue siendo correcto.
    const puntos = consultasDeSaldo(sel, rangoDe(sel), HOY, 'puntos');
    expect(puntos.consultas).toEqual([{ desde: '2026-10-20', hasta: HOY, puntos: ['2026-10-20', HOY] }]);
  });
  it('modo puntos con una base muy lejana (más de 367 días) cae a dos peticiones de un día', () => {
    const largo: SeleccionPeriodo = { tipo: 'personalizado', rango: { desde: '2024-01-01', hasta: '2025-06-01' } };
    const c = consultasDeSaldo(largo, rangoDe(largo), HOY, 'puntos');
    expect(c.consultas).toEqual([{ desde: '2023-12-31', hasta: '2023-12-31' }, { desde: '2025-06-01', hasta: '2025-06-01' }]);
    const anio: SeleccionPeriodo = { tipo: 'calendario', unidad: 'anio', desplazamiento: 0 };
    expect(consultasDeSaldo(anio, rangoDe(anio), HOY, 'puntos').consultas).toHaveLength(1); // 366 días: cabe
    const un367: SeleccionPeriodo = { tipo: 'rapido', clave: '1A' };
    expect(consultasDeSaldo(un367, rangoDe(un367), HOY, 'puntos').consultas).toHaveLength(1);
  });
  it('1A (366 días) + base cabe en dos consultas; Este año pide el año anterior solo como día base', () => {
    const a: SeleccionPeriodo = { tipo: 'rapido', clave: '1A' };
    expect(consultasDeSaldo(a, rangoDe(a), HOY, 'serie').consultas).toHaveLength(2);
    const anio: SeleccionPeriodo = { tipo: 'calendario', unidad: 'anio', desplazamiento: 0 };
    const c = consultasDeSaldo(anio, rangoDe(anio), HOY, 'serie');
    expect(c.consultas[0]).toEqual({ desde: '2025-11-20', hasta: '2025-11-20' });
    expect(c.consultas).toHaveLength(2);
  });
});

const punto = (fecha: string, saldo: number, saldoUsd: number | null = saldo, extra: Partial<PuntoSaldoCuenta> = {}): PuntoSaldoCuenta => ({ fecha, saldo, saldoUsd, ...extra });
const cuenta = (bancaId: string, serie: PuntoSaldoCuenta[], extra: Partial<CuentaSaldoHistorico> = {}): CuentaSaldoHistorico => ({
  bancaId, nombre: `Cuenta ${bancaId}`, moneda: 'USD', archivada: false, saldoActual: serie.at(-1)?.saldo ?? 0, diferenciaConSaldoActual: 0, serie,
  variacion: { fechaBase: '', base: 0, actual: 0, porcentaje: null }, variacionUsd: null, ...extra,
});
const resp = (desde: string, hasta: string, totales: Array<[string, number, object?]>, cuentas: CuentaSaldoHistorico[], flags: object = {}): RespuestaSaldo => ({
  ...flags, desde, hasta, dias: totales.map(t => t[0]), cuentas,
  total: { serie: totales.map(([fecha, saldoUsd, extra]) => ({ fecha, saldoUsd, ...(extra ?? {}) })), variacion: { fechaBase: '', base: 0, actual: 0, porcentaje: null } },
});

describe('variación del saldo (fórmula de la app)', () => {
  it('(actual - base) / |base|: 161.977,38 contra 182.239,12 = -11,1 % (30D de la app)', () => {
    expect(variacionSaldo(161977.38, 182239.12)).toBeCloseTo(-11.12, 1);
  });
  it('base 0, ausente o inválida = sin variación; base negativa usa |base|', () => {
    expect(variacionSaldo(10, 0)).toBeNull();
    expect(variacionSaldo(10, null)).toBeNull();
    expect(variacionSaldo(null, 5)).toBeNull();
    expect(variacionSaldo(NaN, 5)).toBeNull();
    expect(variacionSaldo(0, 0)).toBeNull();
    expect(variacionSaldo(-50, -100)).toBe(50);
    expect(variacionSaldo(100, -50)).toBe(300);
    expect(variacionSaldo(0, 100)).toBe(-100);
  });
});

describe('tendencia del saldo total', () => {
  const sel: SeleccionPeriodo = { tipo: 'rapido', clave: '7D' };
  const rango = rangoDe(sel); // 13 nov - 20 nov
  const f = fechasDeComparacion(sel, rango, HOY); // base 12 nov
  const dias = ['2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', HOY];
  const principal = resp('2026-11-13', HOY, dias.map((d, i): [string, number, object?] => [d, 100 + i * 10, d === '2026-11-15' ? { sinTasaDelDia: true } : undefined]), []);
  const base = resp('2026-11-12', '2026-11-12', [['2026-11-12', 80]], []);
  const u = unirTramos([base, principal], HOY);
  it('une el día base con el período y calcula la variación contra la base', () => {
    const t = tendenciaDeSaldo(u, rango, f);
    expect(t.puntos).toHaveLength(8);
    expect(t.actual).toBe(170);
    expect(t.base).toBe(80);
    expect(t.variacion).toBeCloseTo(112.5, 5);
    expect(t.puntosSinTasa).toBe(1);
    expect(t.diasSinDato).toBe(0);
  });
  it('un día sin dato no se dibuja ni se rellena con ceros', () => {
    const parcial = unirTramos([base, resp('2026-11-13', HOY, [['2026-11-13', 100], [HOY, 120]], [])], HOY);
    const t = tendenciaDeSaldo(parcial, rango, f);
    expect(t.puntos.map(p => p.fecha)).toEqual(['2026-11-13', HOY]);
    expect(t.diasSinDato).toBe(6);
  });
  it('sin base (el servidor no trajo ese día) o base 0: variación nula', () => {
    expect(tendenciaDeSaldo(unirTramos([principal], HOY), rango, f).variacion).toBeNull();
    expect(tendenciaDeSaldo(unirTramos([resp('2026-11-12', '2026-11-12', [['2026-11-12', 0]], []), principal], HOY), rango, f).variacion).toBeNull();
  });
  it('saldo total cero y negativo no rompen nada', () => {
    const neg = unirTramos([resp('2026-11-12', '2026-11-12', [['2026-11-12', -100]], []), resp('2026-11-13', HOY, [[HOY, -50]], [])], HOY);
    const t = tendenciaDeSaldo(neg, rango, f);
    expect(t.actual).toBe(-50);
    expect(t.variacion).toBe(50);
  });
  it('cuenta las cuentas sin conversión del último día', () => {
    const x = unirTramos([resp('2026-11-13', HOY, [[HOY, 10, { cuentasSinConversion: 2 }]], [])], HOY);
    expect(tendenciaDeSaldo(x, rango, f).cuentasSinConversion).toBe(2);
  });
  it('rango largo en varios tramos se une sin perder días', () => {
    const a = resp('2025-01-01', '2025-01-03', [['2025-01-01', 1], ['2025-01-02', 2], ['2025-01-03', 3]], []);
    const b = resp('2025-01-04', '2025-01-05', [['2025-01-04', 4], ['2025-01-05', 5]], []);
    const t = tendenciaDeSaldo(unirTramos([a, b], '2025-01-05'), { desde: '2025-01-01', hasta: '2025-01-05' }, { ref: '2025-01-05', base: '2024-12-31' });
    expect(t.puntos.map(p => p.usd)).toEqual([1, 2, 3, 4, 5]);
  });
  it('no muta las respuestas', () => {
    const copia = JSON.stringify(principal);
    unirTramos([base, principal], HOY);
    expect(JSON.stringify(principal)).toBe(copia);
  });
});

describe('variación por cuenta y por grupo (EST-26)', () => {
  const f = { ref: HOY, base: '2026-10-21' };
  const u = unirTramos([
    resp('2026-10-21', '2026-10-21', [], [
      cuenta('a', [punto('2026-10-21', 100)]), cuenta('b', [punto('2026-10-21', 0)]), cuenta('bs', [punto('2026-10-21', 5000, null)]), cuenta('n', [punto('2026-10-21', -100)]),
    ]),
    resp(HOY, HOY, [], [
      cuenta('a', [punto(HOY, 36)]), cuenta('b', [punto(HOY, 10)]), cuenta('bs', [punto(HOY, 6000, null)]), cuenta('n', [punto(HOY, -50)]),
    ]),
  ], HOY);
  const v = variacionesPorCuenta(u, f);
  it('cada cuenta: (hoy - base) / |base|', () => {
    expect(v.get('a')?.porcentaje).toBe(-64); // como "Caja Fuerte -64 %"
    expect(v.get('n')?.porcentaje).toBe(50);
  });
  it('base 0 o cuenta en Bs sin conversión: "--- %" (null)', () => {
    expect(v.get('b')?.porcentaje).toBeNull();
    expect(v.get('bs')?.porcentaje).toBeNull();
  });
  it('un grupo compara la suma de sus saldos; si a una le falta un extremo no hay variación', () => {
    expect(variacionDeGrupo(['a', 'n'], v)).toBeNull(); // base 100 + (-100) = 0
    expect(variacionDeGrupo(['a', 'b'], v)).toBe(-54); // (46 - 100) / 100
    expect(variacionDeGrupo(['a', 'bs'], v)).toBeNull();
    expect(variacionDeGrupo(['a', 'no-existe'], v)).toBeNull();
    expect(variacionDeGrupo([], v)).toBeNull();
  });
});

describe('aviso de cuentas que no cuadran (PRIVACIDAD)', () => {
  const cuentas = [
    cuenta('a', [punto(HOY, 10)], { diferenciaConSaldoActual: 0 }),
    cuenta('b', [punto(HOY, 10)], { diferenciaConSaldoActual: -12.5, moneda: 'VES' }),
    cuenta('c', [punto(HOY, 10)], { diferenciaConSaldoActual: 0.004 }),
  ];
  const veTodo = resp('2026-10-21', HOY, [], cuentas, { ocultaMovimientos: false });
  it('quien ve todos los movimientos recibe la lista (ignora menos de un centavo)', () => {
    expect(cuentasDescuadradas(unirTramos([veTodo], HOY), HOY, HOY).map(c => [c.bancaId, c.diferencia])).toEqual([['b', -12.5]]);
  });
  it('quien NO ve movimientos ocultos nunca recibe nombres ni diferencias, aunque el servidor las mande', () => {
    expect(cuentasDescuadradas(unirTramos([resp('2026-10-21', HOY, [], cuentas, { ocultaMovimientos: true })], HOY), HOY, HOY)).toEqual([]);
  });
  it('si el servidor no dice nada (contrato anterior) tampoco se avisa: se trata como "no se sabe"', () => {
    expect(cuentasDescuadradas(unirTramos([resp('2026-10-21', HOY, [], cuentas)], HOY), HOY, HOY)).toEqual([]);
  });
  it('diferencia nula (el usuario no puede verificarla) no genera aviso aunque ocultaMovimientos sea false', () => {
    const nula = resp('2026-10-21', HOY, [], [cuenta('z', [punto(HOY, 1)], { diferenciaConSaldoActual: null as never })], { ocultaMovimientos: false });
    expect(cuentasDescuadradas(unirTramos([nula], HOY), HOY, HOY)).toEqual([]);
  });
  it('una respuesta que oculta basta para ocultar el aviso aunque otra tramo diga false', () => {
    const u = unirTramos([veTodo, resp('2026-10-01', '2026-10-05', [], [], { ocultaMovimientos: true })], HOY);
    expect(u.ocultaMovimientos).toBe(true);
    expect(cuentasDescuadradas(u, HOY, HOY)).toEqual([]);
  });
  it('en un período pasado no se avisa: la diferencia es normal', () => {
    expect(cuentasDescuadradas(unirTramos([veTodo], HOY), '2026-10-31', HOY)).toEqual([]);
  });
  it('si ninguna respuesta llega hasta la referencia no se puede verificar', () => {
    expect(cuentasDescuadradas(unirTramos([veTodo], '2026-12-01'), HOY, HOY)).toEqual([]);
  });
});

describe('total parcial: sin variación engañosa', () => {
  const sel: SeleccionPeriodo = { tipo: 'rapido', clave: '7D' };
  const rango = rangoDe(sel);
  const f = fechasDeComparacion(sel, rango, HOY);
  const mk = (base: object | undefined, actual: object | undefined, flags: object = {}) =>
    unirTramos([resp('2026-11-12', '2026-11-12', [['2026-11-12', 80, base]], [], flags), resp('2026-11-13', HOY, [[HOY, 120, actual]], [], flags)], HOY);
  it('base completa y actual completo: hay variación', () => {
    const t = tendenciaDeSaldo(mk(undefined, undefined), rango, f);
    expect(t.variacion).toBe(50);
    expect(t.razonSinVariacion).toBeNull();
  });
  it('cuentas sin conversión en la base: sin variación, con la razón (no recalcula su propia base incompleta)', () => {
    const t = tendenciaDeSaldo(mk({ cuentasSinConversion: 1 }, undefined), rango, f);
    expect(t.variacion).toBeNull();
    expect(t.razonSinVariacion).toBe('base-parcial');
  });
  it('cuentas sin conversión en el saldo actual: tampoco', () => {
    const t = tendenciaDeSaldo(mk(undefined, { cuentasSinConversion: 2 }), rango, f);
    expect(t.variacion).toBeNull();
    expect(t.razonSinVariacion).toBe('actual-parcial');
  });
  it('tasas no disponibles: sin variación aunque los días no marquen nada', () => {
    const t = tendenciaDeSaldo(mk(undefined, undefined, { tasasNoDisponibles: true }), rango, f);
    expect(t.variacion).toBeNull();
    expect(t.razonSinVariacion).toBe('sin-tasas');
    expect(unirTramos([resp('2026-11-12', '2026-11-12', [], [], { tasasNoDisponibles: true })], HOY).tasasNoDisponibles).toBe(true);
  });
  it('"sin tasa del día" (usa la última tasa conocida) NO es "excluida": la variación se calcula y el punto se marca', () => {
    const t = tendenciaDeSaldo(mk(undefined, { sinTasaDelDia: true }), rango, f);
    expect(t.variacion).toBe(50);
    expect(t.puntosSinTasa).toBe(1);
  });
  it('base 0 o ausente: razón "sin-base"', () => {
    expect(tendenciaDeSaldo(unirTramos([resp('2026-11-13', HOY, [[HOY, 5]], [])], HOY), rango, f).razonSinVariacion).toBe('sin-base');
    expect(tendenciaDeSaldo(unirTramos([resp('2026-11-12', '2026-11-12', [['2026-11-12', 0]], []), resp('2026-11-13', HOY, [[HOY, 5]], [])], HOY), rango, f).razonSinVariacion).toBe('sin-base');
  });
});

describe('eje Y con autoescala (no siempre desde 0)', () => {
  it('7D de la app: 60.339 a 160.516 queda entre 50k y 200k, sin forzar el cero', () => {
    const e = ejeAutoescala(60339.49, 160516.48);
    expect(e.min).toBeGreaterThan(0);
    expect(e.min).toBeLessThanOrEqual(60339.49);
    expect(e.max).toBeGreaterThanOrEqual(160516.48);
  });
  it('con negativos cruza el cero; una serie plana o de un punto tiene margen', () => {
    const n = ejeAutoescala(-9754.14, 79346.51);
    expect(n.min).toBeLessThan(0);
    expect(n.ticks).toContain(0);
    const plano = ejeAutoescala(100, 100);
    expect(plano.min).toBeLessThan(100);
    expect(plano.max).toBeGreaterThan(100);
    const cero = ejeAutoescala(0, 0);
    expect(cero.max).toBeGreaterThan(cero.min);
  });
  it('valores inválidos no producen NaN y los ticks están dentro del eje y ordenados', () => {
    const e = ejeAutoescala(NaN, Infinity);
    expect(e.ticks.every(Number.isFinite)).toBe(true);
    const k = ejeAutoescala(3, 9, 4);
    expect(k.ticks[0]).toBe(k.min);
    expect(k.ticks.at(-1)).toBe(k.max);
  });
});

// --------------------------------------------------------------------------------------------------------------
let c = 0;
const banca = (extra: Partial<Banca>): Banca => ({ id: `b${++c}`, nombre: `Cuenta ${c}`, tipo: 'efectivo', saldo: 0, moneda: 'USD', descripcion: '', archivada: false, ...extra } as Banca);

describe('Activos (EST-25)', () => {
  const bancas = [
    banca({ id: 'caja', saldo: 16720, tipoWallet: 'efectivo' }),
    banca({ id: 'inv1', saldo: -47769.41, tipoWallet: 'inversion' }),
    banca({ id: 'inv2', saldo: 490, tipoWallet: 'inversion' }),
    banca({ id: 'prest', saldo: -97650.11, tipoWallet: 'prestamo' }),
    banca({ id: 'ahorro', saldo: 100000, tipoWallet: 'cuenta_ahorros' }),
  ];
  const r = resumenActivosApp(bancas, null);
  it('el total es la suma de todas las cuentas menos las de tipo Préstamo, con sus negativos', () => {
    expect(r.totalUsd).toBe(16720 - 47769.41 + 490 + 100000);
    expect(r.prestamosExcluidos).toBe(1);
  });
  it('inversiones = cuentas del grupo Inversión (puede ser negativo) y el resto va en "otros"', () => {
    expect(r.inversionesUsd).toBe(-47279.41);
    expect(r.grupos.map(g => [g.clave, g.cuentas.map(x => x.id)])).toEqual([['inversiones', ['inv2', 'inv1']], ['otros', ['ahorro', 'caja']]]);
    expect(r.grupos[0].totalUsd + r.grupos[1].totalUsd).toBeCloseTo(r.totalUsd, 2);
  });
  it('porcentaje negativo: se informa el valor pero sin arco (D-19)', () => {
    expect(r.pctInversiones).toBeCloseTo((-47279.41 / r.totalUsd) * 100, 5);
    expect(r.mostrarArco).toBe(false);
  });
  it('porcentaje normal muestra arco; total 0 o negativo no tiene porcentaje', () => {
    const ok = resumenActivosApp([banca({ saldo: 75, tipoWallet: 'inversion' }), banca({ saldo: 25, tipoWallet: 'efectivo' })], null);
    expect(ok.pctInversiones).toBe(75);
    expect(ok.mostrarArco).toBe(true);
    const cero = resumenActivosApp([banca({ saldo: 0, tipoWallet: 'efectivo' })], null);
    expect(cero.pctInversiones).toBeNull();
    expect(cero.mostrarArco).toBe(false);
    expect(resumenActivosApp([banca({ saldo: -5, tipoWallet: 'efectivo' })], null).pctInversiones).toBeNull();
    expect(resumenActivosApp([], null).totalUsd).toBe(0);
  });
  it('cuentas en Bs: sin tasa quedan fuera y se cuentan; con tasa se convierten', () => {
    const bs = banca({ saldo: 3621.58, moneda: 'VES', tipoWallet: 'efectivo' });
    const sin = resumenActivosApp([bs], null);
    expect(sin.omitidas).toBe(1);
    expect(sin.totalUsd).toBe(0);
    expect(resumenActivosApp([bs], 36.2158).totalUsd).toBe(100);
  });
  it('sin tipo_wallet (migración sin aplicar) calcula igual y avisa que no pudo separar Préstamo', () => {
    const sinTipo = resumenActivosApp([banca({ saldo: 10 }), banca({ saldo: 5 })], null);
    expect(sinTipo.tipoDisponible).toBe(false);
    expect(sinTipo.totalUsd).toBe(15);
    expect(r.tipoDisponible).toBe(true);
  });
  it('las archivadas no cuentan y no se muta la lista', () => {
    const lista = [banca({ saldo: 10, tipoWallet: 'efectivo' }), banca({ saldo: 99, archivada: true, tipoWallet: 'efectivo' })];
    expect(resumenActivosApp(lista, null).totalUsd).toBe(10);
    expect(lista).toHaveLength(2);
  });
});
