import { describe, it, expect } from 'vitest';
import type { Producto, TicketPesaje } from '../../shared/types/index';
import type { MaterialFila } from '../../frontend/src/features/pesaje/material-fila';
import {
  fotosPesosGlobalesCompletar,
  filaListaParaAvanzar,
  mensajeFaltantesAvanzar,
} from '../../frontend/src/features/pesaje/completar-ticket-logica';

const foto = { tipo: 'subida', url: 'https://x/f.jpg' } as never;

function fila(parcial: Partial<MaterialFila> = {}): MaterialFila {
  return {
    uid: 1, productoId: 'p1', subcategoria: '', pesoBruto: '10', taraModo: 'manual', taraId: '', taraCantidad: '1',
    taraManual: '0', destino: 'l1', fotos: [foto], ...parcial,
  } as MaterialFila;
}

const conLote = { id: 'p1', nombre: 'Cobre', tipoMaterialSinLote: false, loteIds: ['l1'] } as unknown as Producto;
const sinLote = { id: 'p2', nombre: 'Chatarra', loteIds: [], tipoMaterialSinLote: true } as unknown as Producto;

function ticket(codigo: string, pesajes: Array<{ id: string; fotos: string[] }>): TicketPesaje {
  return {
    id: codigo, codigo, fecha: '2026-11-01', createdAt: '2026-11-01T10:00:00Z',
    pesajesGlobales: pesajes.map(p => ({ id: p.id, peso: 10, tara: 1, fotos: p.fotos })),
  } as unknown as TicketPesaje;
}

describe('fotosPesosGlobalesCompletar', () => {
  it('devuelve las fotos del ticket principal cuando no hay unidos', () => {
    const r = fotosPesosGlobalesCompletar(ticket('Compra-0001', [{ id: 'a', fotos: ['u1', 'u2'] }]), []);
    expect(r.map(f => f.url)).toEqual(['u1', 'u2']);
    expect(r[0].label).toBe('Pesaje global');
  });

  it('incluye las fotos de todos los tickets unidos con su código', () => {
    const principal = ticket('Compra-0001', [{ id: 'a', fotos: ['u1'] }]);
    const unidos = [ticket('Compra-0002', [{ id: 'b', fotos: ['u2'] }]), ticket('Compra-0003', [{ id: 'c', fotos: ['u3', 'u4'] }])];
    const r = fotosPesosGlobalesCompletar(principal, unidos);
    expect(r.map(f => f.url)).toEqual(['u1', 'u2', 'u3', 'u4']);
    expect(r.map(f => f.label.split(' · ')[0])).toEqual(['Compra-0001', 'Compra-0002', 'Compra-0003', 'Compra-0003']);
  });

  it('ignora pesadas sin fotos y no repite claves', () => {
    const r = fotosPesosGlobalesCompletar(ticket('C-1', [{ id: 'a', fotos: [] }, { id: 'b', fotos: ['x'] }]), []);
    expect(r).toHaveLength(1);
    expect(new Set(r.map(f => f.clave)).size).toBe(r.length);
  });
});

describe('filaListaParaAvanzar', () => {
  it('fila con material, lote, peso y foto está lista', () => {
    expect(filaListaParaAvanzar(fila(), [conLote])).toBe(true);
  });
  it('sin material no está lista', () => {
    expect(filaListaParaAvanzar(fila({ productoId: '' }), [conLote])).toBe(false);
  });
  it('material que lleva lote sin lote elegido no está lista', () => {
    expect(filaListaParaAvanzar(fila({ destino: '' }), [conLote])).toBe(false);
  });
  it('material sin lote no exige destino', () => {
    expect(filaListaParaAvanzar(fila({ productoId: 'p2', destino: '' }), [sinLote])).toBe(true);
  });
  it('peso 0 no está lista', () => {
    expect(filaListaParaAvanzar(fila({ pesoBruto: '0' }), [conLote])).toBe(false);
  });
  it('sin foto no está lista', () => {
    expect(filaListaParaAvanzar(fila({ fotos: [] }), [conLote])).toBe(false);
  });
});

describe('mensajeFaltantesAvanzar', () => {
  it('es null si la última fila está completa', () => {
    expect(mensajeFaltantesAvanzar([fila()], [conLote])).toBeNull();
  });
  it('lista lo que falta de la última fila', () => {
    const m = mensajeFaltantesAvanzar([fila(), fila({ uid: 2, productoId: '', pesoBruto: '', fotos: [] })], [conLote]);
    expect(m).toContain('tipo de material');
    expect(m).toContain('peso');
    expect(m).toContain('foto');
  });
});
