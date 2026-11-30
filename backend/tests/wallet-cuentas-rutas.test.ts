import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Rutas de T8 (TOCA DINERO y PERMISOS): POST /bancas/:id/ajustar-saldo (permiso de crear, acceso de edición a la cuenta,
 * idempotencia ligada a la cuenta, validación) y PUT /bancas/orden (permiso de editar + acceso a las cuentas indicadas).
 * Los servicios, la BD y la idempotencia están simulados: aquí se prueba el cableado.
 */

const usuarios: Record<string, { rol: string; permisos: Array<{ recurso: string; accion: string }> | null; activo: boolean }> = {};
const acceso = vi.hoisted(() => ({ valor: { ver: null, editar: null } as { ver: Set<string> | null; editar: Set<string> | null } }));
const s = vi.hoisted(() => ({ ajustarSaldoBanca: vi.fn(), guardarOrdenCuentas: vi.fn() }));
const guardadas = vi.hoisted(() => new Map<string, unknown>());
const tiposUsados = vi.hoisted(() => [] as string[]);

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
vi.mock('../src/services/idempotencia-service.js', () => ({
  ejecutarIdempotente: async (id: string, tipo: string, _u: string, fn: () => Promise<unknown>) => {
    tiposUsados.push(tipo);
    if (guardadas.has(id)) return { resultado: guardadas.get(id), repetida: true };
    const resultado = await fn();
    if (!(resultado && typeof resultado === 'object' && 'error' in resultado)) guardadas.set(id, resultado);
    return { resultado, repetida: false };
  },
  responderErrorIdempotencia: () => false,
}));
vi.mock('../src/services/banca-acceso-service.js', () => ({
  accesoBancas: async () => acceso.valor,
  bancasPermitidas: async () => acceso.valor.ver,
  idsBancasDeMovimiento: async () => [],
  concederBancaAUsuario: vi.fn(),
  listarBancasDeUsuario: vi.fn(),
  reemplazarBancasDeUsuario: vi.fn(),
}));
const limite = vi.hoisted(() => ({ real: false }));
vi.mock('../src/middlewares/rate-limit.js', async importOriginal => {
  const original = await importOriginal<typeof import('../src/middlewares/rate-limit.js')>();
  return {
    ...original,
    // Los tests de ritmo activan el limitador real; el resto de pruebas lo deja pasar.
    ajusteSaldoLimiter: (req: express.Request, res: express.Response, next: express.NextFunction) => (limite.real ? original.ajusteSaldoLimiter(req, res, next) : next()),
  };
});
vi.mock('../src/services/ajuste-saldo-service.js', () => ({ ajustarSaldoBanca: s.ajustarSaldoBanca }));
vi.mock('../src/services/orden-cuentas-service.js', () => ({ guardarOrdenCuentas: s.guardarOrdenCuentas }));
vi.mock('../src/services/movimiento-comision-service.js', () => ({ registrarMovimiento: vi.fn(), comisionBancariaDisponible: vi.fn(async () => true) }));
vi.mock('../src/services/categoria-service.js', () => ({
  validarCategoriaDeMovimiento: vi.fn(async () => null),
  aplicarCategoriaSiFalta: vi.fn(async (r: unknown) => r),
}));
vi.mock('../src/services/banca-service.js', () => ({
  listarBancas: vi.fn(), listarMovimientos: vi.fn(), crearBanca: vi.fn(), actualizarBanca: vi.fn(), archivarBanca: vi.fn(),
  desarchivarBanca: vi.fn(), obtenerDetalleMovimiento: vi.fn(), leerTelegramChatIdBanca: vi.fn(),
}));
vi.mock('../src/services/movimiento-edicion-service.js', () => ({ anularMovimientoBanca: vi.fn(), editarMovimientoBanca: vi.fn() }));
vi.mock('../src/utils/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  clienteIp: () => '127.0.0.1',
}));

const { default: cochinitoRouter } = await import('../src/routes/cochinito.js');

const B1 = '11111111-1111-4111-8111-111111111111';
const B2 = '22222222-2222-4222-8222-222222222222';
const B3 = '33333333-3333-4333-8333-333333333333';
const REQ = '44444444-4444-4444-8444-444444444444';
const cuerpo = { saldoObjetivo: 150, saldoActual: 100, motivo: 'conteo de caja' };
const resultadoOk = { movimiento: { id: 'm-1' }, saldoAnterior: 100, saldoResultante: 150, saldoObjetivo: 150 };

let servidor: Server;
let base = '';

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/cochinito', cochinitoRouter);
  await new Promise<void>(resolve => { servidor = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
afterAll(() => { servidor.close(); });

beforeEach(() => {
  guardadas.clear();
  tiposUsados.length = 0;
  s.ajustarSaldoBanca.mockReset().mockResolvedValue(resultadoOk);
  s.guardarOrdenCuentas.mockReset().mockResolvedValue({ ids: [B2, B1] });
  acceso.valor = { ver: null, editar: null };
  usuarios.root = { rol: 'superadmin', permisos: null, activo: true };
  usuarios.cajero = { rol: 'operador', permisos: [{ recurso: 'cochinito', accion: 'ver' }, { recurso: 'cochinito', accion: 'crear' }, { recurso: 'cochinito', accion: 'editar' }], activo: true };
  usuarios.admin = { rol: 'administracion', permisos: [{ recurso: 'cochinito', accion: 'ver' }, { recurso: 'cochinito', accion: 'crear' }, { recurso: 'cochinito', accion: 'editar' }], activo: true };
  usuarios.lector = { rol: 'operador', permisos: [{ recurso: 'cochinito', accion: 'ver' }], activo: true };
});

async function llamar(metodo: 'POST' | 'PUT', ruta: string, body: unknown, token = 'root') {
  const res = await fetch(`${base}${ruta}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> | null };
}
const ajustar = (body: unknown, token = 'root', id = B1) => llamar('POST', `/api/cochinito/bancas/${id}/ajustar-saldo`, body, token);

describe('POST /bancas/:id/ajustar-saldo: permisos', () => {
  it('sin sesión: 401', async () => {
    const res = await fetch(`${base}/api/cochinito/bancas/${B1}/ajustar-saldo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
    expect(res.status).toBe(401);
    expect(s.ajustarSaldoBanca).not.toHaveBeenCalled();
  });

  it('con solo permiso de ver: 403 y no se ajusta', async () => {
    expect((await ajustar(cuerpo, 'lector')).status).toBe(403);
    expect(s.ajustarSaldoBanca).not.toHaveBeenCalled();
  });

  it('un rol con permisos de crear y editar y acceso de edición a la cuenta (p. ej. administración) NO puede ajustar: solo superadmin', async () => {
    acceso.valor = { ver: new Set([B1]), editar: new Set([B1]) };
    for (const token of ['cajero', 'admin']) {
      const r = await ajustar(cuerpo, token);
      expect(r.status).toBe(403);
      expect(JSON.stringify(r.json)).toContain('superadmin');
    }
    expect(s.ajustarSaldoBanca).not.toHaveBeenCalled();
  });

  it('el superadmin ajusta (201) y el servicio recibe su id como autor', async () => {
    expect((await ajustar(cuerpo, 'root')).status).toBe(201);
    expect(s.ajustarSaldoBanca).toHaveBeenCalledWith(B1, expect.objectContaining({ saldoObjetivo: 150 }), 'root');
  });

  it('el superadmin ve todas las cuentas: el acceso por usuario no lo frena', async () => {
    acceso.valor = { ver: null, editar: null };
    expect((await ajustar(cuerpo, 'root', B2)).status).toBe(201);
  });

  it('id de cuenta que no es UUID: 400', async () => {
    expect((await ajustar(cuerpo, 'root', 'abc')).status).toBe(400);
  });
});

describe('POST /bancas/:id/ajustar-saldo: validación y resultados', () => {
  it('sin motivo: 400 y no se ajusta', async () => {
    const r = await ajustar({ saldoObjetivo: 150, saldoActual: 100 });
    expect(r.status).toBe(400);
    expect(s.ajustarSaldoBanca).not.toHaveBeenCalled();
  });

  it('objetivo no numérico o fuera de rango: 400 (el signo lo decide el servicio por tipo de cuenta)', async () => {
    expect((await ajustar({ ...cuerpo, saldoObjetivo: -1e13 })).status).toBe(400);
    expect((await ajustar({ ...cuerpo, saldoObjetivo: '150' })).status).toBe(400);
    expect(s.ajustarSaldoBanca).not.toHaveBeenCalled();
  });

  it('un rechazo del servicio conserva su código (cuenta archivada, saldo cambiado, diferencia cero)', async () => {
    s.ajustarSaldoBanca.mockResolvedValue({ error: 'La cuenta está archivada', codigo: 409 });
    expect(await ajustar(cuerpo)).toMatchObject({ status: 409, json: { error: 'La cuenta está archivada' } });
    s.ajustarSaldoBanca.mockResolvedValue({ error: 'La cuenta no existe.', codigo: 404 });
    expect((await ajustar(cuerpo)).status).toBe(404);
  });
});

describe('POST /bancas/:id/ajustar-saldo: doble envío', () => {
  it('con el mismo clientRequestId crea el ajuste UNA vez: la segunda llamada responde 200 con repetida', async () => {
    const a = await ajustar({ ...cuerpo, clientRequestId: REQ });
    const b = await ajustar({ ...cuerpo, clientRequestId: REQ });
    expect(a.status).toBe(201);
    expect(a.json).not.toHaveProperty('repetida');
    expect(b.status).toBe(200);
    expect(b.json).toMatchObject({ repetida: true, movimiento: { id: 'm-1' } });
    expect(s.ajustarSaldoBanca).toHaveBeenCalledTimes(1);
  });

  it('la idempotencia va ligada a la cuenta: el tipo incluye su id', async () => {
    await ajustar({ ...cuerpo, clientRequestId: REQ }, 'root', B2);
    expect(tiposUsados).toEqual([`wallet_movimiento_crear:${B2}`]);
  });

  it('un rechazo de negocio no queda guardado: reintentar con el mismo id vuelve a evaluar', async () => {
    s.ajustarSaldoBanca.mockResolvedValueOnce({ error: 'saldo cambió', codigo: 409 });
    expect((await ajustar({ ...cuerpo, clientRequestId: REQ })).status).toBe(409);
    expect((await ajustar({ ...cuerpo, clientRequestId: REQ })).status).toBe(201);
    expect(s.ajustarSaldoBanca).toHaveBeenCalledTimes(2);
  });

  it('el MISMO clientRequestId con OTRO saldo objetivo da 409 y no devuelve el resultado viejo', async () => {
    const a = await ajustar({ ...cuerpo, clientRequestId: REQ });
    expect(a.status).toBe(201);
    const b = await ajustar({ ...cuerpo, saldoObjetivo: 999, clientRequestId: REQ });
    expect(b.status).toBe(409);
    expect(JSON.stringify(b.json)).toContain('otro saldo');
    expect(b.json).not.toHaveProperty('movimiento');
    expect(s.ajustarSaldoBanca).toHaveBeenCalledTimes(1);
  });

  it('el mismo clientRequestId con el MISMO objetivo (a centavos) sigue siendo una repetición válida', async () => {
    await ajustar({ ...cuerpo, clientRequestId: REQ });
    expect((await ajustar({ ...cuerpo, saldoObjetivo: 150.0, clientRequestId: REQ })).status).toBe(200);
  });

  it('sin clientRequestId cada llamada llega al servicio (que ya rechaza la diferencia cero por su cuenta)', async () => {
    await ajustar(cuerpo);
    await ajustar(cuerpo);
    expect(s.ajustarSaldoBanca).toHaveBeenCalledTimes(2);
  });
});

describe('PUT /bancas/orden (orden global)', () => {
  const orden = (body: unknown, token = 'root') => llamar('PUT', '/api/cochinito/bancas/orden', body, token);

  it('con permiso de editar guarda el orden y responde la secuencia', async () => {
    const r = await orden({ ids: [B2, B1] }, 'cajero');
    expect(r).toMatchObject({ status: 200, json: { ids: [B2, B1] } });
    expect(s.guardarOrdenCuentas).toHaveBeenCalledWith([B2, B1]);
  });

  it('solo con permiso de ver: 403', async () => {
    expect((await orden({ ids: [B1] }, 'lector')).status).toBe(403);
    expect(s.guardarOrdenCuentas).not.toHaveBeenCalled();
  });

  it('con una cuenta del orden a la que solo tiene consulta: 403', async () => {
    acceso.valor = { ver: new Set([B1, B2]), editar: new Set([B1]) };
    expect((await orden({ ids: [B1, B2] }, 'cajero')).status).toBe(403);
    expect(s.guardarOrdenCuentas).not.toHaveBeenCalled();
  });

  it('ids repetidos, vacíos o inválidos: 400', async () => {
    expect((await orden({ ids: [B1, B1] })).status).toBe(400);
    expect((await orden({ ids: [] })).status).toBe(400);
    expect((await orden({ ids: ['x'] })).status).toBe(400);
    expect(s.guardarOrdenCuentas).not.toHaveBeenCalled();
  });

  it('migración pendiente (409) y errores se propagan con su código', async () => {
    s.guardarOrdenCuentas.mockResolvedValue({ error: 'falta aplicar migration_cuentas_tipos_orden_umbrales.sql', codigo: 409 });
    expect(await orden({ ids: [B3] })).toMatchObject({ status: 409, json: { error: expect.stringContaining('migration_cuentas_tipos_orden_umbrales.sql') } });
  });
});

describe('POST /bancas/:id/ajustar-saldo: ritmo', () => {
  it('con el limitador real, la 6.ª solicitud válida del minuto da 429 y no llega al servicio', async () => {
    limite.real = true;
    try {
      const estados: number[] = [];
      for (let i = 0; i < 6; i++) estados.push((await ajustar(cuerpo, 'root')).status);
      expect(estados.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
      expect(estados[5]).toBe(429);
      expect(s.ajustarSaldoBanca).toHaveBeenCalledTimes(5);
    } finally {
      limite.real = false;
    }
  });
});
