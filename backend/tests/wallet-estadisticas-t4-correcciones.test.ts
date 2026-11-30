import { describe, it, expect } from 'vitest';
import { construirLibro } from '../../frontend/src/features/wallet/estadisticas/estadisticas-libro';
import { historialComparable, diasParaPromedio, periodosDeSeleccion } from '../../frontend/src/features/wallet/estadisticas/estadisticas-periodo';
import { filtrarMovimientosEstadisticas, movimientosParaHistorial } from '../../frontend/src/features/wallet/estadisticas/estadisticas-filtros';
import {
  ESTADO_DONA_INICIAL, clavesDeSeleccion, estadoVigenteParaRango, filasConPeso, puedeIrMasProfundo, seleccionVigente,
} from '../../frontend/src/features/wallet/estadisticas/estadisticas-dona-profunda';
import { ordenarFilasDialogo, filaDeGasto } from '../../frontend/src/features/wallet/estadisticas/estadisticas-registros-dialogo';
import { tablaEfectivo, topGastos, type FilaCategoria, type FlujoPreparado, type MovUsd } from '../../frontend/src/features/wallet/estadisticas/estadisticas-logica';
import type { CategoriaWallet, Movimiento } from '../../shared/types/index.js';

let n = 0;
const mu = (extra: Partial<MovUsd>): MovUsd => ({
  id: `m${++n}`, dia: '2026-11-05', usd: 10, categoriaId: null, bancaId: 'b1', descripcion: '', proveedorId: null, clienteId: null, subtipo: null, ...extra,
});
const cat = (id: string, nombre: string, padreId: string | null = null): CategoriaWallet => ({ id, nombre, tipo: 'EGRESO', color: '#112233', padreId, activo: true, imagenUrl: null, creadoEn: '' });
const flujo = (egresos: MovUsd[]): FlujoPreparado => ({ ingresos: [], egresos, traspasos: 0, sinEquivalente: 0, sinEquivalenteEgresos: 0 });
const fila = (extra: Partial<FilaCategoria>): FilaCategoria => ({ id: 'x', clave: 'x', nombre: 'X', color: '#112233', usd: 10, cantidad: 1, hijas: [], variacion: null, ...extra });

describe('corrección 1: padre con gasto directo y solo subcategorías vacías', () => {
  const indice = new Map([cat('comp', 'Compras'), cat('hogar', 'Hogar', 'comp'), cat('reg', 'Regalos', 'comp')].map(c => [c.id, c]));
  const libro = construirLibro(flujo([mu({ categoriaId: 'comp', usd: 20 })]), null, indice);
  const compras = libro.gastos.filas.find(f => f.clave === 'comp');
  it('crea la fila "(sin subcategoría)" para que los 20 USD tengan hija con sus movimientos', () => {
    const directa = compras?.hijas.find(h => h.clave === 'comp:directo');
    expect(directa?.neto).toBe(-20);
    expect(directa?.movs).toHaveLength(1);
  });
  it('las hijas suman exactamente al padre', () => {
    expect(compras?.hijas.reduce((s, h) => s + h.neto, 0)).toBe(compras?.neto);
    expect(compras?.hijas.map(h => h.clave).sort()).toEqual(['comp:directo', 'hogar', 'reg']);
  });
  it('sin gasto directo no se crea la fila directa', () => {
    const l = construirLibro(flujo([]), null, indice);
    expect(l.gastos.filas.find(f => f.clave === 'comp')?.hijas.map(h => h.clave).sort()).toEqual(['hogar', 'reg']);
  });
});

const mov = (extra: Partial<Movimiento>): Movimiento => ({
  id: 'm', tipo: 'egreso', monto: 10, fecha: '2026-11-10', bancaOrigenId: 'b1', bancaDestinoId: null, categoriaId: 'c1', comprobantes: [], anulado: false, ...extra,
} as unknown as Movimiento);

describe('corrección 2: historial comparable no depende del filtro rápido', () => {
  const movs = [mov({ id: 'viejo', fecha: '2026-01-05' }), mov({ id: 'nuevo', fecha: '2026-11-10', comprobantes: ['x'] })];
  const anterior = { desde: '2026-09-20', hasta: '2026-10-20' };
  it('con "Con adjuntos" el historial sigue existiendo', () => {
    const filtrados = filtrarMovimientosEstadisticas(movs, { cuentas: [], rapido: 'adjuntos' });
    expect(historialComparable(filtrados, anterior)).toBe(false); // el defecto: mirar solo lo filtrado
    expect(historialComparable(movimientosParaHistorial(movs, []), anterior)).toBe(true);
  });
  it('sí depende de las cuentas: una cuenta creada tarde no tiene historial del período anterior', () => {
    const conCuentas = [mov({ id: 'a', bancaOrigenId: 'b1', fecha: '2026-01-05' }), mov({ id: 'b', bancaOrigenId: 'b2', fecha: '2026-11-10' })];
    expect(historialComparable(movimientosParaHistorial(conCuentas, ['b2']), anterior)).toBe(false);
    expect(historialComparable(movimientosParaHistorial(conCuentas, ['b1']), anterior)).toBe(true);
  });
  it('los anulados no cuentan como historial y sin movimientos no hay comparación', () => {
    expect(historialComparable(movimientosParaHistorial([mov({ anulado: true, fecha: '2026-01-01' })], []), anterior)).toBe(false);
    expect(historialComparable([], anterior)).toBe(false);
  });
});

describe('corrección 3: divisor del promedio por día en períodos de calendario en curso', () => {
  const hoy = new Date('2026-11-20T00:00:00Z');
  const dias = (sel: Parameters<typeof periodosDeSeleccion>[0]) => diasParaPromedio(periodosDeSeleccion(sel, hoy).rango, '2026-11-20');
  it('móviles: 8/31/85 (D-03, medido en la app)', () => {
    expect(dias({ tipo: 'rapido', clave: '7D' })).toBe(8);
    expect(dias({ tipo: 'rapido', clave: '30D' })).toBe(31);
    expect(dias({ tipo: 'rapido', clave: '12S' })).toBe(85);
  });
  it('"Este mes" a día 20 divide entre 20, "Esta semana" (viernes) entre 5 y "Este año" entre los días transcurridos', () => {
    expect(dias({ tipo: 'calendario', unidad: 'mes', desplazamiento: 0 })).toBe(20);
    expect(dias({ tipo: 'calendario', unidad: 'semana', desplazamiento: 0 })).toBe(5);
    expect(dias({ tipo: 'calendario', unidad: 'anio', desplazamiento: 0 })).toBe(324);
    expect(dias({ tipo: 'calendario', unidad: 'hoy', desplazamiento: 0 })).toBe(1);
  });
  it('calendario ya terminado usa el período completo', () => {
    expect(dias({ tipo: 'calendario', unidad: 'mes', desplazamiento: -1 })).toBe(31);
    expect(dias({ tipo: 'calendario', unidad: 'semana', desplazamiento: -1 })).toBe(7);
  });
  it('rango personalizado que termina antes de hoy usa todos sus días', () => {
    expect(dias({ tipo: 'personalizado', rango: { desde: '2026-11-01', hasta: '2026-11-10' } })).toBe(10);
  });
  it('el promedio con el divisor transcurrido: 1.000 en 20 días = 50', () => {
    expect(tablaEfectivo([mu({ usd: 1000 })], dias({ tipo: 'calendario', unidad: 'mes', desplazamiento: 0 })).promedioPorDia).toBe(50);
  });
  it('rango que empieza después de hoy (reloj atrasado) no divide por cero ni por negativo', () => {
    expect(diasParaPromedio({ desde: '2026-12-01', hasta: '2026-12-31' }, '2026-11-20')).toBe(1);
  });
});

describe('corrección 4: reiniciar la dona al cambiar el período', () => {
  it('el estado guardado solo vale para el rango con el que se guardó', () => {
    const guardado = { clave: '2026-10-21|2026-11-20', estado: { padre: 'fin', seleccion: 'imp' } };
    expect(estadoVigenteParaRango(guardado, '2026-10-21|2026-11-20')).toEqual({ padre: 'fin', seleccion: 'imp' });
    expect(estadoVigenteParaRango(guardado, '2026-11-01|2026-11-30')).toEqual(ESTADO_DONA_INICIAL);
    expect(estadoVigenteParaRango(null, 'x')).toEqual(ESTADO_DONA_INICIAL);
  });
});

describe('corrección 5: desempates y porciones sin peso', () => {
  it('topGastos y el diálogo ordenan igual aun con monto y día iguales (desempata por id)', () => {
    const a = mu({ id: 'a', usd: 5 });
    const b = mu({ id: 'b', usd: 5 });
    expect(topGastos([b, a], 5).map(m => m.id)).toEqual(['a', 'b']);
    expect(topGastos([a, b], 5).map(m => m.id)).toEqual(['a', 'b']);
    expect(ordenarFilasDialogo([filaDeGasto(b), filaDeGasto(a)]).map(f => f.id)).toEqual(['a', 'b']);
  });
  it('la selección ignora filas con importe ≤ 0, igual que la dona', () => {
    const filas = [fila({ clave: 'cero', usd: 0 }), fila({ clave: 'a', usd: 5 })];
    expect(filasConPeso(filas).map(f => f.clave)).toEqual(['a']);
    expect(seleccionVigente(filas, null)).toBe('a');
    expect(seleccionVigente(filas, 'cero')).toBe('a');
    expect(seleccionVigente([fila({ usd: 0 })], null)).toBeNull();
  });
  it('"Otros" cuenta solo filas con peso: 8 con peso + 1 en cero NO genera "Otros"', () => {
    const filas = [...Array.from({ length: 8 }, (_, i) => fila({ clave: `c${i}`, usd: 100 - i })), fila({ clave: 'cero', usd: 0 })];
    expect(seleccionVigente(filas, 'otros')).toBe('c0');
    expect([...clavesDeSeleccion(filas, 'otros')]).toEqual(['c0']);
    expect(puedeIrMasProfundo(filas, ESTADO_DONA_INICIAL)).toBe(false);
  });
});
