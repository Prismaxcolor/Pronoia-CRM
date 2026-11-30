import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * HAL-02 / D-24: archivar y restaurar cuentas exigen `cochinito:eliminar` (igual que el botón del frontend).
 * Router real; los servicios son dobles. Solo se prueba la autorización y que el servicio se invoque o no.
 */
type Perm = { recurso: string; accion: string };
const usuarios: Record<string, { rol: string; permisos: Perm[] | null; activo: boolean }> = {};
const permisos = (...pares: Array<[string, string]>): Perm[] => pares.map(([recurso, accion]) => ({ recurso, accion }));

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
const s = vi.hoisted(() => ({ archivarBanca: vi.fn(), desarchivarBanca: vi.fn() }));
vi.mock('../src/services/banca-acceso-service.js', () => ({
  bancasPermitidas: async () => null,
  accesoBancas: async () => ({ ver: null, editar: null }),
  idsBancasDeMovimiento: vi.fn(async () => []),
  idsBancasDeGrupo: vi.fn(async () => []),
}));
vi.mock('../src/services/banca-service.js', () => ({
  listarBancas: vi.fn(async () => []),
  listarMovimientos: vi.fn(async () => []),
  archivarBanca: s.archivarBanca,
  desarchivarBanca: s.desarchivarBanca,
}));
vi.mock('../src/utils/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  clienteIp: () => '127.0.0.1',
}));

const { default: cochinitoRouter } = await import('../src/routes/cochinito.js');
const BANCA = '44444444-4444-4444-8444-444444444444';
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
  for (const k of Object.keys(usuarios)) delete usuarios[k];
  usuarios.root = { rol: 'superadmin', permisos: null, activo: true };
  // Rol administracion por defecto: cochinito ver/crear/editar, SIN eliminar.
  usuarios.admin = { rol: 'administracion', permisos: null, activo: true };
  usuarios.conEliminar = { rol: 'administracion', permisos: permisos(['cochinito', 'ver'], ['cochinito', 'eliminar']), activo: true };
  s.archivarBanca.mockReset().mockResolvedValue({ ok: true });
  s.desarchivarBanca.mockReset().mockResolvedValue(true);
});

const post = (ruta: string, usuario: string | null) =>
  fetch(`${base}/api/cochinito/bancas/${BANCA}/${ruta}`, {
    method: 'POST',
    headers: usuario ? { Authorization: `Bearer ${usuario}` } : {},
  }).then(r => r.status);

describe.each(['archivar', 'desarchivar'])('POST /bancas/:id/%s', ruta => {
  const servicio = () => (ruta === 'archivar' ? s.archivarBanca : s.desarchivarBanca);

  it('sin sesión: 401', async () => {
    expect(await post(ruta, null)).toBe(401);
    expect(servicio()).not.toHaveBeenCalled();
  });

  it('solo con editar (rol administración por defecto): 403 y no se ejecuta', async () => {
    expect(await post(ruta, 'admin')).toBe(403);
    expect(servicio()).not.toHaveBeenCalled();
  });

  it('con eliminar: 200', async () => {
    expect(await post(ruta, 'conEliminar')).toBe(200);
    expect(servicio()).toHaveBeenCalledWith(BANCA);
  });

  it('superadmin: 200', async () => {
    expect(await post(ruta, 'root')).toBe(200);
  });
});
