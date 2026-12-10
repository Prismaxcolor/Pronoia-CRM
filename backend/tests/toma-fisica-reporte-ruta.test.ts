import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** Rutas reales de reporte por Telegram: permiso, UUID y mapeo de errores. El envío y los límites se prueban aparte. */

type Usuario = { activo: boolean; rol: string; permisos: Array<{ recurso: string; accion: string }> };
const usuarios = vi.hoisted(() => new Map<string, Usuario>());

vi.mock('../src/config/supabase.js', () => ({
  supabaseAdmin: {
    from: (tabla: string) => {
      let id = '';
      const b: Record<string, unknown> = {
        select: () => b,
        eq: (_col: string, valor: string) => { id = valor; return b; },
        maybeSingle: async () => ({ data: tabla === 'users' ? (usuarios.get(id) ?? null) : null, error: null }),
      };
      return b;
    },
    rpc: vi.fn(),
  },
}));
vi.mock('../src/services/auth-service.js', () => ({
  verificarToken: (token: string) => ({ sub: token, email: 'a@x.test', rol: 'operador' }),
}));
vi.mock('../src/utils/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  clienteIp: () => '127.0.0.1',
}));
vi.mock('../src/middlewares/rate-limit.js', () => ({
  reporteTomaTelegramLimiter: (_q: unknown, _s: unknown, next: () => void) => next(),
  reporteTomaTelegramGlobalLimiter: (_q: unknown, _s: unknown, next: () => void) => next(),
}));
const enviar = vi.hoisted(() => vi.fn());
vi.mock('../src/services/toma-fisica-reporte-service.js', () => ({ enviarReporteTomasFisicas: enviar }));

const { default: tomaFisica } = await import('../src/routes/toma-fisica.js');

const UUID = '11111111-1111-4111-8111-111111111111';
let servidor: Server;
let base = '';

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/toma-fisica', tomaFisica);
  await new Promise<void>(resolve => { servidor = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api/toma-fisica`;
  usuarios.set('solo-ver', { activo: true, rol: 'operador', permisos: [{ recurso: 'toma_fisica', accion: 'ver' }] });
  usuarios.set('operador', { activo: true, rol: 'operador', permisos: [{ recurso: 'toma_fisica', accion: 'crear' }] });
});
afterAll(() => { servidor.close(); });
beforeEach(() => { enviar.mockReset(); });

const post = (usuario: string, ruta: string) =>
  fetch(base + ruta, { method: 'POST', headers: { Authorization: `Bearer ${usuario}` } });

describe('permiso del reporte por Telegram', () => {
  it.each([['/reporte-telegram'], [`/${UUID}/reporte-telegram`]])('POST %s responde 403 con solo toma_fisica:ver y no envía nada', async (ruta) => {
    const r = await post('solo-ver', ruta);
    expect(r.status).toBe(403);
    expect(enviar).not.toHaveBeenCalled();
  });

  it('con toma_fisica:crear envía y pasa el usuario al servicio', async () => {
    enviar.mockResolvedValue({ ok: true, enviados: 2, total: 2, tomas: 1 });
    const r = await post('operador', `/${UUID}/reporte-telegram`);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, tomas: 1, mensajes: 2 });
    expect(enviar).toHaveBeenCalledWith({ tipo: 'toma', tomaId: UUID }, 'operador');
  });

  it('el reporte de abiertas usa alcance "abiertas"', async () => {
    enviar.mockResolvedValue({ ok: true, enviados: 1, total: 1, tomas: 3 });
    expect((await post('operador', '/reporte-telegram')).status).toBe(200);
    expect(enviar).toHaveBeenCalledWith({ tipo: 'abiertas' }, 'operador');
  });
});

describe('validación y errores del reporte', () => {
  it('responde 400 con un id que no es UUID y no envía nada', async () => {
    const r = await post('operador', '/no-es-uuid/reporte-telegram');
    expect(r.status).toBe(400);
    expect(enviar).not.toHaveBeenCalled();
  });

  it('responde 502 con enviados/mensajes cuando el envío falla a medias', async () => {
    enviar.mockResolvedValue({ ok: false, motivo: 'fallo_envio', enviados: 2, total: 5, tomas: 1 });
    const r = await post('operador', `/${UUID}/reporte-telegram`);
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ enviados: 2, mensajes: 5 });
  });

  it.each([
    ['no_configurado', 503],
    ['toma_no_encontrada', 404],
  ])('motivo %s responde %i', async (motivo, status) => {
    enviar.mockResolvedValue({ ok: false, motivo, enviados: 0, total: 0, tomas: 0 });
    expect((await post('operador', `/${UUID}/reporte-telegram`)).status).toBe(status);
  });
});
