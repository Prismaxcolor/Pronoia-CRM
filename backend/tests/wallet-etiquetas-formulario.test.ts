import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * La persona del movimiento en el formulario "+": la etiqueta se asigna DESPUÉS de guardar, nunca cambia el payload del
 * movimiento y un fallo suyo no toca ni reintenta la creación. Se compara contra el payload de caracterización existente.
 */
const m = vi.hoisted(() => ({ registrarMovimiento: vi.fn(), crearTransferenciaMesa: vi.fn(), subirFotosLocal: vi.fn() }));
vi.mock('../../frontend/src/services/comision-bancaria-service', () => ({ registrarMovimiento: m.registrarMovimiento }));
vi.mock('../../frontend/src/services/transferencia-mesa-service', () => ({ crearTransferenciaMesa: m.crearTransferenciaMesa }));
vi.mock('../../frontend/src/services/storage-service', () => ({ subirComprobantePago: vi.fn() }));
vi.mock('../../frontend/src/lib/foto-picker', () => ({ subirFotosLocal: m.subirFotosLocal }));

import { enviarMovimiento, type EntradaEnvio } from '../../frontend/src/features/cochinito/formulario/enviar-movimiento';
import { payloadMovimiento } from '../../frontend/src/features/cochinito/formulario/movimiento-logica';
import { ejecutarSinFallar } from '../../frontend/src/features/cochinito/formulario/intentos-logica';
import { FORMULARIO_MESA_VACIO } from '../../frontend/src/features/cochinito/transferencia-mesa';
import {
  asignarTrasGuardar, MENSAJE_ETIQUETA_FALLIDA, cuerpoAsignacion, elegirNoAplica, elegirPrincipal, elegirSecundaria, hayEleccion, parametrosSugerencia,
  quitarSecundaria, resumenEleccion, SIN_ELECCION,
} from '../../frontend/src/features/cochinito/formulario/persona-logica';

const OSCAR = { entidadId: 'e1', nombre: 'Óscar' };
const IE = { entidadId: 'e2', nombre: 'IE' };

describe('elección de persona', () => {
  it('sin elegir no hay cuerpo ni elección', () => {
    expect(hayEleccion(SIN_ELECCION)).toBe(false);
    expect(cuerpoAsignacion(SIN_ELECCION)).toBeNull();
    expect(resumenEleccion(SIN_ELECCION)).toBe('Sin elegir');
  });
  it('principal sola, con secundaria y "No aplica" arman el cuerpo del servidor', () => {
    const una = elegirPrincipal(SIN_ELECCION, OSCAR);
    expect(cuerpoAsignacion(una)).toEqual({ principal: { entidadId: 'e1' } });
    const dos = elegirSecundaria(una, IE);
    expect(cuerpoAsignacion(dos)).toEqual({ principal: { entidadId: 'e1' }, secundaria: { entidadId: 'e2' } });
    expect(resumenEleccion(dos)).toBe('Óscar y IE');
    expect(cuerpoAsignacion(elegirNoAplica())).toEqual({ principal: { noAplica: true } });
    expect(resumenEleccion(elegirNoAplica())).toBe('No aplica');
  });
  it('la secundaria exige principal real y distinta; "No aplica" no lleva segunda', () => {
    expect(elegirSecundaria(SIN_ELECCION, IE)).toBe(SIN_ELECCION);
    expect(elegirSecundaria(elegirNoAplica(), IE).secundaria).toBeNull();
    expect(elegirSecundaria(elegirPrincipal(SIN_ELECCION, OSCAR), OSCAR).secundaria).toBeNull();
  });
  it('cambiar la principal a la misma persona que la secundaria quita la secundaria; no muta', () => {
    const dos = elegirSecundaria(elegirPrincipal(SIN_ELECCION, OSCAR), IE);
    const cambiada = elegirPrincipal(dos, IE);
    expect(cambiada.secundaria).toBeNull();
    expect(dos.secundaria).toEqual(IE);
    expect(quitarSecundaria(dos).secundaria).toBeNull();
    expect(dos.secundaria).toEqual(IE);
  });
  it('elegir "No aplica" descarta una segunda persona previa', () => {
    const dos = elegirSecundaria(elegirPrincipal(SIN_ELECCION, OSCAR), IE);
    expect(dos.secundaria).not.toBeNull();
    expect(elegirNoAplica().secundaria).toBeNull();
  });
});

describe('sugerencias para el borrador', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  it('arma solo lo que hay, con ids bien formados y la nota recortada', () => {
    expect(parametrosSugerencia({ tipo: 'egreso', descripcion: '  gasolina ZNA  ', categoriaId: ID, bancaId: ID, proveedorId: 'no-uuid' }))
      .toEqual({ tipo: 'egreso', descripcion: 'gasolina ZNA', categoriaId: ID, bancaOrigenId: ID });
  });
  it('la cuenta destino solo cuenta en transferencias', () => {
    expect(parametrosSugerencia({ tipo: 'egreso', descripcion: '', bancaDestinoId: ID })).toEqual({ tipo: 'egreso' });
    expect(parametrosSugerencia({ tipo: 'transferencia', descripcion: '', bancaDestinoId: ID })).toEqual({ tipo: 'transferencia', bancaDestinoId: ID });
  });
  it('acota la nota a 500 caracteres', () => {
    expect(parametrosSugerencia({ tipo: 'egreso', descripcion: 'x'.repeat(900) }).descripcion).toHaveLength(500);
  });
});

describe('asignar DESPUÉS de guardar', () => {
  it('sin elección o sin id del movimiento no llama al servidor', async () => {
    const asignar = vi.fn();
    expect(await asignarTrasGuardar('mov-1', SIN_ELECCION, asignar)).toBe('sin_eleccion');
    expect(await asignarTrasGuardar(undefined, elegirNoAplica(), asignar)).toBe('sin_eleccion');
    expect(asignar).not.toHaveBeenCalled();
  });
  it('con elección llama UNA vez con el id del movimiento y el cuerpo', async () => {
    const asignar = vi.fn().mockResolvedValue({ ok: true });
    expect(await asignarTrasGuardar('mov-1', elegirPrincipal(SIN_ELECCION, OSCAR), asignar)).toBe('ok');
    expect(asignar).toHaveBeenCalledTimes(1);
    expect(asignar).toHaveBeenCalledWith('mov-1', { principal: { entidadId: 'e1' } });
  });
  it('un rechazo del servidor o una excepción dan "fallo" y NUNCA lanzan', async () => {
    expect(await asignarTrasGuardar('mov-1', elegirNoAplica(), vi.fn().mockResolvedValue({ error: 'x' }))).toBe('fallo');
    expect(await asignarTrasGuardar('mov-1', elegirNoAplica(), vi.fn().mockRejectedValue(new Error('red')))).toBe('fallo');
  });
});

const entrada = (): EntradaEnvio => ({
  datos: {
    tipo: 'egreso', bancaId: 'b1', bancaDestinoId: '', monto: 100.5, montoDestino: null, moneda: 'USD', descripcion: ' pago ',
    referencia: '', fecha: '2026-11-20', registradoPor: 'u1', entidadId: '', categoriaId: 'c1', llevaComision: undefined,
    clientRequestId: 'uuid-unico',
  },
  comprobantes: [],
  mesa: { activa: false, form: { ...FORMULARIO_MESA_VACIO, cambistaId: 'cambista-1' } },
  monedaDestino: 'USD',
});

describe('la etiqueta no altera el movimiento (comparado con la caracterización del formulario)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.subirFotosLocal.mockResolvedValue([]);
    m.registrarMovimiento.mockResolvedValue({ movimiento: { id: 'mov-1' }, comision: null });
  });
  it('el payload enviado es EXACTAMENTE el de siempre: sin campos de persona', async () => {
    const r = await enviarMovimiento(entrada());
    expect(r).toEqual({ ok: true, movimientoId: 'mov-1' });
    const esperado = {
      tipo: 'egreso', bancaId: 'b1', bancaDestinoId: null, monto: 100.5, montoDestino: null, moneda: 'USD', descripcion: 'pago',
      referencia: '', fecha: '2026-11-20', registradoPor: 'u1', proveedorId: null, clienteId: null,
      comprobantes: [], categoriaId: 'c1', clientRequestId: 'uuid-unico',
    };
    expect(m.registrarMovimiento).toHaveBeenCalledWith(esperado);
    expect(Object.keys(payloadMovimiento({ ...entrada().datos, comprobantes: [] })).sort()).toEqual(Object.keys(esperado).sort());
    expect(JSON.stringify(m.registrarMovimiento.mock.calls[0]![0])).not.toMatch(/entidad|persona/i);
  });
  it('si la etiqueta falla después, el movimiento no se reenvía: una sola creación', async () => {
    const r = await enviarMovimiento(entrada());
    const falla = vi.fn().mockRejectedValue(new Error('503'));
    const id = r.ok ? r.movimientoId : undefined;
    expect(await asignarTrasGuardar(id, elegirPrincipal(SIN_ELECCION, OSCAR), falla)).toBe('fallo');
    expect(m.registrarMovimiento).toHaveBeenCalledTimes(1);
  });
  it('mesa de cambio: si el servidor devuelve el movimiento, su id viaja para etiquetar y el envío no cambia', async () => {
    m.crearTransferenciaMesa.mockResolvedValue({ transferencia: { movimiento: { id: 'mov-mesa' } } });
    const base = entrada();
    const e: EntradaEnvio = {
      ...base, mesa: { activa: true, form: { ...FORMULARIO_MESA_VACIO, cambistaId: 'c' } },
      datos: { ...base.datos, tipo: 'transferencia', bancaDestinoId: 'b2' },
    };
    expect(await enviarMovimiento(e)).toEqual({ ok: true, movimientoId: 'mov-mesa' });
    expect(m.crearTransferenciaMesa).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(m.crearTransferenciaMesa.mock.calls[0]![0])).not.toMatch(/entidad|persona/i);
  });
  it('etiquetar dentro de los efectos del éxito: si falla (rechazo o excepción) no frena ni al aviso ni al cierre', async () => {
    const efectos: string[] = [];
    const avisos: string[] = [];
    const asignarQueFalla = vi.fn().mockRejectedValue(new Error('503'));
    const etiquetar = (id: string | undefined) => {
      void asignarTrasGuardar(id, elegirPrincipal(SIN_ELECCION, OSCAR), asignarQueFalla).then(r => { if (r === 'fallo') avisos.push(MENSAJE_ETIQUETA_FALLIDA); });
    };
    ejecutarSinFallar([
      () => efectos.push('exito'),
      () => etiquetar('mov-1'),
      () => { throw new Error('la etiqueta lanzó de forma síncrona'); },
      () => efectos.push('onCreado'),
    ]);
    await new Promise(r => setTimeout(r, 0));
    expect(efectos).toEqual(['exito', 'onCreado']);
    expect(avisos).toEqual([MENSAJE_ETIQUETA_FALLIDA]);
    expect(m.registrarMovimiento).not.toHaveBeenCalled();
  });
  it('si el servidor no devuelve el movimiento (mesa de cambio) el envío queda igual y la etiqueta se omite', async () => {
    m.crearTransferenciaMesa.mockResolvedValue({ transferencia: { id: 't-1' } });
    const base = entrada();
    const e: EntradaEnvio = {
      ...base, mesa: { activa: true, form: { ...FORMULARIO_MESA_VACIO, cambistaId: 'c' } },
      datos: { ...base.datos, tipo: 'transferencia', bancaDestinoId: 'b2' },
    };
    expect(await enviarMovimiento(e)).toEqual({ ok: true });
  });
});
