import { describe, it, expect } from 'vitest';
import type { CategoriaWallet } from '../../shared/types/categoria-wallet';
import {
  MAX_HISTORIAL, agregarUso, aplanarGrupos, buscarCategorias, colorHeredado, gruposParaTipo, itemsMasFrecuentes,
  leerHistorial, leerUltimaCategoria, masFrecuentes, recordarUltimaCategoria, ultimaCategoriaDisponible, type Almacen,
} from '../../frontend/src/features/cochinito/formulario/categoria-rapida-logica';

const cat = (id: string, nombre: string, extra: Partial<CategoriaWallet> = {}): CategoriaWallet => ({
  id, nombre, tipo: 'EGRESO', color: '#FF3D00', padreId: null, activo: true, imagenUrl: null, creadoEn: '2026-01-01', ...extra,
});
const CATS: CategoriaWallet[] = [
  cat('comida', 'Comida', { color: '#FF3D00' }),
  cat('rest', 'Restaurante', { padreId: 'comida', color: '#000001' }),
  cat('bar', 'Bar, cafetería', { padreId: 'comida', color: '#000002' }),
  cat('veh', 'Vehículos', { color: '#AA00FF' }),
  cat('sueldo', 'Sueldo', { tipo: 'INGRESO', color: '#FBC02D' }),
  cat('vieja', 'Vieja', { activo: false }),
  cat('ambas', 'Ambas', { tipo: 'AMBOS' }),
];

function almacenFalso(inicial: Record<string, string> = {}): Almacen & { datos: Record<string, string> } {
  const datos = { ...inicial };
  return { datos, getItem: k => datos[k] ?? null, setItem: (k, v) => { datos[k] = v; } };
}
const almacenRoto: Almacen = { getItem: () => { throw new Error('bloqueado'); }, setItem: () => { throw new Error('bloqueado'); } };

describe('masFrecuentes', () => {
  it('ordena por cantidad de usos y desempata por el más reciente', () => {
    // historial: más reciente primero
    expect(masFrecuentes(['b', 'a', 'a', 'c', 'c', 'c'], 3)).toEqual(['c', 'a', 'b']);
    expect(masFrecuentes(['x', 'y', 'z'], 3)).toEqual(['x', 'y', 'z']);
  });
  it('respeta n, ignora vacíos y no repite', () => {
    expect(masFrecuentes(['a', '', 'a', 'b'], 1)).toEqual(['a']);
    expect(masFrecuentes(['a', 'b'], 0)).toEqual([]);
    expect(masFrecuentes([], 4)).toEqual([]);
  });
});

describe('agregarUso', () => {
  it('pone el uso nuevo al frente sin mutar y acota el tamaño', () => {
    const h = ['a', 'b'];
    expect(agregarUso(h, 'c')).toEqual(['c', 'a', 'b']);
    expect(h).toEqual(['a', 'b']);
    expect(agregarUso(Array.from({ length: MAX_HISTORIAL }, (_, i) => `i${i}`), 'nuevo')).toHaveLength(MAX_HISTORIAL);
    expect(agregarUso(h, '')).toEqual(h);
  });
});

describe('recordar y leer (localStorage)', () => {
  it('guarda la última y suma al historial por tipo y usuario', () => {
    const al = almacenFalso();
    recordarUltimaCategoria('GASTO', 'rest', 'u1', al);
    recordarUltimaCategoria('GASTO', 'bar', 'u1', al);
    recordarUltimaCategoria('INGRESO', 'sueldo', 'u1', al);
    expect(leerUltimaCategoria('GASTO', 'u1', al)).toBe('bar');
    expect(leerHistorial('GASTO', 'u1', al)).toEqual(['bar', 'rest']);
    expect(leerUltimaCategoria('INGRESO', 'u1', al)).toBe('sueldo');
    expect(leerUltimaCategoria('GASTO', 'u2', al)).toBeNull();
  });
  it('no falla sin almacenamiento ni con almacenamiento roto', () => {
    expect(() => recordarUltimaCategoria('GASTO', 'a', 'u', null)).not.toThrow();
    expect(() => recordarUltimaCategoria('GASTO', 'a', 'u', almacenRoto)).not.toThrow();
    expect(leerUltimaCategoria('GASTO', 'u', almacenRoto)).toBeNull();
    expect(leerHistorial('GASTO', 'u', almacenRoto)).toEqual([]);
    expect(leerHistorial('GASTO', 'u', null)).toEqual([]);
  });
  it('un historial corrupto se descarta', () => {
    const al = almacenFalso({ 'pronoia.formulario.categoria.historial.GASTO.u': '{no es json' });
    expect(leerHistorial('GASTO', 'u', al)).toEqual([]);
    const raro = almacenFalso({ 'pronoia.formulario.categoria.historial.GASTO.u': '[1,"a",null,"b"]' });
    expect(leerHistorial('GASTO', 'u', raro)).toEqual(['a', 'b']);
  });
  it('id vacío no se guarda', () => {
    const al = almacenFalso();
    recordarUltimaCategoria('GASTO', '', 'u', al);
    expect(al.datos).toEqual({});
  });
});

describe('gruposParaTipo (2 niveles, filtro por tipo, color heredado)', () => {
  it('gasto: activas que aceptan egreso, hijas con el color del padre', () => {
    const g = gruposParaTipo(CATS, 'GASTO');
    expect(g.map(x => x.padre.id)).toEqual(['ambas', 'comida', 'veh']);
    const comida = g.find(x => x.padre.id === 'comida')!;
    expect(comida.hijas.map(h => h.id)).toEqual(['bar', 'rest']);
    expect(comida.hijas.every(h => h.color === '#FF3D00')).toBe(true);
    expect(comida.hijas[0]!.padreNombre).toBe('Comida');
  });
  it('ingreso: solo las que aceptan ingreso', () => {
    expect(gruposParaTipo(CATS, 'INGRESO').map(x => x.padre.id)).toEqual(['ambas', 'sueldo']);
  });
  it('archivadas fuera; categorías vacías dan lista vacía', () => {
    expect(aplanarGrupos(gruposParaTipo(CATS, 'GASTO')).some(i => i.id === 'vieja')).toBe(false);
    expect(gruposParaTipo([], 'GASTO')).toEqual([]);
  });
  it('colorHeredado usa el del padre y cae al propio si no se halla', () => {
    const indice = new Map(CATS.map(c => [c.id, c]));
    expect(colorHeredado(CATS[1]!, indice)).toBe('#FF3D00');
    expect(colorHeredado(CATS[0]!, indice)).toBe('#FF3D00');
    expect(colorHeredado(cat('x', 'X', { padreId: 'no-existe', color: '#123456' }), indice)).toBe('#123456');
  });
});

describe('buscarCategorias', () => {
  const items = aplanarGrupos(gruposParaTipo(CATS, 'GASTO'));
  it('lista plana alfabética, sin tildes ni mayúsculas', () => {
    expect(buscarCategorias(items, 'VEHICULOS').map(i => i.id)).toEqual(['veh']);
    expect(buscarCategorias(items, 'cafeteria').map(i => i.id)).toEqual(['bar']);
  });
  it('encuentra las hijas por el nombre del padre', () => {
    expect(buscarCategorias(items, 'comida').map(i => i.nombre)).toEqual(['Bar, cafetería', 'Comida', 'Restaurante']);
  });
  it('texto vacío o sin coincidencias da lista vacía', () => {
    expect(buscarCategorias(items, '  ')).toEqual([]);
    expect(buscarCategorias(items, 'zzz')).toEqual([]);
  });
});

describe('itemsMasFrecuentes y última categoría disponible', () => {
  const items = aplanarGrupos(gruposParaTipo(CATS, 'GASTO'));
  it('descarta ids que ya no existen o no aplican y respeta n', () => {
    expect(itemsMasFrecuentes(items, ['sueldo', 'rest', 'rest', 'veh', 'borrada'], 2).map(i => i.id)).toEqual(['rest', 'veh']);
  });
  it('la última categoría solo se ofrece si sigue disponible para el tipo', () => {
    const al = almacenFalso();
    recordarUltimaCategoria('GASTO', 'rest', 'u', al);
    expect(ultimaCategoriaDisponible(CATS, 'GASTO', 'u', al)).toEqual({ id: 'rest', nombre: 'Restaurante', padreId: 'comida' });
    recordarUltimaCategoria('GASTO', 'sueldo', 'u', al);
    expect(ultimaCategoriaDisponible(CATS, 'GASTO', 'u', al)).toBeNull();
    expect(ultimaCategoriaDisponible(CATS, 'INGRESO', 'u', almacenFalso())).toBeNull();
  });
});
