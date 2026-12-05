import { describe, it, expect } from 'vitest';
import { resumirMesa } from '../../frontend/src/features/wallet/panorama/panorama-mesa';
import {
  estadoConjunto, resumirPatrimonio, terminoCajas, terminoInventario, terminoInversiones, terminoMesa, terminosTerceros,
  type EntradaCajas, type TerminoPatrimonio,
} from '../../frontend/src/features/wallet/panorama/panorama-patrimonio';
import { construirTerceros } from '../../frontend/src/features/wallet/panorama/panorama-terceros';
import { resumirInventario } from '../../frontend/src/features/wallet/panorama/panorama-inventario';
import type { Banca } from '../../shared/types/index.js';
import type { CambistaConSaldo } from '../../shared/types/mesa-cambio.js';
import type { RespuestaSaldos, SaldoEntidad } from '../../shared/types/saldos.js';

const banca = (id: string, saldo: number, moneda = 'USD', extra: Partial<Banca> = {}): Banca => ({
  id, nombre: id, tipo: 'efectivo', saldo, moneda, descripcion: '', archivada: false, ...extra,
});
const cambista = (id: string, saldo: number): CambistaConSaldo => ({
  id, nombre: id, telefono: null, email: null, notas: null, activo: true, creadoEn: '2026-01-01', saldo, asientos: 1,
});
const ent = (id: string, saldo: number): SaldoEntidad => ({
  entidadId: id, nombre: id, activo: true, facturado: 0, pagado: 0, saldo, adelantado: 0, adelantoDisponible: 0,
  notasCreditoDisponibles: 0, ultimaOperacion: null, cantidadFacturasPendientes: 0, antiguedadMasVieja: null,
});
const resp = (tipo: 'proveedor' | 'cliente', saldos: SaldoEntidad[]): RespuestaSaldos => ({
  tipo, saldos, calculadoEn: '', totales: { facturado: 0, pagado: 0, saldo: 0, aFavor: 0, adelantado: 0, adelantoDisponible: 0 },
});

const cajasBase = (extra: Partial<EntradaCajas> = {}): EntradaCajas => ({
  estado: 'listo', cuentas: [banca('a', 1000)], tasaBsPorUsd: 500, tasaCargando: false, soloCuentasAsignadas: false, ...extra,
});

describe('Panorama: mesa de cambio', () => {
  it('separa lo que nos deben (saldo > 0) de lo que debemos (saldo < 0) y calcula el neto', () => {
    const r = resumirMesa([cambista('Cambista Uno', 232.81), cambista('Otro', -50), cambista('Cero', 0)]);
    expect(r.nosDeben).toMatchObject([{ nombre: 'Cambista Uno', montoUsd: 232.81 }]);
    expect(r.debemos).toMatchObject([{ nombre: 'Otro', montoUsd: 50 }]);
    expect(r.netoUsd).toBe(182.81);
  });

  it('NO suma el pendiente de cobro parcial aparte: el saldo del cambista ya lo incluye', () => {
    // 12.540 bruto − 12.000 cobrados = 540 pendientes, ya dentro del saldo del cambista.
    const r = resumirMesa([cambista('Cambista', 540)]);
    expect(r.totalNosDebenUsd).toBe(540);
    expect(r.netoUsd).toBe(540);
  });

  it('Caja Cambios archivada con saldo 0 no se muestra; con saldo sí, pero no entra en los totales', () => {
    expect(resumirMesa([], [banca('CAJA CAMBIOS', 0, 'USD', { archivada: true })]).cajaCambios).toBeNull();
    const r = resumirMesa([cambista('A', 10)], [{ nombre: 'Caja Cambios', saldo: 300, moneda: 'USD', archivada: false }]);
    expect(r.cajaCambios).toMatchObject({ saldo: 300 });
    expect(r.netoUsd).toBe(10);
  });

  it('ignora saldos no finitos y suma a centavos', () => {
    const r = resumirMesa([cambista('A', 0.1), cambista('B', 0.2), cambista('C', NaN)]);
    expect(r.totalNosDebenUsd).toBe(0.3);
  });
});

describe('Panorama: término de cajas (USD / VES con tasa del sistema)', () => {
  it('suma USD tal cual y Bs a la tasa dada', () => {
    const t = terminoCajas(cajasBase({ cuentas: [banca('u', 100), banca('b', 5000, 'VES')], tasaBsPorUsd: 500 }));
    expect(t.valorUsd).toBe(110);
    expect(t.avisos).toEqual([]);
  });

  it('cuenta en Bs sin tasa se omite y se avisa (no se inventa un valor)', () => {
    const t = terminoCajas(cajasBase({ cuentas: [banca('u', 100), banca('b', 5000, 'VES')], tasaBsPorUsd: null }));
    expect(t.valorUsd).toBe(100);
    expect(t.avisos[0]).toMatch(/no suma/);
  });

  it('mientras la tasa carga y hay Bs, el término está cargando', () => {
    expect(terminoCajas(cajasBase({ cuentas: [banca('b', 5, 'VES')], tasaBsPorUsd: null, tasaCargando: true })).estado).toBe('cargando');
    expect(terminoCajas(cajasBase({ tasaCargando: true })).estado).toBe('listo');
  });

  it('moneda desconocida se omite con aviso; saldos negativos restan', () => {
    const t = terminoCajas(cajasBase({ cuentas: [banca('u', 100), banca('n', -30), banca('e', 50, 'EUR')] }));
    expect(t.valorUsd).toBe(70);
    expect(t.avisos).toHaveLength(1);
  });

  it('la selección global de cuentas NO filtra el patrimonio (el resto de términos no se filtra)', () => {
    const entrada = { ...cajasBase({ cuentas: [banca('a', 100), banca('b', 200)] }), seleccionadas: new Set(['b']) } as EntradaCajas;
    const t = terminoCajas(entrada);
    expect(t.valorUsd).toBe(300);
    expect(t.avisos.join(' ')).not.toMatch(/seleccionadas/);
  });

  it('usuario no superadmin: avisa que solo ve sus cuentas', () => {
    expect(terminoCajas(cajasBase({ soloCuentasAsignadas: true })).avisos.join(' ')).toMatch(/asignadas/);
  });

  it('estado no listo no aporta nada', () => {
    const t = terminoCajas(cajasBase({ estado: 'sinPermiso' }));
    expect(t.valorUsd).toBeNull();
    expect(t.aporteUsd).toBeNull();
  });
});

describe('Panorama: por cobrar / por pagar en el patrimonio', () => {
  const terceros = construirTerceros({
    clientes: resp('cliente', [ent('c', 300), ent('anticipo', -80)]),
    proveedores: resp('proveedor', [ent('p', 120), ent('adelanto', -20)]),
  });

  it('por cobrar suma; por pagar RESTA, y las dos cifras mostradas son positivas', () => {
    const [cobrar, pagar] = terminosTerceros({ proveedores: 'listo', clientes: 'listo', terceros, sinOcultos: false });
    expect(cobrar.valorUsd).toBe(320);
    expect(cobrar.aporteUsd).toBe(320);
    expect(pagar.valorUsd).toBe(200);
    expect(pagar.aporteUsd).toBe(-200);
  });

  it('si falta una fuente avisa en lugar de sumar en silencio', () => {
    const t = construirTerceros({ clientes: null, proveedores: resp('proveedor', [ent('p', 10)]) });
    const [, pagar] = terminosTerceros({ proveedores: 'listo', clientes: 'sinPermiso', terceros: t, sinOcultos: false });
    expect(pagar.estado).toBe('listo');
    expect(pagar.avisos.join(' ')).toMatch(/No incluye clientes/);
  });

  it('estadoConjunto: carga manda, luego listo, luego error, luego sin permiso', () => {
    expect(estadoConjunto('cargando', 'listo')).toBe('cargando');
    expect(estadoConjunto('listo', 'error')).toBe('listo');
    expect(estadoConjunto('error', 'sinPermiso')).toBe('error');
    expect(estadoConjunto('sinPermiso', 'sinPermiso')).toBe('sinPermiso');
  });

  it('con ambas fuentes caídas el término no está disponible (no es cero)', () => {
    const vacio = construirTerceros({ clientes: null, proveedores: null });
    const [cobrar] = terminosTerceros({ proveedores: 'error', clientes: 'error', terceros: vacio, sinOcultos: false });
    expect(cobrar.estado).toBe('error');
    expect(cobrar.aporteUsd).toBeNull();
  });

  it('no superadmin: avisa de terceros ocultos', () => {
    const [cobrar] = terminosTerceros({ proveedores: 'listo', clientes: 'listo', terceros, sinOcultos: true });
    expect(cobrar.avisos.join(' ')).toMatch(/ocultos/);
  });
});

describe('Panorama: resumen de patrimonio', () => {
  const terceros = construirTerceros({ clientes: resp('cliente', [ent('c', 500)]), proveedores: resp('proveedor', [ent('p', 200)]) });
  const [cobrar, pagar] = terminosTerceros({ proveedores: 'listo', clientes: 'listo', terceros, sinOcultos: false });
  const mesa = terminoMesa('listo', resumirMesa([cambista('t', 100)]));
  const inv = terminoInversiones('listo', { totalUsd: 1000, cantidad: 2, desactualizadas: 0, fechaMasAntigua: '2026-11-01' });
  const inventario = terminoInventario('listo', resumirInventario({
    productos: [{ productoId: 'a', nombre: 'a', categoria: 'PCB', categoriaClave: 'x', vista: 'exportacion', kg: 10, costoFacturasKg: 5, costoReferenciaKg: null, costoEfectivoKg: 5, fuente: 'facturas', valorUsd: 50 }],
    totales: { valorUsd: 50, kgSinCosto: 0, productosSinCosto: 0 },
  }), false);
  const cajas = terminoCajas(cajasBase({ cuentas: [banca('a', 1000)] }));

  it('cajas + por cobrar − por pagar + mesa + inversiones + inventario', () => {
    const r = resumirPatrimonio([cajas, cobrar, pagar, mesa, inv, inventario]);
    expect(r.totalUsd).toBe(1000 + 500 - 200 + 100 + 1000 + 50);
    expect(r.completo).toBe(true);
    expect(r.noIncluidos).toEqual([]);
  });

  it('un término con error NO se suma y el total queda parcial, nombrando lo que falta', () => {
    const sinInv: TerminoPatrimonio = terminoInversiones('error', null);
    const r = resumirPatrimonio([cajas, cobrar, pagar, mesa, sinInv, inventario]);
    expect(r.totalUsd).toBe(1000 + 500 - 200 + 100 + 50);
    expect(r.completo).toBe(false);
    expect(r.noIncluidos).toEqual(['Inversiones']);
  });

  it('mientras algo carga no hay total (no se muestra una cifra que luego cambie)', () => {
    const r = resumirPatrimonio([cajas, terminoInversiones('cargando', null)]);
    expect(r.cargando).toBe(true);
    expect(r.totalUsd).toBeNull();
  });

  it('si ningún término está listo el total es null, no cero', () => {
    const r = resumirPatrimonio([terminoInversiones('error', null), terminoMesa('sinPermiso', null)]);
    expect(r.totalUsd).toBeNull();
  });

  it('si algún término no se puede ver por permiso NO hay cifra total (aunque los demás estén completos)', () => {
    const r = resumirPatrimonio([cajas, cobrar, pagar, mesa, terminoInversiones('sinPermiso', null), inventario]);
    expect(r.sinPermiso).toBe(true);
    expect(r.totalUsd).toBeNull();
    expect(r.completo).toBe(false);
  });

  it('si una de las dos fuentes de terceros no se puede ver, tampoco hay total (cifra incompleta por permiso)', () => {
    const t = construirTerceros({ clientes: null, proveedores: resp('proveedor', [ent('p', 10)]) });
    const [c, p] = terminosTerceros({ proveedores: 'listo', clientes: 'sinPermiso', terceros: t, sinOcultos: false });
    const r = resumirPatrimonio([cajas, c, p, mesa, inv, inventario]);
    expect(r.sinPermiso).toBe(true);
    expect(r.totalUsd).toBeNull();
  });

  it('un error transitorio (no de permiso) sí deja total parcial rotulado', () => {
    const r = resumirPatrimonio([cajas, terminoInversiones('error', null)]);
    expect(r.sinPermiso).toBe(false);
    expect(r.totalUsd).toBe(1000);
    expect(r.completo).toBe(false);
  });

  it('inventario sin costo cargado no aporta (sinDatos), no suma cero', () => {
    const t = terminoInventario('listo', resumirInventario({
      productos: [{ productoId: 'a', nombre: 'a', categoria: 'PCB', categoriaClave: 'x', vista: 'exportacion', kg: 10, costoFacturasKg: null, costoReferenciaKg: null, costoEfectivoKg: null, fuente: null, valorUsd: null }],
      totales: { valorUsd: null, kgSinCosto: 10, productosSinCosto: 1 },
    }), false);
    expect(t.estado).toBe('sinDatos');
    expect(t.aporteUsd).toBeNull();
  });

  it('inventario parcial y total completo con avisos => no completo', () => {
    const parcial = terminoInventario('listo', resumirInventario({
      productos: [
        { productoId: 'a', nombre: 'a', categoria: 'PCB', categoriaClave: 'x', vista: 'exportacion', kg: 10, costoFacturasKg: 5, costoReferenciaKg: null, costoEfectivoKg: 5, fuente: 'facturas', valorUsd: 50 },
        { productoId: 'b', nombre: 'b', categoria: 'PCB', categoriaClave: 'x', vista: 'exportacion', kg: 4, costoFacturasKg: null, costoReferenciaKg: null, costoEfectivoKg: null, fuente: null, valorUsd: null },
      ],
      totales: { valorUsd: 50, kgSinCosto: 4, productosSinCosto: 1 },
    }), false);
    expect(parcial.valorUsd).toBe(50);
    expect(resumirPatrimonio([parcial]).completo).toBe(false);
  });

  it('inversiones vacías con la migración aplicada aportan 0 real; valor manual va como nota, no como aviso', () => {
    const t = terminoInversiones('listo', { totalUsd: 0, cantidad: 0, desactualizadas: 0, fechaMasAntigua: null });
    expect(t.aporteUsd).toBe(0);
    expect(t.avisos).toEqual([]);
    expect(t.notas[0]).toMatch(/manual/);
  });

  it('patrimonio negativo es válido (pasivos mayores que activos)', () => {
    const neg = terminoCajas(cajasBase({ cuentas: [banca('a', -50)] }));
    expect(resumirPatrimonio([neg, pagar]).totalUsd).toBe(-250);
  });

  it('suma a centavos sin error de coma flotante', () => {
    const a = terminoCajas(cajasBase({ cuentas: [banca('a', 0.1)] }));
    const b = terminoCajas(cajasBase({ cuentas: [banca('a', 0.2)] }));
    expect(resumirPatrimonio([a, { ...b, clave: 'porCobrar' }]).totalUsd).toBe(0.3);
  });
});
