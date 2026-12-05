import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  registrarMovimiento: vi.fn(),
  crearTransferenciaMesa: vi.fn(),
  subirFotosLocal: vi.fn(),
}));
vi.mock('../../frontend/src/services/comision-bancaria-service', () => ({ registrarMovimiento: m.registrarMovimiento }));
vi.mock('../../frontend/src/services/transferencia-mesa-service', () => ({ crearTransferenciaMesa: m.crearTransferenciaMesa }));
vi.mock('../../frontend/src/services/storage-service', () => ({ subirComprobantePago: vi.fn() }));
vi.mock('../../frontend/src/lib/foto-picker', () => ({ subirFotosLocal: m.subirFotosLocal }));

import { enviarMovimiento, MENSAJE_COMPROBANTE_FALLIDO, MENSAJE_ERROR_INESPERADO, type EntradaEnvio } from '../../frontend/src/features/cochinito/formulario/enviar-movimiento';
import { FORMULARIO_MESA_VACIO } from '../../frontend/src/features/cochinito/transferencia-mesa';

const entrada = (extra: Partial<EntradaEnvio['datos']> = {}, mesaActiva = false): EntradaEnvio => ({
  datos: {
    tipo: 'egreso', bancaId: 'b1', bancaDestinoId: '', monto: 100.5, montoDestino: null, moneda: 'USD', descripcion: ' pago ',
    referencia: '', fecha: '2026-11-20', registradoPor: 'u1', entidadId: '', categoriaId: 'c1', llevaComision: undefined,
    clientRequestId: 'uuid-unico', ...extra,
  },
  comprobantes: [],
  mesa: { activa: mesaActiva, form: { ...FORMULARIO_MESA_VACIO, cambistaId: 'cambista-1' } },
  monedaDestino: 'USD',
});

beforeEach(() => {
  vi.clearAllMocks();
  m.subirFotosLocal.mockResolvedValue(['https://x/foto.jpg']);
  m.registrarMovimiento.mockResolvedValue({ movimiento: { id: 'mov-1' }, comision: null });
  m.crearTransferenciaMesa.mockResolvedValue({ transferencia: { id: 't-1' } });
});

describe('enviarMovimiento (sin mesa)', () => {
  it('registra UNA vez con el payload exacto: comprobantes subidos, descripción recortada, clientRequestId', async () => {
    const r = await enviarMovimiento(entrada());
    expect(r).toEqual({ ok: true, movimientoId: 'mov-1' });
    expect(m.registrarMovimiento).toHaveBeenCalledTimes(1);
    expect(m.registrarMovimiento).toHaveBeenCalledWith({
      tipo: 'egreso', bancaId: 'b1', bancaDestinoId: null, monto: 100.5, montoDestino: null, moneda: 'USD', descripcion: 'pago',
      referencia: '', fecha: '2026-11-20', registradoPor: 'u1', proveedorId: null, clienteId: null,
      comprobantes: ['https://x/foto.jpg'], categoriaId: 'c1', clientRequestId: 'uuid-unico',
    });
    expect(m.crearTransferenciaMesa).not.toHaveBeenCalled();
  });

  it('se puede guardar sin nota: la descripción vacía viaja vacía (el servidor la trata como opcional)', async () => {
    await enviarMovimiento(entrada({ descripcion: '   ' }));
    expect(m.registrarMovimiento.mock.calls[0]![0]).toMatchObject({ descripcion: '' });
  });

  it('una transferencia entre monedas distintas lleva ambos montos y la cuenta destino', async () => {
    await enviarMovimiento({ ...entrada({ tipo: 'transferencia', bancaDestinoId: 'b2', montoDestino: 3650, categoriaId: null }), monedaDestino: 'VES' });
    expect(m.registrarMovimiento.mock.calls[0]![0]).toMatchObject({ tipo: 'transferencia', bancaDestinoId: 'b2', monto: 100.5, montoDestino: 3650, moneda: 'USD', categoriaId: null });
  });

  it('la pregunta de comisión viaja solo si se ofreció (Sí y No)', async () => {
    await enviarMovimiento(entrada({ llevaComision: false }));
    expect(m.registrarMovimiento.mock.calls[0]![0]).toMatchObject({ llevaComision: false });
    await enviarMovimiento(entrada());
    expect('llevaComision' in m.registrarMovimiento.mock.calls[1]![0]).toBe(false);
  });

  it('si el comprobante no sube NO se registra nada', async () => {
    m.subirFotosLocal.mockResolvedValue(null);
    const r = await enviarMovimiento(entrada());
    expect(r).toMatchObject({ ok: false, error: MENSAJE_COMPROBANTE_FALLIDO, desconocido: false, subida: true });
    expect(m.registrarMovimiento).not.toHaveBeenCalled();
    expect(m.crearTransferenciaMesa).not.toHaveBeenCalled();
  });

  it('devuelve el motivo exacto del servidor (p. ej. saldo insuficiente con la comisión)', async () => {
    m.registrarMovimiento.mockResolvedValue({ error: 'Saldo insuficiente: el monto más la comisión...', desconocido: false });
    expect(await enviarMovimiento(entrada())).toMatchObject({ ok: false, error: 'Saldo insuficiente: el monto más la comisión...', desconocido: false });
  });

  it('pasa la advertencia del servidor (p. ej. sin auditoría) para mostrarla', async () => {
    m.registrarMovimiento.mockResolvedValue({ movimiento: { id: 'm' }, comision: null, advertencia: 'No se pudo auditar' });
    expect(await enviarMovimiento(entrada())).toEqual({ ok: true, advertencia: 'No se pudo auditar', movimientoId: 'm' });
  });

});

describe('enviarMovimiento (transferencia con mesa de cambio)', () => {
  it('usa la ruta de la mesa, con clientRequestId, y no la de movimientos', async () => {
    const r = await enviarMovimiento({ ...entrada({ tipo: 'transferencia', bancaDestinoId: 'b2', montoDestino: 3650, categoriaId: null }, true), monedaDestino: 'VES' });
    expect(r).toEqual({ ok: true });
    expect(m.crearTransferenciaMesa).toHaveBeenCalledTimes(1);
    expect(m.registrarMovimiento).not.toHaveBeenCalled();
    expect(m.crearTransferenciaMesa.mock.calls[0]![0]).toMatchObject({
      clientRequestId: 'uuid-unico', cambistaId: 'cambista-1', bancaId: 'b1', bancaDestinoId: 'b2', monto: 100.5, montoDestino: 3650,
      comprobantes: ['https://x/foto.jpg'], fecha: '2026-11-20',
    });
  });

  it('el error de la mesa se devuelve tal cual', async () => {
    m.crearTransferenciaMesa.mockResolvedValue({ error: 'Cambista inactivo', desconocido: false });
    expect(await enviarMovimiento(entrada({ tipo: 'transferencia', bancaDestinoId: 'b2' }, true))).toMatchObject({ ok: false, error: 'Cambista inactivo', desconocido: false });
  });

  it('con mesa activa pero tipo egreso (mesa olvidada al cambiar de pestaña) NO usa la mesa', async () => {
    await enviarMovimiento(entrada({ tipo: 'egreso' }, true));
    expect(m.crearTransferenciaMesa).not.toHaveBeenCalled();
    expect(m.registrarMovimiento).toHaveBeenCalledTimes(1);
  });
});

describe('fallos: definitivo, desconocido y excepciones (el envío nunca lanza)', () => {
  it('la subida de fotos que RECHAZA no lanza, no envía nada y es un fallo definitivo (no se creó)', async () => {
    m.subirFotosLocal.mockRejectedValue(new Error('sin red al subir'));
    const r = await enviarMovimiento(entrada());
    expect(r).toMatchObject({ ok: false, error: MENSAJE_COMPROBANTE_FALLIDO, desconocido: false, subida: true });
    expect(m.registrarMovimiento).not.toHaveBeenCalled();
  });

  it('una excepción durante el envío es resultado DESCONOCIDO (pudo llegar al servidor)', async () => {
    m.registrarMovimiento.mockRejectedValue(new Error('boom'));
    const r = await enviarMovimiento(entrada());
    expect(r).toMatchObject({ ok: false, desconocido: true });
    expect(r.ok === false && r.error).toBe(MENSAJE_ERROR_INESPERADO);
  });

  it('una excepción en la ruta de la mesa también es desconocida', async () => {
    m.crearTransferenciaMesa.mockRejectedValue(new Error('boom'));
    expect(await enviarMovimiento(entrada({ tipo: 'transferencia', bancaDestinoId: 'b2' }, true))).toMatchObject({ ok: false, desconocido: true });
  });

  it('sin red / 5xx (desconocido) y rechazo 4xx (definitivo) se distinguen y viajan tal cual', async () => {
    m.registrarMovimiento.mockResolvedValueOnce({ error: 'Failed to fetch', desconocido: true });
    expect(await enviarMovimiento(entrada())).toMatchObject({ ok: false, desconocido: true });
    m.registrarMovimiento.mockResolvedValueOnce({ error: 'Saldo insuficiente', desconocido: false });
    expect(await enviarMovimiento(entrada())).toMatchObject({ ok: false, desconocido: false });
  });

  it('el fallo trae el código HTTP y las URLs ya subidas (para reutilizarlas en el reintento)', async () => {
    m.registrarMovimiento.mockResolvedValueOnce({ error: 'Token vencido', desconocido: false, status: 401 });
    expect(await enviarMovimiento(entrada())).toEqual({ ok: false, error: 'Token vencido', desconocido: false, status: 401, urls: ['https://x/foto.jpg'] });
  });

  it('el fallo de subida se marca como tal (nada salió) y no trae código', async () => {
    m.subirFotosLocal.mockResolvedValue(null);
    expect(await enviarMovimiento(entrada())).toEqual({ ok: false, error: MENSAJE_COMPROBANTE_FALLIDO, desconocido: false, subida: true });
  });

  it('con URLs previas (reintento tras una duda) NO vuelve a subir y manda EXACTAMENTE esas URLs con el mismo id', async () => {
    await enviarMovimiento({ ...entrada(), urlsPrevias: ['https://x/primera-vez.jpg'] });
    expect(m.subirFotosLocal).not.toHaveBeenCalled();
    expect(m.registrarMovimiento.mock.calls[0]![0]).toMatchObject({ comprobantes: ['https://x/primera-vez.jpg'], clientRequestId: 'uuid-unico' });
  });

  it('con URLs previas vacías (sin fotos) tampoco sube nada', async () => {
    await enviarMovimiento({ ...entrada(), urlsPrevias: [] });
    expect(m.subirFotosLocal).not.toHaveBeenCalled();
    expect(m.registrarMovimiento.mock.calls[0]![0]).toMatchObject({ comprobantes: [] });
  });

  it('en la ruta de la mesa también reutiliza las URLs previas y el mismo id', async () => {
    await enviarMovimiento({ ...entrada({ tipo: 'transferencia', bancaDestinoId: 'b2' }, true), urlsPrevias: ['https://x/primera-vez.jpg'] });
    expect(m.subirFotosLocal).not.toHaveBeenCalled();
    expect(m.crearTransferenciaMesa.mock.calls[0]![0]).toMatchObject({ comprobantes: ['https://x/primera-vez.jpg'], clientRequestId: 'uuid-unico' });
  });
});

describe('reintento en duda con la tasa refrescada: mismo cuerpo, mismo id, mismas URLs', () => {
  it('el segundo envío es idéntico al primero aunque el cálculo actual dé otro monto destino', async () => {
    const { cuerpoParaEnviar, estadoInicialIntento, transicionIntento } = await import('../../frontend/src/features/cochinito/formulario/intentos-logica');
    const { datos, mesa, monedaDestino } = entrada({ tipo: 'transferencia', bancaDestinoId: 'b2', montoDestino: 3650, categoriaId: null });
    const primero = { datos, mesa, monedaDestino };
    m.registrarMovimiento.mockResolvedValueOnce({ error: 'Failed to fetch', desconocido: true });
    const r1 = await enviarMovimiento({ ...primero, comprobantes: [], urlsPrevias: null });
    expect(r1).toMatchObject({ ok: false, desconocido: true, urls: ['https://x/foto.jpg'] });

    let estado = transicionIntento(estadoInicialIntento('uuid-unico'), { tipo: 'iniciar' }, () => 'otro');
    estado = transicionIntento(estado, { tipo: 'desconocido', urls: ['https://x/foto.jpg'], cuerpo: primero }, () => 'otro');
    // Entre intentos la tasa se refresca: el cuerpo recalculado traería otro monto destino y otra comisión.
    const recalculado = { ...primero, datos: { ...datos, montoDestino: 3712.5, llevaComision: true } };
    const cuerpo = cuerpoParaEnviar(estado, recalculado);
    await enviarMovimiento({ ...cuerpo, comprobantes: [], urlsPrevias: estado.urls });

    expect(m.registrarMovimiento).toHaveBeenCalledTimes(2);
    expect(m.registrarMovimiento.mock.calls[1]![0]).toEqual(m.registrarMovimiento.mock.calls[0]![0]);
    expect(m.subirFotosLocal).toHaveBeenCalledTimes(1);
  });
});
