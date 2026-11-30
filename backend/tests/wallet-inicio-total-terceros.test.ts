import { describe, it, expect } from 'vitest';
import { etiquetaTerceros, totalInicioVista, type EntradaTotalInicio } from '../../frontend/src/features/wallet/saldo/inicio-total-logica';

const base = (extra: Partial<EntradaTotalInicio> = {}): EntradaTotalInicio => ({
  cajasUsd: 1000, hayCuentasSeleccionadas: false,
  permisos: { proveedores: true, clientes: true },
  terceros: { totalUsd: -250, cargando: false, fuentesConError: [] },
  ...extra,
});

describe('total de Inicio con terceros (INI-24)', () => {
  it('suma cajas y terceros una sola vez, con terceros del lado de Pronoia (negativo si debemos)', () => {
    const v = totalInicioVista(base());
    expect(v).toMatchObject({ estado: 'con-terceros', cajasUsd: 1000, tercerosUsd: -250, totalUsd: 750, etiquetaTerceros: 'Clientes y proveedores', nota: null });
  });

  it('suma a centavos sin errores de coma flotante', () => {
    const v = totalInicioVista(base({ cajasUsd: 0.1, terceros: { totalUsd: 0.2, cargando: false, fuentesConError: [] } }));
    expect(v.totalUsd).toBe(0.3);
  });

  it('terceros en cero: el total es igual a las cajas pero sigue "con terceros"', () => {
    const v = totalInicioVista(base({ terceros: { totalUsd: 0, cargando: false, fuentesConError: [] } }));
    expect(v).toMatchObject({ estado: 'con-terceros', tercerosUsd: 0, totalUsd: 1000 });
  });

  it('cajas en cero o negativas con terceros', () => {
    expect(totalInicioVista(base({ cajasUsd: 0, terceros: { totalUsd: 10, cargando: false, fuentesConError: [] } })).totalUsd).toBe(10);
    expect(totalInicioVista(base({ cajasUsd: -40.5 })).totalUsd).toBe(-290.5);
  });

  it('sin permiso para ver terceros: solo cajas, sin nota ni rótulo', () => {
    const v = totalInicioVista(base({ permisos: { proveedores: false, clientes: false } }));
    expect(v).toMatchObject({ estado: 'solo-cajas', totalUsd: 1000, tercerosUsd: null, etiquetaTerceros: null, nota: null });
  });

  it('con un solo permiso se rotula solo esa fuente', () => {
    expect(etiquetaTerceros({ proveedores: true, clientes: false })).toBe('Proveedores');
    expect(etiquetaTerceros({ proveedores: false, clientes: true })).toBe('Clientes');
    expect(etiquetaTerceros({ proveedores: false, clientes: false })).toBeNull();
    expect(totalInicioVista(base({ permisos: { proveedores: true, clientes: false } })).etiquetaTerceros).toBe('Proveedores');
  });

  it('con cuentas elegidas los terceros no entran', () => {
    const v = totalInicioVista(base({ hayCuentasSeleccionadas: true }));
    expect(v).toMatchObject({ estado: 'solo-cajas', totalUsd: 1000, tercerosUsd: null, etiquetaTerceros: null });
  });

  it('mientras cargan los terceros no se muestra un total parcial', () => {
    const v = totalInicioVista(base({ terceros: { totalUsd: 0, cargando: true, fuentesConError: [] } }));
    expect(v).toMatchObject({ estado: 'cargando', totalUsd: 1000, tercerosUsd: null });
    expect(v.nota).toContain('Sumando');
  });

  it('si una fuente permitida falla, el total queda en cajas y lo dice', () => {
    const v = totalInicioVista(base({ terceros: { totalUsd: 80, cargando: false, fuentesConError: ['cliente'] } }));
    expect(v).toMatchObject({ estado: 'error', totalUsd: 1000, tercerosUsd: null });
    expect(v.nota).toContain('clientes');
    expect(v.nota).toContain('no incluye terceros');
  });

  it('el error de una fuente gana sobre la carga de la otra y nombra ambas si fallan las dos', () => {
    const v = totalInicioVista(base({ terceros: { totalUsd: 0, cargando: true, fuentesConError: ['cliente', 'proveedor'] } }));
    expect(v.estado).toBe('error');
    expect(v.nota).toContain('clientes');
    expect(v.nota).toContain('proveedores');
  });

  it('redondea las cajas a centavos', () => {
    expect(totalInicioVista(base({ cajasUsd: 10.004, permisos: { proveedores: false, clientes: false } })).cajasUsd).toBe(10);
  });

  it('no muta la entrada', () => {
    const e = base();
    const copia = JSON.stringify(e);
    totalInicioVista(e);
    expect(JSON.stringify(e)).toBe(copia);
  });
});
