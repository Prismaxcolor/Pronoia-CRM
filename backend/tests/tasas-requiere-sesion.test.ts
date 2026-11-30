import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** HAL-01: las lecturas de tasas exigen sesión; el cron (CRON_SECRET) no usa sesión de usuario. */
const usuarios: Record<string, { rol: string; permisos: null; activo: boolean }> = {
  ok: { rol: 'trabajador', permisos: null, activo: true },
};

vi.mock('../src/config/supabase.js', () => ({
  supabaseAdmin: {
    from: (tabla: string) => {
      let id: string | null = null;
      const b: Record<string, unknown> = {
        select: () => b, order: () => b, limit: () => b,
        eq: (_c: string, v: string) => { id = v; return b; },
        maybeSingle: async () => ({
          data: tabla === 'users' && id
            ? usuarios[id] ?? null
            : { id: 't', moneda_origen: 'USD', moneda_destino: 'VES', tasa: 40, fuente: 'BCV', fecha: new Date().toISOString() },
          error: null,
        }),
        then: (res: (v: unknown) => unknown) => res({ data: [], error: null }),
      };
      return b;
    },
  },
}));
vi.mock('../src/services/auth-service.js', () => ({
  verificarToken: (t: string) => {
    if (!usuarios[t]) throw new Error('jwt');
    return { sub: t, email: 'a@b.c', rol: usuarios[t].rol };
  },
}));
vi.mock('../src/utils/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  clienteIp: () => '127.0.0.1',
}));

const { default: router } = await import('../src/routes/tasas.js');
let servidor: Server;
let base = '';

beforeAll(async () => {
  const app = express();
  app.use('/api/tasas', router);
  await new Promise<void>(resolve => { servidor = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
afterAll(() => { servidor.close(); });

const get = (ruta: string, token?: string) =>
  fetch(`${base}/api/tasas${ruta}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }).then(r => r.status);

describe.each(['/oficial', '/euro', '/binance', '/historial'])('GET /api/tasas%s', ruta => {
  it('sin sesión: 401', async () => { expect(await get(ruta)).toBe(401); });
  it('token inválido: 401', async () => { expect(await get(ruta, 'malo')).toBe(401); });
});

describe('GET /api/tasas/historial con sesión', () => {
  it('con sesión válida: 200', async () => { expect(await get('/historial?fuenteKey=bcv', 'ok')).toBe(200); });
  it('con sesión y fuente inválida: 400 (no 401)', async () => { expect(await get('/historial?fuenteKey=x', 'ok')).toBe(400); });
});

describe('/api/tasas/refrescar-oficiales', () => {
  it('no es de sesión de usuario: un token de usuario no basta (lo decide CRON_SECRET)', async () => {
    const r = await fetch(`${base}/api/tasas/refrescar-oficiales`, { headers: { Authorization: 'Bearer ok' } });
    expect(r.status).not.toBe(200);
  });
});
