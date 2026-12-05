import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** Cableado de /api/cochinito/masivo/movimientos/* (router real, servicios con doble): permisos, validación y estados HTTP. */

type Perm = { recurso: string; accion: string };
const usuarios: Record<string, { rol: string; permisos: Perm[] | null; activo: boolean }> = {};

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
const s = vi.hoisted(() => ({ anular: vi.fn(), categoria: vi.fn(), nota: vi.fn(), idem: vi.fn() }));
vi.mock('../src/services/movimientos-masivo-service.js', () => ({
  anularMasivo: s.anular, cambiarCategoriaMasivo: s.categoria, cambiarNotaMasivo: s.nota,
  ejecutarLoteIdempotente: async (_res: unknown, _op: string, _id: string, _u: string, fn: () => Promise<unknown>) => s.idem(fn),
}));
// El limitador real se prueba aparte (movimientos-masivo-limite.test.ts): aquí se anula para no mezclar cupos entre pruebas.
vi.mock('express-rate-limit', () => ({ default: () => (_q: unknown, _r: unknown, next: () => void) => next(), ipKeyGenerator: (ip: string) => ip }));
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, clienteIp: () => '127.0.0.1' }));

const { default: router } = await import('../src/routes/movimientos-masivo.js');

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const REQ = uuid(999);
let servidor: Server;
let base = '';

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/cochinito', router);
  await new Promise<void>(r => { servidor = app.listen(0, r); });
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
afterAll(() => { servidor.close(); });

beforeEach(() => {
  for (const k of Object.keys(usuarios)) delete usuarios[k];
  usuarios.sa = { rol: 'superadmin', permisos: null, activo: true };
  usuarios.ed = { rol: 'administracion', permisos: [{ recurso: 'cochinito', accion: 'editar' }], activo: true };
  usuarios.ver = { rol: 'trabajador', permisos: [{ recurso: 'cochinito', accion: 'ver' }], activo: true };
  s.anular.mockReset(); s.categoria.mockReset(); s.nota.mockReset(); s.idem.mockReset();
  s.idem.mockImplementation(async (fn: () => Promise<unknown>) => ({ resultado: await fn(), repetida: false }));
});

const post = (ruta: string, token: string | null, body: unknown) => fetch(`${base}/api/cochinito/masivo/movimientos/${ruta}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
});
const informe = (aplicados: number, total = 2) => ({
  operacion: 'anular', solicitados: total, aplicados, rechazados: total - aplicados,
  resultados: Array.from({ length: total }, (_, i) => (i < aplicados
    ? { id: uuid(i + 1), estado: 'aplicado', motivo: null, codigo: null }
    : { id: uuid(i + 1), estado: 'rechazado', motivo: 'Ya anulado', codigo: 409 })),
});
const cuerpoAnular = { clientRequestId: REQ, ids: [uuid(1), uuid(2)], motivo: 'Error' };

describe('autenticación y permisos', () => {
  it('sin sesión: 401 en las tres rutas', async () => {
    for (const [ruta, body] of [['anular', cuerpoAnular], ['categoria', { clientRequestId: REQ, ids: [uuid(1)], categoriaId: null }], ['nota', { clientRequestId: REQ, ids: [uuid(1)], nota: 'x' }]] as const) {
      expect((await post(ruta, null, body)).status, ruta).toBe(401);
    }
  });

  it('sin el permiso cochinito:editar: 403 y el servicio no se llama', async () => {
    expect((await post('anular', 'ver', cuerpoAnular)).status).toBe(403);
    expect((await post('categoria', 'ver', { clientRequestId: REQ, ids: [uuid(1)], categoriaId: null })).status).toBe(403);
    expect((await post('nota', 'ver', { clientRequestId: REQ, ids: [uuid(1)], nota: 'x' })).status).toBe(403);
    expect(s.anular).not.toHaveBeenCalled();
    expect(s.categoria).not.toHaveBeenCalled();
    expect(s.nota).not.toHaveBeenCalled();
  });

  it('con permiso de editar pasa al servicio, que decide el resto (superadmin vs no superadmin)', async () => {
    s.anular.mockResolvedValue({ error: 'Solo un superadmin', codigo: 403 });
    const r = await post('anular', 'ed', cuerpoAnular);
    expect(r.status).toBe(403);
    expect(s.anular).toHaveBeenCalledTimes(1);
    expect(s.anular.mock.calls[0][1]).toMatchObject({ userId: 'ed' });
  });
});

describe('validación del cuerpo', () => {
  it('400 con lote vacío, ids inválidos, duplicados, sin clientRequestId o con campos de más', async () => {
    const malos = [
      { ...cuerpoAnular, ids: [] }, { ...cuerpoAnular, ids: ['x'] }, { ...cuerpoAnular, ids: [uuid(1), uuid(1)] },
      { ids: cuerpoAnular.ids, motivo: 'x' }, { ...cuerpoAnular, llaveEdicion: 'ABC' }, { ...cuerpoAnular, monto: 5 },
      { ...cuerpoAnular, motivo: '' },
    ];
    for (const b of malos) expect((await post('anular', 'sa', b)).status, JSON.stringify(b)).toBe(400);
    expect(s.anular).not.toHaveBeenCalled();
  });

  it('400 si el lote pasa el tope', async () => {
    const ids = Array.from({ length: 11 }, (_, i) => uuid(i + 1));
    expect((await post('anular', 'sa', { ...cuerpoAnular, ids })).status).toBe(400);
    expect((await post('nota', 'sa', { clientRequestId: REQ, ids, nota: 'x' })).status).toBe(400);
  });
});

describe('respuestas', () => {
  it('200 con el informe por ítem cuando se aplicó algo (aunque haya rechazados)', async () => {
    s.anular.mockResolvedValue(informe(1));
    const r = await post('anular', 'sa', cuerpoAnular);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ aplicados: 1, rechazados: 1 });
  });

  it('409 con el informe por ítem cuando no se aplicó nada (así no se avisa al grupo)', async () => {
    s.idem.mockImplementation(async () => ({
      resultado: { error: 'No se anuló ningún registro. Motivos: Ya anulado (2)', codigo: 409, informe: informe(0) }, repetida: false,
    }));
    const r = await post('anular', 'sa', cuerpoAnular);
    expect(r.status).toBe(409);
    const cuerpo = await r.json() as { error: string; resultados: unknown[] };
    expect(cuerpo.error).toMatch(/No se anuló ningún registro/);
    expect(cuerpo.resultados).toHaveLength(2);
  });

  it('413 si el cuerpo declarado es enorme y el servicio no se llama', async () => {
    const r = await post('nota', 'sa', { clientRequestId: REQ, ids: [uuid(1)], nota: 'x', relleno: 'y'.repeat(20_000) });
    expect(r.status).toBe(413);
    expect(s.nota).not.toHaveBeenCalled();
  });

  it('la ruta pasa al servicio la función retomada() y el permiso de mesa de cambio', async () => {
    s.anular.mockResolvedValue(informe(2));
    await post('anular', 'sa', cuerpoAnular);
    expect(s.anular.mock.calls[0][2]).toMatchObject({ puedeMesaCambio: true });
  });

  it('un doble envío (repetida) devuelve el mismo informe marcado como repetida', async () => {
    s.categoria.mockResolvedValue(informe(2));
    s.idem.mockImplementation(async (fn: () => Promise<unknown>) => ({ resultado: await fn(), repetida: true }));
    const r = await post('categoria', 'ed', { clientRequestId: REQ, ids: [uuid(1), uuid(2)], categoriaId: uuid(5) });
    expect(await r.json()).toMatchObject({ aplicados: 2, repetida: true });
  });

  it('el fallo de todo el lote conserva su código', async () => {
    s.nota.mockResolvedValue({ error: 'No se pudieron leer los registros.', codigo: 503 });
    expect((await post('nota', 'sa', { clientRequestId: REQ, ids: [uuid(1)], nota: 'x' })).status).toBe(503);
  });
});
