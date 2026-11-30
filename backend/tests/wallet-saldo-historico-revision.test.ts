import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  calcularSaldoHistorico, efectosDeMovimiento, tasasPorDia,
  type MovimientoSaldo, type CuentaEntrada, type TasaCaptura,
} from '../src/utils/saldo-historico.js';

/** Revisión independiente de T7: privacidad de ocultos, avisos de tasas, base incompleta, puntos, caché, fuente de tasa, URL larga. */

type Fila = Record<string, unknown>;
const bd = vi.hoisted(() => ({
  bancas: [] as Fila[], movimientos: [] as Fila[], tasas: [] as Fila[],
  errorTasas: false, llamadas: [] as string[], filtros: [] as Array<[string, ...unknown[]]>, oculta: false,
}));

vi.mock('../src/config/supabase.js', () => ({
  supabaseAdmin: {
    from: (tabla: string) => {
      bd.llamadas.push(tabla);
      const c: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'gte', 'lte', 'lt', 'order', 'or', 'in', 'not']) {
        c[m] = (...args: unknown[]) => { bd.filtros.push([`${tabla}.${m}`, ...args]); return c; };
      }
      c.range = (d: number, h: number) => {
        if (tabla === 'tasas_cambio' && bd.errorTasas) return Promise.resolve({ data: null, error: { message: 'tasas caídas' } });
        const filas = tabla === 'bancas' ? bd.bancas : tabla === 'movimientos' ? bd.movimientos : bd.tasas;
        return Promise.resolve({ data: filas.slice(d, h + 1), error: null });
      };
      c.limit = () => Promise.resolve({ data: [], error: null });
      return c;
    },
  },
}));
vi.mock('../src/services/proveedor-oculto.js', () => ({
  idsProveedoresOcultos: async () => [],
  sinProveedoresOcultos: (q: unknown) => q,
  peticionOcultaOcultos: () => bd.oculta,
}));
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, clienteIp: () => '127.0.0.1' }));

const { obtenerSaldoHistorico, limpiarCacheSaldoHistorico } = await import('../src/services/saldo-historico-service.js');

let n = 0;
const mov = (o: Partial<MovimientoSaldo>): MovimientoSaldo => ({
  id: `m${++n}`, tipo: 'ingreso', monto: 100, montoDestino: null, fecha: '2026-11-10', bancaOrigenId: 'usd', bancaDestinoId: null,
  anulado: false, mesaEstado: null, mesaMontoCobrado: null, ...o,
});
const usd: CuentaEntrada = { id: 'usd', nombre: 'USD', moneda: 'USD', archivada: false, saldoActual: 0 };
const bs: CuentaEntrada = { id: 'bs', nombre: 'Bs', moneda: 'VES', archivada: false, saldoActual: 0 };
const cap = (tasa: number, fecha: string, fuente = 'Binance'): TasaCaptura => ({ tasa, fecha, fuente });

describe('1. privacidad: ocultos', () => {
  const movs = [mov({ monto: 1000, fecha: '2026-11-01' })];
  const entrada = { desde: '2026-11-10', hasta: '2026-11-10', cuentas: [{ ...usd, saldoActual: 1300 }], movimientos: movs, tasas: [] };
  it('para quien oculta: diferencia null y saldoActual = saldo visible (no bancas.saldo); ningún campo revela el neto oculto', () => {
    const r = calcularSaldoHistorico({ ...entrada, ocultaMovimientos: true });
    const c = r.cuentas[0];
    expect(r.ocultaMovimientos).toBe(true);
    expect(c.diferenciaConSaldoActual).toBeNull();
    expect(c.saldoActual).toBe(1000);
    // 1300 es bancas.saldo (300 de movimientos ocultos): no puede aparecer en ninguna parte del JSON
    expect(JSON.stringify(r)).not.toContain('1300');
    expect(JSON.stringify(r)).not.toContain('300');
  });
  it('para superadmin la diferencia sigue disponible', () => {
    const r = calcularSaldoHistorico({ ...entrada, ocultaMovimientos: false });
    expect(r.ocultaMovimientos).toBe(false);
    expect(r.cuentas[0].saldoActual).toBe(1300);
    expect(r.cuentas[0].diferenciaConSaldoActual).toBe(-300);
  });
});

describe('2. tasas no disponibles (servicio)', () => {
  beforeEach(() => {
    bd.bancas = [{ id: 'b1', nombre: 'Bs', moneda: 'VES', saldo: 5000, archivada: false }, { id: 'u1', nombre: 'USD', moneda: 'USD', saldo: 10, archivada: false }];
    bd.movimientos = [
      { id: 'x1', tipo: 'ingreso', monto: 5000, fecha: '2026-11-09', banca_origen_id: 'b1', anulado: false },
      { id: 'x2', tipo: 'ingreso', monto: 10, fecha: '2026-11-09', banca_origen_id: 'u1', anulado: false },
    ];
    bd.tasas = []; bd.errorTasas = false; bd.llamadas = []; bd.filtros = []; bd.oculta = false;
    limpiarCacheSaldoHistorico();
  });
  const f = (o: Fila = {}) => ({ desde: '2026-11-09', hasta: '2026-11-10', bancas: [], incluirArchivadas: false, ...o }) as never;

  it('si la lectura de tasas falla: tasasNoDisponibles true y las cuentas Bs quedan en cuentasSinConversion cada día', async () => {
    bd.errorTasas = true;
    const r = await obtenerSaldoHistorico(f(), null);
    if ('error' in r) throw new Error(r.error);
    expect(r.saldoHistorico.tasasNoDisponibles).toBe(true);
    expect(r.saldoHistorico.total.serie.map(p => p.cuentasSinConversion)).toEqual([1, 1]);
    expect(r.saldoHistorico.total.serie.map(p => p.saldoUsd)).toEqual([10, 10]);
  });
  it('si no hay ninguna captura aunque la lectura funcione, también avisa', async () => {
    const r = await obtenerSaldoHistorico(f(), null);
    if ('error' in r) throw new Error(r.error);
    expect(r.saldoHistorico.tasasNoDisponibles).toBe(true);
  });
  it('con tasas disponibles el aviso es false; sin cuentas en Bs nunca se leen ni se avisa', async () => {
    bd.tasas = [{ tasa: '1000', fecha: '2026-11-09T15:00:00+00:00', fuente: 'Binance' }];
    const ok = await obtenerSaldoHistorico(f(), null);
    if ('error' in ok) throw new Error(ok.error);
    expect(ok.saldoHistorico.tasasNoDisponibles).toBe(false);
    const sinBs = await obtenerSaldoHistorico(f({ bancas: ['u1'] }), null);
    if ('error' in sinBs) throw new Error(sinBs.error);
    expect(sinBs.saldoHistorico.tasasNoDisponibles).toBe(false);
  });
  it('ocultaMovimientos refleja la petición y anula la diferencia', async () => {
    bd.oculta = true;
    const r = await obtenerSaldoHistorico(f({ bancas: ['u1'] }), null);
    if ('error' in r) throw new Error(r.error);
    expect(r.saldoHistorico.ocultaMovimientos).toBe(true);
    expect(r.saldoHistorico.cuentas[0].diferenciaConSaldoActual).toBeNull();
  });
});

describe('3. variación del total con base incompleta', () => {
  it('base sin la cuenta Bs convertible y actual con ella: variación null (no +11,1 %)', () => {
    const movs = [mov({ monto: 9000, fecha: '2026-11-01' }), mov({ bancaOrigenId: 'bs', monto: 1000 * 1, fecha: '2026-11-01' })];
    // Bs sin tasa el día base (10-31... no hay tasa) pero con tasa el último día
    const r = calcularSaldoHistorico({ desde: '2026-11-10', hasta: '2026-11-10', cuentas: [usd, bs], movimientos: movs, tasas: [cap(1, '2026-11-10T15:00:00Z')] });
    expect(r.total.serie[0].saldoUsd).toBe(10000);
    expect(r.total.variacion).toBeNull();
  });
  it('base completa y actual completo: variación normal', () => {
    const r = calcularSaldoHistorico({ desde: '2026-11-10', hasta: '2026-11-10', cuentas: [usd], movimientos: [mov({ monto: 100, fecha: '2026-11-01' }), mov({ monto: 10 })], tasas: [] });
    expect(r.total.variacion).toMatchObject({ base: 100, actual: 110, porcentaje: 10 });
  });
});

describe('4. puntos puntuales', () => {
  const movs = [mov({ monto: 10, fecha: '2026-11-02' }), mov({ monto: 5, fecha: '2026-11-05' })];
  it('devuelve solo esos días, con los mismos saldos que la serie completa', () => {
    const completo = calcularSaldoHistorico({ desde: '2026-11-01', hasta: '2026-11-06', cuentas: [usd], movimientos: movs, tasas: [] });
    const p = calcularSaldoHistorico({ desde: '2026-11-01', hasta: '2026-11-06', cuentas: [usd], movimientos: movs, tasas: [], puntos: ['2026-11-06', '2026-11-03'] });
    expect(p.dias).toEqual(['2026-11-03', '2026-11-06']);
    expect(p.cuentas[0].serie.map(x => x.saldo)).toEqual([10, 15]);
    expect(p.total.serie.map(x => x.fecha)).toEqual(['2026-11-03', '2026-11-06']);
    expect(completo.cuentas[0].serie[2].saldo).toBe(10);
  });
});

describe('4b. caché corto por usuario', () => {
  beforeEach(() => {
    bd.bancas = [{ id: 'u1', nombre: 'USD', moneda: 'USD', saldo: 10, archivada: false }];
    bd.movimientos = [{ id: 'x2', tipo: 'ingreso', monto: 10, fecha: '2026-11-09', banca_origen_id: 'u1', anulado: false }];
    bd.tasas = []; bd.errorTasas = false; bd.llamadas = []; bd.filtros = []; bd.oculta = false;
    limpiarCacheSaldoHistorico();
    vi.useFakeTimers();
  });
  const f = { desde: '2026-11-09', hasta: '2026-11-10', bancas: [], incluirArchivadas: false } as never;
  const movimientosLeidos = () => bd.llamadas.filter(t => t === 'movimientos').length;

  it('el mismo usuario y parámetros no vuelve a la BD durante la ventana; después sí', async () => {
    await obtenerSaldoHistorico(f, null, 'u-1');
    await obtenerSaldoHistorico(f, null, 'u-1');
    expect(movimientosLeidos()).toBe(1);
    vi.advanceTimersByTime(31_000);
    await obtenerSaldoHistorico(f, null, 'u-1');
    expect(movimientosLeidos()).toBe(2);
    vi.useRealTimers();
  });
  it('no mezcla usuarios, permisos ni visibilidad de ocultos', async () => {
    await obtenerSaldoHistorico(f, null, 'u-1');
    await obtenerSaldoHistorico(f, null, 'u-2');
    await obtenerSaldoHistorico(f, new Set(['u1']), 'u-1');
    bd.oculta = true;
    await obtenerSaldoHistorico(f, null, 'u-1');
    expect(movimientosLeidos()).toBe(4);
    vi.useRealTimers();
  });
  it('sin identificar al usuario no se guarda en caché', async () => {
    await obtenerSaldoHistorico(f, null);
    await obtenerSaldoHistorico(f, null);
    expect(movimientosLeidos()).toBe(2);
    vi.useRealTimers();
  });
});

describe('5. fuente de la tasa: Binance vieja frente a BCV', () => {
  const dias = ['2026-11-10'];
  it('Binance de hace 2 días sigue ganando; de hace más de 3 días pierde frente al BCV del día', () => {
    const reciente = tasasPorDia(dias, [cap(1000, '2026-11-08T15:00:00Z', 'Binance'), cap(900, '2026-11-10T10:00:00Z', 'BCV')]);
    expect(reciente.get('2026-11-10')).toMatchObject({ tasa: 1000, fuente: 'binance', delDia: false });
    const vieja = tasasPorDia(dias, [cap(1000, '2026-11-05T15:00:00Z', 'Binance'), cap(900, '2026-11-10T10:00:00Z', 'BCV')]);
    expect(vieja.get('2026-11-10')).toEqual({ tasa: 900, fuente: 'bcv', delDia: true });
  });
  it('si solo hay Binance vieja se usa, marcada como no del día; nunca una tasa futura', () => {
    const t = tasasPorDia(dias, [cap(1000, '2026-11-01T15:00:00Z'), cap(5000, '2026-11-12T15:00:00Z')]);
    expect(t.get('2026-11-10')).toEqual({ tasa: 1000, fuente: 'binance', delDia: false });
    expect(tasasPorDia(dias, [cap(5000, '2026-11-12T15:00:00Z')]).get('2026-11-10')).toEqual({ tasa: null, fuente: null, delDia: false });
  });
  it('cada punto de una cuenta Bs lleva fuenteTasa', () => {
    const r = calcularSaldoHistorico({ desde: '2026-11-10', hasta: '2026-11-10', cuentas: [bs], movimientos: [mov({ bancaOrigenId: 'bs', monto: 900 })], tasas: [cap(900, '2026-11-10T10:00:00Z', 'BCV')] });
    expect(r.cuentas[0].serie[0]).toMatchObject({ saldoUsd: 1, fuenteTasa: 'bcv' });
  });
});

describe('6. URL larga: 200 cuentas', () => {
  it('trocea el filtro de cuentas en consultas de máximo 80 ids sin duplicar movimientos', async () => {
    const ids = Array.from({ length: 200 }, (_, i) => `${i.toString(16).padStart(8, '0')}-1111-4111-8111-111111111111`);
    bd.bancas = [...ids.map(id => ({ id, nombre: id, moneda: 'USD', saldo: 0, archivada: false })), { id: 'extra', nombre: 'e', moneda: 'USD', saldo: 0, archivada: false }];
    bd.movimientos = [{ id: 'm', tipo: 'ingreso', monto: 7, fecha: '2026-11-09', banca_origen_id: ids[0], anulado: false }];
    bd.llamadas = []; bd.filtros = []; bd.oculta = false; bd.tasas = [];
    limpiarCacheSaldoHistorico();
    const r = await obtenerSaldoHistorico({ desde: '2026-11-09', hasta: '2026-11-10', bancas: ids, incluirArchivadas: false } as never, null);
    if ('error' in r) throw new Error(r.error);
    const ors = bd.filtros.filter(x => x[0] === 'movimientos.or').map(x => String(x[1]));
    expect(ors).toHaveLength(3);
    for (const o of ors) expect(o.match(/[0-9a-f]{8}-1111/g)!.length).toBeLessThanOrEqual(160); // 80 ids x 2 columnas
    expect(r.saldoHistorico.cuentas[0].serie.at(-1)!.saldo).toBe(7);
  });
});

describe('LOW: transferencia sin origen (igual que el SQL)', () => {
  it('acredita al destino aunque no haya origen; ingreso/egreso sin origen no hacen nada', () => {
    expect(efectosDeMovimiento(mov({ tipo: 'transferencia', bancaOrigenId: null, bancaDestinoId: 'bs', monto: 10, montoDestino: 12 }))).toEqual([['bs', 1200]]);
    expect(efectosDeMovimiento(mov({ tipo: 'ingreso', bancaOrigenId: null }))).toEqual([]);
  });
  it('nunca se acredita a un destino igual a null', () => {
    expect(efectosDeMovimiento(mov({ tipo: 'transferencia', bancaOrigenId: null, bancaDestinoId: null }))).toEqual([]);
  });
});
