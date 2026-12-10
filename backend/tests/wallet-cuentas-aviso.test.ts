import { describe, it, expect } from 'vitest';
import { CATALOGO_EVENTOS, type ContextoEvento } from '../src/services/grupo-eventos.js';

/** Avisos al grupo de T8: el ajuste de saldo es crítico y solo muestra Cuenta (entidad), Tipo, Monto y Motivo; el orden no avisa. */
const ajuste = CATALOGO_EVENTOS.find(e => e.clave === 'banca.ajuste_saldo');
const orden = CATALOGO_EVENTOS.find(e => e.clave === 'banca.orden');

const ctx = (reqBody: Record<string, unknown>, resBody: Record<string, unknown>): ContextoEvento => (
  { metodo: 'POST', ruta: '/api/cochinito/bancas/x/ajustar-saldo', params: { id: 'x' }, reqBody, resBody, extra: {} });

describe('catálogo de avisos: ajuste de saldo y orden de cuentas', () => {
  it('el ajuste de saldo es crítico (tesorería) y apunta a la ruta real', () => {
    expect(ajuste).toMatchObject({ metodo: 'POST', ruta: '/api/cochinito/bancas/:id/ajustar-saldo', categoria: 'tesoreria', importancia: 'critica' });
    expect(ajuste?.entidad).toEqual({ rotulo: 'Cuenta', tabla: 'bancas' });
  });

  it('muestra solo Tipo, Monto (con su moneda) y Motivo: nunca saldos antes/después ni el id de operación', () => {
    const lineas = ajuste?.detalles?.(ctx(
      { saldoObjetivo: 150, saldoActual: 100, motivo: 'diferencia de caja', clientRequestId: '44444444-4444-4444-8444-444444444444' },
      { movimiento: { tipo: 'ingreso', monto: 50, moneda: 'USD' }, saldoAnterior: 100, saldoResultante: 150, saldoObjetivo: 150 },
    )) ?? [];
    expect(lineas).toEqual(['Tipo: ingreso', 'Monto: 50 USD', 'Motivo: diferencia de caja']);
    const texto = lineas.join(' ');
    for (const prohibido of ['100', '150', 'saldoActual', '4444']) expect(texto).not.toContain(prohibido);
  });

  it('con una respuesta sin movimiento no inventa líneas y el motivo se sanitiza (largo recortado)', () => {
    const linea = ajuste?.detalles?.(ctx({ motivo: 'conteo de caja '.repeat(14) }, {}))?.[0] ?? '';
    expect(linea).toMatch(/^Motivo: conteo de caja/);
    expect(linea.length).toBeLessThan(100);
    // Un valor opaco (parece token o hash) no se publica en el grupo.
    expect(ajuste?.detalles?.(ctx({ motivo: 'x'.repeat(200) }, {}))?.[0]).toBe('Motivo: [oculto]');
    expect(ajuste?.detalles?.(ctx({}, {}))).toEqual([]);
  });

  it('el orden de las cuentas es ignorable (no mueve dinero, no se avisa)', () => {
    expect(orden).toMatchObject({ metodo: 'PUT', ruta: '/api/cochinito/bancas/orden', importancia: 'ignorable' });
  });
});
