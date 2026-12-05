import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** Rutas /api/panorama (inversiones): sesión, rol de superadmin y errores de BD, con la BD simulada. */
type Perm = { recurso: string; accion: string };
const TODOS: Perm[] = ['ver', 'crear', 'editar', 'eliminar'].map(accion => ({ recurso: 'panorama', accion }));
const usuarios: Record<string, { rol: string; permisos: Perm[] | null; activo: boolean }> = {
  admin: { rol: 'superadmin', permisos: null, activo: true },
  trab: { rol: 'trabajador', permisos: null, activo: true },
  administracion: { rol: 'administracion', permisos: null, activo: true },
  // Tiene mesa de cambio (antes abría inversiones) pero NO el permiso panorama.
  mesaSolo: { rol: 'trabajador', permisos: [{ recurso: 'mesa_cambio', accion: 'ver' }, { recurso: 'mesa_cambio', accion: 'editar' }], activo: true },
  soloVer: { rol: 'trabajador', permisos: [{ recurso: 'panorama', accion: 'ver' }], activo: true },
  completo: { rol: 'trabajador', permisos: TODOS, activo: true },
  degradado: { rol: 'administracion', permisos: TODOS, activo: true },
};

const FILA = {
  id: '11111111-1111-4111-8111-111111111111', nombre: 'Bitcoin', tipo_activo: 'BTC', valor_usd: '1250.50', nota: null,
  fecha_valoracion: '2026-11-18', created_at: '2026-11-18T10:00:00Z', updated_at: '2026-11-18T10:00:00Z',
};
const ID = FILA.id;

const bd = vi.hoisted(() => ({
  lista: { data: [] as unknown[], error: null as unknown },
  insert: { data: null as unknown, error: null as unknown },
  update: { data: null as unknown, error: null as unknown },
  existe: { data: null as unknown, error: null as unknown },
  historial: { data: [] as unknown[], error: null as unknown },
}));

vi.mock('../src/config/supabase.js', () => ({
  supabaseAdmin: {
    from: (tabla: string) => {
      let op: 'select' | 'insert' | 'update' = 'select';
      let id: string | null = null;
      const b: Record<string, unknown> = {
        select: () => b, order: () => b, limit: () => b,
        insert: () => { op = 'insert'; return b; },
        update: () => { op = 'update'; return b; },
        eq: (c: string, v: string) => { if (c === 'id') id = v; return b; },
        single: async () => bd.insert,
        maybeSingle: async () => {
          if (tabla === 'users') return { data: id ? usuarios[id] ?? null : null, error: null };
          return op === 'update' ? bd.update : bd.existe;
        },
        then: (res: (v: unknown) => unknown) => res(tabla === 'inversiones_valoraciones' ? bd.historial : bd.lista),
      };
      return b;
    },
  },
}));
vi.mock('../src/services/auth-service.js', () => ({
  verificarToken: (t: string) => {
    if (!usuarios[t]) throw new Error('jwt');
    return { sub: t, email: 'a@b.c', rol: t === 'degradado' ? 'superadmin' : usuarios[t].rol };
  },
}));
vi.mock('../src/utils/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  clienteIp: () => '127.0.0.1',
}));

const { default: router } = await import('../src/routes/panorama.js');
let servidor: Server;
let base = '';

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/panorama', router);
  await new Promise<void>(resolve => { servidor = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
afterAll(() => { servidor.close(); });

beforeEach(() => {
  bd.lista = { data: [FILA], error: null };
  bd.insert = { data: FILA, error: null };
  bd.update = { data: FILA, error: null };
  bd.existe = { data: { id: ID }, error: null };
  bd.historial = { data: [], error: null };
});

async function pedir(metodo: string, ruta: string, token?: string, cuerpo?: unknown) {
  const r = await fetch(`${base}/api/panorama${ruta}`, {
    method: metodo,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { status: r.status, cuerpo: (await r.json().catch(() => null)) as Record<string, unknown> | null };
}

const NUEVA = { nombre: 'Bitcoin', tipoActivo: 'btc', valorUsd: 1250.5, fechaValoracion: '2026-11-18' };

describe('/api/panorama exige sesión', () => {
  it.each([
    ['GET', '/inversiones'], ['GET', `/inversiones/${ID}/historial`], ['POST', '/inversiones'],
    ['PATCH', `/inversiones/${ID}`], ['DELETE', `/inversiones/${ID}`],
  ])('%s %s sin sesión: 401', async (m, r) => {
    expect((await pedir(m, r)).status).toBe(401);
  });
  it('token inválido: 401', async () => { expect((await pedir('GET', '/inversiones', 'malo')).status).toBe(401); });
});

describe('/api/panorama está reservado al superadmin', () => {
  it.each(['trab', 'administracion', 'mesaSolo', 'soloVer', 'completo', 'degradado'])('%s no puede leer ni escribir (403)', async token => {
    expect((await pedir('GET', '/inversiones', token)).status).toBe(403);
    expect((await pedir('GET', `/inversiones/${ID}/historial`, token)).status).toBe(403);
    expect((await pedir('POST', '/inversiones', token, NUEVA)).status).toBe(403);
    expect((await pedir('PATCH', `/inversiones/${ID}`, token, { nombre: 'X' })).status).toBe(403);
    expect((await pedir('DELETE', `/inversiones/${ID}`, token)).status).toBe(403);
  });

  it('superadmin: 200', async () => {
    const r = await pedir('GET', '/inversiones', 'admin');
    expect(r.status).toBe(200);
    expect(r.cuerpo).toMatchObject({ totalUsd: 1250.5, inversiones: [{ nombre: 'Bitcoin', tipoActivo: 'BTC' }] });
  });
});

describe('/api/panorama: errores de negocio y de BD', () => {
  it('503 con mensaje claro si falta la tabla (migración sin aplicar)', async () => {
    bd.lista = { data: [], error: { code: '42P01', message: 'relation "public.inversiones" does not exist' } };
    const r = await pedir('GET', '/inversiones', 'admin');
    expect(r.status).toBe(503);
    expect(r.cuerpo?.error).toMatch(/migración de inversiones/);
  });

  it('503 también al crear si falta la tabla', async () => {
    bd.insert = { data: null, error: { code: '42P01', message: 'relation "public.inversiones" does not exist' } };
    expect((await pedir('POST', '/inversiones', 'admin', NUEVA)).status).toBe(503);
  });

  it('crear: 201 y normaliza; 409 si el nombre ya existe entre las activas', async () => {
    expect((await pedir('POST', '/inversiones', 'admin', NUEVA)).status).toBe(201);
    bd.insert = { data: null, error: { code: '23505', message: 'duplicate key' } };
    const dup = await pedir('POST', '/inversiones', 'admin', NUEVA);
    expect(dup.status).toBe(409);
    expect(dup.cuerpo?.error).toMatch(/Ya existe/);
  });

  it('crear: 400 con datos inválidos (valor negativo, tipo con símbolos)', async () => {
    expect((await pedir('POST', '/inversiones', 'admin', { ...NUEVA, valorUsd: -5 })).status).toBe(400);
    expect((await pedir('POST', '/inversiones', 'admin', { ...NUEVA, tipoActivo: 'B$C' })).status).toBe(400);
  });

  it('un error de BD desconocido responde 500 genérico, sin filtrar el detalle', async () => {
    bd.lista = { data: [], error: { code: 'XX000', message: 'detalle interno secreto' } };
    const r = await pedir('GET', '/inversiones', 'admin');
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.cuerpo)).not.toMatch(/secreto/);
  });

  it('actualizar: 404 si no existe o está archivada; 200 si existe; 400 sin cambios o con id inválido', async () => {
    const cambio = { valorUsd: 10, fechaValoracion: '2026-11-18' };
    expect((await pedir('PATCH', `/inversiones/${ID}`, 'admin', cambio)).status).toBe(200);
    bd.update = { data: null, error: null };
    expect((await pedir('PATCH', `/inversiones/${ID}`, 'admin', cambio)).status).toBe(404);
    expect((await pedir('PATCH', `/inversiones/${ID}`, 'admin', {})).status).toBe(400);
    expect((await pedir('PATCH', `/inversiones/${ID}`, 'admin', { valorUsd: 10 })).status).toBe(400);
    expect((await pedir('PATCH', '/inversiones/no-es-uuid', 'admin', cambio)).status).toBe(400);
  });

  it('actualizar: 409 si el nuevo nombre choca con otra activa', async () => {
    bd.update = { data: null, error: { code: '23505', message: 'dup' } };
    expect((await pedir('PATCH', `/inversiones/${ID}`, 'admin', { nombre: 'Oro' })).status).toBe(409);
  });

  it('archivar: 200 y 404 si no existe o ya estaba archivada', async () => {
    expect((await pedir('DELETE', `/inversiones/${ID}`, 'admin')).status).toBe(200);
    bd.update = { data: null, error: null };
    expect((await pedir('DELETE', `/inversiones/${ID}`, 'admin')).status).toBe(404);
  });

  it('historial: 404 si la inversión no existe; 200 si existe (también archivada)', async () => {
    bd.existe = { data: null, error: null };
    expect((await pedir('GET', `/inversiones/${ID}/historial`, 'admin')).status).toBe(404);
    bd.existe = { data: { id: ID }, error: null };
    bd.historial = { data: [{ id: 'v1', valor_usd: '5', fecha_valoracion: '2026-11-18', nota: null, created_at: 'x' }], error: null };
    const r = await pedir('GET', `/inversiones/${ID}/historial`, 'admin');
    expect(r.status).toBe(200);
    expect(r.cuerpo).toMatchObject({ valoraciones: [{ valorUsd: 5 }] });
  });
});
