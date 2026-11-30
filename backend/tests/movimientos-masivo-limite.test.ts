import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

vi.mock('../src/services/auth-service.js', () => ({ verificarToken: () => ({ sub: 'u1', email: 'a@x.test', rol: 'superadmin' }) }));
vi.mock('../src/config/supabase.js', () => ({ supabaseAdmin: {} }));

const { limitadorMasivo, LIMITE_LOTES_MASIVOS_POR_MINUTO } = await import('../src/routes/movimientos-masivo.js');

let servidor: Server;
let base = '';

beforeAll(async () => {
  const app = express();
  app.use((req, _res, next) => { req.user = { sub: req.header('x-user') ?? 'u1', email: 'a@x.test', rol: 'superadmin' } as never; next(); });
  app.post('/lote', limitadorMasivo, (_req, res) => { res.json({ ok: true }); });
  await new Promise<void>(r => { servidor = app.listen(0, r); });
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
afterAll(() => { servidor.close(); });

describe('limitador de acciones masivas', () => {
  it('permite LIMITE_LOTES_MASIVOS_POR_MINUTO (30) llamadas por minuto por usuario y el siguiente recibe 429; otro usuario no se ve afectado', async () => {
    const llamar = (usuario: string) => fetch(`${base}/lote`, { method: 'POST', headers: { 'x-user': usuario } });
    for (let i = 0; i < LIMITE_LOTES_MASIVOS_POR_MINUTO; i += 1) expect((await llamar('a')).status).toBe(200);
    expect((await llamar('a')).status).toBe(429);
    expect((await llamar('b')).status).toBe(200);
  });
});
