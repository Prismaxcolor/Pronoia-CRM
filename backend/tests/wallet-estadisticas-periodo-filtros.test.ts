import { describe, it, expect } from 'vitest';
import {
  anteriorDeSeleccion, periodosDeSeleccion, rangoAnteriorHastaLaFecha, seleccionEstadisticas,
} from '../../frontend/src/features/wallet/estadisticas/estadisticas-periodo';
import {
  filtrarCuentasEstadisticas, filtrarMovimientosEstadisticas, rapidoDesdeTexto, rapidoParaRegistros,
} from '../../frontend/src/features/wallet/estadisticas/estadisticas-filtros';
import { diasEnRango } from '../../frontend/src/features/wallet/estadisticas/estadisticas-logica';
import { rangoCalendario, type SeleccionPeriodo } from '../../frontend/src/features/wallet/wallet-periodos';
import type { Movimiento } from '../../shared/types/index.js';

// Hoy de la app de referencia (C-estadisticas): viernes 20 de noviembre de 2026.
const hoy = new Date('2026-11-20T00:00:00Z');

describe('selección de período de Estadísticas', () => {
  it('"Todo" no existe en Estadísticas: cae al período por defecto', () => {
    expect(seleccionEstadisticas({ p: 'todo' })).toEqual({ tipo: 'rapido', clave: '30D' });
    expect(seleccionEstadisticas({ p: '12s' })).toEqual({ tipo: 'rapido', clave: '12S' });
  });
  it('acepta calendario y rango personalizado como Registros', () => {
    expect(seleccionEstadisticas({ cal: 'mes', off: '-1' })).toEqual({ tipo: 'calendario', unidad: 'mes', desplazamiento: -1 });
    expect(seleccionEstadisticas({ desde: '2026-10-01', hasta: '2026-10-05' })).toEqual({ tipo: 'personalizado', rango: { desde: '2026-10-01', hasta: '2026-10-05' } });
  });
});

describe('período anterior según el tipo de período', () => {
  it('rápido: mismo largo inmediatamente antes (D-03: 30D = 31 días)', () => {
    const p = periodosDeSeleccion({ tipo: 'rapido', clave: '30D' }, hoy);
    expect(p.rango).toEqual({ desde: '2026-10-21', hasta: '2026-11-20' });
    expect(diasEnRango(p.rango)).toBe(31);
    expect(p.anterior).toEqual({ desde: '2026-09-20', hasta: '2026-10-20' });
    // En un período móvil "hasta la fecha" equivale al anterior completo (C§5.3).
    expect(p.anteriorHastaFecha).toEqual(p.anterior);
    expect(p.titulo).toBe('ÚLTIMOS 30 DÍAS');
  });
  it('7D = 8 días y 12S = 85 días', () => {
    expect(diasEnRango(periodosDeSeleccion({ tipo: 'rapido', clave: '7D' }, hoy).rango)).toBe(8);
    expect(diasEnRango(periodosDeSeleccion({ tipo: 'rapido', clave: '12S' }, hoy).rango)).toBe(85);
  });
  it('calendario: "Este mes" se compara con el mes anterior COMPLETO (Flujo) y "hasta la fecha" con 1-20 de octubre (Gastos)', () => {
    const sel: SeleccionPeriodo = { tipo: 'calendario', unidad: 'mes', desplazamiento: 0 };
    const p = periodosDeSeleccion(sel, hoy);
    expect(p.rango).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' });
    expect(p.anterior).toEqual({ desde: '2026-10-01', hasta: '2026-10-31' });
    expect(p.anteriorHastaFecha).toEqual({ desde: '2026-10-01', hasta: '2026-10-20' });
  });
  it('calendario: "Esta semana" compara con la semana pasada y recorta al mismo número de días transcurridos', () => {
    const p = periodosDeSeleccion({ tipo: 'calendario', unidad: 'semana', desplazamiento: 0 }, hoy);
    expect(p.rango).toEqual({ desde: '2026-11-16', hasta: '2026-11-22' });
    expect(p.anterior).toEqual({ desde: '2026-11-09', hasta: '2026-11-15' });
    expect(p.anteriorHastaFecha).toEqual({ desde: '2026-11-09', hasta: '2026-11-13' });
  });
  it('calendario retrocedido (mes pasado) ya terminó: "hasta la fecha" = anterior completo', () => {
    const p = periodosDeSeleccion({ tipo: 'calendario', unidad: 'mes', desplazamiento: -1 }, hoy);
    expect(p.rango).toEqual({ desde: '2026-10-01', hasta: '2026-10-31' });
    expect(p.anterior).toEqual({ desde: '2026-09-01', hasta: '2026-09-30' });
    expect(p.anteriorHastaFecha).toEqual(p.anterior);
  });
  it('"Hoy" se compara con ayer; "Este año" con el año anterior', () => {
    expect(periodosDeSeleccion({ tipo: 'calendario', unidad: 'hoy', desplazamiento: 0 }, hoy).anterior).toEqual({ desde: '2026-11-19', hasta: '2026-11-19' });
    const anio = periodosDeSeleccion({ tipo: 'calendario', unidad: 'anio', desplazamiento: 0 }, hoy);
    expect(anio.anterior).toEqual({ desde: '2025-01-01', hasta: '2025-12-31' });
    expect(anio.anteriorHastaFecha).toEqual({ desde: '2025-01-01', hasta: '2025-11-20' });
  });
  it('rango personalizado: mismo número de días inmediatamente antes', () => {
    const sel: SeleccionPeriodo = { tipo: 'personalizado', rango: { desde: '2026-11-10', hasta: '2026-11-14' } };
    expect(anteriorDeSeleccion(sel, sel.rango, hoy)).toEqual({ desde: '2026-11-05', hasta: '2026-11-09' });
  });
  it('el recorte nunca pasa del fin del período anterior (marzo 31 días vs febrero 28)', () => {
    const marzo = new Date('2026-03-31T00:00:00Z');
    const sel: SeleccionPeriodo = { tipo: 'calendario', unidad: 'mes', desplazamiento: 0 };
    const rango = rangoCalendario('mes', 0, marzo);
    const previo = anteriorDeSeleccion(sel, rango, marzo);
    expect(previo).toEqual({ desde: '2026-02-01', hasta: '2026-02-28' });
    expect(rangoAnteriorHastaLaFecha(sel, rango, previo, marzo)).toEqual({ desde: '2026-02-01', hasta: '2026-02-28' });
  });
});

const mov = (extra: Partial<Movimiento>): Movimiento => ({
  id: 'm', tipo: 'egreso', monto: 10, fecha: '2026-11-10', bancaOrigenId: 'b1', bancaDestinoId: null, categoriaId: 'c1', comprobantes: [], anulado: false,
  ...extra,
} as unknown as Movimiento);

describe('filtro rápido de Estadísticas', () => {
  const movs = [
    mov({ id: 'a', categoriaId: 'c1', comprobantes: [] }),
    mov({ id: 'b', categoriaId: null }),
    mov({ id: 'c', comprobantes: ['http://x/1.jpg'] }),
    mov({ id: 'd', tipo: 'transferencia', categoriaId: null, bancaDestinoId: 'b2' }),
  ];
  it('"Solo desconocido" deja los movimientos sin categoría (las transferencias no son desconocidas)', () => {
    expect(filtrarMovimientosEstadisticas(movs, { cuentas: [], rapido: 'desconocido' }).map(m => m.id)).toEqual(['b']);
  });
  it('"Con adjuntos" deja los que tienen comprobantes; sin ninguno queda vacío (Flujo $0)', () => {
    expect(filtrarMovimientosEstadisticas(movs, { cuentas: [], rapido: 'adjuntos' }).map(m => m.id)).toEqual(['c']);
    expect(filtrarMovimientosEstadisticas([movs[0]], { cuentas: [], rapido: 'adjuntos' })).toEqual([]);
  });
  it('"Sin transferencias" quita las transferencias y no cambia ingresos ni gastos', () => {
    expect(filtrarMovimientosEstadisticas(movs, { cuentas: [], rapido: 'sin-transferencias' }).map(m => m.id)).toEqual(['a', 'b', 'c']);
  });
  it('sin filtro devuelve una copia con todo y no muta la entrada', () => {
    const r = filtrarMovimientosEstadisticas(movs, { cuentas: [], rapido: undefined });
    expect(r).toHaveLength(4);
    expect(r).not.toBe(movs);
  });
  it('cuentas y filtro rápido se combinan con "y"; una transferencia cuenta por origen o destino', () => {
    const conCuentas = [mov({ id: 'x', bancaOrigenId: 'b1' }), mov({ id: 'y', bancaOrigenId: 'b2' }), mov({ id: 't', tipo: 'transferencia', bancaOrigenId: 'b3', bancaDestinoId: 'b2' })];
    expect(filtrarMovimientosEstadisticas(conCuentas, { cuentas: ['b2'], rapido: undefined }).map(m => m.id)).toEqual(['y', 't']);
    expect(filtrarMovimientosEstadisticas(conCuentas, { cuentas: ['b2'], rapido: 'sin-transferencias' }).map(m => m.id)).toEqual(['y']);
  });
  it('rapidoDesdeTexto solo acepta valores conocidos', () => {
    expect(rapidoDesdeTexto('adjuntos')).toBe('adjuntos');
    expect(rapidoDesdeTexto('sin-transferencias')).toBe('sin-transferencias');
    expect(rapidoDesdeTexto('otro')).toBeUndefined();
    expect(rapidoDesdeTexto(null)).toBeUndefined();
  });
  it('hacia Registros solo viajan los filtros que Registros entiende', () => {
    expect(rapidoParaRegistros('desconocido')).toBe('desconocido');
    expect(rapidoParaRegistros('adjuntos')).toBe('adjuntos');
    expect(rapidoParaRegistros('sin-transferencias')).toBeUndefined();
    expect(rapidoParaRegistros(undefined)).toBeUndefined();
  });
});

describe('cuentas de Estadísticas', () => {
  const bancas = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  it('sin selección deja todas; con selección solo las elegidas, sin mutar', () => {
    expect(filtrarCuentasEstadisticas(bancas, [])).toEqual(bancas);
    expect(filtrarCuentasEstadisticas(bancas, [])).not.toBe(bancas);
    expect(filtrarCuentasEstadisticas(bancas, ['b', 'zzz']).map(b => b.id)).toEqual(['b']);
  });
});
