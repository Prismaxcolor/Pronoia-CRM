import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Administración de lo que el sistema aprendió (listar, desactivar, reactivar, aprobar), la sincronización del catálogo
 * y sus rutas (router real, base simulada): solo superadmin/administración, idempotente, con privacidad y sin borrados.
 */

interface Llamada { tabla: string; op: string; filtros: unknown[][] }
type Resp = { data: unknown; error: { code?: string; message?: string } | null };
type Perm = { recurso: string; accion: string };

const db = vi.hoisted(() => ({
  tablas: {} as Record<string, unknown>,
  rpc: vi.fn(),
  ocultos: [] as string[],
  usuarios: {} as Record<string, { rol: string; permisos: Array<{ recurso: string; accion: string }> | null; activo: boolean }>,
}));

vi.mock('../src/config/supabase.js', () => ({
  supabaseAdmin: {
    rpc: (...a: unknown[]) => db.rpc(...a),
    from: (tabla: string) => {
      const ctx: Llamada = { tabla, op: 'select', filtros: [] };
      let id: string | null = null;
      const resolver = (): Resp => {
        if (tabla === 'users') return { data: id ? db.usuarios[id] ?? null : null, error: null };
        const v = db.tablas[tabla];
        const r = typeof v === 'function' ? (v as (c: Llamada) => Resp)(ctx) : (v as Resp | undefined);
        return r ?? { data: [], error: null };
      };
      const uno = (r: Resp): Resp => (Array.isArray(r.data) ? { data: r.data[0] ?? null, error: r.error } : r);
      const proxy: unknown = new Proxy({}, {
        get: (_t, prop: string) => {
          if (prop === 'then') return (ok: (v: Resp) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resolver()).then(ok, ko);
          if (prop === 'maybeSingle' || prop === 'single') return async () => uno(resolver());
          return (...args: unknown[]) => {
            if (prop === 'eq' && tabla === 'users') id = args[1] as string;
            ctx.filtros.push([prop, ...args]);
            return proxy;
          };
        },
      });
      return proxy;
    },
  },
}));
vi.mock('../src/services/auth-service.js', () => ({
  verificarToken: (token: string) => {
    if (!db.usuarios[token]) throw new Error('token inválido');
    return { sub: token, email: `${token}@x.test`, rol: db.usuarios[token].rol };
  },
}));
vi.mock('../src/services/proveedor-oculto.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../src/services/proveedor-oculto.js')>()),
  idsProveedoresOcultos: async () => db.ocultos,
}));
vi.mock('../src/services/edicion-autorizada-service.js', () => ({
  esSuperadminEnBd: async (id: string) => db.usuarios[id]?.rol === 'superadmin',
  obtenerUsuarioVigente: async (id: string) => (db.usuarios[id] ? { rol: db.usuarios[id].rol, activo: true } : null),
}));
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, clienteIp: () => '127.0.0.1' }));

const { default: router } = await import('../src/routes/entidades-wallet-admin.js');
const { listarReglas, cambiarRegla, sincronizarCatalogo } = await import('../src/services/entidades-reglas-service.js');
const { MENSAJE_ENTIDADES_PENDIENTE } = await import('../src/services/entidades-wallet-datos.js');

const REGLA = 'a0000000-0000-4000-8000-000000000001';
const E_VISIBLE = 'e0000000-0000-4000-8000-000000000001';
const E_OCULTA = 'e0000000-0000-4000-8000-000000000002';
const P_OCULTO = 'p0000000-0000-4000-8000-000000000002';
const permisos = (...pares: Array<[string, string]>): Perm[] => pares.map(([recurso, accion]) => ({ recurso, accion }));
const entidad = (id: string, nombre: string, extra: Record<string, unknown> = {}) => ({
  id, nombre, nombre_norm: nombre, clase: 'persona', roles: [], color: null, activo: true, origen: 'sistema', creado_por: null,
  created_at: '2026-11-01T00:00:00Z', proveedor_id: null, ...extra,
});
const regla = (id: string, extra: Record<string, unknown> = {}) => ({
  id, tipo: 'patron', patron_norm: 'X', banca_id: null, categoria_id: null, entidad_id: E_VISIBLE, accion: 'asignar', aciertos: 1, desaciertos: 0,
  origen: 'aprendida', activa: true, confirmadores: ['a'], desactivadores: [], aprobada: true, created_at: '2026-11-02T00:00:00Z', ...extra,
});
const actor = (rol: string) => ({ userId: 'u1', rol, puede: () => true });

beforeEach(() => {
  db.tablas = {
    entidades_wallet: { data: [entidad(E_VISIBLE, 'ANA'), entidad(E_OCULTA, 'SECRETO', { proveedor_id: P_OCULTO })], error: null },
    entidad_fichas: { data: [], error: null }, banca_entidad: { data: [], error: null },
    entidad_reglas: { data: [regla(REGLA)], error: null },
  };
  db.rpc.mockReset();
  db.rpc.mockResolvedValue({ data: { existe: true, cambio: true }, error: null });
  db.ocultos = [P_OCULTO];
});

describe('listarReglas', () => {
  it('solo administración; filtra por estado y oculta las reglas de entidades ocultas', async () => {
    expect(await listarReglas(actor('trabajador'), { limite: 50, desplazamiento: 0 })).toMatchObject({ codigo: 403 });
    db.tablas.entidad_reglas = { data: [
      regla(REGLA), regla('a0000000-0000-4000-8000-000000000002', { aprobada: false, tipo: 'categoria' }),
      regla('a0000000-0000-4000-8000-000000000003', { entidad_id: E_OCULTA }), regla('a0000000-0000-4000-8000-000000000004', { activa: false }),
    ], error: null };
    const todas = await listarReglas(actor('administracion'), { limite: 50, desplazamiento: 0 });
    if ('error' in todas) throw new Error(todas.error);
    expect(todas.reglas.map(r => r.id)).not.toContain('a0000000-0000-4000-8000-000000000003');
    expect(JSON.stringify(todas)).not.toContain('SECRETO');
    const pend = await listarReglas(actor('administracion'), { estado: 'pendiente', limite: 50, desplazamiento: 0 });
    expect('reglas' in pend && pend.reglas.map(r => [r.tipo, r.pendienteDeAprobacion])).toEqual([['categoria', true]]);
    const inact = await listarReglas(actor('superadmin'), { estado: 'inactiva', limite: 50, desplazamiento: 0 });
    expect('reglas' in inact && inact.reglas).toHaveLength(1);
  });
  it('muestra cuántos usuarios distintos confirmaron o corrigieron, sin exponer sus ids', async () => {
    db.tablas.entidad_reglas = { data: [regla(REGLA, { confirmadores: ['u-secreto-1', 'u-secreto-2'], desactivadores: ['u-3'] })], error: null };
    const r = await listarReglas(actor('administracion'), { limite: 50, desplazamiento: 0 });
    if ('error' in r) throw new Error(r.error);
    expect(r.reglas[0]).toMatchObject({ confirmadoPorUsuarios: 2, corregidoPorUsuarios: 1 });
    expect(JSON.stringify(r)).not.toContain('u-secreto');
  });
  it('sin la migración responde 503 con el nombre del archivo', async () => {
    db.tablas.entidades_wallet = { data: null, error: { code: '42P01', message: 'x' } };
    expect(await listarReglas(actor('administracion'), { limite: 50, desplazamiento: 0 })).toEqual({ error: MENSAJE_ENTIDADES_PENDIENTE, codigo: 503 });
  });
});

describe('cambiarRegla y sincronizarCatalogo', () => {
  it('llama a la función atómica con el usuario y la acción (la auditoría la escribe la base en la misma transacción)', async () => {
    for (const accion of ['desactivar', 'reactivar', 'aprobar'] as const) {
      expect(await cambiarRegla(actor('administracion'), REGLA, accion)).toEqual({ ok: true, cambio: true });
    }
    expect(db.rpc.mock.calls.map(c => [c[0], (c[1] as Record<string, unknown>).p_accion, (c[1] as Record<string, unknown>).p_usuario])).toEqual([
      ['etiquetado_regla_cambiar', 'desactivar', 'u1'], ['etiquetado_regla_cambiar', 'reactivar', 'u1'], ['etiquetado_regla_cambiar', 'aprobar', 'u1'],
    ]);
  });
  it('es idempotente: repetir la acción devuelve cambio:false', async () => {
    db.rpc.mockResolvedValue({ data: { existe: true, cambio: false }, error: null });
    expect(await cambiarRegla(actor('administracion'), REGLA, 'desactivar')).toEqual({ ok: true, cambio: false });
  });
  it('un trabajador no puede; una regla inexistente o de una entidad oculta da 404', async () => {
    expect(await cambiarRegla(actor('trabajador'), REGLA, 'aprobar')).toMatchObject({ codigo: 403 });
    db.tablas.entidad_reglas = { data: [], error: null };
    expect(await cambiarRegla(actor('administracion'), REGLA, 'aprobar')).toMatchObject({ codigo: 404 });
    db.tablas.entidad_reglas = { data: [regla(REGLA, { entidad_id: E_OCULTA })], error: null };
    expect(await cambiarRegla(actor('administracion'), REGLA, 'aprobar')).toMatchObject({ codigo: 404 });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it('sincronizar devuelve los conteos y solo la pide administración', async () => {
    expect(await sincronizarCatalogo(actor('trabajador'))).toMatchObject({ codigo: 403 });
    db.rpc.mockResolvedValue({ data: { creadas: 3, actualizadas: 2, omitidas_por_nombre_repetido: 1 }, error: null });
    expect(await sincronizarCatalogo(actor('administracion'))).toEqual({ creadas: 3, actualizadas: 2, omitidasPorNombreRepetido: 1 });
    db.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
    expect(await sincronizarCatalogo(actor('administracion'))).toEqual({ error: MENSAJE_ENTIDADES_PENDIENTE, codigo: 503 });
  });
});

describe('rutas de administración (router real)', () => {
  let servidor: Server;
  let base = '';
  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/cochinito', router);
    await new Promise<void>(resolve => { servidor = app.listen(0, resolve); });
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  });
  afterAll(() => { servidor.close(); });
  beforeEach(() => {
    for (const k of Object.keys(db.usuarios)) delete db.usuarios[k];
    db.usuarios.root = { rol: 'superadmin', permisos: null, activo: true };
    db.usuarios.admin = { rol: 'administracion', permisos: permisos(['cochinito', 'ver']), activo: true };
    db.usuarios.cajero = { rol: 'trabajador', permisos: permisos(['cochinito', 'ver'], ['cochinito', 'editar']), activo: true };
    db.usuarios.nadie = { rol: 'trabajador', permisos: [], activo: true };
  });
  const llamar = async (metodo: string, ruta: string, usuario: string | null) => {
    const res = await fetch(`${base}${ruta}`, { method: metodo, headers: { 'Content-Type': 'application/json', ...(usuario ? { Authorization: `Bearer ${usuario}` } : {}) }, body: metodo === 'GET' ? undefined : '{}' });
    return { status: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> | null };
  };
  const RUTAS: Array<[string, string]> = [
    ['GET', '/api/cochinito/entidades/reglas'], ['POST', `/api/cochinito/entidades/reglas/${REGLA}/desactivar`],
    ['POST', `/api/cochinito/entidades/reglas/${REGLA}/reactivar`], ['POST', `/api/cochinito/entidades/reglas/${REGLA}/aprobar`], ['POST', '/api/cochinito/entidades/sincronizar'],
  ];
  it('sin sesión 401; sin permiso de ver 403; un cajero con permisos de editar tampoco administra reglas', async () => {
    for (const [m, r] of RUTAS) {
      expect((await llamar(m, r, null)).status, `${m} ${r}`).toBe(401);
      expect((await llamar(m, r, 'nadie')).status, `${m} ${r}`).toBe(403);
      expect((await llamar(m, r, 'cajero')).status, `${m} ${r}`).toBe(403);
    }
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it('administración y superadmin pueden', async () => {
    for (const u of ['admin', 'root']) for (const [m, r] of RUTAS) expect((await llamar(m, r, u)).status, `${u} ${m} ${r}`).toBe(200);
  });
  it('un id que no es UUID da 400 y filtros inválidos 400; no existe DELETE', async () => {
    expect((await llamar('POST', '/api/cochinito/entidades/reglas/abc/aprobar', 'admin')).status).toBe(400);
    expect((await llamar('POST', `/api/cochinito/entidades/reglas/${'a'.repeat(8000)}/aprobar`, 'admin')).status).toBe(400);
    expect((await llamar('GET', '/api/cochinito/entidades/reglas?estado=rara', 'admin')).status).toBe(400);
    expect((await llamar('GET', '/api/cochinito/entidades/reglas?limite=101', 'admin')).status).toBe(400);
    expect((await llamar('DELETE', `/api/cochinito/entidades/reglas/${REGLA}`, 'root')).status).toBe(404);
  });
  it('una regla inexistente responde 404', async () => {
    db.tablas.entidad_reglas = { data: [], error: null };
    expect((await llamar('POST', `/api/cochinito/entidades/reglas/${REGLA}/aprobar`, 'admin')).status).toBe(404);
  });
});
