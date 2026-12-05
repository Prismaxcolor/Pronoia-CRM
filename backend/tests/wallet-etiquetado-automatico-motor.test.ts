import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Etiquetado automático con el motor REAL y la base simulada: no actúa sobre anulados ni sobre cuentas donde la
 * persona no puede editar, no pisa lo confirmado, y con la migración sin aplicar no escribe ni ensucia los logs.
 */

interface Llamada { tabla: string; op: string; payload: unknown; filtros: unknown[][] }
type Resp = { data: unknown; error: { code?: string; message?: string } | null };

const db = vi.hoisted(() => ({
  tablas: {} as Record<string, unknown>,
  llamadas: [] as Array<{ tabla: string; op: string; payload: unknown; filtros: unknown[][] }>,
  rpc: vi.fn(),
  editar: null as ReadonlySet<string> | null,
}));

vi.mock('../src/config/supabase.js', () => ({
  supabaseAdmin: {
    rpc: (...a: unknown[]) => db.rpc(...a),
    from: (tabla: string) => {
      const ctx: Llamada = { tabla, op: 'select', payload: undefined, filtros: [] };
      const resolver = (): Resp => {
        db.llamadas.push({ ...ctx });
        const v = db.tablas[tabla];
        const r = typeof v === 'function' ? (v as (c: Llamada) => Resp)(ctx) : (v as Resp | undefined);
        return r && typeof r === 'object' && 'data' in r ? r : { data: [], error: null };
      };
      const proxy: unknown = new Proxy({}, {
        get: (_t, prop: string) => {
          if (prop === 'then') return (ok: (v: Resp) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resolver()).then(ok, ko);
          if (prop === 'maybeSingle' || prop === 'single') return async () => { const r = resolver(); return Array.isArray(r.data) ? { data: r.data[0] ?? null, error: r.error } : r; };
          return (...args: unknown[]) => {
            if (['insert', 'update', 'upsert', 'delete'].includes(prop)) { ctx.op = prop; ctx.payload = args[0]; } else ctx.filtros.push([prop, ...args]);
            return proxy;
          };
        },
      });
      return proxy;
    },
  },
}));
vi.mock('../src/services/proveedor-oculto.js', () => ({ idsProveedoresOcultos: async () => [] }));
vi.mock('../src/services/banca-acceso-service.js', () => ({
  bancasPermitidas: async () => null,
  accesoBancas: async () => ({ ver: null, editar: db.editar }),
}));
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, clienteIp: () => '127.0.0.1' }));

const { logger } = await import('../src/utils/logger.js');
const { ejecutarEtiquetadoAutomatico, reiniciarEstadoEtiquetadoAutomatico } = await import('../src/services/entidades-etiquetado-auto.js');

const ENT_IE = 'e0000000-0000-4000-8000-000000000002';
const PROV_IE = 'f0000000-0000-4000-8000-000000000001';
const M = (n: number): string => `a0000000-0000-4000-8000-00000000000${n}`;
const B1 = 'b0000000-0000-4000-8000-000000000001';
const B2 = 'b0000000-0000-4000-8000-000000000002';
const actor = { userId: 'u', rol: 'administracion', puede: () => true };

const movFila = (n: number, extra: Record<string, unknown> = {}) => ({
  id: M(n), tipo: 'egreso', monto: 10, moneda: 'USD', descripcion: '', fecha: '2026-11-10', categoria_id: null,
  banca_origen_id: B1, banca_destino_id: null, proveedor_id: null, cliente_id: null, mesa_cambista_id: null,
  comision_de_id: null, mesa_comision_de_id: null, anulado: false, ...extra,
});
const entidad = { id: ENT_IE, nombre: 'INSTITUTO ELECTRICO', nombre_norm: 'INSTITUTO ELECTRICO', clase: 'empresa', roles: [], color: null, activo: true, origen: 'sistema', creado_por: null, created_at: '2026-11-01T00:00:00Z', proveedor_id: PROV_IE, cliente_id: null, cambista_id: null, trabajador_id: null, vehiculo_id: null };

/** `movimientos`: las lecturas con `.in('id', …)` devuelven esas filas; la búsqueda de comisiones hijas (`.or`) no devuelve nada. */
function movimientosCon(filas: Array<ReturnType<typeof movFila>>) {
  return (c: Llamada): Resp => {
    if (c.filtros.some(f => f[0] === 'or')) return { data: [], error: null };
    const ids = (c.filtros.find(f => f[0] === 'in')?.[2] as string[] | undefined) ?? [];
    return { data: filas.filter(f => ids.includes(f.id)), error: null };
  };
}

beforeEach(() => {
  db.tablas = {
    entidades_wallet: { data: [entidad], error: null }, entidad_fichas: { data: [], error: null },
    entidad_reglas: { data: [], error: null }, banca_entidad: { data: [], error: null },
  };
  db.llamadas.length = 0;
  db.rpc.mockReset();
  db.rpc.mockResolvedValue({ data: { cambio: true }, error: null });
  db.editar = null;
  vi.mocked(logger.warn).mockClear();
  vi.mocked(logger.error).mockClear();
  reiniciarEstadoEtiquetadoAutomatico();
});

const rpcs = (): Array<Record<string, unknown>> => db.rpc.mock.calls.map(c => c[1] as Record<string, unknown>);

describe('el motor real tras crear un movimiento', () => {
  it('asigna sola la persona de un pago a proveedor (señal estructural)', async () => {
    db.tablas.movimientos = movimientosCon([movFila(1, { proveedor_id: PROV_IE })]);
    await ejecutarEtiquetadoAutomatico(actor, [M(1)]);
    expect(rpcs()).toHaveLength(1);
    expect(rpcs()[0]).toMatchObject({ p_movimiento_id: M(1), p_modo: 'automatica', p_principal: ENT_IE, p_usuario: null });
  });
  it('no actúa sobre un movimiento anulado', async () => {
    db.tablas.movimientos = movimientosCon([movFila(1, { proveedor_id: PROV_IE, anulado: true })]);
    await ejecutarEtiquetadoAutomatico(actor, [M(1)]);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.llamadas.filter(l => ['insert', 'update', 'upsert', 'delete'].includes(l.op))).toHaveLength(0);
  });
  it('no actúa sobre un movimiento de una cuenta donde la persona no puede editar', async () => {
    db.editar = new Set([B2]);
    db.tablas.movimientos = movimientosCon([movFila(1, { proveedor_id: PROV_IE, banca_origen_id: B1 })]);
    await ejecutarEtiquetadoAutomatico(actor, [M(1)]);
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it('no pisa lo que una persona ya confirmó', async () => {
    db.tablas.movimientos = movimientosCon([movFila(1, { proveedor_id: PROV_IE })]);
    db.tablas.movimiento_entidades = { data: [{ movimiento_id: M(1), rol: 'principal', entidad_id: ENT_IE, estado: 'confirmada', fuente: 'manual', puntaje: null }], error: null };
    await ejecutarEtiquetadoAutomatico(actor, [M(1)]);
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it('un movimiento sin señal no inventa personas: solo va a la bandeja, sin crear entidades', async () => {
    db.tablas.movimientos = movimientosCon([movFila(1, { descripcion: 'compra varia' })]);
    await ejecutarEtiquetadoAutomatico(actor, [M(1)]);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.llamadas.filter(l => l.tabla === 'entidades_wallet' && l.op !== 'select')).toHaveLength(0);
  });
});

describe('la migración sin aplicar', () => {
  it('tabla inexistente: no escribe nada, no lanza, avisa una sola vez y no usa error', async () => {
    db.tablas.entidades_wallet = { data: null, error: { code: '42P01', message: 'relation "entidades_wallet" does not exist' } };
    db.tablas.movimientos = movimientosCon([movFila(1, { proveedor_id: PROV_IE })]);
    for (const n of [1, 2, 3]) await expect(ejecutarEtiquetadoAutomatico(actor, [M(n)])).resolves.toBeUndefined();
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.llamadas.filter(l => ['insert', 'update', 'upsert', 'delete'].includes(l.op))).toHaveLength(0);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.error).not.toHaveBeenCalled();
  });
  it('función inexistente (tablas sí, RPC no, caso anómalo): no lanza ni registra errores', async () => {
    db.tablas.movimientos = movimientosCon([movFila(1, { proveedor_id: PROV_IE })]);
    db.rpc.mockResolvedValue({ data: null, error: { code: '42883', message: 'function etiquetado_aplicar does not exist' } });
    await expect(ejecutarEtiquetadoAutomatico(actor, [M(1)])).resolves.toBeUndefined();
    await expect(ejecutarEtiquetadoAutomatico(actor, [M(1)])).resolves.toBeUndefined();
    expect(logger.error).not.toHaveBeenCalled();
  });
});
