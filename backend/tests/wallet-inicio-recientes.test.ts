import { describe, it, expect } from 'vitest';
import {
  MINIMO_RECIENTES, TANDA_RECIENTES, MAXIMO_DETALLE_CUENTA, filasRecientes, recientesVisibles, textoContador, avisoRecorteOffline, ultimasFilas,
} from '../../frontend/src/features/wallet/inicio-recientes';
import type { Movimiento } from '../../shared/types/index.js';

const mov = (id: string, fecha: string, extra: Partial<Movimiento> = {}): Movimiento => ({
  id, tipo: 'egreso', monto: 10, moneda: 'USD', descripcion: '', bancaOrigenId: 'usd1', bancaDestinoId: null,
  fecha, referencia: '', registradoPor: 'u', proveedorId: null, clienteId: null, montoUsd: null,
  montoDestino: null, creadoEn: `${fecha}T10:00:00Z`, subtipo: null, numero: null, numeroSistema: null, grupoId: null,
  comprobantes: [], anulado: false, anuladoMotivo: null, anuladoEn: null, anuladoPor: null, ...extra,
});

const MONEDAS = new Map([['usd1', 'USD'], ['usd2', 'USD'], ['ves1', 'VES']]);
const dia = (n: number) => `2026-10-${String(n).padStart(2, '0')}`;
const muchos = (n: number, fecha: (i: number) => string, extra: Partial<Movimiento> = {}) =>
  Array.from({ length: n }, (_, i) => mov(`m${i}-${fecha(i)}`, fecha(i), extra));

describe('filasRecientes', () => {
  it('ordena de la más reciente a la más antigua sin mutar la entrada', () => {
    const entrada = [mov('a', dia(1)), mov('b', dia(3)), mov('c', dia(2))];
    const copia = [...entrada];
    expect(filasRecientes(entrada, MONEDAS, []).map(f => f.movimiento.id)).toEqual(['b', 'c', 'a']);
    expect(entrada).toEqual(copia);
  });

  it('con cuentas elegidas solo deja lo que toca esas cuentas', () => {
    const entrada = [mov('a', dia(1), { bancaOrigenId: 'usd1' }), mov('b', dia(2), { bancaOrigenId: 'usd2' })];
    expect(filasRecientes(entrada, MONEDAS, ['usd2']).map(f => f.movimiento.id)).toEqual(['b']);
  });

  it('una transferencia sale en dos filas y con una cuenta solo la pata de esa cuenta', () => {
    const t = mov('t', dia(5), { tipo: 'transferencia', bancaOrigenId: 'usd1', bancaDestinoId: 'ves1', monto: 100, montoDestino: 4000 });
    // La entrante (destino, verde) va primero, igual que en Registros.
    expect(filasRecientes([t], MONEDAS, []).map(f => f.clave)).toEqual(['t:destino', 't:origen']);
    expect(filasRecientes([t], MONEDAS, ['ves1']).map(f => f.clave)).toEqual(['t:destino']);
  });

  it('los anulados se conservan (Registros también los muestra tachados)', () => {
    expect(filasRecientes([mov('x', dia(1), { anulado: true })], MONEDAS, [])).toHaveLength(1);
  });

  it('ignora movimientos sin fecha', () => {
    expect(filasRecientes([mov('x', '')], MONEDAS, [])).toEqual([]);
  });
});

describe('recientesVisibles', () => {
  const hoy = dia(20);

  it('muestra los últimos 10 cuando hoy hay pocos o ningún registro', () => {
    const filas = filasRecientes(muchos(25, i => dia(1 + (i % 15))), MONEDAS, []);
    const r = recientesVisibles(filas, hoy, 0);
    expect(r.visibles).toHaveLength(MINIMO_RECIENTES);
    expect(r.restantes).toBe(15);
    expect(r.total).toBe(25);
  });

  it('muestra todos los del día si son más de 10', () => {
    const delDia = muchos(14, () => hoy);
    const viejos = muchos(10, () => dia(2));
    const r = recientesVisibles(filasRecientes([...viejos, ...delDia], MONEDAS, []), hoy, 0);
    expect(r.visibles).toHaveLength(14);
    expect(r.visibles.every(f => f.movimiento.fecha === hoy)).toBe(true);
    expect(r.restantes).toBe(10);
  });

  it('cada tanda agrega TANDA_RECIENTES hasta llegar a todo y nunca pasa del total', () => {
    const filas = filasRecientes(muchos(45, i => dia(1 + (i % 15))), MONEDAS, []);
    expect(recientesVisibles(filas, hoy, 1).visibles).toHaveLength(MINIMO_RECIENTES + TANDA_RECIENTES);
    const fin = recientesVisibles(filas, hoy, 5);
    expect(fin.visibles).toHaveLength(45);
    expect(fin.restantes).toBe(0);
  });

  it('con menos de 10 registros muestra todos y no queda nada por cargar', () => {
    const r = recientesVisibles(filasRecientes(muchos(3, i => dia(1 + i)), MONEDAS, []), hoy, 0);
    expect(r.visibles).toHaveLength(3);
    expect(r.restantes).toBe(0);
  });

  it('sin filas devuelve todo en cero', () => {
    expect(recientesVisibles([], hoy, 0)).toEqual({ visibles: [], restantes: 0, total: 0 });
  });

  it('los registros de hoy cuentan por fila: las patas de una transferencia son dos', () => {
    const t = mov('t', hoy, { tipo: 'transferencia', bancaOrigenId: 'usd1', bancaDestinoId: 'ves1', monto: 1, montoDestino: 40 });
    const filas = filasRecientes([...muchos(10, () => hoy), t, ...muchos(5, () => dia(1))], MONEDAS, []);
    expect(recientesVisibles(filas, hoy, 0).visibles).toHaveLength(12);
  });
});

describe('textoContador y avisoRecorteOffline (datos de caché)', () => {
  it('con datos en vivo muestra el total real', () => {
    expect(textoContador(10, 180, false)).toBe('Mostrando 10 de 180 registros');
    expect(avisoRecorteOffline(false, 200)).toBeNull();
  });

  it('con datos de caché no presenta el total como real', () => {
    expect(textoContador(10, 180, true)).toBe('Mostrando 10 registros');
    expect(avisoRecorteOffline(true, 200)).toBe('Sin conexión: se muestran solo los últimos 200 registros');
  });

  it('el aviso usa el singular con un solo registro', () => {
    expect(avisoRecorteOffline(true, 1)).toBe('Sin conexión: se muestra solo el último registro');
  });

  it('sin registros guardados no hay aviso de recorte', () => {
    expect(avisoRecorteOffline(true, 0)).toBeNull();
  });
});

describe('ultimasFilas (detalle de una cuenta: hasta 5 registros)', () => {
  it('el máximo del detalle es 5, como en la app', () => {
    expect(MAXIMO_DETALLE_CUENTA).toBe(5);
  });

  it('muestra solo los 5 más recientes de la cuenta y dice cuántos quedan', () => {
    const filas = filasRecientes(muchos(8, i => dia(1 + i)), MONEDAS, ['usd1']);
    const r = ultimasFilas(filas, MAXIMO_DETALLE_CUENTA);
    expect(r.visibles.map(f => f.movimiento.fecha)).toEqual([dia(8), dia(7), dia(6), dia(5), dia(4)]);
    expect(r.restantes).toBe(3);
    expect(r.total).toBe(8);
  });

  it('con 5 o menos muestra todos y no hay "Mostrar más"', () => {
    const r = ultimasFilas(filasRecientes(muchos(3, i => dia(1 + i)), MONEDAS, ['usd1']), 5);
    expect(r.visibles).toHaveLength(3);
    expect(r.restantes).toBe(0);
  });

  it('sin registros de la cuenta no hay nada que mostrar (la tarjeta no se dibuja)', () => {
    expect(ultimasFilas([], 5)).toEqual({ visibles: [], restantes: 0, total: 0 });
  });

  it('un máximo inválido (cero, negativo) no devuelve filas ni rompe', () => {
    const filas = filasRecientes(muchos(3, i => dia(1 + i)), MONEDAS, []);
    expect(ultimasFilas(filas, 0).visibles).toEqual([]);
    expect(ultimasFilas(filas, -4).visibles).toEqual([]);
    expect(ultimasFilas(filas, 0).restantes).toBe(3);
  });

  it('de una transferencia solo cuenta la pata de la cuenta (con una cuenta elegida)', () => {
    const t = mov('t', dia(9), { tipo: 'transferencia', bancaOrigenId: 'usd1', bancaDestinoId: 'ves1', monto: 5, montoDestino: 200 });
    const filas = filasRecientes([t], MONEDAS, ['ves1']);
    expect(ultimasFilas(filas, 5).visibles.map(f => f.clave)).toEqual(['t:destino']);
  });
});
