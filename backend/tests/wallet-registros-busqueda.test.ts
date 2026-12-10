import { describe, it, expect } from 'vitest';
import { construirIndiceBusqueda, textoBusquedaExtra, textosDeMonto } from '../../frontend/src/features/wallet/registros/registros-busqueda';
import { filtrarRegistros } from '../../frontend/src/features/wallet/registros/registros-filtros';
import { filtrarMovimientos } from '../../frontend/src/lib/cochinito-kpis';
import type { CategoriaWallet, Movimiento } from '../../shared/types/index.js';

const mov = (id: string, extra: Partial<Movimiento> = {}): Movimiento => ({
  id, tipo: 'egreso', monto: 10, moneda: 'USD', descripcion: '', bancaOrigenId: 'a', bancaDestinoId: null,
  fecha: '2026-11-11', referencia: '', registradoPor: 'u', proveedorId: null, clienteId: null, montoUsd: null,
  montoDestino: null, creadoEn: '2026-11-11T10:00:00Z', subtipo: null, numero: null, numeroSistema: null, grupoId: null,
  comprobantes: [], anulado: false, anuladoMotivo: null, anuladoEn: null, anuladoPor: null, ...extra,
});
const cat = (id: string, nombre: string, padreId: string | null = null): CategoriaWallet =>
  ({ id, nombre, padreId, color: '#000000' } as unknown as CategoriaWallet);
const CATEGORIAS = [cat('veh', 'Vehículos'), cat('gas', 'Gasolina ZED roja', 'veh'), cat('via', 'Viaticos')];
const INDICE = new Map(CATEGORIAS.map(c => [c.id, c]));
const NOMBRES = new Map([['a', 'CAJA UNO'], ['b', 'CAJA DOS']]);

const datos = [
  mov('gasto', { categoriaId: 'gas', monto: 45.5, descripcion: 'Refrigerio del equipo' }),
  mov('viat', { categoriaId: 'via', monto: 4500, bancaOrigenId: 'b' }),
  mov('trf', { tipo: 'transferencia', bancaDestinoId: 'b', monto: 120 }),
  mov('ves', { moneda: 'VES', monto: 49025.35, bancaOrigenId: 'b' }),
];
const buscar = (q: string) => {
  const indice = construirIndiceBusqueda(datos, NOMBRES, INDICE);
  return filtrarRegistros(datos, { q, desde: '2026-01-01', hasta: '2026-12-31', cuentas: [], incluirAnulados: true, categorias: CATEGORIAS, textoExtra: m => indice.get(m.id) ?? '' }).map(m => m.id);
};

describe('búsqueda en Registros (REG-25)', () => {
  it('por nota', () => { expect(buscar('refrigerio')).toEqual(['gasto']); });
  it('por nombre de cuenta, origen o destino, sin importar mayúsculas', () => {
    expect(buscar('caja uno')).toEqual(['gasto', 'trf']);
    expect(buscar('CAJA DOS')).toEqual(['viat', 'trf', 'ves']);
  });
  it('por categoría (la propia y la del padre) y sin acentos', () => {
    expect(buscar('viaticos')).toEqual(['viat']);
    expect(buscar('gasolina')).toEqual(['gasto']);
    expect(buscar('vehiculos')).toEqual(['gasto']);
  });
  it('"transferir" encuentra los traslados por su título', () => { expect(buscar('transferir')).toEqual(['trf']); });
  it('por monto escrito de varias formas: 4500, 4500.00, 4.500,00', () => {
    expect(buscar('4500')).toEqual(['viat']);
    expect(buscar('4500.00')).toEqual(['viat']);
    expect(buscar('4.500,00')).toEqual(['viat']);
    expect(buscar('49025,35')).toEqual(['ves']);
    expect(buscar('45.5')).toEqual(['gasto']);
  });
  it('un texto que no está en ningún campo no devuelve nada ("Traferir" no tolera errores)', () => {
    expect(buscar('zzzqq')).toEqual([]);
    expect(buscar('traferir')).toEqual([]);
  });
  it('sin texto extra la búsqueda clásica sigue igual (retrocompatible)', () => {
    expect(filtrarMovimientos(datos, { q: 'caja uno' }).map(m => m.id)).toEqual([]);
    expect(filtrarMovimientos(datos, { q: 'refrigerio' }).map(m => m.id)).toEqual(['gasto']);
  });
  it('conserva los campos que la web ya buscaba: referencia, correlativo y proveedor', () => {
    const extra = [mov('p', { referencia: 'REF-77', subtipo: 'pago', numero: 3, proveedorId: 'pr' })];
    const nombre = () => 'Metales Caribe';
    const filtro = (q: string) => filtrarRegistros(extra, { q, desde: '2026-01-01', hasta: '2026-12-31', cuentas: [], incluirAnulados: true, categorias: [] }, nombre).length;
    expect(filtro('ref-77')).toBe(1);
    expect(filtro('pg-0003')).toBe(1);
    expect(filtro('metales')).toBe(1);
  });
});

describe('formas de un monto y texto extra', () => {
  it('monto con miles y decimales; negativo y no finito se manejan', () => {
    expect(textosDeMonto(4500)).toEqual(['4500', '4500.00', '4500,00', '4.500,00']);
    expect(textosDeMonto(-3.5)).toContain('3,50');
    expect(textosDeMonto(null)).toEqual([]);
    expect(textosDeMonto(Number.NaN)).toEqual([]);
  });
  it('el texto extra de una transferencia incluye las dos cuentas y el monto que recibe el destino', () => {
    const t = mov('t', { tipo: 'transferencia', bancaDestinoId: 'b', monto: 100, montoDestino: 4000 });
    const texto = textoBusquedaExtra(t, NOMBRES, INDICE);
    expect(texto).toContain('CAJA UNO');
    expect(texto).toContain('CAJA DOS');
    expect(texto).toContain('4.000,00');
  });
  it('cuentas o categorías desconocidas no rompen ni escriben "undefined"', () => {
    const texto = textoBusquedaExtra(mov('x', { bancaOrigenId: 'zz', categoriaId: 'nope' }), NOMBRES, INDICE);
    expect(texto).not.toContain('undefined');
  });
});

describe('PRIVACIDAD: búsqueda por monto con "Ocultar cantidades" activo', () => {
  const buscarOculto = (q: string, ocultar: boolean) => {
    const indice = construirIndiceBusqueda(datos, NOMBRES, INDICE, ocultar);
    return filtrarRegistros(datos, { q, desde: '2026-01-01', hasta: '2026-12-31', cuentas: [], incluirAnulados: true, categorias: CATEGORIAS, textoExtra: m => indice.get(m.id) ?? '' }).map(m => m.id);
  };

  it('con los montos ocultos, buscar un monto (de cualquier forma) no encuentra nada: no se adivina el importe', () => {
    for (const q of ['4500', '4500.00', '4500,00', '4.500,00', '49025,35', '45.5']) expect(buscarOculto(q, true)).toEqual([]);
  });

  it('con los montos visibles la búsqueda por monto sigue igual', () => {
    expect(buscarOculto('4.500,00', false)).toEqual(['viat']);
    expect(buscarOculto('45.5', false)).toEqual(['gasto']);
  });

  it('con los montos ocultos la búsqueda por cuenta, categoría y nota sigue funcionando', () => {
    expect(buscarOculto('caja dos', true)).toEqual(['viat', 'trf', 'ves']);
    expect(buscarOculto('viaticos', true)).toEqual(['viat']);
    expect(buscarOculto('refrigerio', true)).toEqual(['gasto']);
    expect(buscarOculto('transferir', true)).toEqual(['trf']);
  });

  it('el texto extra no contiene ninguna forma del monto cuando se ocultan, tampoco el del destino', () => {
    const t = mov('t', { tipo: 'transferencia', bancaDestinoId: 'b', monto: 100, montoDestino: 4000 });
    const texto = textoBusquedaExtra(t, NOMBRES, INDICE, true);
    expect(texto).not.toContain('4.000,00');
    expect(texto).not.toContain('100,00');
    expect(texto).toContain('CAJA UNO');
  });

  it('por defecto (sin el argumento) los montos se indexan, como antes', () => {
    expect(textoBusquedaExtra(mov('x', { monto: 12.5 }), NOMBRES, INDICE)).toContain('12,50');
  });
});
