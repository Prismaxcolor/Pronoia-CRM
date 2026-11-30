import { describe, it, expect } from 'vitest';
import {
  DIAS_PERIODO_MOVIL, PERIODOS, periodoDesdeTexto, rangoDePeriodo, rangoPeriodoAnterior, tituloPeriodo,
} from '../../frontend/src/features/wallet/wallet-periodos';
import { diasEnRango, tablaEfectivo, type MovUsd } from '../../frontend/src/features/wallet/estadisticas/estadisticas-logica';

// Camino real de producción: el divisor del promedio por día es diasEnRango y el promedio sale de tablaEfectivo.
const diasDeRango = diasEnRango;
const gastoDe = (usd: number): MovUsd[] => [{
  id: 'm', dia: '2026-11-20', usd, categoriaId: null, bancaId: 'b', descripcion: '', proveedorId: null, clienteId: null, subtipo: null,
}];
const promedioPorDia = (total: number, rango: { desde: string; hasta: string }): number => tablaEfectivo(gastoDe(total), diasEnRango(rango)).promedioPorDia ?? 0;

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe('rango de cada período (D-03: ambos extremos incluidos, como la app)', () => {
  it('con el "hoy" medido en la app (20 nov 2026): 7D = 13-20 nov, 30D = 21 oct-20 nov, 12S = 28 ago-20 nov', () => {
    const hoy = utc('2026-11-20');
    expect(rangoDePeriodo('7D', hoy)).toEqual({ desde: '2026-11-13', hasta: '2026-11-20' });
    expect(rangoDePeriodo('30D', hoy)).toEqual({ desde: '2026-10-21', hasta: '2026-11-20' });
    expect(rangoDePeriodo('12S', hoy)).toEqual({ desde: '2026-08-28', hasta: '2026-11-20' });
  });
  it('7D, 30D y 12S cuentan 8, 31 y 85 días (una sola constante)', () => {
    const hoy = utc('2026-11-11');
    expect(DIAS_PERIODO_MOVIL).toEqual({ '7D': 8, '30D': 31, '12S': 85 });
    expect(diasDeRango(rangoDePeriodo('7D', hoy))).toBe(8);
    expect(diasDeRango(rangoDePeriodo('30D', hoy))).toBe(31);
    expect(diasDeRango(rangoDePeriodo('12S', hoy))).toBe(85);
  });
  it('6M y 1A arrancan el mismo día de hace 6 meses / 1 año (incluido): 1A cuenta 366 días, como el "próximo año" de la app', () => {
    expect(rangoDePeriodo('6M', utc('2026-11-20'))).toEqual({ desde: '2026-05-20', hasta: '2026-11-20' });
    expect(rangoDePeriodo('1A', utc('2026-11-20'))).toEqual({ desde: '2025-11-20', hasta: '2026-11-20' });
    expect(diasDeRango(rangoDePeriodo('6M', utc('2026-11-20')))).toBe(185);
    expect(diasDeRango(rangoDePeriodo('1A', utc('2026-11-20')))).toBe(366);
  });
  it('no desborda al restar meses desde un día 31 o 29', () => {
    expect(rangoDePeriodo('6M', utc('2026-08-31')).desde).toBe('2026-02-28');
    expect(rangoDePeriodo('1A', utc('2024-02-29')).desde).toBe('2023-02-28');
  });
});

describe('largo del período y promedio por día', () => {
  it('cuenta ambos extremos; un rango invertido no da días positivos', () => {
    expect(diasDeRango({ desde: '2026-11-20', hasta: '2026-11-20' })).toBe(1);
    expect(diasDeRango({ desde: '2026-11-21', hasta: '2026-11-20' })).toBeLessThanOrEqual(0);
  });
  it('el promedio divide entre 8, 31 u 85 y redondea a centavos', () => {
    const hoy = utc('2026-11-20');
    expect(promedioPorDia(800, rangoDePeriodo('7D', hoy))).toBe(100);
    expect(promedioPorDia(35827.17, rangoDePeriodo('30D', hoy))).toBe(1155.72);
    expect(promedioPorDia(85, rangoDePeriodo('12S', hoy))).toBe(1);
    expect(promedioPorDia(100, rangoDePeriodo('30D', hoy))).toBe(3.23);
  });
  it('casos borde: cero, negativo y rango inválido (sin dividir entre cero)', () => {
    const r = rangoDePeriodo('30D', utc('2026-11-20'));
    expect(promedioPorDia(0, r)).toBe(0);
    expect(promedioPorDia(-310, r)).toBe(-10);
    expect(promedioPorDia(500, { desde: '2026-11-21', hasta: '2026-11-20' })).toBe(0);
  });
});

describe('período anterior', () => {
  it('termina el día antes y dura lo mismo (8 días en 7D)', () => {
    const r = rangoDePeriodo('7D', utc('2026-11-11'));
    expect(rangoPeriodoAnterior(r)).toEqual({ desde: '2026-10-27', hasta: '2026-11-03' });
    expect(diasDeRango(rangoPeriodoAnterior(r))).toBe(8);
  });
});

describe('selección por texto', () => {
  it('acepta claves válidas sin importar mayúsculas y cae a 30D con cualquier otra cosa', () => {
    expect(periodoDesdeTexto('6m')).toBe('6M');
    expect(periodoDesdeTexto('1A')).toBe('1A');
    expect(periodoDesdeTexto('xx')).toBe('30D');
    expect(periodoDesdeTexto(null)).toBe('30D');
  });
  it('cada período tiene título y clave únicos; el año dice "ÚLTIMO 1 AÑO" como la app', () => {
    expect(new Set(PERIODOS.map(p => p.clave)).size).toBe(5);
    expect(tituloPeriodo('30D')).toBe('ÚLTIMOS 30 DÍAS');
    expect(tituloPeriodo('7D')).toBe('ÚLTIMOS 7 DÍAS');
    expect(tituloPeriodo('12S')).toBe('ÚLTIMAS 12 SEMANAS');
    expect(tituloPeriodo('6M')).toBe('ÚLTIMOS 6 MESES');
    expect(tituloPeriodo('1A')).toBe('ÚLTIMO 1 AÑO');
  });
});
