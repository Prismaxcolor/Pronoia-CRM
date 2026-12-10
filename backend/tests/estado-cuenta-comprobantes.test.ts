import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/config/supabase.js', () => ({ supabaseAdmin: {} }));

import { agruparPagos, comprobantesVisibles, construirEstadoCuenta, type PagoCrudo } from '../src/services/estado-cuenta-service';

const prov = { id: 'p1', tipo: 'proveedor' as const, nombre: 'Prov' };
const base = { descripcion: null, referencia: null, fecha: '2026-10-01', subtipo: 'pago' as const, numero: 1 };

describe('estado de cuenta: comprobantes de pagos y cobros', () => {
  it('agruparPagos une sin repetidos los comprobantes de todas las filas del mismo pago', () => {
    const filas: PagoCrudo[] = [
      { ...base, id: 'm1', monto: 5, grupoId: 'g', comprobantes: ['a.jpg', 'b.jpg'] },
      { ...base, id: 'm2', monto: 5, grupoId: 'g', comprobantes: ['b.jpg', 'c.jpg'] },
      { ...base, id: 'm3', monto: 5, grupoId: 'g' },
    ];
    const [unico] = agruparPagos(filas);
    expect(unico.comprobantes).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
  });

  it('agruparPagos no muta las filas de entrada', () => {
    const filas: PagoCrudo[] = [
      { ...base, id: 'm1', monto: 5, grupoId: 'g', comprobantes: ['a.jpg'] },
      { ...base, id: 'm2', monto: 5, grupoId: 'g', comprobantes: ['b.jpg'] },
    ];
    agruparPagos(filas);
    expect(filas[0].comprobantes).toEqual(['a.jpg']);
  });

  it('la entrada del pago lleva sus comprobantes; sin ninguno no trae el campo', () => {
    const pagos: PagoCrudo[] = [
      { ...base, id: 'm1', monto: 10, grupoId: 'g1', comprobantes: ['https://x/a.jpg'] },
      { ...base, id: 'm2', monto: 10, grupoId: 'g2', numero: 2, comprobantes: [] },
      { ...base, id: 'm3', monto: 10, grupoId: 'g3', numero: 3 },
    ];
    const { entradas } = construirEstadoCuenta(prov, [], pagos);
    const porRef = (ref: string) => entradas.find(e => e.referenciaExterna === null && e.referencia === ref);
    expect(porRef('PG-0001')?.comprobantes).toEqual(['https://x/a.jpg']);
    expect('comprobantes' in (porRef('PG-0002') ?? {})).toBe(false);
    expect('comprobantes' in (porRef('PG-0003') ?? {})).toBe(false);
  });

  it('un adelanto también muestra sus comprobantes', () => {
    const pagos: PagoCrudo[] = [{ ...base, id: 'm1', subtipo: 'adelanto', monto: 10, grupoId: 'g1', comprobantes: ['a.jpg'] }];
    const { entradas } = construirEstadoCuenta(prov, [], pagos);
    expect(entradas[0].tipo).toBe('adelanto');
    expect(entradas[0].comprobantes).toEqual(['a.jpg']);
  });

  it('comprobantesVisibles oculta los de una cuenta sin acceso y devuelve vacío si no hay', () => {
    expect(comprobantesVisibles(null, 'b1', ['a.jpg'])).toEqual(['a.jpg']);
    expect(comprobantesVisibles(new Set(['b1']), 'b1', ['a.jpg'])).toEqual(['a.jpg']);
    expect(comprobantesVisibles(new Set(['b2']), 'b1', ['a.jpg'])).toEqual([]);
    expect(comprobantesVisibles(null, 'b1', null)).toEqual([]);
  });

  it('comprobantes no inválidos: descarta valores no texto', () => {
    expect(comprobantesVisibles(null, 'b1', ['a.jpg', '', 5 as unknown as string])).toEqual(['a.jpg']);
  });
});
