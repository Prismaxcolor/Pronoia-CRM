import { describe, it, expect } from 'vitest';
import type { CuentaSaldoHistorico, SaldoHistorico } from '../../shared/types/saldo-historico.js';
import {
  avisoDiferencia, avisoSinTasa, avisosDeTasa, banderasSaldo, cuentaDeSaldoHistorico, dominioY, estadoGrafica, etiquetaDiaCorta, etiquetasEjeSaldo, marcaEjeY,
  puntosDeCuenta, puntosDeTotal, rangoTendencia, resumenSinTasa, textoMontoGrafica, umbralMinimoGrafica, variacionVista,
  type PuntoGrafica,
} from '../../frontend/src/features/wallet/saldo/saldo-grafica-logica';
import { MONTO_OCULTO } from '../../frontend/src/features/wallet/wallet-grupos';

const cuenta = (extra: Partial<CuentaSaldoHistorico> = {}): CuentaSaldoHistorico => ({
  bancaId: 'a', nombre: 'A', moneda: 'USD', archivada: false, saldoActual: 5, diferenciaConSaldoActual: 0,
  serie: [{ fecha: '2026-11-19', saldo: 4, saldoUsd: 4 }, { fecha: '2026-11-20', saldo: 5, saldoUsd: 5 }],
  variacion: { fechaBase: '2026-11-18', base: 2, actual: 5, porcentaje: 150 }, variacionUsd: null, ...extra,
});

const historico = (total: SaldoHistorico['total']['serie'], cuentas: CuentaSaldoHistorico[] = [cuenta()]): SaldoHistorico => ({
  desde: '2026-11-19', hasta: '2026-11-20', dias: total.map(p => p.fecha), cuentas,
  total: { serie: total, variacion: { fechaBase: '2026-11-18', base: 2, actual: 5, porcentaje: 150 } },
});

const pt = (fecha: string, valor: number | null, sinTasa = false): PuntoGrafica => ({ fecha, valor, sinTasa });

describe('rango de la tendencia', () => {
  it('son 31 días con ambos extremos (D-03): del día 20 de octubre al 20 de noviembre', () => {
    expect(rangoTendencia(new Date('2026-11-20T00:00:00Z'))).toEqual({ desde: '2026-10-21', hasta: '2026-11-20' });
  });
});

describe('puntos del total y de una cuenta', () => {
  it('el total usa saldoUsd y marca los días sin tasa del día', () => {
    const s = historico([{ fecha: '2026-11-19', saldoUsd: 10.5 }, { fecha: '2026-11-20', saldoUsd: -3, sinTasaDelDia: true }]);
    expect(puntosDeTotal(s)).toEqual([pt('2026-11-19', 10.5), pt('2026-11-20', -3, true)]);
  });

  it('un saldoUsd que no es número queda vacío y no se inventa', () => {
    const s = historico([{ fecha: '2026-11-19', saldoUsd: Number.NaN }, { fecha: '2026-11-20', saldoUsd: 0 }]);
    expect(puntosDeTotal(s).map(p => p.valor)).toEqual([null, 0]);
  });

  it('respuesta ausente o serie vacía dan lista vacía', () => {
    expect(puntosDeTotal(null)).toEqual([]);
    expect(puntosDeTotal(historico([]))).toEqual([]);
    expect(puntosDeCuenta(undefined)).toEqual([]);
  });

  it('la cuenta usa su moneda nativa (saldo), incluso con saldoUsd nulo', () => {
    const c = cuenta({ moneda: 'VES', serie: [{ fecha: '2026-11-20', saldo: 1500.25, saldoUsd: null, sinTasaDelDia: true }] });
    expect(puntosDeCuenta(c)).toEqual([pt('2026-11-20', 1500.25)]);
  });

  it('busca la cuenta por id', () => {
    const s = historico([], [cuenta({ bancaId: 'x' }), cuenta({ bancaId: 'y' })]);
    expect(cuentaDeSaldoHistorico(s, 'y')?.bancaId).toBe('y');
    expect(cuentaDeSaldoHistorico(s, 'z')).toBeUndefined();
    expect(cuentaDeSaldoHistorico(null, 'y')).toBeUndefined();
  });
});

describe('estado de la gráfica', () => {
  const con = [pt('2026-11-20', 0)];
  it('el error manda sobre todo', () => expect(estadoGrafica({ cargando: true, error: 'x', puntos: con })).toBe('error'));
  it('cargando sin error', () => expect(estadoGrafica({ cargando: true, error: null, puntos: [] })).toBe('cargando'));
  it('serie vacía o con todo sin dato es vacío', () => {
    expect(estadoGrafica({ cargando: false, error: null, puntos: [] })).toBe('vacio');
    expect(estadoGrafica({ cargando: false, error: null, puntos: [pt('a', null)] })).toBe('vacio');
  });
  it('todos los días en cero (sin movimientos reales) es vacío, no una línea plana', () => expect(estadoGrafica({ cargando: false, error: null, puntos: [pt('a', 0), pt('b', 0)] })).toBe('vacio'));
  it('un saldo en cero entre otros distintos de cero SÍ es dato', () => expect(estadoGrafica({ cargando: false, error: null, puntos: [pt('a', 0), pt('b', 3)] })).toBe('listo'));
});

describe('dominio del eje Y y saldo mínimo', () => {
  it('incluye el saldo mínimo aunque quede fuera de los datos', () => {
    expect(dominioY([pt('a', 100), pt('b', 200)], 40000)).toEqual({ min: 100, max: 40000 });
    expect(dominioY([pt('a', 100), pt('b', 200)], 0)).toEqual({ min: 0, max: 200 });
  });
  it('sin mínimo usa solo los datos y admite negativos', () => {
    expect(dominioY([pt('a', -50), pt('b', 20), pt('c', null)], null)).toEqual({ min: -50, max: 20 });
  });
  it('sin datos ni mínimo es 0-0', () => expect(dominioY([], null)).toEqual({ min: 0, max: 0 }));
  it('solo mínimo', () => expect(dominioY([], 5)).toEqual({ min: 5, max: 5 }));

  it('umbral: cero es un mínimo válido; ausente, null o NaN no dibujan línea', () => {
    expect(umbralMinimoGrafica({ saldoMinimo: 0 })).toBe(0);
    expect(umbralMinimoGrafica({ saldoMinimo: 40000 })).toBe(40000);
    expect(umbralMinimoGrafica({ saldoMinimo: null })).toBeNull();
    expect(umbralMinimoGrafica({})).toBeNull();
    expect(umbralMinimoGrafica({ saldoMinimo: Number.NaN })).toBeNull();
  });
});

describe('etiquetas y montos', () => {
  it('día corto en español, con año si no es el actual', () => {
    expect(etiquetaDiaCorta('2026-10-21', '2026-11-20')).toBe('21 oct');
    expect(etiquetaDiaCorta('2025-12-01', '2026-11-20')).toBe('1 dic 2025');
    expect(etiquetaDiaCorta('basura', '2026-11-20')).toBe('—');
    expect(etiquetaDiaCorta('2026-13-01', '2026-11-20')).toBe('—');
  });
  it('el último día se llama Hoy', () => {
    expect(etiquetasEjeSaldo([pt('2026-11-19', 1), pt('2026-11-20', 1)], '2026-11-20')).toEqual(['19 nov', 'Hoy']);
    expect(etiquetasEjeSaldo([pt('2026-11-18', 1)], '2026-11-20')).toEqual(['18 nov']);
  });
  it('"Ocultar cantidades" enmascara montos y marcas del eje', () => {
    expect(textoMontoGrafica(1234.5, 'USD', true)).toBe(MONTO_OCULTO);
    expect(textoMontoGrafica(1234.5, 'USD', false)).toBe('$1.234,50');
    expect(textoMontoGrafica(-97.5, 'USD', false)).toBe('-$97,50');
    expect(textoMontoGrafica(0, 'USD', false)).toBe('$0,00');
    expect(textoMontoGrafica(null, 'USD', false)).toBe('—');
    expect(textoMontoGrafica(null, 'USD', true)).toBe('—');
    expect(marcaEjeY(100000, true)).toBe('');
    expect(marcaEjeY(100000, false)).toBe('100 mil');
  });
  it('una cuenta en Bs conserva su unidad', () => expect(textoMontoGrafica(40000, 'VES', false)).toBe('Bs 40.000,00'));
});

describe('avisos de tasa (tres estados)', () => {
  const c = (nombre: string, ultimoUsd: number | null) => ({ nombre, serie: [{ fecha: '2026-11-20', saldo: 5, saldoUsd: ultimoUsd }] });
  const entrada = (cuentas: ReturnType<typeof c>[], extra: { tasasNoDisponibles?: boolean; sin?: number } = {}) => ({
    cuentas, total: { serie: [{ cuentasSinConversion: extra.sin ?? 0 }] }, tasasNoDisponibles: extra.tasasNoDisponibles,
  });

  it('con tasa del día no hay aviso ni total parcial', () => {
    expect(avisosDeTasa(entrada([c('A', 5)]), [pt('2026-11-20', 5)])).toEqual({ parcial: false, excluidas: [], avisos: [] });
  });
  it('última tasa conocida: aviso discreto, el total sigue completo', () => {
    const r = avisosDeTasa(entrada([c('A', 5)]), [pt('a', 1, true), pt('b', 2, true)]);
    expect(r.parcial).toBe(false);
    expect(r.avisos).toEqual(['2 días usan la última tasa conocida (sin tasa del día).']);
    expect(avisoSinTasa([pt('a', 1, true)])).toBe('1 día usa la última tasa conocida (sin tasa del día).');
    expect(avisoSinTasa([pt('a', 1)])).toBeNull();
  });
  it('cuenta sin tasa: nombra la cuenta (sin montos) y marca el total como parcial', () => {
    const r = avisosDeTasa(entrada([c('Caja Bs', null), c('Banco', 100)], { sin: 1 }), [pt('a', 100)]);
    expect(r.parcial).toBe(true);
    expect(r.excluidas).toEqual(['Caja Bs']);
    expect(r.avisos[0]).toBe('Sin tasa: la cuenta «Caja Bs» no está incluida en el total.');
    expect(r.avisos.join(' ')).not.toMatch(/última tasa conocida/);
  });
  it('varias cuentas sin tasa, en plural', () => {
    expect(avisosDeTasa(entrada([c('A', null), c('B', null)]), []).avisos[0]).toBe('Sin tasa: las cuentas «A», «B» no están incluidas en el total.');
  });
  it('tasas no disponibles: avisa y es parcial aunque no se sepan nombres', () => {
    const r = avisosDeTasa(entrada([c('A', 5)], { tasasNoDisponibles: true }), [pt('a', 5)]);
    expect(r.parcial).toBe(true);
    expect(r.avisos[0]).toContain('No se pudieron leer las tasas');
    expect(r.avisos[0]).toContain('bolívares');
  });
  it('una exclusión solo en días pasados avisa pero no marca parcial hoy', () => {
    const r = avisosDeTasa(entrada([c('A', 5)], { sin: 2 }), [pt('a', 5)]);
    expect(r.parcial).toBe(false);
    expect(r.avisos).toHaveLength(1);
  });
  it('sin cuentas ni serie no falla', () => expect(avisosDeTasa({ cuentas: [], total: { serie: [] } }, [])).toEqual({ parcial: false, excluidas: [], avisos: [] }));
  it('resumenSinTasa cuenta días sin dato', () => expect(resumenSinTasa([pt('a', 1), pt('b', null)])).toEqual({ diasSinTasa: 0, diasSinDato: 1 }));
});

describe('aviso de cuadre y privacidad de movimientos ocultos', () => {
  it('quien NO ve todo (ocultaMovimientos true) nunca recibe aviso, aunque haya diferencia', () => {
    expect(avisoDiferencia([{ diferenciaConSaldoActual: -12 }], true)).toBeNull();
  });
  it('si el servidor no confirma que ve todo (ausente), tampoco: falla cerrado', () => {
    expect(avisoDiferencia([{ diferenciaConSaldoActual: -12 }], undefined)).toBeNull();
  });
  it('diferencia null (oculta) no cuenta', () => {
    expect(avisoDiferencia([{ diferenciaConSaldoActual: null }], false)).toBeNull();
    expect(avisoDiferencia([{}], false)).toBeNull();
  });
  it('quien ve todo y no cuadra: aviso neutro, sin hablar de movimientos ocultos', () => {
    const t = avisoDiferencia([{ diferenciaConSaldoActual: 3 }], false) as string;
    expect(t).toContain('no cuadra');
    expect(t).not.toMatch(/oculto|no puedes ver|movimientos/i);
  });
  it('tolerancia de medio centavo, plural y NaN', () => {
    expect(avisoDiferencia([{ diferenciaConSaldoActual: 0.004 }, { diferenciaConSaldoActual: 0 }], false)).toBeNull();
    expect(avisoDiferencia([{ diferenciaConSaldoActual: 1 }, { diferenciaConSaldoActual: -1 }], false)).toContain('2 cuentas');
    expect(avisoDiferencia([{ diferenciaConSaldoActual: Number.NaN }], false)).toBeNull();
    expect(avisoDiferencia([], false)).toBeNull();
  });
  it('lee las banderas del contrato nuevo y tolera el anterior', () => {
    expect(banderasSaldo(null)).toEqual({ ocultaMovimientos: undefined, tasasNoDisponibles: false });
    expect(banderasSaldo({ ocultaMovimientos: false, tasasNoDisponibles: true } as never)).toEqual({ ocultaMovimientos: false, tasasNoDisponibles: true });
  });
});

describe('variación vs período anterior', () => {
  it('pasa el porcentaje sin redondear y la fecha base', () => {
    expect(variacionVista({ fechaBase: '2026-10-20', base: 100, actual: 89, porcentaje: -11 })).toEqual({ pct: -11, fechaBase: '2026-10-20', motivo: null });
  });
  it('base 0 (porcentaje null) o ausente es "sin comparación"', () => {
    expect(variacionVista({ fechaBase: 'x', base: 0, actual: 5, porcentaje: null }).pct).toBeNull();
    expect(variacionVista(null).pct).toBeNull();
    expect(variacionVista({ fechaBase: 'x', base: 0, actual: 5, porcentaje: null }).motivo).toContain('cero');
    expect(variacionVista({ fechaBase: 'x', base: 7, actual: 5, porcentaje: null }).motivo).toContain('sin tasa');
    expect(variacionVista({ fechaBase: 'x', base: 1, actual: 1, porcentaje: Number.NaN }).pct).toBeNull();
  });
  it('un cero es 0 y no "sin base"', () => expect(variacionVista({ fechaBase: 'x', base: 5, actual: 5, porcentaje: 0 }).pct).toBe(0));
});
