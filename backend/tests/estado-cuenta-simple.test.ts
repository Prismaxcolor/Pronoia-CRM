import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/config/supabase.js', () => ({ supabaseAdmin: {} }));

import { construirEstadoCuenta, type FacturaCruda, type NotaCruda, type PagoCrudo } from '../src/services/estado-cuenta-service';
import { aEstadoCuentaPortal } from '../src/services/portal-estado-cuenta';
import { lecturaSaldo, totalesEstadoCuenta } from '../src/utils/estado-cuenta-totales';
import { lecturaSaldo as lecturaSaldoFrontend } from '../../shared/types/estado-cuenta-totales';
import { estadoEntrada, hojaEstadoCuenta } from '../../frontend/src/features/estado-cuenta/estado-cuenta-xlsx';
import { saldoCorrido } from '../../frontend/src/lib/terceros-kpis';
import { etiquetaMovimiento, etiquetasEntroSalio } from '../../frontend/src/features/estado-cuenta/estado-cuenta-comun';

const prov = { id: 'p1', tipo: 'proveedor' as const, nombre: 'Prov' };
const cli = { id: 'c1', tipo: 'cliente' as const, nombre: 'Cli' };

const factura = (id: string, total: number, fecha = '2026-09-20'): FacturaCruda => ({ id, total, descripcion: null, fecha, codigo: `C-${id}` });
const pago = (id: string, monto: number, subtipo: PagoCrudo['subtipo'] = 'pago', fecha = '2026-09-21'): PagoCrudo =>
  ({ id, monto, descripcion: null, referencia: null, fecha, subtipo, numero: 1, grupoId: `g-${id}` });
const nota = (over: Partial<NotaCruda>): NotaCruda =>
  ({ id: 'n1', tipo: 'credito', monto: 10, motivo: 'Ajuste', anulada: false, pagada: false, fecha: '2026-09-22', numero: 1, ...over });

describe('lecturaSaldo: quién debe a quién', () => {
  it('proveedor: saldo positivo = le debemos; negativo = nos debe (pagamos de más)', () => {
    expect(lecturaSaldo('proveedor', 120.5)).toEqual({ situacion: 'le_debemos', texto: 'Le debemos', monto: 120.5 });
    expect(lecturaSaldo('proveedor', -30)).toEqual({ situacion: 'nos_debe', texto: 'Nos debe', monto: 30 });
  });

  it('cliente: saldo positivo = nos debe; negativo = le debemos (pagó de más / anticipo)', () => {
    expect(lecturaSaldo('cliente', 80)).toEqual({ situacion: 'nos_debe', texto: 'Nos debe', monto: 80 });
    expect(lecturaSaldo('cliente', -15.25)).toEqual({ situacion: 'le_debemos', texto: 'Le debemos', monto: 15.25 });
  });

  it('saldo cero (o menos de medio centavo): cuenta al día', () => {
    for (const tipo of ['proveedor', 'cliente'] as const) {
      expect(lecturaSaldo(tipo, 0)).toEqual({ situacion: 'al_dia', texto: 'Cuenta al día', monto: 0 });
      expect(lecturaSaldo(tipo, 0.004)).toMatchObject({ situacion: 'al_dia', monto: 0 });
      expect(lecturaSaldo(tipo, -0.004)).toMatchObject({ situacion: 'al_dia', monto: 0 });
    }
  });

  it('el espejo de shared/ da lo mismo que el del servidor', () => {
    for (const tipo of ['proveedor', 'cliente'] as const) {
      for (const saldo of [0, 0.004, 1, -1, 1234.56, -99.99]) {
        expect(lecturaSaldoFrontend(tipo, saldo)).toEqual(lecturaSaldo(tipo, saldo));
      }
    }
  });
});

describe('estado de cuenta simple: entró (pagos y adelantos) / salió (facturas)', () => {
  it('no genera filas de cruce: solo facturas, pagos y adelantos', () => {
    const e = construirEstadoCuenta(prov, [factura('1', 100)], [pago('a', 30), pago('b', 20, 'adelanto')]);
    expect(e.entradas.map(x => x.tipo).sort()).toEqual(['adelanto', 'factura', 'pago']);
    expect(e.totales).toEqual({ facturado: 100, pagado: 50, saldo: 50 });
  });

  it('el saldo no depende de los datos de aplicación de adelantos (lo que antes eran cruces)', () => {
    const base = construirEstadoCuenta(prov, [factura('1', 80)], [pago('a', 80, 'adelanto')]);
    const aplicado = construirEstadoCuenta(prov, [factura('1', 80)], [pago('a', 80, 'adelanto')], [], { adelantoAplicadoPorId: new Map([['g-a', 80]]) });
    expect(aplicado.totales).toEqual(base.totales);
    expect(base.totales.saldo).toBe(0);
    expect(aplicado.entradas).toHaveLength(2);
  });

  it('cliente: facturas de venta salen, cobros y anticipos entran; saldo positivo = nos debe', () => {
    const e = construirEstadoCuenta(cli, [factura('1', 200)], [pago('a', 50, 'cobro'), pago('b', 25, 'anticipo')]);
    expect(e.totales.saldo).toBe(125);
    expect(lecturaSaldo('cliente', e.totales.saldo)).toMatchObject({ situacion: 'nos_debe', monto: 125 });
  });

  it('adelanto mayor que las facturas: saldo negativo, proveedor "nos debe"', () => {
    const e = construirEstadoCuenta(prov, [factura('1', 40)], [pago('a', 100, 'adelanto')]);
    expect(e.totales.saldo).toBe(-60);
    expect(lecturaSaldo('proveedor', e.totales.saldo)).toMatchObject({ situacion: 'nos_debe', monto: 60 });
  });

  it('un tercero que es proveedor y cliente a la vez: cada cuenta es independiente, sin netear', () => {
    const comoProveedor = construirEstadoCuenta(prov, [factura('c', 100)], [pago('x', 40)]);
    const comoCliente = construirEstadoCuenta(cli, [factura('v', 300)], [pago('y', 100, 'cobro')]);
    expect(comoProveedor.totales.saldo).toBe(60);
    expect(comoCliente.totales.saldo).toBe(200);
    expect(lecturaSaldo('proveedor', comoProveedor.totales.saldo).situacion).toBe('le_debemos');
    expect(lecturaSaldo('cliente', comoCliente.totales.saldo).situacion).toBe('nos_debe');
  });

  it('notas vigentes siguen sumando/restando; las anuladas no cuentan', () => {
    const e = construirEstadoCuenta(prov, [factura('1', 100)], [pago('a', 20)], [
      nota({ id: 'n1', tipo: 'credito', monto: 10 }),
      nota({ id: 'n2', tipo: 'debito', monto: 5 }),
      nota({ id: 'n3', tipo: 'credito', monto: 999, anulada: true }),
    ]);
    expect(e.totales.saldo).toBe(75);
  });

  it('la suma de las filas es el saldo: coincide con el saldo corrido de la última fila', () => {
    const e = construirEstadoCuenta(prov, [factura('1', 33.33), factura('2', 66.67)], [pago('a', 12.34), pago('b', 20.01, 'adelanto')]);
    const corrido = saldoCorrido(e.entradas);
    expect(totalesEstadoCuenta(e.entradas).saldoFinal).toBe(corrido[corrido.length - 1].saldoCorrido);
  });

  it('cuenta sin movimientos: todo en cero y al día', () => {
    const e = construirEstadoCuenta(prov, [], []);
    expect(e.totales).toEqual({ facturado: 0, pagado: 0, saldo: 0 });
    expect(lecturaSaldo('proveedor', e.totales.saldo).situacion).toBe('al_dia');
  });
});

describe('el portal y el Excel ya no muestran cruces', () => {
  it('el portal no lleva montoCruzado en ninguna fila', () => {
    const estado = construirEstadoCuenta(prov, [factura('1', 10)], [pago('a', 10)]);
    const filas = aEstadoCuentaPortal(estado).entradas;
    expect(filas.every(f => !('montoCruzado' in f))).toBe(true);
  });

  it('la columna Estado del Excel no habla de adelantos aplicados ni de notas aplicadas en parte', () => {
    expect(estadoEntrada({ tipo: 'adelanto', adelantoAplicado: 10, adelantoDisponible: 20 })).toBe('');
    expect(estadoEntrada({ tipo: 'nota_credito', notaAplicada: 4, notaDisponible: 6 })).toBe('');
    expect(estadoEntrada({ tipo: 'nota_credito', anulada: true, montoAnulado: 12 })).toContain('Anulada');
  });

  it('el Excel de un proveedor rotula Entró (facturas) / Salió (pagos y adelantos) y cierra con la lectura del saldo', () => {
    const e = construirEstadoCuenta(prov, [factura('1', 100)], [pago('a', 30)]);
    const hoja = hojaEstadoCuenta({ tipo: 'proveedor', nombreEntidad: 'Prov', filas: saldoCorrido(e.entradas), saldoFinal: 70, saldoActual: 70 });
    const cabecera = hoja.filas.find(f => f.some(c => c?.value === 'Saldo (USD)'))!.map(c => c?.value);
    expect(cabecera.slice(7, 9)).toEqual(['Entró (USD)', 'Salió (USD)']);
    const textos = JSON.stringify(hoja.filas);
    expect(textos).toContain('Le debemos');
    expect(textos).not.toContain('Cargo (USD)');
    expect(textos).not.toContain('Abono (USD)');
  });
});

describe('rótulos Entró / Salió según la cuenta (decisión de Julio: proveedor invertido)', () => {
  it('proveedor: la factura ENTRÓ y el pago/adelanto SALIÓ', () => {
    const r = etiquetasEntroSalio('proveedor');
    expect(r.colCargo).toBe('Entró (factura)');
    expect(r.colAbono).toBe('Salió (pago)');
    expect(etiquetaMovimiento('proveedor', 'adelanto')).toBe('Pago');
    expect([r.tituloCargo, r.tituloAbono]).toEqual(['Entró', 'Salió']);
  });

  it('cliente: la factura SALIÓ y el cobro/anticipo ENTRÓ', () => {
    const r = etiquetasEntroSalio('cliente');
    expect(r.colCargo).toBe('Salió (factura)');
    expect(r.colAbono).toBe('Entró (cobro)');
    expect(etiquetaMovimiento('cliente', 'adelanto')).toBe('Cobro');
  });

  it('el sentido de los rótulos no cambia ningún importe ni la lectura del saldo', () => {
    const facturas = [factura('1', 100)];
    const pagos = [pago('a', 30)];
    const p = construirEstadoCuenta(prov, facturas, pagos);
    expect(p.totales).toEqual({ facturado: 100, pagado: 30, saldo: 70 });
    expect(lecturaSaldo('proveedor', p.totales.saldo)).toEqual({ situacion: 'le_debemos', texto: 'Le debemos', monto: 70 });
    const c = construirEstadoCuenta(cli, facturas, pagos);
    expect(c.totales).toEqual(p.totales);
    expect(lecturaSaldo('cliente', c.totales.saldo)).toEqual({ situacion: 'nos_debe', texto: 'Nos debe', monto: 70 });
  });

  it('la ayuda del saldo no depende del sentido entró/salió', () => {
    expect(etiquetasEntroSalio('proveedor').ayudaSaldo).toBe(etiquetasEntroSalio('cliente').ayudaSaldo);
  });
});

describe('PDF del estado de cuenta (Telegram y portal): lectura con nombres', () => {
  it('proveedor con saldo positivo: Pronoia le debe; cliente con saldo positivo: el cliente debe a Pronoia', async () => {
    const { textoLecturaEstadoCuenta } = await import('../src/services/document-generator-financiero');
    const entidadProv = { id: 'p1', tipo: 'proveedor' as const, nombre: 'Fundición Ñandú' };
    const entidadCli = { id: 'c1', tipo: 'cliente' as const, nombre: 'Cliente Alfa' };
    expect(textoLecturaEstadoCuenta({ entidad: entidadProv, saldoActual: 80 })).toContain('Pronoia debe 80,00 USD a');
    expect(textoLecturaEstadoCuenta({ entidad: entidadCli, saldoActual: 120.5 })).toBe('Cliente Alfa debe 120,50 USD a Pronoia');
    expect(textoLecturaEstadoCuenta({ entidad: entidadCli, saldoActual: -5 })).toBe('Pronoia debe 5,00 USD a Cliente Alfa');
    expect(textoLecturaEstadoCuenta({ entidad: entidadCli, saldoActual: 0 })).toBe('Cuenta al día');
  });
});
