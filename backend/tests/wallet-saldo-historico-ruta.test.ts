import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { filtroSaldoHistoricoSchema, MAX_DIAS_SALDO_HISTORICO } from '../src/schemas/saldo-historico.js';

/** Esquema de validación y cableado de la ruta GET /saldo-historico (router real; servicio doble). */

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
const s = vi.hoisted(() => ({ obtenerSaldoHistorico: vi.fn(), bancasPermitidas: vi.fn() }));
vi.mock('../src/services/saldo-historico-service.js', () => ({ obtenerSaldoHistorico: s.obtenerSaldoHistorico }));
vi.mock('../src/services/banca-acceso-service.js', () => ({ bancasPermitidas: s.bancasPermitidas }));
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, clienteIp: () => '127.0.0.1' }));

const { default: router } = await import('../src/routes/saldo-historico.js');

const UUID = '11111111-1111-4111-8111-111111111111';
let servidor: Server;
let base = '';

beforeAll(async () => {
  const app = express();
  app.use('/api/cochinito', router);
  await new Promise<void>(resolve => { servidor = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
afterAll(() => { servidor.close(); });
beforeEach(() => {
  for (const k of Object.keys(usuarios)) delete usuarios[k];
  usuarios.lector = { rol: 'trabajador', permisos: [{ recurso: 'cochinito', accion: 'ver' }], activo: true };
  usuarios.nadie = { rol: 'trabajador', permisos: [], activo: true };
  s.obtenerSaldoHistorico.mockReset();
  s.bancasPermitidas.mockReset();
  s.bancasPermitidas.mockResolvedValue(new Set([UUID]));
  s.obtenerSaldoHistorico.mockResolvedValue({ saldoHistorico: { desde: 'a', hasta: 'b', dias: [], cuentas: [], total: { serie: [] } } });
});

const get = async (query: string, usuario: string | null) => {
  const res = await fetch(`${base}/api/cochinito/saldo-historico?${query}`, { headers: usuario ? { Authorization: `Bearer ${usuario}` } : {} });
  return { status: res.status, cache: res.headers.get('cache-control'), json: (await res.json().catch(() => null)) as Record<string, unknown> | null };
};

describe('esquema filtroSaldoHistoricoSchema', () => {
  const ok = (q: Record<string, string>) => filtroSaldoHistoricoSchema.safeParse(q);
  it('acepta un rango válido y normaliza las cuentas', () => {
    const r = ok({ desde: '2026-10-01', hasta: '2026-10-31', bancas: `${UUID}, ${UUID}`, incluirArchivadas: 'true' });
    expect(r.success && r.data).toMatchObject({ bancas: [UUID], incluirArchivadas: true });
  });
  it('rechaza desde posterior a hasta', () => { expect(ok({ desde: '2026-10-02', hasta: '2026-10-01' }).success).toBe(false); });
  it('acepta exactamente 367 días y rechaza 368', () => {
    expect(MAX_DIAS_SALDO_HISTORICO).toBe(367);
    expect(ok({ desde: '2025-11-20', hasta: '2026-11-21' }).success).toBe(true); // 367 días contando ambos extremos
    expect(ok({ desde: '2025-11-20', hasta: '2026-11-22' }).success).toBe(false);
  });
  it('rechaza fechas con formato o calendario inválidos', () => {
    expect(ok({ desde: '2026-02-30', hasta: '2026-03-01' }).success).toBe(false);
    expect(ok({ desde: '10/01/2026', hasta: '2026-10-31' }).success).toBe(false);
    expect(ok({ hasta: '2026-10-31' }).success).toBe(false);
  });
  it('rechaza cuentas que no son uuid y listas enormes', () => {
    expect(ok({ desde: '2026-10-01', hasta: '2026-10-31', bancas: 'x' }).success).toBe(false);
    expect(ok({ desde: '2026-10-01', hasta: '2026-10-31', bancas: Array.from({ length: 201 }, (_, i) => `${i.toString(16).padStart(8, '0')}-1111-4111-8111-111111111111`).join(',') }).success).toBe(false);
  });
  it('incluirArchivadas solo acepta true/false', () => {
    expect(ok({ desde: '2026-10-01', hasta: '2026-10-31', incluirArchivadas: 'si' }).success).toBe(false);
  });
});

describe('GET /api/cochinito/saldo-historico', () => {
  it('sin sesión 401; sin permiso de ver 403', async () => {
    expect((await get('desde=2026-10-01&hasta=2026-10-31', null)).status).toBe(401);
    expect((await get('desde=2026-10-01&hasta=2026-10-31', 'nadie')).status).toBe(403);
    expect(s.obtenerSaldoHistorico).not.toHaveBeenCalled();
  });
  it('filtro inválido responde 400 sin llamar al servicio', async () => {
    const r = await get('desde=2026-10-31&hasta=2026-10-01', 'lector');
    expect(r.status).toBe(400);
    expect(String(r.json?.error)).toContain('no puede ser posterior');
    expect(s.obtenerSaldoHistorico).not.toHaveBeenCalled();
  });
  it('responde 200 sin caché y pasa el filtro y las cuentas permitidas al servicio', async () => {
    const r = await get(`desde=2026-10-01&hasta=2026-10-31&bancas=${UUID}`, 'lector');
    expect(r.status).toBe(200);
    expect(r.cache).toBe('no-store');
    expect(s.obtenerSaldoHistorico).toHaveBeenCalledWith(expect.objectContaining({ desde: '2026-10-01', bancas: [UUID] }), expect.anything(), 'lector');
    expect(s.bancasPermitidas).toHaveBeenCalledWith('lector', 'trabajador');
  });
  it('con puntos no hacen falta desde/hasta; el rango se deduce y se ordenan', async () => {
    const r = await get('puntos=2026-11-20,2026-11-10', 'lector');
    expect(r.status).toBe(200);
    expect(s.obtenerSaldoHistorico).toHaveBeenCalledWith(expect.objectContaining({ desde: '2026-11-10', hasta: '2026-11-20', puntos: ['2026-11-10', '2026-11-20'] }), expect.anything(), 'lector');
    expect((await get('bancas=' + UUID, 'lector')).status).toBe(400);
    expect((await get('puntos=2025-01-01,2026-11-10', 'lector')).status).toBe(400);
  });
  it('mapea 403, 404 y 500 del servicio', async () => {
    for (const codigo of [403, 404, 500]) {
      s.obtenerSaldoHistorico.mockResolvedValueOnce({ error: `e${codigo}`, codigo });
      const r = await get('desde=2026-10-01&hasta=2026-10-31', 'lector');
      expect(r.status).toBe(codigo);
      expect(r.json).toEqual({ error: `e${codigo}` });
    }
  });
});
