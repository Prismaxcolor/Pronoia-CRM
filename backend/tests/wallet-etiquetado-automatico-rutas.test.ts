import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Cableado del etiquetado automático en las rutas que CREAN dinero: corre tras responder, solo si no es una repetición,
 * y NADA de lo que le pase (excepción, motor colgado, migración sin aplicar, interruptor) cambia estado ni respuesta.
 */

const usuarios: Record<string, { rol: string; permisos: Array<{ recurso: string; accion: string }> | null; activo: boolean }> = {};

vi.mock('../src/config/supabase.js', () => ({
  supabaseAdmin: {
    from: (tabla: string) => {
      let id: string | null = null;
      const b: Record<string, unknown> = {
        select: () => b,
        eq: (_c: string, v: string) => { id = v; return b; },
        maybeSingle: async () => ({ data: tabla === 'users' && id ? usuarios[id] ?? null : null, error: null }),
      };
      return b;
    },
    rpc: async () => ({ data: null, error: null }),
  },
}));
vi.mock('../src/services/auth-service.js', () => ({
  verificarToken: (token: string) => {
    if (!usuarios[token]) throw new Error('token inválido');
    return { sub: token, email: `${token}@x.test`, rol: usuarios[token].rol };
  },
}));
vi.mock('../src/services/edicion-autorizada-service.js', () => ({
  esSuperadminEnBd: async (id: string) => usuarios[id]?.rol === 'superadmin' && usuarios[id]?.activo === true,
  obtenerUsuarioVigente: async (id: string) => (usuarios[id] ? { rol: usuarios[id].rol, activo: usuarios[id].activo } : null),
}));

const s = vi.hoisted(() => ({
  crearTransferenciaMesa: vi.fn(), registrarMovimiento: vi.fn(), registrarPago: vi.fn(), registrarPagoMultiple: vi.fn(),
  registrarCobroMultiple: vi.fn(), reevaluar: vi.fn(),
}));
const guardadas = vi.hoisted(() => new Map<string, unknown>());

vi.mock('../src/services/idempotencia-service.js', () => ({
  ejecutarIdempotente: async (id: string, _tipo: string, _u: string, fn: () => Promise<unknown>) => {
    if (guardadas.has(id)) return { resultado: guardadas.get(id), repetida: true };
    const resultado = await fn();
    if (!(resultado && typeof resultado === 'object' && 'error' in resultado)) guardadas.set(id, resultado);
    return { resultado, repetida: false };
  },
  responderErrorIdempotencia: () => false,
}));
vi.mock('../src/services/banca-acceso-service.js', () => ({
  accesoBancas: async () => ({ ver: null, editar: null }), bancasPermitidas: async () => null, idsBancasDeMovimiento: async () => [],
  idsBancasDeGrupo: async () => [], concederBancaAUsuario: vi.fn(), listarBancasDeUsuario: vi.fn(), reemplazarBancasDeUsuario: vi.fn(),
}));
vi.mock('../src/services/transferencia-mesa-service.js', () => ({ crearTransferenciaMesa: s.crearTransferenciaMesa, completarTransferenciaMesa: vi.fn() }));
vi.mock('../src/services/movimiento-comision-service.js', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()), registrarMovimiento: s.registrarMovimiento, comisionBancariaDisponible: vi.fn(async () => true),
}));
vi.mock('../src/services/pago-service.js', () => ({ registrarPago: s.registrarPago, registrarPagoMultiple: s.registrarPagoMultiple }));
vi.mock('../src/services/cobro-service.js', () => ({ registrarCobroMultiple: s.registrarCobroMultiple }));
vi.mock('../src/services/pagos-pasos-service.js', () => ({ reintentarPasosPendientes: vi.fn() }));
vi.mock('../src/services/categoria-service.js', () => ({
  validarCategoriaDeMovimiento: vi.fn(async () => null), aplicarCategoriaSiFalta: vi.fn(async (r: unknown) => r),
}));
vi.mock('../src/services/banca-service.js', () => ({
  listarBancas: vi.fn(), listarMovimientos: vi.fn(), crearBanca: vi.fn(), actualizarBanca: vi.fn(), archivarBanca: vi.fn(),
  desarchivarBanca: vi.fn(), obtenerDetalleMovimiento: vi.fn(), leerTelegramChatIdBanca: vi.fn(),
}));
vi.mock('../src/services/movimiento-edicion-service.js', () => ({ anularMovimientoBanca: vi.fn(), editarMovimientoBanca: vi.fn() }));
vi.mock('../src/services/entidades-etiquetado-service.js', () => ({ reevaluarMovimientos: (...a: unknown[]) => s.reevaluar(...a) }));
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, clienteIp: () => '127.0.0.1' }));

const { default: mesaRouter } = await import('../src/routes/transferencia-mesa.js');
const { default: cochinitoRouter } = await import('../src/routes/cochinito.js');
const { default: pagosRouter } = await import('../src/routes/pagos.js');
const { default: cobrosRouter } = await import('../src/routes/cobros.js');
const { reiniciarEstadoEtiquetadoAutomatico } = await import('../src/services/entidades-etiquetado-auto.js');
const { MENSAJE_ENTIDADES_PENDIENTE } = await import('../src/services/entidades-wallet-datos.js');

const ID = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const [CAMB, BANCA, DEST, REQ, MOV, COM, PROV, FACT] = [ID(1), ID(2), ID(3), ID(4), ID(5), ID(6), ID(7), ID(8)];

let servidor: Server;
let base = '';

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/cochinito', mesaRouter);
  app.use('/api/cochinito', cochinitoRouter);
  app.use('/api/pagos', pagosRouter);
  app.use('/api/cobros', cobrosRouter);
  await new Promise<void>(resolve => { servidor = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
afterAll(() => { servidor.close(); });

beforeEach(() => {
  guardadas.clear();
  for (const m of [s.crearTransferenciaMesa, s.registrarMovimiento, s.registrarPago, s.registrarPagoMultiple, s.registrarCobroMultiple, s.reevaluar]) m.mockReset();
  s.reevaluar.mockResolvedValue({ asignadas: 1, sugeridas: 0, preguntar: 0, omitidas: 0, fallidas: 0 });
  usuarios.root = { rol: 'superadmin', permisos: null, activo: true };
  delete process.env.ETIQUETADO_AUTOMATICO;
  reiniciarEstadoEtiquetadoAutomatico();
});
afterEach(() => { delete process.env.ETIQUETADO_AUTOMATICO; });

async function post(ruta: string, body: unknown) {
  const res = await fetch(`${base}${ruta}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer root' }, body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> | null };
}
const idsEvaluados = (): string[] => (s.reevaluar.mock.calls[0]?.[1] as string[] | undefined) ?? [];
const esperarMotor = () => vi.waitFor(() => expect(s.reevaluar).toHaveBeenCalled());
/** Deja correr el trabajo en segundo plano para comprobar que NO llamó al motor. */
const dejarCorrer = () => new Promise(r => setTimeout(r, 30));

const movimiento = { tipo: 'egreso', bancaId: BANCA, categoriaId: '11111111-1111-4111-8111-111111111111', monto: 10, moneda: 'VES', fecha: '2026-10-11', llevaComision: true };
const registrado = { movimiento: { id: MOV, tipo: 'egreso' }, comision: { monto: 14, movimientoId: COM } };
const mesa = { cambistaId: CAMB, bancaId: BANCA, bancaDestinoId: DEST, monto: 100, fecha: '2026-10-11' };
const mesaCreada = { transferencia: { movimiento: { id: MOV }, asientoId: 'a-1' } };
const pagoSimple = { proveedorId: PROV, bancaId: BANCA, monto: 100, moneda: 'USD', montoUsd: 100, fecha: '2026-10-16' };
const pagoMulti = {
  proveedorId: PROV, bancas: [{ bancaId: BANCA, monto: 100, moneda: 'USD', montoUsd: 100 }], montoUsd: 100,
  fecha: '2026-10-16', items: [{ tipo: 'factura', id: FACT, montoUsd: 100 }],
};
const cobroMulti = { ...pagoMulti, proveedorId: undefined, clienteId: PROV };

describe('POST /api/cochinito/movimientos', () => {
  it('tras crear, etiqueta el movimiento y su comisión; la respuesta es la de siempre', async () => {
    s.registrarMovimiento.mockResolvedValue(registrado);
    const r = await post('/api/cochinito/movimientos', movimiento);
    expect(r.status).toBe(201);
    expect(r.json).toEqual(registrado);
    await esperarMotor();
    expect(idsEvaluados()).toEqual([MOV, COM]);
  });
  it('un reintento idempotente (repetida) no vuelve a etiquetar', async () => {
    s.registrarMovimiento.mockResolvedValue(registrado);
    await post('/api/cochinito/movimientos', { ...movimiento, clientRequestId: REQ });
    await esperarMotor();
    const b = await post('/api/cochinito/movimientos', { ...movimiento, clientRequestId: REQ });
    await dejarCorrer();
    expect(b.status).toBe(200);
    expect(b.json).toMatchObject({ repetida: true });
    expect(s.reevaluar).toHaveBeenCalledTimes(1);
  });
  it('si la creación falla (error de negocio) no se etiqueta nada', async () => {
    s.registrarMovimiento.mockResolvedValue({ error: 'Saldo insuficiente', codigo: 409 });
    const r = await post('/api/cochinito/movimientos', movimiento);
    await dejarCorrer();
    expect(r).toMatchObject({ status: 409, json: { error: 'Saldo insuficiente' } });
    expect(s.reevaluar).not.toHaveBeenCalled();
  });
  it.each([
    ['el motor lanza una excepción', () => s.reevaluar.mockRejectedValue(new Error('boom'))],
    ['el motor devuelve un fallo', () => s.reevaluar.mockResolvedValue({ error: 'x', codigo: 500 })],
    ['la tabla no existe (migración sin aplicar)', () => s.reevaluar.mockResolvedValue({ error: MENSAJE_ENTIDADES_PENDIENTE, codigo: 503 })],
    ['el motor nunca responde', () => s.reevaluar.mockReturnValue(new Promise(() => undefined))],
  ])('si %s, la respuesta de crear es idéntica y con el mismo estado', async (_nombre, preparar) => {
    s.registrarMovimiento.mockResolvedValue(registrado);
    preparar();
    const t0 = Date.now();
    const r = await post('/api/cochinito/movimientos', movimiento);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(r.status).toBe(201);
    expect(r.json).toEqual(registrado);
    await esperarMotor();
  });
  it('con ETIQUETADO_AUTOMATICO=off no se invoca el motor y la respuesta es la misma', async () => {
    process.env.ETIQUETADO_AUTOMATICO = 'off';
    s.registrarMovimiento.mockResolvedValue(registrado);
    const r = await post('/api/cochinito/movimientos', movimiento);
    await dejarCorrer();
    expect(r.status).toBe(201);
    expect(r.json).toEqual(registrado);
    expect(s.reevaluar).not.toHaveBeenCalled();
  });
});

describe('otros caminos de creación', () => {
  it('mesa de cambio: etiqueta la transferencia (una vez, no en la repetición)', async () => {
    s.crearTransferenciaMesa.mockResolvedValue(mesaCreada);
    const a = await post('/api/cochinito/movimientos/mesa-cambio', { ...mesa, clientRequestId: REQ });
    await esperarMotor();
    const b = await post('/api/cochinito/movimientos/mesa-cambio', { ...mesa, clientRequestId: REQ });
    await dejarCorrer();
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(idsEvaluados()).toEqual([MOV]);
    expect(s.reevaluar).toHaveBeenCalledTimes(1);
  });
  it('pago a proveedor: etiqueta el pago y su comisión', async () => {
    s.registrarPago.mockResolvedValue({ movimientoId: MOV, comision: { bancaId: BANCA, movimientoId: COM, monto: 1 } });
    const r = await post('/api/pagos', pagoSimple);
    expect(r.status).toBe(201);
    await esperarMotor();
    expect(idsEvaluados()).toEqual([MOV, COM]);
  });
  it('pago múltiple y cobro múltiple: etiquetan sus movimientos (y las comisiones del pago)', async () => {
    s.registrarPagoMultiple.mockResolvedValue({ movimientoIds: [MOV], movimientoPrincipalId: MOV, grupoId: REQ, comisiones: [{ bancaId: BANCA, movimientoId: COM, monto: 1 }] });
    expect((await post('/api/pagos/multiple', pagoMulti)).status).toBe(201);
    await esperarMotor();
    expect(idsEvaluados()).toEqual([MOV, COM]);
    s.reevaluar.mockClear();
    s.registrarCobroMultiple.mockResolvedValue({ movimientoIds: [MOV, DEST], movimientoPrincipalId: MOV, grupoId: REQ });
    expect((await post('/api/cobros/multiple', cobroMulti)).status).toBe(201);
    await esperarMotor();
    expect(idsEvaluados()).toEqual([MOV, DEST]);
  });
  it('un resultado con forma inesperada no rompe la respuesta ya enviada', async () => {
    s.registrarPagoMultiple.mockResolvedValue({ grupoId: REQ });
    const r = await post('/api/pagos/multiple', pagoMulti);
    await dejarCorrer();
    expect(r.status).toBe(201);
    expect(s.reevaluar).not.toHaveBeenCalled();
  });
});
