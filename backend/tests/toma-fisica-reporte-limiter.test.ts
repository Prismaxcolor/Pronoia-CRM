import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

vi.mock('../src/services/auth-service.js', () => ({ verificarToken: () => ({ sub: 'x', email: 'x', rol: 'admin' }) }));
vi.mock('../src/config/supabase.js', () => ({ supabaseAdmin: {} }));
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

let servidor: Server;
let base = '';

/** App mínima: el usuario viene en la cabecera x-user y el estado que responde el handler en x-status. */
async function levantar(): Promise<void> {
  vi.resetModules(); // cada prueba parte con los contadores (en memoria) en cero
  const { reporteTomaTelegramLimiter, reporteTomaTelegramGlobalLimiter } = await import('../src/middlewares/rate-limit.js');
  const { default: express } = await import('express');
  const app = express();
  app.use((req, _res, next) => { req.user = { sub: String(req.headers['x-user']), email: 'a@x.test', rol: 'admin' } as never; next(); });
  app.post('/reporte', reporteTomaTelegramLimiter, reporteTomaTelegramGlobalLimiter, (req, res) => {
    res.status(Number(req.headers['x-status'] ?? 200)).json({ ok: true });
  });
  await new Promise<void>(resolve => { servidor = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/reporte`;
}

const pedir = (usuario: string, status = 200) =>
  fetch(base, { method: 'POST', headers: { 'x-user': usuario, 'x-status': String(status) } });

beforeEach(levantar);
afterEach(() => new Promise<void>(resolve => { servidor.close(() => resolve()); }));

describe('reporteTomaTelegramLimiter (por usuario)', () => {
  it('permite 1 por minuto por usuario y bloquea el segundo', async () => {
    expect((await pedir('u1')).status).toBe(200);
    const segundo = await pedir('u1');
    expect(segundo.status).toBe(429);
    expect(await segundo.json()).toMatchObject({ error: expect.stringContaining('ya se envió') });
  });

  it('un 502 parcial TAMBIÉN gasta el cupo: el reintento inmediato no pasa', async () => {
    expect((await pedir('u1', 502)).status).toBe(502);
    expect((await pedir('u1', 200)).status).toBe(429);
  });

  it('el cupo es por usuario: otro usuario no se ve afectado', async () => {
    await pedir('u1');
    expect((await pedir('u2')).status).toBe(200);
  });
});

describe('reporteTomaTelegramGlobalLimiter (todos los usuarios)', () => {
  it('permite 3 reportes por minuto en total y bloquea el cuarto aunque sea de otro usuario', async () => {
    expect((await pedir('u1')).status).toBe(200);
    expect((await pedir('u2')).status).toBe(200);
    expect((await pedir('u3')).status).toBe(200);
    const cuarto = await pedir('u4');
    expect(cuarto.status).toBe(429);
    expect(await cuarto.json()).toMatchObject({ error: expect.stringContaining('varios reportes') });
  });

  it('un rechazo por el límite de usuario no consume cupo global', async () => {
    await pedir('u1');
    expect((await pedir('u1')).status).toBe(429); // bloqueado por usuario
    expect((await pedir('u2')).status).toBe(200);
    expect((await pedir('u3')).status).toBe(200); // 3 reportes reales → el global sigue libre hasta aquí
    expect((await pedir('u4')).status).toBe(429);
  });
});
