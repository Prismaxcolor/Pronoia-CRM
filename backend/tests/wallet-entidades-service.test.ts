import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Servicios de etiquetas por persona con la base simulada: privacidad (ocultos, permisos, cuentas), catálogo,
 * asignación manual, bandeja, sugerencias y reevaluación. Nada toca una base real.
 */

interface Llamada { tabla: string; op: string; payload: unknown; filtros: unknown[][] }
type Resp = { data: unknown; error: { code?: string; message?: string } | null };

const db = vi.hoisted(() => ({
  tablas: {} as Record<string, unknown>,
  llamadas: [] as Array<{ tabla: string; op: string; payload: unknown; filtros: unknown[][] }>,
  rpc: vi.fn(),
  ocultos: [] as string[],
  permitidas: null as ReadonlySet<string> | null,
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
        const r = typeof v === 'function' ? (v as (c: Llamada) => Resp)(ctx) : (v as Record<string, Resp> | undefined);
        if (r && typeof r === 'object' && 'data' in r) return r as Resp;
        if (r && typeof r === 'object' && ctx.op in r) return (r as Record<string, Resp>)[ctx.op];
        return { data: [], error: null };
      };
      const uno = (r: Resp): Resp => (Array.isArray(r.data) ? { data: r.data[0] ?? null, error: r.error } : r);
      const proxy: unknown = new Proxy({}, {
        get: (_t, prop: string) => {
          if (prop === 'then') return (ok: (v: Resp) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resolver()).then(ok, ko);
          if (prop === 'maybeSingle' || prop === 'single') return async () => uno(resolver());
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
vi.mock('../src/services/proveedor-oculto.js', () => ({ idsProveedoresOcultos: async () => db.ocultos }));
vi.mock('../src/services/banca-acceso-service.js', () => ({
  bancasPermitidas: async () => db.permitidas,
  accesoBancas: async () => ({ ver: db.permitidas, editar: db.editar ?? db.permitidas }),
}));
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, clienteIp: () => '127.0.0.1' }));

const { listarEntidades, crearEntidad, actualizarEntidad, leerAsignaciones, leerAsignacionesPorRango } = await import('../src/services/entidades-wallet-service.js');
const { asignarEntidades, quitarEntidades, listarCola, sugerirParaBorrador, reevaluarMovimientos, posponerCola, etiquetarMovimientoAutomatico } =
  await import('../src/services/entidades-etiquetado-service.js');
const { MENSAJE_ENTIDADES_PENDIENTE } = await import('../src/services/entidades-wallet-datos.js');

const U = 'u0000000-0000-4000-8000-000000000001';
const ENT = {
  olga: 'e0000000-0000-4000-8000-000000000001', ie: 'e0000000-0000-4000-8000-000000000002', oculta: 'e0000000-0000-4000-8000-000000000003',
  libre: 'e0000000-0000-4000-8000-000000000004', arch: 'e0000000-0000-4000-8000-000000000005',
};
const PROV_IE = 'p0000000-0000-4000-8000-000000000001';
const PROV_OCULTO = 'p0000000-0000-4000-8000-000000000002';
const TRAB_OLGA = 't0000000-0000-4000-8000-000000000001';
const M = (n: number): string => `m0000000-0000-4000-8000-00000000000${n}`;
const B1 = 'b0000000-0000-4000-8000-000000000001';
const B2 = 'b0000000-0000-4000-8000-000000000002';

const entidadFila = (id: string, nombre: string, extra: Record<string, unknown> = {}) => ({
  id, nombre, nombre_norm: nombre.toUpperCase(), clase: 'persona', roles: [], color: null, activo: true, origen: 'sistema',
  creado_por: null, created_at: '2026-11-01T00:00:00Z', proveedor_id: null, cliente_id: null, cambista_id: null, trabajador_id: null, vehiculo_id: null, ...extra,
});
const CATALOGO = [
  entidadFila(ENT.olga, 'OLGA RAMOS', { trabajador_id: TRAB_OLGA }),
  entidadFila(ENT.ie, 'INSTITUTO ELECTRICO', { proveedor_id: PROV_IE }),
  entidadFila(ENT.oculta, 'GIGI SECRETO', { proveedor_id: PROV_OCULTO }),
  entidadFila(ENT.libre, 'ALBERTO LIBRE'),
  entidadFila(ENT.arch, 'MARIA ARCHIVADA', { activo: false }),
];

const movFila = (n: number, extra: Record<string, unknown> = {}) => ({
  id: M(n), tipo: 'egreso', monto: 10, moneda: 'USD', descripcion: '', fecha: '2026-11-10', categoria_id: null,
  banca_origen_id: B1, banca_destino_id: null, proveedor_id: null, cliente_id: null, mesa_cambista_id: null,
  comision_de_id: null, mesa_comision_de_id: null, anulado: false, ...extra,
});

const actor = (rol = 'administracion', permitidos: string[] = ['cochinito:ver', 'cochinito:editar', 'proveedores:ver', 'clientes:ver', 'nomina:ver', 'vehiculos:ver', 'mesa_cambio:ver']) => ({
  userId: U, rol, puede: (r: string, a: string) => rol === 'superadmin' || permitidos.includes(`${r}:${a}`),
});

beforeEach(() => {
  db.tablas = { entidades_wallet: { data: CATALOGO, error: null }, entidad_fichas: { data: [], error: null }, entidad_reglas: { data: [], error: null }, banca_entidad: { data: [], error: null } };
  db.llamadas.length = 0;
  db.rpc.mockReset();
  db.rpc.mockResolvedValue({ data: { cambio: true }, error: null });
  db.ocultos = [PROV_OCULTO];
  db.permitidas = null;
  db.editar = null;
});

const llamadasA = (tabla: string, op: string): Llamada[] => db.llamadas.filter(l => l.tabla === tabla && l.op === op);

describe('catálogo: lectura y privacidad', () => {
  it('lista solo activas y visibles; oculta la entidad de un proveedor oculto', async () => {
    const r = await listarEntidades(actor(), { busqueda: '', incluirArchivadas: false, limite: 100, desplazamiento: 0 });
    if ('error' in r) throw new Error(r.error);
    expect(r.entidades.map(e => e.nombre).sort()).toEqual(['ALBERTO LIBRE', 'INSTITUTO ELECTRICO', 'OLGA RAMOS']);
  });
  it('el nombre de una entidad con fichas solo se ve con el permiso de la ficha (si no, no se ofrece)', async () => {
    const r = await listarEntidades(actor('trabajador', ['cochinito:ver']), { busqueda: '', incluirArchivadas: false, limite: 100, desplazamiento: 0 });
    if ('error' in r) throw new Error(r.error);
    expect(r.entidades.map(e => e.nombre)).toEqual(['ALBERTO LIBRE']);
  });
  it('busca sin acentos ni mayúsculas, pagina y puede incluir archivadas', async () => {
    const a = await listarEntidades(actor(), { busqueda: 'instituto', incluirArchivadas: false, limite: 100, desplazamiento: 0 });
    if ('error' in a) throw new Error(a.error);
    expect(a.entidades.map(e => e.id)).toEqual([ENT.ie]);
    const p = await listarEntidades(actor(), { busqueda: '', incluirArchivadas: true, limite: 2, desplazamiento: 2 });
    if ('error' in p) throw new Error(p.error);
    expect(p.total).toBe(4);
    expect(p.entidades).toHaveLength(2);
  });
  it('el superadmin sí ve las ocultas cuando la petición no las oculta', async () => {
    db.ocultos = [];
    const r = await listarEntidades(actor('superadmin'), { busqueda: 'gigi', incluirArchivadas: false, limite: 100, desplazamiento: 0 });
    if ('error' in r) throw new Error(r.error);
    expect(r.entidades.map(e => e.id)).toEqual([ENT.oculta]);
  });
  it('sin la migración responde 503 con el nombre del archivo', async () => {
    db.tablas.entidades_wallet = { data: null, error: { code: '42P01', message: 'relation "entidades_wallet" does not exist' } };
    const r = await listarEntidades(actor(), { busqueda: '', incluirArchivadas: false, limite: 10, desplazamiento: 0 });
    expect(r).toEqual({ error: MENSAJE_ENTIDADES_PENDIENTE, codigo: 503 });
    expect(MENSAJE_ENTIDADES_PENDIENTE).toContain('migration_entidades_wallet.sql');
  });
});

describe('catálogo: alta y edición', () => {
  const entrada = { nombre: 'Nuevo Proveedor', clase: 'persona' as const, roles: [], color: null };
  it('solo superadmin y administración agregan personas', async () => {
    const r = await crearEntidad(actor('trabajador'), entrada);
    expect(r).toMatchObject({ codigo: 403 });
    expect(llamadasA('entidades_wallet', 'insert')).toHaveLength(0);
  });
  it('crea sin fichas ni vínculos y con origen manual', async () => {
    db.tablas.entidades_wallet = { select: { data: [], error: null }, insert: { data: entidadFila('n1', 'Nuevo Proveedor', { origen: 'manual' }), error: null } };
    const r = await crearEntidad(actor(), entrada);
    if ('error' in r) throw new Error(r.error);
    expect(r.repetida).toBe(false);
    const p = llamadasA('entidades_wallet', 'insert')[0].payload as Record<string, unknown>;
    expect(p).toMatchObject({ nombre: 'Nuevo Proveedor', nombre_norm: 'NUEVO PROVEEDOR', origen: 'manual', creado_por: U });
    expect(Object.keys(p).filter(k => k.endsWith('_id') && k !== 'creado_por')).toEqual([]);
  });
  it('un doble toque reciente del mismo usuario devuelve la misma entidad (idempotente)', async () => {
    const previa = entidadFila('n1', 'Nuevo Proveedor', { creado_por: U, created_at: new Date().toISOString(), origen: 'manual' });
    db.tablas.entidades_wallet = { insert: { data: null, error: { code: '23505', message: 'dup' } }, select: { data: [previa], error: null } };
    const r = await crearEntidad(actor(), entrada);
    if ('error' in r) throw new Error(r.error);
    expect(r).toMatchObject({ repetida: true });
    expect(r.entidad.id).toBe('n1');
  });
  it('un nombre ya usado por otra persona responde 409', async () => {
    const previa = entidadFila('n1', 'Nuevo Proveedor', { creado_por: 'otro', created_at: new Date().toISOString() });
    db.tablas.entidades_wallet = { insert: { data: null, error: { code: '23505', message: 'dup' } }, select: { data: [previa], error: null } };
    expect(await crearEntidad(actor(), entrada)).toMatchObject({ codigo: 409 });
  });
  it('un nombre sin letras ni números se rechaza antes de escribir', async () => {
    expect(await crearEntidad(actor(), { ...entrada, nombre: '---' })).toMatchObject({ codigo: 400 });
    expect(llamadasA('entidades_wallet', 'insert')).toHaveLength(0);
  });
  it('el nombre de una entidad con ficha no se cambia aquí, pero sí se archiva', async () => {
    expect(await actualizarEntidad(actor(), ENT.ie, { nombre: 'Otro' })).toMatchObject({ codigo: 409 });
    db.tablas.entidades_wallet = { select: { data: CATALOGO, error: null }, update: { data: entidadFila(ENT.ie, 'INSTITUTO ELECTRICO', { activo: false }), error: null } };
    const r = await actualizarEntidad(actor(), ENT.ie, { activo: false });
    expect('entidad' in r && r.entidad.activo).toBe(false);
  });
  it('editar una entidad oculta o inexistente responde 404 (no revela que existe)', async () => {
    expect(await actualizarEntidad(actor(), ENT.oculta, { activo: false })).toMatchObject({ codigo: 404 });
    expect(await actualizarEntidad(actor(), 'f0000000-0000-4000-8000-0000000000ff', { activo: false })).toMatchObject({ codigo: 404 });
    expect(llamadasA('entidades_wallet', 'update')).toHaveLength(0);
  });
});

describe('asignar una persona a un movimiento', () => {
  beforeEach(() => {
    db.tablas.movimientos = { data: [movFila(1, { descripcion: 'pago hielo' })], error: null };
    db.tablas.movimiento_entidades = { data: [], error: null };
  });

  it('elige la principal: llama a la función atómica como manual y aprende de la decisión', async () => {
    const r = await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } });
    if ('error' in r) throw new Error(r.error);
    expect(r.cambio).toBe(true);
    const args = db.rpc.mock.calls[0][1] as Record<string, unknown>;
    expect(db.rpc.mock.calls[0][0]).toBe('etiquetado_aplicar');
    expect(args).toMatchObject({ p_movimiento_id: M(1), p_modo: 'manual', p_principal: ENT.ie, p_secundaria: null, p_no_aplica: false, p_fuente: 'manual', p_usuario: U });
    expect(llamadasA('entidad_reglas', 'insert')).toHaveLength(1);
    expect(llamadasA('entidad_reglas', 'insert')[0].payload).toMatchObject({ tipo: 'patron', patron_norm: 'PAGO HIELO', entidad_id: ENT.ie, origen: 'aprendida', aciertos: 1 });
  });
  it('"No aplica" se guarda y también se aprende', async () => {
    await asignarEntidades(actor(), M(1), { principal: { noAplica: true } });
    expect(db.rpc.mock.calls[0][1]).toMatchObject({ p_principal: null, p_no_aplica: true });
    expect(llamadasA('entidad_reglas', 'insert')[0].payload).toMatchObject({ accion: 'no_aplica', entidad_id: null });
  });
  it('principal + secundaria', async () => {
    await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie }, secundaria: { entidadId: ENT.olga } });
    expect(db.rpc.mock.calls[0][1]).toMatchObject({ p_principal: ENT.ie, p_secundaria: ENT.olga });
  });
  it('un reintento idéntico (cambio=false) no aprende ni propaga otra vez', async () => {
    db.rpc.mockResolvedValue({ data: { cambio: false }, error: null });
    const r = await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } });
    expect('cambio' in r && r.cambio).toBe(false);
    expect(llamadasA('entidad_reglas', 'insert')).toHaveLength(0);
    expect(llamadasA('entidad_reglas', 'update')).toHaveLength(0);
  });
  it('un fallo al aprender nunca deshace la asignación', async () => {
    db.tablas.entidad_reglas = { select: { data: [], error: null }, insert: { data: null, error: { code: 'XX000', message: 'boom' } } };
    const r = await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } });
    expect(r).toMatchObject({ ok: true, cambio: true });
  });
  it('no sobrescribe ni quita una persona previa que el actor no puede ver (409 genérico, sin revelarla)', async () => {
    db.tablas.movimiento_entidades = { data: [{ movimiento_id: M(1), rol: 'principal', entidad_id: ENT.oculta, estado: 'confirmada', fuente: 'manual', puntaje: null }], error: null };
    const a = await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } });
    const q = await quitarEntidades(actor(), M(1));
    expect(a).toMatchObject({ codigo: 409 });
    expect(q).toMatchObject({ codigo: 409 });
    expect(JSON.stringify([a, q])).not.toMatch(/SECRETO|GIMMI/);
    expect(db.rpc).not.toHaveBeenCalled();
    // una persona previa visible sí se puede cambiar
    db.tablas.movimiento_entidades = { data: [{ movimiento_id: M(1), rol: 'principal', entidad_id: ENT.ie, estado: 'confirmada', fuente: 'manual', puntaje: null }], error: null };
    expect(await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.libre } })).toMatchObject({ ok: true });
  });
  it('no etiqueta un movimiento anulado ni uno inexistente', async () => {
    db.tablas.movimientos = { data: [movFila(1, { anulado: true })], error: null };
    expect(await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } })).toMatchObject({ codigo: 409 });
    db.tablas.movimientos = { data: [], error: null };
    expect(await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } })).toMatchObject({ codigo: 404 });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it('un movimiento de proveedor oculto responde 404 como si no existiera', async () => {
    db.tablas.movimientos = { data: [movFila(1, { proveedor_id: PROV_OCULTO })], error: null };
    expect(await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } })).toMatchObject({ codigo: 404 });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it('no deja elegir una entidad oculta, archivada, inexistente ni sin permiso', async () => {
    for (const id of [ENT.oculta, ENT.arch, 'f0000000-0000-4000-8000-0000000000ff']) {
      expect(await asignarEntidades(actor(), M(1), { principal: { entidadId: id } })).toMatchObject({ codigo: 404 });
    }
    expect(await asignarEntidades(actor('trabajador', ['cochinito:ver', 'cochinito:editar']), M(1), { principal: { entidadId: ENT.ie } })).toMatchObject({ codigo: 404 });
    expect(await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie }, secundaria: { entidadId: ENT.oculta } })).toMatchObject({ codigo: 404 });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it('un mensaje de negocio de la base se devuelve como 409 y un error técnico no se filtra', async () => {
    db.rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'La segunda persona no es válida.' } });
    expect(await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } })).toEqual({ error: 'La segunda persona no es válida.', codigo: 409 });
    db.rpc.mockResolvedValueOnce({ data: null, error: { code: 'XX000', message: 'detalle interno con tabla secreta' } });
    const r = await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } });
    expect(r).toMatchObject({ codigo: 500 });
    expect(JSON.stringify(r)).not.toContain('secreta');
  });
  it('sin la función en la base responde 503 con el archivo de la migración', async () => {
    db.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.etiquetado_aplicar' } });
    expect(await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } })).toEqual({ error: MENSAJE_ENTIDADES_PENDIENTE, codigo: 503 });
  });
  it('al confirmar, las comisiones del movimiento heredan la persona recién decidida', async () => {
    const todas = [movFila(1), movFila(2, { comision_de_id: M(1), descripcion: 'comision' })];
    db.tablas.movimientos = (c: Llamada) => {
      if (c.filtros.some(f => f[0] === 'or')) return { data: [{ id: M(2) }], error: null };
      const lista = c.filtros.find(f => f[0] === 'in');
      const ids = (lista?.[2] as string[] | undefined) ?? null;
      return { data: ids ? todas.filter(m => ids.includes(m.id)) : todas, error: null };
    };
    db.tablas.movimiento_entidades = { data: [{ movimiento_id: M(1), rol: 'principal', entidad_id: ENT.ie, estado: 'confirmada', fuente: 'manual', puntaje: null }], error: null };
    await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } });
    const llamadas = db.rpc.mock.calls.map(c => c[1] as Record<string, unknown>);
    expect(llamadas.map(l => [l.p_movimiento_id, l.p_modo])).toEqual([[M(1), 'manual'], [M(2), 'automatica']]);
    expect(llamadas[1]).toMatchObject({ p_principal: ENT.ie, p_fuente: 'estructural' });
  });
});

describe('quitar y posponer', () => {
  it('quitar llama a la función con modo quitar', async () => {
    db.tablas.movimientos = { data: [movFila(1)], error: null };
    const r = await quitarEntidades(actor(), M(1));
    expect(r).toEqual({ ok: true, cambio: true });
    expect(db.rpc.mock.calls[0][1]).toMatchObject({ p_modo: 'quitar', p_movimiento_id: M(1), p_usuario: U });
  });
  it('quitar sobre un anulado u oculto no escribe', async () => {
    db.tablas.movimientos = { data: [movFila(1, { anulado: true })], error: null };
    expect(await quitarEntidades(actor(), M(1))).toMatchObject({ codigo: 409 });
    db.tablas.movimientos = { data: [movFila(1, { proveedor_id: PROV_OCULTO })], error: null };
    expect(await quitarEntidades(actor(), M(1))).toMatchObject({ codigo: 404 });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it('posponer es idempotente y 404 si no está en la bandeja', async () => {
    db.tablas.movimientos = { data: [movFila(1)], error: null };
    db.tablas.etiquetado_cola = { update: { data: [{ movimiento_id: M(1) }], error: null } };
    expect(await posponerCola(actor(), M(1))).toEqual({ ok: true });
    db.tablas.etiquetado_cola = { update: { data: [], error: null } };
    expect(await posponerCola(actor(), M(1))).toMatchObject({ codigo: 404 });
  });
});

describe('bandeja "Sin identificar"', () => {
  const colaFila = (n: number, extra: Record<string, unknown> = {}, mov: Record<string, unknown> = {}) => ({
    movimiento_id: M(n), estado: 'pendiente', motivo: 'ambigua', creado_en: `2026-11-1${n}T00:00:00Z`,
    sugerencias: [{ entidadId: ENT.ie, puntaje: 0.7, motivo: "dice 'IE' en la nota" }, { entidadId: ENT.oculta, puntaje: 0.7, motivo: 'x' }, { entidadId: null, puntaje: 0.5, motivo: 'no aplica' }],
    movimiento: movFila(n, mov), ...extra,
  });
  it('no muestra movimientos de cuentas sin acceso, de proveedor oculto ni anulados', async () => {
    db.permitidas = new Set([B1]);
    db.tablas.etiquetado_cola = { data: [colaFila(1), colaFila(2, {}, { banca_origen_id: B2 }), colaFila(3, {}, { proveedor_id: PROV_OCULTO }), colaFila(4, {}, { anulado: true }), colaFila(5, {}, { banca_destino_id: B2, tipo: 'transferencia' })], error: null };
    const r = await listarCola(actor(), { incluirPospuestas: false, limite: 10, desplazamiento: 0 });
    if ('error' in r) throw new Error(r.error);
    expect(r.items.map(i => i.movimiento.id)).toEqual([M(1)]);
    expect(r.total).toBe(1);
  });
  it('las sugerencias omiten entidades ocultas y mantienen "No aplica"', async () => {
    db.tablas.etiquetado_cola = { data: [colaFila(1)], error: null };
    const r = await listarCola(actor(), { incluirPospuestas: false, limite: 10, desplazamiento: 0 });
    if ('error' in r) throw new Error(r.error);
    expect(r.items[0].sugerencias.map(s => s.entidadId)).toEqual([ENT.ie, null]);
    expect(r.items[0].sugerencias[1].nombre).toBe('No aplica');
    expect(JSON.stringify(r)).not.toContain('SECRETO');
  });
  it('ordena lo más reciente primero, filtra por motivo y pagina', async () => {
    db.tablas.etiquetado_cola = { data: [colaFila(1, { motivo: 'sin_senal' }), colaFila(2), colaFila(3)], error: null };
    const a = await listarCola(actor(), { incluirPospuestas: false, limite: 2, desplazamiento: 0 });
    const b = await listarCola(actor(), { incluirPospuestas: false, limite: 2, desplazamiento: 2 });
    const c = await listarCola(actor(), { incluirPospuestas: false, motivo: 'sin_senal', limite: 10, desplazamiento: 0 });
    if ('error' in a || 'error' in b || 'error' in c) throw new Error('fallo');
    expect(a.items).toHaveLength(2);
    expect(b.items).toHaveLength(1);
    expect(a.total).toBe(3);
    expect(c.items.map(i => i.movimiento.id)).toEqual([M(1)]);
  });
});

describe('asignaciones de movimientos', () => {
  it('oculta las asignaciones de movimientos sin acceso y de entidades ocultas; sin permiso solo muestra el rol', async () => {
    db.permitidas = new Set([B1]);
    db.tablas.movimientos = { data: [movFila(1), movFila(2, { banca_origen_id: B2 }), movFila(3)], error: null };
    const fila = (n: number, ent: string | null, estado = 'confirmada') => ({ movimiento_id: M(n), rol: 'principal', entidad_id: ent, estado, fuente: 'manual', puntaje: null });
    db.tablas.movimiento_entidades = { data: [fila(1, ENT.ie), fila(2, ENT.ie), fila(3, ENT.oculta), fila(1, null, 'no_aplica')], error: null };
    const r = await leerAsignaciones(actor('trabajador', ['cochinito:ver']), [M(1), M(2), M(3)]);
    if ('error' in r) throw new Error(r.error);
    expect(r.asignaciones.map(a => [a.movimientoId, a.entidadNombre])).toEqual([[M(1), 'Proveedor'], [M(1), null]]);
  });
  it('rechaza pedir más de 200 o ninguno', async () => {
    expect(await leerAsignaciones(actor(), [])).toMatchObject({ codigo: 400 });
  });
});

describe('asignaciones: color y lectura por rango', () => {
  const fila = (n: number, ent: string | null, extra: Record<string, unknown> = {}) => ({
    movimiento_id: M(n), rol: 'principal', entidad_id: ent, estado: 'automatica', fuente: 'alias', puntaje: '0.900', ...extra,
  });
  const RANGO = { desde: '2026-11-01', hasta: '2026-11-30', bancaIds: [] as string[], limite: 200, desplazamiento: 0 };

  it('devuelve el color de la entidad visible y nada de color cuando solo se ve el rol', async () => {
    db.tablas.entidades_wallet = { data: [entidadFila(ENT.ie, 'INSTITUTO ELECTRICO', { proveedor_id: PROV_IE, color: '#112233' })], error: null };
    db.tablas.movimientos = { data: [movFila(1)], error: null };
    db.tablas.movimiento_entidades = { data: [fila(1, ENT.ie)], error: null };
    const visto = await leerAsignaciones(actor(), [M(1)]);
    const enmascarado = await leerAsignaciones(actor('trabajador', ['cochinito:ver']), [M(1)]);
    if ('error' in visto || 'error' in enmascarado) throw new Error('fallo');
    expect(visto.asignaciones[0]).toMatchObject({ entidadNombre: 'INSTITUTO ELECTRICO', color: '#112233', estado: 'automatica', puntaje: 0.9 });
    expect(enmascarado.asignaciones[0]).toMatchObject({ entidadNombre: 'Proveedor', color: null });
    expect(JSON.stringify(enmascarado)).not.toContain('INTELIGENCIA');
  });

  it('por rango: filtra por fechas y cuentas en la consulta y pagina con "siguiente"', async () => {
    db.tablas.movimientos = { data: [movFila(1), movFila(2), movFila(3)], error: null };
    db.tablas.movimiento_entidades = { data: [fila(1, ENT.ie), fila(2, ENT.libre)], error: null };
    const r = await leerAsignacionesPorRango(actor(), { ...RANGO, bancaIds: [B1], limite: 2 });
    if ('error' in r) throw new Error(r.error);
    expect(r.asignaciones.map(a => a.movimientoId)).toEqual([M(1), M(2)]);
    expect(r.siguiente).toBe(2);
    const f = db.llamadas.find(l => l.tabla === 'movimientos')!.filtros;
    expect(f).toContainEqual(['gte', 'fecha', '2026-11-01']);
    expect(f).toContainEqual(['lte', 'fecha', '2026-11-30']);
    expect(f.some(x => x[0] === 'or' && String(x[1]).includes(B1))).toBe(true);
    expect(db.llamadas.filter(l => l.tabla === 'movimiento_entidades')[0].filtros.some(x => x[0] === 'in' && (x[2] as string[]).length === 2)).toBe(true);
  });

  it('por rango: la última página no trae "siguiente"', async () => {
    db.tablas.movimientos = { data: [movFila(1)], error: null };
    db.tablas.movimiento_entidades = { data: [fila(1, ENT.ie)], error: null };
    const r = await leerAsignacionesPorRango(actor(), { ...RANGO, desplazamiento: 4 });
    if ('error' in r) throw new Error(r.error);
    expect(r.siguiente).toBeNull();
  });

  it('por rango: no revela cuentas restringidas, proveedor oculto ni entidades ocultas', async () => {
    db.permitidas = new Set([B1]);
    db.tablas.movimientos = { data: [movFila(1), movFila(2, { banca_origen_id: B2 }), movFila(3, { proveedor_id: PROV_OCULTO }), movFila(4)], error: null };
    db.tablas.movimiento_entidades = { data: [fila(1, ENT.ie), fila(2, ENT.ie), fila(3, ENT.ie), fila(4, ENT.oculta)], error: null };
    const r = await leerAsignacionesPorRango(actor(), RANGO);
    if ('error' in r) throw new Error(r.error);
    expect(r.asignaciones.map(a => a.movimientoId)).toEqual([M(1)]);
    expect(JSON.stringify(r)).not.toContain('SECRETO');
  });

  it('por rango: la visibilidad se aplica EN la consulta (cuentas permitidas y proveedores ocultos), no después', async () => {
    const OCULTO_UUID = 'abcdef00-0000-4000-8000-000000000009';
    db.ocultos = [OCULTO_UUID];
    db.permitidas = new Set([B1]);
    db.tablas.movimientos = { data: [movFila(1)], error: null };
    db.tablas.movimiento_entidades = { data: [fila(1, ENT.ie)], error: null };
    await leerAsignacionesPorRango(actor(), RANGO);
    const f = db.llamadas.find(l => l.tabla === 'movimientos')!.filtros;
    expect(f).toContainEqual(['in', 'banca_origen_id', [B1]]);
    expect(f.some(x => x[0] === 'or' && String(x[1]).includes(`banca_destino_id.in.(${B1})`))).toBe(true);
    expect(f.some(x => x[0] === 'or' && String(x[1]).includes(`proveedor_id.not.in.(${OCULTO_UUID})`))).toBe(true);
  });

  it('por rango: un actor sin ninguna cuenta no consulta nada', async () => {
    db.permitidas = new Set();
    expect(await leerAsignacionesPorRango(actor(), RANGO)).toEqual({ asignaciones: [], siguiente: null });
    expect(db.llamadas.filter(l => l.tabla === 'movimientos')).toHaveLength(0);
  });

  it('por rango: rellena la página con movimientos VISIBLES y `siguiente` no delata cuántos están ocultos', async () => {
    db.permitidas = new Set([B1]);
    // Primera ronda (0..2): dos ocultos (cuenta ajena / proveedor oculto por herencia). Segunda (2..4): tres visibles.
    db.tablas.movimientos = (c: Llamada) => {
      const r = c.filtros.find(x => x[0] === 'range');
      if (!r) return { data: [], error: null };
      return r[1] === 0
        ? { data: [movFila(1, { banca_origen_id: B2 }), movFila(2, { proveedor_id: PROV_OCULTO }), movFila(3)], error: null }
        : { data: [movFila(4), movFila(5), movFila(6)], error: null };
    };
    db.tablas.movimiento_entidades = { data: [fila(1, ENT.ie), fila(2, ENT.ie), fila(4, ENT.ie), fila(5, ENT.libre)], error: null };
    const r = await leerAsignacionesPorRango(actor(), { ...RANGO, limite: 2 });
    if ('error' in r) throw new Error(r.error);
    expect(r.asignaciones.map(a => a.movimientoId)).toEqual([M(4), M(5)]);
    expect(r.siguiente).toBe(4);
  });

  it('por rango: si casi todo está oculto, la página vacía no trae `siguiente` falso', async () => {
    db.permitidas = new Set([B1]);
    db.tablas.movimientos = { data: [movFila(1, { banca_origen_id: B2 })], error: null };
    const r = await leerAsignacionesPorRango(actor(), { ...RANGO, desplazamiento: 90_000 });
    expect(r).toEqual({ asignaciones: [], siguiente: null });
  });

  it('por rango: una cuenta pedida sin acceso se descarta y, si no queda ninguna, no se consulta nada', async () => {
    db.permitidas = new Set([B1]);
    const r = await leerAsignacionesPorRango(actor(), { ...RANGO, bancaIds: [B2] });
    expect(r).toEqual({ asignaciones: [], siguiente: null });
    expect(db.llamadas.filter(l => l.tabla === 'movimientos')).toHaveLength(0);
  });

  it('por rango: un id de cuenta con forma rara (inyección en el filtro) se descarta', async () => {
    const r = await leerAsignacionesPorRango(actor(), { ...RANGO, bancaIds: ['x),banca_origen_id.neq.(y'] });
    expect(r).toEqual({ asignaciones: [], siguiente: null });
    expect(db.llamadas.filter(l => l.tabla === 'movimientos')).toHaveLength(0);
  });

  it('por rango: sin la migración responde 503 y un error de lectura no filtra detalles', async () => {
    db.tablas.entidades_wallet = { data: null, error: { code: '42P01', message: 'x' } };
    expect(await leerAsignacionesPorRango(actor(), RANGO)).toEqual({ error: MENSAJE_ENTIDADES_PENDIENTE, codigo: 503 });
    db.tablas.entidades_wallet = { data: CATALOGO, error: null };
    db.tablas.movimientos = { data: null, error: { code: 'XX000', message: 'tabla secreta' } };
    const r = await leerAsignacionesPorRango(actor(), RANGO);
    expect(r).toMatchObject({ codigo: 500 });
    expect(JSON.stringify(r)).not.toContain('secreta');
  });
});

describe('sugerencias para un borrador', () => {
  it('sugiere por texto y no inventa personas nuevas', async () => {
    const r = await sugerirParaBorrador(actor(), { tipo: 'egreso', descripcion: 'pago a Olga Ramos', beneficiario: undefined });
    if ('error' in r) throw new Error(r.error);
    expect(r.decision).toBe('asignar');
    expect(r.sugerencias[0]).toMatchObject({ entidadId: ENT.olga, nombre: 'OLGA RAMOS' });
    const r2 = await sugerirParaBorrador(actor(), { tipo: 'egreso', descripcion: 'pago al proveedor Pedro Ejemplo' });
    if ('error' in r2) throw new Error(r2.error);
    expect(r2.nombresNoReconocidos).toEqual(['PEDRO EJEMPLO']);
    expect(r2.decision).toBe('preguntar');
  });
  it('si lo más probable es una entidad que no puede ver, pregunta y no la nombra', async () => {
    const r = await sugerirParaBorrador(actor(), { tipo: 'egreso', descripcion: 'gigi secreto', proveedorId: PROV_OCULTO });
    if ('error' in r) throw new Error(r.error);
    expect(r.decision).toBe('preguntar');
    expect(JSON.stringify(r)).not.toContain('SECRETO');
  });
  it('ignora una cuenta a la que el usuario no tiene acceso (no revela su dueño)', async () => {
    db.permitidas = new Set([B1]);
    db.tablas.banca_entidad = { data: [{ banca_id: B2, entidad_id: ENT.libre }], error: null };
    const r = await sugerirParaBorrador(actor(), { tipo: 'egreso', descripcion: 'x', bancaOrigenId: B2 });
    if ('error' in r) throw new Error(r.error);
    expect(r.sugerencias).toEqual([]);
  });
});

describe('reevaluación con el motor', () => {
  const principales = (...f: Array<Record<string, unknown>>) => ({ data: f, error: null });
  it('asigna sola lo de alta confianza, encola lo demás y no toca lo confirmado', async () => {
    db.tablas.movimientos = { data: [
      movFila(1, { proveedor_id: PROV_IE }), movFila(2, { descripcion: 'para Olga' }), movFila(3, { descripcion: 'compra varia' }), movFila(4, { proveedor_id: PROV_IE }),
    ], error: null };
    db.tablas.movimiento_entidades = principales({ movimiento_id: M(4), rol: 'principal', entidad_id: ENT.olga, estado: 'confirmada', fuente: 'manual', puntaje: null });
    db.tablas.etiquetado_cola = { upsert: { data: [], error: null } };
    const r = await reevaluarMovimientos(actor(), [M(1), M(2), M(3), M(4)]);
    expect(r).toEqual({ asignadas: 1, sugeridas: 1, preguntar: 1, omitidas: 1, fallidas: 0 });
    expect(db.rpc).toHaveBeenCalledTimes(1);
    expect(db.rpc.mock.calls[0][1]).toMatchObject({ p_movimiento_id: M(1), p_modo: 'automatica', p_principal: ENT.ie, p_fuente: 'estructural', p_usuario: null });
    const cola = llamadasA('etiquetado_cola', 'upsert').map(l => l.payload as Record<string, unknown>);
    expect(cola.map(c => [c.movimiento_id, c.motivo])).toEqual([[M(2), 'confianza_media'], [M(3), 'sin_senal']]);
    expect(cola.every(c => !('estado' in c))).toBe(true);
  });
  it('un anulado se omite y nunca llega a la función', async () => {
    db.tablas.movimientos = { data: [movFila(1, { proveedor_id: PROV_IE, anulado: true })], error: null };
    const r = await reevaluarMovimientos(actor(), [M(1)]);
    expect(r).toMatchObject({ omitidas: 1, asignadas: 0 });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it('una comisión hereda la persona de su padre evaluado en la misma pasada', async () => {
    db.tablas.movimientos = { data: [movFila(2, { comision_de_id: M(1), descripcion: 'comision' }), movFila(1, { proveedor_id: PROV_IE })], error: null };
    const r = await reevaluarMovimientos(actor(), [M(2), M(1)]);
    expect(r).toMatchObject({ asignadas: 2 });
    expect(db.rpc.mock.calls.map(c => (c[1] as Record<string, unknown>).p_movimiento_id)).toEqual([M(1), M(2)]);
    expect(db.rpc.mock.calls[1][1]).toMatchObject({ p_principal: ENT.ie });
  });
  it('una comisión sin padre asignado espera (no llena la bandeja)', async () => {
    const todas = [movFila(1), movFila(2, { comision_de_id: M(1), descripcion: 'comision bancaria' })];
    db.tablas.movimientos = (c: Llamada) => {
      const ids = (c.filtros.find(f => f[0] === 'in')?.[2] as string[] | undefined) ?? [];
      return { data: todas.filter(m => ids.includes(m.id)), error: null };
    };
    const r = await reevaluarMovimientos(actor(), [M(2)]);
    expect(r).toMatchObject({ omitidas: 1 });
    expect(llamadasA('etiquetado_cola', 'upsert')).toHaveLength(0);
  });
  it('los movimientos de proveedores ocultos o de cuentas sin acceso cuentan como fallidos y no se tocan', async () => {
    db.permitidas = new Set([B1]);
    db.tablas.movimientos = { data: [movFila(1, { proveedor_id: PROV_OCULTO }), movFila(2, { banca_origen_id: B2 })], error: null };
    const r = await reevaluarMovimientos(actor(), [M(1), M(2)]);
    expect(r).toMatchObject({ fallidas: 2, asignadas: 0 });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it('un error de la base en un movimiento no detiene a los demás', async () => {
    db.tablas.movimientos = { data: [movFila(1, { proveedor_id: PROV_IE }), movFila(2, { proveedor_id: PROV_IE })], error: null };
    db.rpc.mockResolvedValueOnce({ data: null, error: { code: 'XX000', message: 'x' } }).mockResolvedValueOnce({ data: { cambio: true }, error: null });
    const r = await reevaluarMovimientos(actor(), [M(1), M(2)]);
    expect(r).toMatchObject({ fallidas: 1, asignadas: 1 });
  });
  it('etiquetarMovimientoAutomatico nunca lanza, ni con la migración sin aplicar ni con un error inesperado', async () => {
    db.tablas.entidades_wallet = { data: null, error: { code: '42P01', message: 'x' } };
    await expect(etiquetarMovimientoAutomatico(actor(), M(1))).resolves.toBeUndefined();
    db.tablas.entidades_wallet = () => { throw new Error('boom'); };
    await expect(etiquetarMovimientoAutomatico(actor(), M(1))).resolves.toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Revisión de seguridad: privacidad, envenenamiento, doble envío
// ---------------------------------------------------------------------------
const { MENSAJE_NOMBRE_NO_DISPONIBLE } = await import('../src/services/entidades-wallet-service.js');
const { conUsuario } = await import('../src/services/entidades-aprendizaje-service.js');

const catalogoConNorm = (): Record<string, unknown>[] => CATALOGO.map(f => ({ ...f, nombre_norm: (f.nombre as string).toUpperCase() }));

describe('oráculo de existencia: un nombre repetido no delata entidades ocultas', () => {
  const entrada = { nombre: 'Gigi Secreto', clase: 'persona' as const, roles: [], color: null };
  beforeEach(() => {
    db.tablas.entidades_wallet = (c: Llamada) => (c.op === 'insert' ? { data: null, error: { code: '23505', message: 'dup' } }
      : c.op === 'update' ? { data: null, error: { code: '23505', message: 'dup' } } : { data: catalogoConNorm(), error: null });
  });
  it('crear con el nombre de un proveedor oculto responde el MISMO mensaje que un nombre inválido', async () => {
    const choque = await crearEntidad(actor(), entrada);
    const vacio = await crearEntidad(actor(), { ...entrada, nombre: '---' });
    expect(choque).toEqual({ error: MENSAJE_NOMBRE_NO_DISPONIBLE, codigo: 400 });
    expect(vacio).toEqual(choque);
    expect(JSON.stringify(choque)).not.toMatch(/existe/i);
  });
  it('el nombre de un trabajador de nómina que el actor no puede ver tampoco se delata', async () => {
    const sinNomina = actor('administracion', ['cochinito:ver']);
    const r = await crearEntidad(sinNomina, { ...entrada, nombre: 'Olga Ramos' });
    expect(r).toEqual({ error: MENSAJE_NOMBRE_NO_DISPONIBLE, codigo: 400 });
  });
  it('si el conflicto es con una entidad VISIBLE sí dice que ya existe (409)', async () => {
    const r = await crearEntidad(actor(), { ...entrada, nombre: 'Alberto Libre' });
    expect(r).toEqual({ error: 'Ya existe una persona o entidad con ese nombre.', codigo: 409 });
  });
  it('renombrar hacia el nombre de una entidad oculta responde el mensaje genérico', async () => {
    const r = await actualizarEntidad(actor(), ENT.libre, { nombre: 'Gigi Secreto' });
    expect(r).toEqual({ error: MENSAJE_NOMBRE_NO_DISPONIBLE, codigo: 400 });
  });
  it('dos administradores que crean el mismo nombre a la vez: el segundo recibe 409, no una copia', async () => {
    const previa = entidadFila('n1', 'Nuevo', { creado_por: 'otro-admin', created_at: new Date().toISOString(), origen: 'manual', nombre_norm: 'NUEVO' });
    db.tablas.entidades_wallet = (c: Llamada) => (c.op === 'insert' ? { data: null, error: { code: '23505', message: 'dup' } } : { data: [previa], error: null });
    const r = await crearEntidad(actor(), { nombre: 'Nuevo', clase: 'persona', roles: [], color: null });
    expect(r).toEqual({ error: 'Ya existe una persona o entidad con ese nombre.', codigo: 409 });
  });
});

describe('sugerencias: el motor solo ve lo que el actor puede ver', () => {
  it('no devuelve nombresNoReconocidos a quien no administra el catálogo', async () => {
    const admin = await sugerirParaBorrador(actor('administracion'), { tipo: 'egreso', descripcion: 'pago al proveedor Pedro Ejemplo' });
    const cajero = await sugerirParaBorrador(actor('trabajador', ['cochinito:ver', 'cochinito:editar']), { tipo: 'egreso', descripcion: 'pago al proveedor Pedro Ejemplo' });
    if ('error' in admin || 'error' in cajero) throw new Error('fallo');
    expect(admin.nombresNoReconocidos).toEqual(['PEDRO EJEMPLO']);
    expect(cajero.nombresNoReconocidos).toEqual([]);
  });
  it('un nombre de una entidad oculta se ve como "no reconocido" (indistinguible de uno inexistente) y no se sugiere', async () => {
    const r = await sugerirParaBorrador(actor('administracion'), { tipo: 'egreso', descripcion: 'pago al proveedor Gigi Secreto' });
    if ('error' in r) throw new Error(r.error);
    expect(r.nombresNoReconocidos).toEqual(['GIGI SECRETO']);
    expect(r.sugerencias).toEqual([]);
    expect(r.decision).toBe('preguntar');
  });
  it('la ambigüedad no cuenta entidades ocultas: dos "Jesús", uno oculto, da una sola sugerencia', async () => {
    db.tablas.entidades_wallet = { data: [
      entidadFila(ENT.libre, 'JULIAN PUBLICO'), entidadFila(ENT.oculta, 'JULIAN SECRETO', { proveedor_id: PROV_OCULTO }),
    ], error: null };
    const r = await sugerirParaBorrador(actor('administracion'), { tipo: 'egreso', descripcion: 'pago a julian' });
    if ('error' in r) throw new Error(r.error);
    expect(r.decision).toBe('sugerir');
    expect(r.sugerencias.map(s => s.entidadId)).toEqual([ENT.libre]);
    expect(JSON.stringify(r)).not.toContain('SECRETO');
  });
  it('una entidad de nómina sin permiso de nómina no se sugiere ni cambia la decisión', async () => {
    const r = await sugerirParaBorrador(actor('trabajador', ['cochinito:ver']), { tipo: 'egreso', descripcion: 'pago a Olga Ramos' });
    if ('error' in r) throw new Error(r.error);
    expect(r.sugerencias).toEqual([]);
    expect(r.decision).toBe('preguntar');
  });
  it('una entidad oculta no es elegible al asignar (404) aunque se conozca su id', async () => {
    db.tablas.movimientos = { data: [movFila(1)], error: null };
    expect(await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.oculta } })).toMatchObject({ codigo: 404 });
  });
});

describe('bandeja: el motivo no delata entidades ocultas', () => {
  const fila = (sugerencias: unknown[]) => ({
    movimiento_id: M(1), estado: 'pendiente', motivo: 'ambigua', creado_en: '2026-11-11T00:00:00Z', sugerencias, movimiento: movFila(1),
  });
  it('si se descartó una sugerencia por privacidad, la tarjeta baja a "sin_senal"', async () => {
    db.tablas.etiquetado_cola = { data: [fila([{ entidadId: ENT.ie, puntaje: 0.75, motivo: 'a' }, { entidadId: ENT.oculta, puntaje: 0.75, motivo: 'b' }])], error: null };
    db.tablas.movimientos = { data: [], error: null };
    const r = await listarCola(actor(), { incluirPospuestas: false, limite: 10, desplazamiento: 0 });
    if ('error' in r) throw new Error(r.error);
    expect(r.items[0].motivo).toBe('sin_senal');
    expect(r.items[0].sugerencias.map(s => s.entidadId)).toEqual([ENT.ie]);
  });
  it('si todas las sugerencias son visibles conserva su motivo', async () => {
    db.tablas.etiquetado_cola = { data: [fila([{ entidadId: ENT.ie, puntaje: 0.75, motivo: 'a' }, { entidadId: ENT.libre, puntaje: 0.75, motivo: 'b' }])], error: null };
    db.tablas.movimientos = { data: [], error: null };
    const r = await listarCola(actor(), { incluirPospuestas: false, limite: 10, desplazamiento: 0 });
    if ('error' in r) throw new Error(r.error);
    expect(r.items[0].motivo).toBe('ambigua');
  });
});

describe('comisiones de un movimiento de proveedor oculto', () => {
  const padreOculto = movFila(1, { proveedor_id: PROV_OCULTO });
  const hija = movFila(2, { comision_de_id: M(1) });
  const porIds = (todas: Array<Record<string, unknown>>) => (c: Llamada) => {
    const ids = (c.filtros.find(f => f[0] === 'in')?.[2] as string[] | undefined) ?? null;
    return { data: todas.filter(m => (ids ? ids.includes(m.id as string) : true)), error: null };
  };
  const conUnico = (todas: Array<Record<string, unknown>>) => (c: Llamada) => (c.filtros.some(f => f[0] === 'eq') ? { data: [hija], error: null } : porIds(todas)(c));
  it('asignar, quitar y posponer sobre la comisión responden 404 como si no existiera', async () => {
    db.tablas.movimientos = conUnico([padreOculto, hija]);
    expect(await asignarEntidades(actor(), M(2), { principal: { entidadId: ENT.ie } })).toMatchObject({ codigo: 404 });
    expect(await quitarEntidades(actor(), M(2))).toMatchObject({ codigo: 404 });
    expect(await posponerCola(actor(), M(2))).toMatchObject({ codigo: 404 });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it('sus asignaciones y su tarjeta de la bandeja no aparecen', async () => {
    db.tablas.movimientos = porIds([padreOculto, hija]);
    db.tablas.movimiento_entidades = { data: [{ movimiento_id: M(2), rol: 'principal', entidad_id: ENT.ie, estado: 'confirmada', fuente: 'manual', puntaje: null }], error: null };
    const a = await leerAsignaciones(actor(), [M(2)]);
    expect('asignaciones' in a && a.asignaciones).toEqual([]);
    db.tablas.etiquetado_cola = { data: [{ movimiento_id: M(2), estado: 'pendiente', motivo: 'sin_senal', creado_en: '2026-11-11T00:00:00Z', sugerencias: [], movimiento: hija }], error: null };
    const c = await listarCola(actor(), { incluirPospuestas: false, limite: 10, desplazamiento: 0 });
    expect('items' in c && c.items).toEqual([]);
  });
  it('si el padre no se puede leer el hijo se oculta (falla cerrado)', async () => {
    db.tablas.movimientos = (c: Llamada) => (c.filtros.some(f => f[0] === 'eq') ? { data: [hija], error: null } : { data: [], error: null });
    expect(await asignarEntidades(actor(), M(2), { principal: { entidadId: ENT.ie } })).toMatchObject({ codigo: 404 });
  });
  it('el superadmin (sin ocultos en la petición) sí la ve', async () => {
    db.ocultos = [];
    db.tablas.movimientos = conUnico([padreOculto, hija]);
    db.tablas.movimiento_entidades = { data: [], error: null };
    const r = await asignarEntidades(actor('superadmin'), M(2), { principal: { entidadId: ENT.ie } });
    expect(r).toMatchObject({ ok: true });
  });
});

describe('reevaluar exige acceso de EDICIÓN a las cuentas', () => {
  it('un movimiento de una cuenta que solo puede ver se cuenta como fallido y no se escribe', async () => {
    db.permitidas = null;
    db.editar = new Set([B2]);
    db.tablas.movimientos = { data: [movFila(1, { proveedor_id: PROV_IE })], error: null };
    const r = await reevaluarMovimientos(actor(), [M(1)]);
    expect(r).toMatchObject({ fallidas: 1, asignadas: 0 });
    expect(db.rpc).not.toHaveBeenCalled();
  });
});

describe('el aprendizaje no se puede envenenar con un solo usuario', () => {
  const regla = (extra: Record<string, unknown>) => ({
    id: 'rg1', tipo: 'patron', patron_norm: 'PAGO HIELO', banca_id: null, categoria_id: null, entidad_id: ENT.ie, accion: 'asignar',
    aciertos: 1, desaciertos: 0, origen: 'aprendida', activa: true, confirmadores: ['usuario-a'], desactivadores: [], aprobada: true, ...extra,
  });
  beforeEach(() => {
    db.tablas.movimientos = { data: [movFila(1, { descripcion: 'pago hielo' })], error: null };
    db.tablas.movimiento_entidades = { data: [], error: null };
  });
  it('conUsuario no repite ids ni crece sin límite', () => {
    expect(conUsuario(['a'], 'a')).toEqual(['a']);
    expect(conUsuario(['a'], 'b')).toEqual(['a', 'b']);
    const lleno = Array.from({ length: 20 }, (_, i) => `u${i}`);
    expect(conUsuario(lleno, 'nuevo')).toEqual(lleno);
    expect(conUsuario(undefined, 'a')).toEqual(['a']);
  });
  it('la regla que crea una confirmación guarda a quien la hizo', async () => {
    db.tablas.entidad_reglas = { select: { data: [], error: null }, insert: { data: [], error: null } };
    await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } });
    expect(llamadasA('entidad_reglas', 'insert')[0].payload).toMatchObject({ confirmadores: [U], desactivadores: [], aprobada: true });
  });
  it('el mismo usuario confirmando otra vez refuerza el contador pero NO suma un confirmador nuevo', async () => {
    db.tablas.entidad_reglas = (c: Llamada) => (c.op === 'update' ? { data: [{ id: 'rg1' }], error: null } : { data: [regla({ confirmadores: [U] })], error: null });
    await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } });
    expect(llamadasA('entidad_reglas', 'update')[0].payload).toMatchObject({ aciertos: 2, confirmadores: [U] });
  });
  it('un segundo usuario distinto sí queda registrado (así la regla puede promoverse)', async () => {
    db.tablas.entidad_reglas = (c: Llamada) => (c.op === 'update' ? { data: [{ id: 'rg1' }], error: null } : { data: [regla({ confirmadores: ['otro-usuario'] })], error: null });
    await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } });
    expect((llamadasA('entidad_reglas', 'update')[0].payload as Record<string, unknown>).confirmadores).toEqual(['otro-usuario', U]);
  });
  it('una corrección repetida de un solo usuario no desactiva una regla; la de dos usuarios sí', async () => {
    const con = (desactivadores: string[]) => (c: Llamada) => (c.op === 'update' ? { data: [{ id: 'rg1' }], error: null }
      : { data: [regla({ aciertos: 1, desaciertos: 3, desactivadores })], error: null });
    db.tablas.entidad_reglas = con([U]);
    await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.olga } });
    expect((llamadasA('entidad_reglas', 'update')[0].payload as Record<string, unknown>).activa).toBeUndefined();
    db.llamadas.length = 0;
    db.tablas.entidad_reglas = con(['otro']);
    await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.olga } });
    expect(llamadasA('entidad_reglas', 'update')[0].payload).toMatchObject({ activa: false, desactivadores: ['otro', U] });
  });
  it('una regla de categoría aprendida nace PENDIENTE de aprobación', async () => {
    const CAT = 'c0000000-0000-4000-8000-000000000001';
    db.tablas.movimientos = (c: Llamada) => (c.filtros.some(f => f[0] === 'eq' && f[1] === 'categoria_id')
      ? { data: [{ id: M(1) }, { id: M(2) }, { id: M(3) }], error: null }
      : { data: [movFila(1, { descripcion: 'x1', categoria_id: CAT })], error: null });
    const humana = (n: number) => ({ movimiento_id: M(n), rol: 'principal', entidad_id: ENT.ie, estado: 'confirmada', fuente: 'manual', puntaje: null, confirmado_por: `u${n}` });
    db.tablas.movimiento_entidades = { data: [humana(1), humana(2), humana(3)], error: null };
    db.tablas.entidad_reglas = { select: { data: [], error: null }, insert: { data: [], error: null } };
    await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } });
    const categoria = llamadasA('entidad_reglas', 'insert').map(l => l.payload as Record<string, unknown>).find(p => p.tipo === 'categoria');
    expect(categoria).toMatchObject({ categoria_id: CAT, entidad_id: ENT.ie, aprobada: false, origen: 'aprendida' });
  });
});

describe('doble envío con dos usuarios', () => {
  it('el segundo usuario que confirma lo mismo recibe cambio:false y no se aprende otra vez', async () => {
    db.tablas.movimientos = { data: [movFila(1, { descripcion: 'pago hielo' })], error: null };
    db.tablas.movimiento_entidades = { data: [], error: null };
    db.rpc.mockResolvedValueOnce({ data: { cambio: true }, error: null }).mockResolvedValueOnce({ data: { cambio: false }, error: null });
    const a = await asignarEntidades(actor(), M(1), { principal: { entidadId: ENT.ie } });
    const insertsTrasA = llamadasA('entidad_reglas', 'insert').length;
    const b = await asignarEntidades({ ...actor(), userId: 'u0000000-0000-4000-8000-000000000002' }, M(1), { principal: { entidadId: ENT.ie } });
    expect(a).toMatchObject({ cambio: true });
    expect(b).toMatchObject({ cambio: false });
    expect(llamadasA('entidad_reglas', 'insert')).toHaveLength(insertsTrasA);
  });
});
