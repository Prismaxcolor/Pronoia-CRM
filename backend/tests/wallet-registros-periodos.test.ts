import { describe, it, expect } from 'vitest';
import {
  PERIODOS, PERIODOS_REGISTROS, desplazamientoDeTexto, etiquetaRangoPersonalizado, granularidadDeSeleccion, moverCalendario,
  paramsDeSeleccion, periodoDesdeTexto, rangoCalendario, rangoPersonalizado, resolverSeleccionPeriodo, seleccionDePeriodo, tituloCalendario,
  type SeleccionPeriodo,
} from '../../frontend/src/features/wallet/wallet-periodos';

const hoy = new Date('2026-11-11T00:00:00Z');
const hoyApp = new Date('2026-11-20T00:00:00Z');

describe('períodos de Registros (extensión de wallet-periodos)', () => {
  it('no cambia los períodos existentes y agrega Todo al final', () => {
    expect(PERIODOS.map(p => p.clave)).toEqual(['7D', '30D', '12S', '6M', '1A']);
    expect(PERIODOS_REGISTROS.map(p => p.clave)).toEqual(['7D', '30D', '12S', '6M', '1A', 'TODO']);
    expect(periodoDesdeTexto('todo')).toBe('30D');
  });

  it('rango personalizado exige dos fechas válidas y en orden', () => {
    expect(rangoPersonalizado('2026-10-01', '2026-10-31')).toEqual({ desde: '2026-10-01', hasta: '2026-10-31' });
    expect(rangoPersonalizado('2026-10-31', '2026-10-01')).toBeNull();
    expect(rangoPersonalizado('2026-02-30', '2026-03-01')).toBeNull();
    expect(rangoPersonalizado('2026-10-01', undefined)).toBeNull();
  });

  it('la selección sale de la URL: rango manda sobre calendario y este sobre p; p admite minúsculas y TODO', () => {
    expect(seleccionDePeriodo({ p: '7d' })).toEqual({ tipo: 'rapido', clave: '7D' });
    expect(seleccionDePeriodo({ p: 'todo' })).toEqual({ tipo: 'rapido', clave: 'TODO' });
    expect(seleccionDePeriodo({ p: 'xx' })).toEqual({ tipo: 'rapido', clave: '30D' });
    expect(seleccionDePeriodo({})).toEqual({ tipo: 'rapido', clave: '30D' });
    expect(seleccionDePeriodo({ p: '7D', desde: '2026-10-01', hasta: '2026-10-05' }))
      .toEqual({ tipo: 'personalizado', rango: { desde: '2026-10-01', hasta: '2026-10-05' } });
    expect(seleccionDePeriodo({ desde: '2026-10-05', hasta: '2026-10-01' })).toEqual({ tipo: 'rapido', clave: '30D' });
    expect(seleccionDePeriodo({ p: '7D', cal: 'mes', off: '-2' })).toEqual({ tipo: 'calendario', unidad: 'mes', desplazamiento: -2 });
    expect(seleccionDePeriodo({ cal: 'siglo' })).toEqual({ tipo: 'rapido', clave: '30D' });
  });

  it('resuelve rango y título de cada selección (7D = 8 días por D-03)', () => {
    expect(resolverSeleccionPeriodo({ tipo: 'rapido', clave: '7D' }, hoy)).toEqual({ rango: { desde: '2026-11-04', hasta: '2026-11-11' }, titulo: 'ÚLTIMOS 7 DÍAS' });
    const todo = resolverSeleccionPeriodo({ tipo: 'rapido', clave: 'TODO' }, hoy);
    expect(todo.titulo).toBe('TODO EL HISTORIAL');
    expect(todo.rango.hasta).toBe('2026-11-11');
    expect(todo.rango.desde <= '2000-01-01').toBe(true);
  });

  it('el rango personalizado se rotula "13 NOV — HOY" (antes decía PERÍODO PERSONALIZADO)', () => {
    const per = resolverSeleccionPeriodo({ tipo: 'personalizado', rango: { desde: '2026-10-01', hasta: '2026-10-05' } }, hoy);
    expect(per).toEqual({ rango: { desde: '2026-10-01', hasta: '2026-10-05' }, titulo: '1 OCT — 5 OCT' });
    expect(etiquetaRangoPersonalizado({ desde: '2026-11-13', hasta: '2026-11-20' }, '2026-11-20')).toBe('13 NOV — HOY');
    expect(etiquetaRangoPersonalizado({ desde: '2025-12-30', hasta: '2026-01-02' }, '2026-11-20')).toBe('30 DIC 2025 — 2 ENE');
  });
});

describe('calendario: Hoy, Esta semana, Este mes, Este año con ‹ ›', () => {
  it('Esta semana va de lunes a domingo (16 a 22 nov 2026, como la app)', () => {
    expect(rangoCalendario('semana', 0, hoyApp)).toEqual({ desde: '2026-11-16', hasta: '2026-11-22' });
    expect(rangoCalendario('semana', -1, hoyApp)).toEqual({ desde: '2026-11-09', hasta: '2026-11-15' });
  });
  it('un domingo pertenece a la semana que termina ese día', () => {
    expect(rangoCalendario('semana', 0, new Date('2026-11-22T00:00:00Z'))).toEqual({ desde: '2026-11-16', hasta: '2026-11-22' });
    expect(rangoCalendario('semana', 0, new Date('2026-11-16T00:00:00Z'))).toEqual({ desde: '2026-11-16', hasta: '2026-11-22' });
  });
  it('Este mes y Este año (1-30 nov y año completo), y hacia atrás cruzando el año', () => {
    expect(rangoCalendario('mes', 0, hoyApp)).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' });
    expect(rangoCalendario('mes', -1, hoyApp)).toEqual({ desde: '2026-10-01', hasta: '2026-10-31' });
    expect(rangoCalendario('mes', -11, hoyApp)).toEqual({ desde: '2025-12-01', hasta: '2025-12-31' });
    expect(rangoCalendario('mes', -12, new Date('2026-03-31T00:00:00Z'))).toEqual({ desde: '2025-03-01', hasta: '2025-03-31' });
    expect(rangoCalendario('anio', 0, hoyApp)).toEqual({ desde: '2026-01-01', hasta: '2026-12-31' });
    expect(rangoCalendario('anio', -1, hoyApp)).toEqual({ desde: '2025-01-01', hasta: '2025-12-31' });
  });
  it('Hoy y febrero bisiesto', () => {
    expect(rangoCalendario('hoy', 0, hoyApp)).toEqual({ desde: '2026-11-20', hasta: '2026-11-20' });
    expect(rangoCalendario('hoy', -1, hoyApp)).toEqual({ desde: '2026-11-19', hasta: '2026-11-19' });
    expect(rangoCalendario('mes', 0, new Date('2028-02-10T00:00:00Z')).hasta).toBe('2028-02-29');
  });
  it('títulos: los de la app en el período actual y el nombre del período al retroceder', () => {
    expect(tituloCalendario('semana', 0, hoyApp)).toBe('ESTA SEMANA');
    expect(tituloCalendario('hoy', 0, hoyApp)).toBe('HOY');
    expect(tituloCalendario('mes', 0, hoyApp)).toBe('ESTE MES');
    expect(tituloCalendario('anio', 0, hoyApp)).toBe('ESTE AÑO');
    expect(tituloCalendario('hoy', -1, hoyApp)).toBe('AYER');
    expect(tituloCalendario('semana', -1, hoyApp)).toBe('9 NOV — 15 NOV');
    expect(tituloCalendario('mes', -1, hoyApp)).toBe('OCTUBRE 2026');
    expect(tituloCalendario('anio', -1, hoyApp)).toBe('2025');
  });
  it('las flechas retroceden y avanzan sin pasar de hoy ni del tope', () => {
    const base: Extract<SeleccionPeriodo, { tipo: 'calendario' }> = { tipo: 'calendario', unidad: 'semana', desplazamiento: 0 };
    expect(moverCalendario(base, -1)).toEqual({ ...base, desplazamiento: -1 });
    expect(moverCalendario(base, 1)).toEqual(base);
    expect(moverCalendario({ ...base, desplazamiento: -1 }, 1)).toEqual(base);
    expect(moverCalendario({ ...base, desplazamiento: -1200 }, -1)).toEqual({ ...base, desplazamiento: -1200 });
  });
  it('el retroceso de la URL se limpia: texto raro, positivo o decimal da 0', () => {
    expect(desplazamientoDeTexto('-3')).toBe(-3);
    expect(desplazamientoDeTexto('2')).toBe(0);
    expect(desplazamientoDeTexto('-1.5')).toBe(0);
    expect(desplazamientoDeTexto('abc')).toBe(0);
    expect(desplazamientoDeTexto(undefined)).toBe(0);
    expect(desplazamientoDeTexto('-99999')).toBe(-1200);
  });
});

describe('parámetros de URL y agrupación según la selección', () => {
  it('cada selección escribe sus parámetros y borra los de las demás', () => {
    expect(paramsDeSeleccion({ tipo: 'rapido', clave: '30D' })).toEqual({ p: '30D', desde: undefined, hasta: undefined, cal: undefined, off: undefined });
    expect(paramsDeSeleccion({ tipo: 'calendario', unidad: 'mes', desplazamiento: -2 })).toEqual({ p: undefined, desde: undefined, hasta: undefined, cal: 'mes', off: '-2' });
    expect(paramsDeSeleccion({ tipo: 'calendario', unidad: 'mes', desplazamiento: 0 }).off).toBeUndefined();
    expect(paramsDeSeleccion({ tipo: 'personalizado', rango: { desde: '2026-10-01', hasta: '2026-10-05' } })).toEqual({ p: undefined, desde: '2026-10-01', hasta: '2026-10-05', cal: undefined, off: undefined });
  });
  it('7D y calendario corto agrupan por día; 30D, 12S, mes y rango por semana; 6M, 1A, año y Todo por mes', () => {
    const rapido = (clave: '7D' | '30D' | '12S' | '6M' | '1A' | 'TODO') => granularidadDeSeleccion({ tipo: 'rapido', clave });
    expect([rapido('7D'), rapido('30D'), rapido('12S'), rapido('6M'), rapido('1A'), rapido('TODO')]).toEqual(['dia', 'semana', 'semana', 'mes', 'mes', 'mes']);
    expect(granularidadDeSeleccion({ tipo: 'calendario', unidad: 'hoy', desplazamiento: 0 })).toBe('dia');
    expect(granularidadDeSeleccion({ tipo: 'calendario', unidad: 'semana', desplazamiento: 0 })).toBe('dia');
    expect(granularidadDeSeleccion({ tipo: 'calendario', unidad: 'mes', desplazamiento: 0 })).toBe('semana');
    expect(granularidadDeSeleccion({ tipo: 'calendario', unidad: 'anio', desplazamiento: 0 })).toBe('mes');
    expect(granularidadDeSeleccion({ tipo: 'personalizado', rango: { desde: '2026-10-01', hasta: '2026-10-05' } })).toBe('semana');
  });
});

describe('un rango con un solo extremo no es un período (la URL no lo guarda)', () => {
  it('un extremo vacío, inválido o invertido no da selección personalizada', () => {
    expect(seleccionDePeriodo({ desde: '', hasta: '2026-11-01' }).tipo).not.toBe('personalizado');
    expect(seleccionDePeriodo({ desde: '2026-11-01', hasta: '' }).tipo).not.toBe('personalizado');
    expect(seleccionDePeriodo({ desde: '2026-11-05', hasta: '2026-11-01' }).tipo).not.toBe('personalizado');
    expect(seleccionDePeriodo({ desde: '2026-11-01', hasta: '2026-11-05' }).tipo).toBe('personalizado');
  });
});
