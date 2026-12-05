import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Cableado de las rutas de etiquetas por persona (router real): autenticación, permisos, validación estricta,
 * ids de ruta, acceso por cuenta, mapeo de fallos (503 con el nombre de la migración) y límite de escrituras.
 * Los servicios son dobles: la lógica se prueba en wallet-entidades-service.test.ts.
 */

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
const s = vi.hoisted(() => ({
  listarEntidades: vi.fn(), crearEntidad: vi.fn(), actualizarEntidad: vi.fn(), leerAsignaciones: vi.fn(), leerAsignacionesPorRango: vi.fn(),
  asignarEntidades: vi.fn(), quitarEntidades: vi.fn(), listarCola: vi.fn(), posponerCola: vi.fn(), sugerirParaBorrador: vi.fn(), reevaluarMovimientos: vi.fn(),
  bancasPermitidas: vi.fn(),
}));
const editables = vi.hoisted(() => ({ valor: null as ReadonlySet<string> | null }));
vi.mock('../src/services/entidades-wallet-service.js', () => ({
  listarEntidades: s.listarEntidades, crearEntidad: s.crearEntidad, actualizarEntidad: s.actualizarEntidad, leerAsignaciones: s.leerAsignaciones, leerAsignacionesPorRango: s.leerAsignacionesPorRango,
}));
vi.mock('../src/services/entidades-etiquetado-service.js', () => ({
  asignarEntidades: s.asignarEntidades, quitarEntidades: s.quitarEntidades, listarCola: s.listarCola, posponerCola: s.posponerCola,
  sugerirParaBorrador: s.sugerirParaBorrador, reevaluarMovimientos: s.reevaluarMovimientos,
}));
vi.mock('../src/services/banca-acceso-service.js', () => ({
  bancasPermitidas: s.bancasPermitidas,
  accesoBancas: async (...args: unknown[]) => ({ ver: await s.bancasPermitidas(...args), editar: editables.valor }),
  idsBancasDeMovimiento: vi.fn(async () => ['b-del-movimiento']),
}));
vi.mock('../src/services/edicion-autorizada-service.js', () => ({
  esSuperadminEnBd: async (id: string) => usuarios[id]?.rol === 'superadmin' && usuarios[id]?.activo === true,
  obtenerUsuarioVigente: async (id: string) => (usuarios[id] ? { rol: usuarios[id].rol, activo: usuarios[id].activo } : null),
}));
vi.mock('../src/utils/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  clienteIp: () => '127.0.0.1',
}));

const { default: router, LIMITE_LECTURAS_ASIGNACIONES_POR_MINUTO, LIMITE_ESCRITURAS_ENTIDADES_POR_MINUTO, LIMITE_REEVALUACIONES_POR_MINUTO } = await import('../src/routes/entidades-wallet.js');
const { MENSAJE_ENTIDADES_PENDIENTE } = await import('../src/services/entidades-wallet-datos.js');

const MOV = '11111111-1111-4111-8111-111111111111';
const ENT = '22222222-2222-4222-8222-222222222222';
const ENT2 = '33333333-3333-4333-8333-333333333333';
const permisos = (...pares: Array<[string, string]>): Perm[] => pares.map(([recurso, accion]) => ({ recurso, accion }));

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
  for (const k of Object.keys(usuarios)) delete usuarios[k];
  usuarios.root = { rol: 'superadmin', permisos: null, activo: true };
  usuarios.admin = { rol: 'administracion', permisos: permisos(['cochinito', 'ver'], ['cochinito', 'editar']), activo: true };
  usuarios.lector = { rol: 'trabajador', permisos: permisos(['cochinito', 'ver']), activo: true };
  usuarios.cajero = { rol: 'trabajador', permisos: permisos(['cochinito', 'ver'], ['cochinito', 'crear'], ['cochinito', 'editar']), activo: true };
  usuarios.nadie = { rol: 'trabajador', permisos: [], activo: true };
  editables.valor = null;
  for (const f of Object.values(s)) f.mockReset();
  s.bancasPermitidas.mockResolvedValue(null);
  s.listarEntidades.mockResolvedValue({ entidades: [], total: 0, limite: 100, desplazamiento: 0 });
  s.asignarEntidades.mockResolvedValue({ ok: true, cambio: true, asignaciones: [] });
  s.quitarEntidades.mockResolvedValue({ ok: true, cambio: true });
  s.posponerCola.mockResolvedValue({ ok: true });
  s.reevaluarMovimientos.mockResolvedValue({ asignadas: 1, sugeridas: 0, preguntar: 0, omitidas: 0, fallidas: 0 });
  s.crearEntidad.mockResolvedValue({ entidad: { id: ENT, nombre: 'Ana' }, repetida: false });
  s.actualizarEntidad.mockResolvedValue({ entidad: { id: ENT, nombre: 'Ana' } });
});

async function llamar(metodo: string, ruta: string, usuario: string | null, body?: unknown) {
  const res = await fetch(`${base}${ruta}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(usuario ? { Authorization: `Bearer ${usuario}` } : {}) },
    body: body === undefined || metodo === 'GET' ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> | null };
}

describe('autenticación y permisos', () => {
  it('sin sesión 401 en todas las rutas', async () => {
    const rutas: Array<[string, string]> = [
      ['GET', '/api/cochinito/entidades'], ['POST', '/api/cochinito/entidades'], ['PATCH', `/api/cochinito/entidades/${ENT}`],
      ['GET', '/api/cochinito/entidades/cola'], ['GET', '/api/cochinito/entidades/sugerencias?tipo=egreso'], ['GET', `/api/cochinito/entidades/asignaciones?ids=${MOV}`],
      ['PUT', `/api/cochinito/movimientos/${MOV}/entidades`], ['POST', `/api/cochinito/movimientos/${MOV}/entidades/quitar`],
      ['POST', `/api/cochinito/entidades/cola/${MOV}/posponer`], ['POST', '/api/cochinito/entidades/reevaluar'],
    ];
    for (const [m, r] of rutas) expect((await llamar(m, r, null, {})).status, `${m} ${r}`).toBe(401);
  });
  it('sin permiso de ver no se lee nada', async () => {
    expect((await llamar('GET', '/api/cochinito/entidades', 'nadie')).status).toBe(403);
    expect((await llamar('GET', '/api/cochinito/entidades/cola', 'nadie')).status).toBe(403);
    expect(s.listarEntidades).not.toHaveBeenCalled();
  });
  it('un lector puede leer pero no decidir', async () => {
    expect((await llamar('GET', '/api/cochinito/entidades', 'lector')).status).toBe(200);
    expect((await llamar('PUT', `/api/cochinito/movimientos/${MOV}/entidades`, 'lector', { principal: { noAplica: true } })).status).toBe(403);
    expect((await llamar('POST', `/api/cochinito/movimientos/${MOV}/entidades/quitar`, 'lector', {})).status).toBe(403);
    expect(s.asignarEntidades).not.toHaveBeenCalled();
  });
  it('solo superadmin y administración tocan el catálogo y reevalúan; un cajero con permisos de editar no', async () => {
    for (const [m, r, b] of [['POST', '/api/cochinito/entidades', { nombre: 'Ana' }], ['PATCH', `/api/cochinito/entidades/${ENT}`, { activo: false }], ['POST', '/api/cochinito/entidades/reevaluar', { movimientoIds: [MOV] }]] as const) {
      expect((await llamar(m, r, 'cajero', b)).status, `cajero ${m} ${r}`).toBe(403);
      expect((await llamar(m, r, 'lector', b)).status, `lector ${m} ${r}`).toBe(403);
    }
    expect(s.crearEntidad).not.toHaveBeenCalled();
    expect(s.actualizarEntidad).not.toHaveBeenCalled();
    expect(s.reevaluarMovimientos).not.toHaveBeenCalled();
    expect((await llamar('POST', '/api/cochinito/entidades', 'admin', { nombre: 'Ana' })).status).toBe(201);
    expect((await llamar('POST', '/api/cochinito/entidades', 'root', { nombre: 'Beto' })).status).toBe(201);
  });
  it('un cajero decide por movimiento con el servicio recibiendo su actor', async () => {
    const r = await llamar('PUT', `/api/cochinito/movimientos/${MOV}/entidades`, 'cajero', { principal: { entidadId: ENT } });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(s.asignarEntidades).toHaveBeenCalledWith(expect.objectContaining({ userId: 'cajero', rol: 'trabajador' }), MOV, { principal: { entidadId: ENT } });
  });
  it('el actor que recibe el servicio refleja los permisos reales (puede ver proveedores: no)', async () => {
    await llamar('GET', '/api/cochinito/entidades', 'lector');
    const a = s.listarEntidades.mock.calls[0][0] as { puede: (r: string, a: string) => boolean };
    expect(a.puede('cochinito', 'ver')).toBe(true);
    expect(a.puede('proveedores', 'ver')).toBe(false);
  });
});

describe('validación estricta', () => {
  const PUT = `/api/cochinito/movimientos/${MOV}/entidades`;
  it('rechaza cuerpos inválidos de asignación sin llamar al servicio', async () => {
    const malos: unknown[] = [
      {}, { principal: {} }, { principal: { entidadId: 'no-uuid' } }, { principal: { noAplica: false } },
      { principal: { entidadId: ENT, extra: 1 } }, { principal: { entidadId: ENT }, secundaria: { entidadId: ENT } },
      { principal: { noAplica: true }, secundaria: { entidadId: ENT } }, { principal: { entidadId: ENT }, otro: 1 },
      { principal: { entidadId: ENT }, secundaria: { entidadId: 'x' } },
    ];
    for (const b of malos) expect((await llamar('PUT', PUT, 'cajero', b)).status, JSON.stringify(b)).toBe(400);
    expect(s.asignarEntidades).not.toHaveBeenCalled();
  });
  it('acepta principal, "No aplica", y principal con secundaria o secundaria null', async () => {
    for (const b of [{ principal: { entidadId: ENT } }, { principal: { noAplica: true } }, { principal: { entidadId: ENT }, secundaria: { entidadId: ENT2 } }, { principal: { entidadId: ENT }, secundaria: null }]) {
      expect((await llamar('PUT', PUT, 'cajero', b)).status).toBe(200);
    }
  });
  it('ids de ruta que no son UUID dan 400 sin tocar nada', async () => {
    const LARGO = 'a'.repeat(8000);
    for (const id of ['abc', LARGO]) {
      expect((await llamar('PUT', `/api/cochinito/movimientos/${id}/entidades`, 'cajero', { principal: { noAplica: true } })).status).toBe(400);
      expect((await llamar('POST', `/api/cochinito/movimientos/${id}/entidades/quitar`, 'cajero', {})).status).toBe(400);
      expect((await llamar('POST', `/api/cochinito/entidades/cola/${id}/posponer`, 'cajero', {})).status).toBe(400);
      expect((await llamar('PATCH', `/api/cochinito/entidades/${id}`, 'admin', { activo: false })).status).toBe(400);
    }
    expect(s.asignarEntidades).not.toHaveBeenCalled();
    expect(s.quitarEntidades).not.toHaveBeenCalled();
    expect(s.posponerCola).not.toHaveBeenCalled();
    expect(s.actualizarEntidad).not.toHaveBeenCalled();
  });
  it('alta: nombre obligatorio y acotado, sin campos de más (nada de vínculos a fichas)', async () => {
    const URL = '/api/cochinito/entidades';
    for (const b of [{}, { nombre: '' }, { nombre: '   ' }, { nombre: 'x'.repeat(81) }, { nombre: 'Ana', proveedor_id: ENT }, { nombre: 'Ana', proveedorId: ENT }, { nombre: 'Ana', clase: 'otra-cosa' }, { nombre: 'Ana', color: 'rojo' }, { nombre: 'Ana', roles: Array(7).fill('a') }]) {
      expect((await llamar('POST', URL, 'admin', b)).status, JSON.stringify(b)).toBe(400);
    }
    expect(s.crearEntidad).not.toHaveBeenCalled();
    expect((await llamar('POST', URL, 'admin', { nombre: '  Ana  ', color: '#abcdef' })).status).toBe(201);
    expect(s.crearEntidad.mock.calls[0][1]).toMatchObject({ nombre: 'Ana', color: '#ABCDEF', clase: 'persona', roles: [] });
  });
  it('alta repetida (doble toque) responde 200 con repetida:true', async () => {
    s.crearEntidad.mockResolvedValue({ entidad: { id: ENT }, repetida: true });
    const r = await llamar('POST', '/api/cochinito/entidades', 'admin', { nombre: 'Ana' });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json).toMatchObject({ repetida: true });
  });
  it('edición: nada que cambiar o campos ajenos dan 400', async () => {
    expect((await llamar('PATCH', `/api/cochinito/entidades/${ENT}`, 'admin', {})).status).toBe(400);
    expect((await llamar('PATCH', `/api/cochinito/entidades/${ENT}`, 'admin', { proveedor_id: ENT })).status).toBe(400);
    expect((await llamar('PATCH', `/api/cochinito/entidades/${ENT}`, 'admin', { activo: false })).status).toBe(200);
  });
  it('reevaluar: máximo 100, al menos 1, solo UUID', async () => {
    const URL = '/api/cochinito/entidades/reevaluar';
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`);
    expect((await llamar('POST', URL, 'admin', { movimientoIds: [] })).status).toBe(400);
    expect((await llamar('POST', URL, 'admin', { movimientoIds: ids(101) })).status).toBe(400);
    expect((await llamar('POST', URL, 'admin', { movimientoIds: ['x'] })).status).toBe(400);
    expect((await llamar('POST', URL, 'admin', { movimientoIds: ids(100) })).status).toBe(200);
    expect((await llamar('POST', URL, 'admin', { movimientoIds: [MOV, MOV] })).status).toBe(200);
    expect(s.reevaluarMovimientos.mock.calls[1][1]).toEqual([MOV]);
  });
  it('consultas: límites de página, motivo y lista de ids acotados', async () => {
    expect((await llamar('GET', '/api/cochinito/entidades/cola?limite=51', 'lector')).status).toBe(400);
    expect((await llamar('GET', '/api/cochinito/entidades/cola?limite=0', 'lector')).status).toBe(400);
    expect((await llamar('GET', '/api/cochinito/entidades/cola?motivo=raro', 'lector')).status).toBe(400);
    expect((await llamar('GET', '/api/cochinito/entidades?limite=abc', 'lector')).status).toBe(400);
    expect((await llamar('GET', '/api/cochinito/entidades/asignaciones?ids=x', 'lector')).status).toBe(400);
    expect((await llamar('GET', '/api/cochinito/entidades/asignaciones', 'lector')).status).toBe(400);
    const muchos = Array.from({ length: 201 }, (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`).join(',');
    expect((await llamar('GET', `/api/cochinito/entidades/asignaciones?ids=${muchos}`, 'lector')).status).toBe(400);
    s.listarCola.mockResolvedValue({ items: [], total: 0, limite: 10, desplazamiento: 0 });
    expect((await llamar('GET', '/api/cochinito/entidades/cola', 'lector')).status).toBe(200);
    expect(s.listarCola.mock.calls[0][1]).toMatchObject({ limite: 10, desplazamiento: 0, incluirPospuestas: false });
  });
  it('asignaciones: por ids o por rango (excluyentes), con fechas, cuentas y página acotadas', async () => {
    const A = '/api/cochinito/entidades/asignaciones';
    const malos = ['?desde=2026-11-01', '?hasta=2026-11-30', '?desde=2026-11-30&hasta=2026-11-01', '?desde=2026-13-45&hasta=2026-11-30',
      '?desde=hoy&hasta=2026-11-30', `?ids=${MOV}&desde=2026-11-01&hasta=2026-11-30`, '?desde=2026-11-01&hasta=2026-11-30&bancaIds=x',
      '?desde=2026-11-01&hasta=2026-11-30&limite=201', '?desde=2026-11-01&hasta=2026-11-30&limite=0'];
    for (const q of malos) expect((await llamar('GET', A + q, 'lector')).status, q).toBe(400);
    expect(s.leerAsignacionesPorRango).not.toHaveBeenCalled();
    s.leerAsignacionesPorRango.mockResolvedValue({ asignaciones: [], siguiente: null });
    const r = await llamar('GET', `${A}?desde=2026-11-01&hasta=2026-11-30&bancaIds=${ENT},${ENT2}&limite=50&desplazamiento=50`, 'lector');
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(s.leerAsignacionesPorRango.mock.calls[0][1]).toEqual({ desde: '2026-11-01', hasta: '2026-11-30', bancaIds: [ENT, ENT2], limite: 50, desplazamiento: 50 });
    expect(s.leerAsignaciones).not.toHaveBeenCalled();
    expect((await llamar('GET', `${A}?desde=2026-11-01&hasta=2026-11-30`, 'nadie')).status).toBe(403);
  });
  it('sugerencias: tipo obligatorio y ids válidos', async () => {
    expect((await llamar('GET', '/api/cochinito/entidades/sugerencias', 'lector')).status).toBe(400);
    expect((await llamar('GET', '/api/cochinito/entidades/sugerencias?tipo=egreso&bancaOrigenId=x', 'lector')).status).toBe(400);
    s.sugerirParaBorrador.mockResolvedValue({ decision: 'preguntar', sugerencias: [], nombresNoReconocidos: [] });
    expect((await llamar('GET', '/api/cochinito/entidades/sugerencias?tipo=egreso&descripcion=hola', 'lector')).status).toBe(200);
  });
});

describe('acceso por cuenta y fallos', () => {
  it('sin acceso de edición a las cuentas del movimiento, 403', async () => {
    s.bancasPermitidas.mockResolvedValue(new Set(['otra-cuenta']));
    editables.valor = new Set(['otra-cuenta']);
    const PUT = `/api/cochinito/movimientos/${MOV}/entidades`;
    expect((await llamar('PUT', PUT, 'cajero', { principal: { noAplica: true } })).status).toBe(403);
    expect((await llamar('POST', `/api/cochinito/movimientos/${MOV}/entidades/quitar`, 'cajero', {})).status).toBe(403);
    expect((await llamar('POST', `/api/cochinito/entidades/cola/${MOV}/posponer`, 'cajero', {})).status).toBe(403);
    expect(s.asignarEntidades).not.toHaveBeenCalled();
  });
  it('un 503 por migración pendiente conserva el mensaje con el nombre del archivo', async () => {
    s.listarEntidades.mockResolvedValue({ error: MENSAJE_ENTIDADES_PENDIENTE, codigo: 503 });
    s.asignarEntidades.mockResolvedValue({ error: MENSAJE_ENTIDADES_PENDIENTE, codigo: 503 });
    const a = await llamar('GET', '/api/cochinito/entidades', 'lector');
    const b = await llamar('PUT', `/api/cochinito/movimientos/${MOV}/entidades`, 'cajero', { principal: { noAplica: true } });
    for (const r of [a, b]) {
      expect(r.status).toBe(503);
      expect(String(r.json?.error)).toContain('migration_entidades_wallet.sql');
    }
  });
  it('404 y 409 de los servicios se propagan', async () => {
    s.asignarEntidades.mockResolvedValueOnce({ error: 'Movimiento no encontrado.', codigo: 404 });
    s.asignarEntidades.mockResolvedValueOnce({ error: 'No se puede etiquetar un movimiento anulado.', codigo: 409 });
    const PUT = `/api/cochinito/movimientos/${MOV}/entidades`;
    expect((await llamar('PUT', PUT, 'cajero', { principal: { noAplica: true } })).status).toBe(404);
    expect((await llamar('PUT', PUT, 'cajero', { principal: { noAplica: true } })).status).toBe(409);
  });
  it('no existe ninguna ruta DELETE: las personas se archivan, no se borran', async () => {
    expect((await llamar('DELETE', `/api/cochinito/entidades/${ENT}`, 'root')).status).toBe(404);
  });
});

describe('límite de escrituras (al final: consume el cupo del usuario)', () => {
  it('constantes razonables', () => {
    expect(LIMITE_ESCRITURAS_ENTIDADES_POR_MINUTO).toBe(60);
    expect(LIMITE_REEVALUACIONES_POR_MINUTO).toBeLessThan(LIMITE_ESCRITURAS_ENTIDADES_POR_MINUTO);
  });
  it('la reevaluación se frena tras su cupo por minuto', async () => {
    usuarios.barrido = { rol: 'administracion', permisos: permisos(['cochinito', 'ver']), activo: true };
    const estados: number[] = [];
    for (let i = 0; i < LIMITE_REEVALUACIONES_POR_MINUTO + 2; i += 1) {
      estados.push((await llamar('POST', '/api/cochinito/entidades/reevaluar', 'barrido', { movimientoIds: [MOV] })).status);
    }
    expect(estados.slice(0, LIMITE_REEVALUACIONES_POR_MINUTO).every(e => e === 200)).toBe(true);
    expect(estados.slice(LIMITE_REEVALUACIONES_POR_MINUTO)).toEqual([429, 429]);
  });
  it('las lecturas de asignaciones se frenan tras su cupo (10 páginas por carga caben de sobra) y responden 429', async () => {
    usuarios.lector2 = { rol: 'trabajador', permisos: permisos(['cochinito', 'ver']), activo: true };
    s.leerAsignacionesPorRango.mockResolvedValue({ asignaciones: [], siguiente: null });
    expect(LIMITE_LECTURAS_ASIGNACIONES_POR_MINUTO).toBeGreaterThanOrEqual(10 * 10);
    const estados: number[] = [];
    for (let i = 0; i < LIMITE_LECTURAS_ASIGNACIONES_POR_MINUTO + 1; i += 1) {
      estados.push((await llamar('GET', '/api/cochinito/entidades/asignaciones?desde=2026-11-01&hasta=2026-11-30', 'lector2')).status);
    }
    expect(estados.slice(0, LIMITE_LECTURAS_ASIGNACIONES_POR_MINUTO).every(e => e === 200)).toBe(true);
    expect(estados[LIMITE_LECTURAS_ASIGNACIONES_POR_MINUTO]).toBe(429);
    expect((await llamar('GET', '/api/cochinito/entidades/asignaciones?desde=2026-11-01&hasta=2026-11-30', 'cajero')).status).toBe(200);
  });
  it('las escrituras por movimiento se frenan tras 60 por minuto y por usuario', async () => {
    usuarios.spam = { rol: 'trabajador', permisos: permisos(['cochinito', 'ver'], ['cochinito', 'editar']), activo: true };
    let ultimo = 0;
    for (let i = 0; i < LIMITE_ESCRITURAS_ENTIDADES_POR_MINUTO + 1; i += 1) {
      ultimo = (await llamar('POST', `/api/cochinito/movimientos/${MOV}/entidades/quitar`, 'spam', {})).status;
    }
    expect(ultimo).toBe(429);
    expect((await llamar('POST', `/api/cochinito/movimientos/${MOV}/entidades/quitar`, 'cajero', {})).status).toBe(200);
  });
});
