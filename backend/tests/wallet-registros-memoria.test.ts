import { describe, it, expect } from 'vitest';
import { leerMemoria, serializarMemoria, urlTienePeriodo } from '../../frontend/src/features/wallet/registros/registros-periodo-memoria';

describe('memoria del último período (REG-09)', () => {
  it('la URL manda cuando trae período; sin período, la memoria', () => {
    expect(urlTienePeriodo({})).toBe(false);
    expect(urlTienePeriodo({ p: '7D' })).toBe(true);
    expect(urlTienePeriodo({ cal: 'mes' })).toBe(true);
    expect(urlTienePeriodo({ desde: '2026-10-01', hasta: '2026-10-05' })).toBe(true);
    expect(urlTienePeriodo({ desde: '2026-10-01' })).toBe(false);
  });
  it('ida y vuelta de cada tipo de selección', () => {
    const rapido = { tipo: 'rapido', clave: '12S' } as const;
    expect(leerMemoria(serializarMemoria(rapido))).toEqual(rapido);
    const rango = { tipo: 'personalizado', rango: { desde: '2026-10-01', hasta: '2026-10-05' } } as const;
    expect(leerMemoria(serializarMemoria(rango))).toEqual(rango);
    expect(leerMemoria(serializarMemoria({ tipo: 'calendario', unidad: 'mes', desplazamiento: -3 })))
      .toEqual({ tipo: 'calendario', unidad: 'mes', desplazamiento: 0 });
  });
  it('un texto dañado, vacío o sin período no rompe: da null', () => {
    expect(leerMemoria(null)).toBeNull();
    expect(leerMemoria('')).toBeNull();
    expect(leerMemoria('{no es json')).toBeNull();
    expect(leerMemoria('42')).toBeNull();
    expect(leerMemoria('{}')).toBeNull();
    expect(leerMemoria('{"p":3}')).toBeNull();
  });
});
