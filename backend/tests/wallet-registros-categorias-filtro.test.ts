import { describe, it, expect } from 'vitest';
import { armarArbol } from '../../frontend/src/features/cochinito/categorias/categorias-logica';
import {
  alternarHija, alternarNodo, alternarSinCategoria, estadoNodo, idsDeEleccionUnica,
} from '../../frontend/src/features/wallet/registros/registros-categorias-filtro';
import {
  ESQUEMA_REGISTROS, contarFiltrosAvanzados, filtrarFilasPorMoneda, filtrarRegistros, parsearIds, serializarIds,
} from '../../frontend/src/features/wallet/registros/registros-filtros';
import { expandirPatas } from '../../frontend/src/features/wallet/registros/registros-patas';
import { leerFiltros } from '../../frontend/src/lib/filtros-url';
import type { CategoriaWallet, Movimiento } from '../../shared/types/index.js';

const mov = (id: string, extra: Partial<Movimiento> = {}): Movimiento => ({
  id, tipo: 'egreso', monto: 10, moneda: 'USD', descripcion: '', bancaOrigenId: 'a', bancaDestinoId: null,
  fecha: '2026-11-11', referencia: '', registradoPor: 'u', proveedorId: null, clienteId: null, montoUsd: null,
  montoDestino: null, creadoEn: '2026-11-11T10:00:00Z', subtipo: null, numero: null, numeroSistema: null, grupoId: null,
  comprobantes: [], anulado: false, anuladoMotivo: null, anuladoEn: null, anuladoPor: null, ...extra,
});
const cat = (id: string, padreId: string | null = null): CategoriaWallet =>
  ({ id, nombre: id, padreId, color: '#000000', activo: true } as unknown as CategoriaWallet);
const CATEGORIAS = [cat('comida'), cat('super', 'comida'), cat('rest', 'comida'), cat('sueldo')];
const ARBOL = armarArbol(CATEGORIAS, true);
const comida = ARBOL.find(n => n.categoria.id === 'comida')!;
const sueldo = ARBOL.find(n => n.categoria.id === 'sueldo')!;
const BASE = { q: '', desde: '2026-11-01', hasta: '2026-11-30', cuentas: [], incluirAnulados: true, categorias: CATEGORIAS };
const ids = (r: Movimiento[]) => r.map(m => m.id);

describe('casillas del árbol de categorías (REG-34 parcial: multiselección, 2 niveles)', () => {
  it('marcar una categoría marca todas sus subcategorías y desmarcar las quita (sin mutar)', () => {
    const vacia: string[] = [];
    const marcada = alternarNodo(vacia, comida);
    expect(marcada.sort()).toEqual(['comida', 'rest', 'super']);
    expect(vacia).toEqual([]);
    expect(alternarNodo(marcada, comida)).toEqual([]);
  });
  it('una subcategoría sola deja al padre en estado parcial; con todas, el padre queda marcado', () => {
    const una = alternarHija([], comida, comida.hijas[0]);
    expect(estadoNodo(una, comida)).toBe('parcial');
    expect(una).not.toContain('comida');
    const todas = alternarHija(una, comida, comida.hijas[1]);
    expect(estadoNodo(todas, comida)).toBe('todo');
    expect(todas).toContain('comida');
    const quitada = alternarHija(todas, comida, comida.hijas[0]);
    expect(estadoNodo(quitada, comida)).toBe('parcial');
    expect(quitada).not.toContain('comida');
  });
  it('una categoría sin subcategorías se marca por sí sola; Sin categoría alterna', () => {
    expect(estadoNodo([], sueldo)).toBe('nada');
    expect(alternarNodo([], sueldo)).toEqual(['sueldo']);
    expect(estadoNodo(['sueldo'], sueldo)).toBe('todo');
    expect(alternarSinCategoria([])).toEqual(['sin']);
    expect(alternarSinCategoria(['sin', 'x'])).toEqual(['x']);
  });
  it('la elección única vieja (enlaces de Estadísticas) se expresa como lista', () => {
    expect(idsDeEleccionUnica({ categoria: 'comida' }, CATEGORIAS).sort()).toEqual(['comida', 'rest', 'super']);
    expect(idsDeEleccionUnica({ categoria: 'comida', subcategoria: 'rest' }, CATEGORIAS)).toEqual(['rest']);
    expect(idsDeEleccionUnica({ categoria: 'sin' }, CATEGORIAS)).toEqual(['sin']);
    expect(idsDeEleccionUnica({}, CATEGORIAS)).toEqual([]);
  });
});

const datos = [
  mov('e1', { categoriaId: 'super' }),
  mov('e2', { categoriaId: 'rest' }),
  mov('i1', { tipo: 'ingreso', categoriaId: 'sueldo' }),
  mov('t1', { tipo: 'transferencia', bancaDestinoId: 'b', comprobantes: ['x.png'] }),
  mov('s1', { comprobantes: ['f.png'] }),
  mov('s2', {}),
];

describe('filtrar con varias categorías, filtro rápido y transferencias', () => {
  it('varias categorías a la vez, incluida "Sin categoría" (las transferencias nunca entran por ahí)', () => {
    expect(ids(filtrarRegistros(datos, { ...BASE, cats: ['super', 'sueldo'] }))).toEqual(['e1', 'i1']);
    expect(ids(filtrarRegistros(datos, { ...BASE, cats: ['rest', 'sin'] }))).toEqual(['e2', 's1', 's2']);
    expect(ids(filtrarRegistros(datos, { ...BASE, cats: ['sin'] }))).toEqual(['s1', 's2']);
  });
  it('cats manda sobre categoria/subcategoria; vacío no filtra', () => {
    expect(ids(filtrarRegistros(datos, { ...BASE, cats: ['sueldo'], categoria: 'comida' }))).toEqual(['i1']);
    expect(ids(filtrarRegistros(datos, { ...BASE, cats: [] }))).toHaveLength(6);
  });
  it('filtro rápido: solo desconocido (sin categoría) y con adjuntos', () => {
    expect(ids(filtrarRegistros(datos, { ...BASE, rapido: 'desconocido' }))).toEqual(['s1', 's2']);
    expect(ids(filtrarRegistros(datos, { ...BASE, rapido: 'adjuntos' }))).toEqual(['t1', 's1']);
  });
  it('transferencias: excluir o mostrar solo', () => {
    expect(ids(filtrarRegistros(datos, { ...BASE, transf: 'excluir' }))).not.toContain('t1');
    expect(ids(filtrarRegistros(datos, { ...BASE, transf: 'solo' }))).toEqual(['t1']);
  });
  it('los filtros se combinan con "y" y no mutan la entrada', () => {
    const copia = JSON.stringify(datos);
    expect(ids(filtrarRegistros(datos, { ...BASE, transf: 'excluir', rapido: 'adjuntos' }))).toEqual(['s1']);
    expect(JSON.stringify(datos)).toBe(copia);
  });
});

describe('filtro por moneda (REG-36): cada pata va en la moneda de su cuenta', () => {
  const MONEDAS = new Map([['a', 'USD'], ['b', 'VES']]);
  const filas = expandirPatas([mov('g'), mov('t', { tipo: 'transferencia', bancaDestinoId: 'b', montoDestino: 4000 })], MONEDAS, []);
  it('USD deja el gasto y la pata origen; VES solo la pata destino; sin moneda, todo', () => {
    expect(filtrarFilasPorMoneda(filas, 'USD').map(f => `${f.movimiento.id}:${f.pata}`)).toEqual(['g:unica', 't:origen']);
    expect(filtrarFilasPorMoneda(filas, 'VES').map(f => `${f.movimiento.id}:${f.pata}`)).toEqual(['t:destino']);
    expect(filtrarFilasPorMoneda(filas, undefined)).toHaveLength(3);
  });
});

describe('URL de los filtros nuevos', () => {
  it('lee cats, rapido, transf, moneda, cal y off; descarta valores inválidos', () => {
    const v = leerFiltros(new URLSearchParams('cats=a,b&rapido=adjuntos&transf=solo&moneda=VES&cal=mes&off=-1'), ESQUEMA_REGISTROS);
    expect(v).toMatchObject({ cats: 'a,b', rapido: 'adjuntos', transf: 'solo', moneda: 'VES', cal: 'mes', off: '-1' });
    const malo = leerFiltros(new URLSearchParams('rapido=x&transf=y&moneda=EUR&cal=siglo'), ESQUEMA_REGISTROS);
    expect(malo.rapido).toBeUndefined();
    expect(malo.transf).toBeUndefined();
    expect(malo.moneda).toBeUndefined();
    expect(malo.cal).toBeUndefined();
  });
  it('las listas de ids se leen sin vacíos ni repetidos y se escriben ordenadas como llegan', () => {
    expect(parsearIds('a, b,,a')).toEqual(['a', 'b']);
    expect(serializarIds(['a', 'b'])).toBe('a,b');
    expect(serializarIds([])).toBeUndefined();
  });
  it('el contador cuenta lo nuevo: rápido, transferencias, moneda y varias categorías como una', () => {
    expect(contarFiltrosAvanzados({ rapido: 'adjuntos', transf: 'solo', moneda: 'USD' })).toBe(3);
    expect(contarFiltrosAvanzados({ cats: 'a,b,c' })).toBe(1);
    expect(contarFiltrosAvanzados({ cats: 'a', tipo: 'egreso', sinanulados: true })).toBe(3);
  });
});
