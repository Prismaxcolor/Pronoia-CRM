import { describe, it, expect } from 'vitest';
import { FILAS_POR_TANDA, agruparRegistros, cantidadGruposVisibles } from '../../frontend/src/features/wallet/registros/registros-grupos';
import { filtrarRegistros } from '../../frontend/src/features/wallet/registros/registros-filtros';
import { construirIndiceBusqueda } from '../../frontend/src/features/wallet/registros/registros-busqueda';
import { expandirPatas, flujoNetoUsdFilas, ordenarEntrantePrimero } from '../../frontend/src/features/wallet/registros/registros-patas';
import { sentidoDePata } from '../../frontend/src/features/wallet/registros/registros-texto';
import type { Movimiento } from '../../shared/types/index.js';

const mov = (id: string, extra: Partial<Movimiento> = {}): Movimiento => ({
  id, tipo: 'egreso', monto: 10, moneda: 'USD', descripcion: '', bancaOrigenId: 'a', bancaDestinoId: null,
  fecha: '2026-11-11', referencia: '', registradoPor: 'u', proveedorId: null, clienteId: null, montoUsd: null,
  montoDestino: null, creadoEn: '2026-11-11T10:00:00Z', subtipo: null, numero: null, numeroSistema: null, grupoId: null,
  comprobantes: [], anulado: false, anuladoMotivo: null, anuladoEn: null, anuladoPor: null, ...extra,
});
const HOY = '2026-11-20';
const claves = (g: { clave: string }[]) => g.map(x => x.clave);

describe('agrupar por día (7D y calendario corto)', () => {
  const datos = [mov('hoy1', { fecha: HOY }), mov('ayer', { fecha: '2026-11-19' }), mov('v', { fecha: '2026-11-16' }), mov('ant', { fecha: '2025-12-30' })];
  it('rotula HOY, AYER y "16 NOV" (con año si no es el actual), del más reciente al más antiguo', () => {
    const g = agruparRegistros(datos, 'dia', HOY);
    expect(g.map(x => x.etiqueta)).toEqual(['HOY', 'AYER', '16 NOV', '30 DIC 2025']);
    expect(claves(g)).toEqual([HOY, '2026-11-19', '2026-11-16', '2025-12-30']);
    expect(g[0].detalle).toBeNull();
  });
  it('ayer cruza el mes y el año', () => {
    expect(agruparRegistros([mov('a', { fecha: '2026-10-31' })], 'dia', '2026-11-01')[0].etiqueta).toBe('AYER');
    expect(agruparRegistros([mov('a', { fecha: '2025-12-31' })], 'dia', '2026-01-01')[0].etiqueta).toBe('AYER');
  });
});

describe('agrupar por semana ISO (30D, 12S, rango)', () => {
  it('SEMANA 47 es lun 16 a dom 22 nov 2026; la 46 va del 9 al 15 y la 45 del 2 al 8', () => {
    const g = agruparRegistros([mov('a', { fecha: '2026-11-22' }), mov('b', { fecha: '2026-11-15' }), mov('c', { fecha: '2026-11-09' }), mov('d', { fecha: '2026-11-08' })], 'semana', HOY);
    expect(g.map(x => x.etiqueta)).toEqual(['SEMANA 47', 'SEMANA 46', 'SEMANA 45']);
    expect(g.map(x => x.detalle)).toEqual(['16 – 22 nov', '9 – 15 nov', '2 – 8 nov']);
    expect(g[1].movimientos.map(m => m.id)).toEqual(['b', 'c']);
  });
  it('en el borde de año usa la semana ISO (1 ene 2027 es la semana 53 de 2026)', () => {
    expect(agruparRegistros([mov('a', { fecha: '2027-01-01' })], 'semana', '2027-01-05')[0].etiqueta).toBe('SEMANA 53');
  });
});

describe('agrupar por mes (6M, 1A)', () => {
  it('rotula "NOV 2026" y ordena por mes descendente', () => {
    const g = agruparRegistros([mov('a', { fecha: '2026-11-01' }), mov('b', { fecha: '2026-11-30' }), mov('c', { fecha: '2026-10-31' }), mov('d', { fecha: '2025-12-05' })], 'mes', HOY);
    expect(g.map(x => x.etiqueta)).toEqual(['NOV 2026', 'OCT 2026', 'DIC 2025']);
    expect(g[0].movimientos).toHaveLength(2);
  });
});

describe('orden y pureza', () => {
  it('dentro del grupo: fecha desc, hora de registro desc; no muta la entrada; ignora movimientos sin fecha', () => {
    const entrada = [
      mov('n2', { fecha: '2026-11-11', creadoEn: '2026-11-11T09:00:00Z' }),
      mov('n1', { fecha: '2026-11-11', creadoEn: '2026-11-11T15:00:00Z' }),
      mov('sin', { fecha: '' }),
      mov('v', { fecha: '2026-11-10' }),
    ];
    const copia = entrada.map(m => m.id);
    const g = agruparRegistros(entrada, 'semana', HOY);
    expect(g[0].movimientos.map(m => m.id)).toEqual(['n1', 'n2', 'v']);
    expect(entrada.map(m => m.id)).toEqual(copia);
  });
  it('lista vacía da cero grupos', () => {
    expect(agruparRegistros([], 'dia', HOY)).toEqual([]);
  });
});

describe('carga continua: cuántos grupos se pintan', () => {
  it('pinta grupos completos hasta alcanzar las filas pedidas, y siempre al menos uno', () => {
    expect(cantidadGruposVisibles([30, 30, 30, 30], 60)).toBe(2);
    expect(cantidadGruposVisibles([30, 29, 30], 60)).toBe(3);
    expect(cantidadGruposVisibles([30, 31, 30], 60)).toBe(2);
    expect(cantidadGruposVisibles([500, 10], 60)).toBe(1);
    expect(cantidadGruposVisibles([10, 10], 60)).toBe(2);
    expect(cantidadGruposVisibles([], 60)).toBe(0);
    expect(FILAS_POR_TANDA).toBeGreaterThan(0);
  });
  it('pedir más filas siempre avanza hasta mostrar todo', () => {
    const tamanos = [20, 20, 20, 20, 20, 20, 20];
    let filas = FILAS_POR_TANDA;
    for (let i = 0; i < 10 && cantidadGruposVisibles(tamanos, filas) < tamanos.length; i += 1) filas += FILAS_POR_TANDA;
    expect(cantidadGruposVisibles(tamanos, filas)).toBe(tamanos.length);
  });
});

describe('transferencias: la entrante primero y rojo/verde por pata', () => {
  const MONEDAS = new Map([['a', 'USD'], ['b', 'USD']]);
  const t = mov('t', { tipo: 'transferencia', bancaDestinoId: 'b', monto: 4500 });
  it('de las dos patas sale primero la destino (verde) y luego la origen (roja)', () => {
    const filas = expandirPatas([mov('x'), t, mov('y')], MONEDAS, []);
    expect(filas.map(f => f.pata)).toEqual(['unica', 'origen', 'destino', 'unica']);
    const ordenadas = ordenarEntrantePrimero(filas);
    expect(ordenadas.map(f => f.pata)).toEqual(['unica', 'destino', 'origen', 'unica']);
    expect(filas.map(f => f.pata)).toEqual(['unica', 'origen', 'destino', 'unica']);
  });
  it('con una sola pata (filtro de cuentas) no inventa ni mueve nada', () => {
    const una = expandirPatas([t], MONEDAS, ['b']);
    expect(ordenarEntrantePrimero(una).map(f => f.pata)).toEqual(['destino']);
  });
  it('dos transferencias seguidas se reordenan cada una por su cuenta', () => {
    const t2 = mov('t2', { tipo: 'transferencia', bancaDestinoId: 'b', monto: 5 });
    const orden = ordenarEntrantePrimero(expandirPatas([t, t2], MONEDAS, [])).map(f => `${f.movimiento.id}:${f.pata}`);
    expect(orden).toEqual(['t:destino', 't:origen', 't2:destino', 't2:origen']);
  });
  it('el sentido de cada pata se lee para pantalla (enviada/recibida) y el resto no dice nada', () => {
    expect(sentidoDePata('origen')).toBe('enviada');
    expect(sentidoDePata('destino')).toBe('recibida');
    expect(sentidoDePata('unica')).toBeNull();
  });
});

describe('∑ por grupo con filtro de cuentas (REG-03: sin cambio de lógica)', () => {
  it('sin filtro las patas de una transferencia interna se compensan; con origen y destino elegidos también', () => {
    const MONEDAS = new Map([['a', 'USD'], ['b', 'USD']]);
    const t = mov('t', { tipo: 'transferencia', bancaDestinoId: 'b', monto: 4500 });
    const filas = expandirPatas([mov('i', { tipo: 'ingreso', monto: 100 }), t], MONEDAS, []);
    expect(flujoNetoUsdFilas(filas, false).netoUsd).toBe(100);
    expect(flujoNetoUsdFilas(filas, true).netoUsd).toBe(100);
    const soloB = expandirPatas([t], MONEDAS, ['b']);
    expect(flujoNetoUsdFilas(soloB, true).netoUsd).toBe(4500);
  });
});

describe('rendimiento (HAL-12): miles de filas con búsqueda', () => {
  it('filtrar, buscar por cuenta/categoría/monto y agrupar 6.000 movimientos tarda muy poco', () => {
    const nombres = new Map([['a', 'Caja Chica'], ['b', 'Banesco']]);
    const indice = new Map();
    const movs = Array.from({ length: 6000 }, (_, i) => mov(`m${i}`, {
      fecha: `2026-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`, monto: 10 + (i % 500), descripcion: `nota ${i}`,
    }));
    const t0 = performance.now();
    const textos = construirIndiceBusqueda(movs, nombres, indice);
    const hallados = filtrarRegistros(movs, { q: 'caja chica', desde: '2026-01-01', hasta: '2026-12-31', cuentas: [], incluirAnulados: true, categorias: [], textoExtra: m => textos.get(m.id) ?? '' });
    const grupos = agruparRegistros(hallados, 'semana', HOY);
    const ms = performance.now() - t0;
    expect(hallados).toHaveLength(6000);
    expect(grupos.length).toBeGreaterThan(40);
    expect(ms).toBeLessThan(2000);
  });
});
