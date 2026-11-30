import { describe, it, expect, vi, beforeEach } from 'vitest';

type Fila = Record<string, unknown>;

const bd = vi.hoisted(() => ({
  filas: [] as Array<Record<string, unknown>>,
  leerError: null as { message: string } | null,
  actualizadas: null as string[] | null,
  updateError: null as { message: string } | null,
  updates: [] as Array<{ valores: Record<string, unknown>; ids: string[] }>,
  usuario: { rol: 'superadmin', activo: true } as { rol: string; activo: boolean } | null,
  usuarioError: null as { message: string } | null,
  fallaIds: [] as string[],
  anulado: null as Record<string, unknown> | null,
  filtros: [] as string[],
  acceso: { ver: null, editar: null } as { ver: ReadonlySet<string> | null; editar: ReadonlySet<string> | null },
  ocultos: [] as string[],
  ocultosError: false,
  categorias: [] as Array<Record<string, unknown>>,
  anular: vi.fn(),
  editar: vi.fn(),
  auditoria: vi.fn(),
}));

vi.mock('../src/config/supabase.js', () => ({
  supabaseAdmin: {
    from: (tabla: string) => {
      if (tabla === 'users') {
        const u: Record<string, unknown> = {};
        u.select = () => u;
        u.eq = () => u;
        u.maybeSingle = () => Promise.resolve({ data: bd.usuarioError ? null : bd.usuario, error: bd.usuarioError });
        return u;
      }
      const estado = { accion: 'select', valores: {} as Record<string, unknown>, ids: [] as string[] };
      const c: Record<string, unknown> = {};
      c.select = () => c;
      c.update = (v: Record<string, unknown>) => { estado.accion = 'update'; estado.valores = v; return c; };
      c.in = (_col: string, ids: string[]) => { estado.ids = ids; return c; };
      c.eq = (col: string) => { bd.filtros.push(col); return c; };
      c.is = (col: string) => { bd.filtros.push(col); return c; };
      c.neq = (col: string) => { bd.filtros.push(col); return c; };
      c.maybeSingle = () => Promise.resolve({ data: bd.anulado, error: null });
      c.then = (ok: (r: unknown) => unknown) => {
        if (estado.accion === 'update') {
          bd.updates.push({ valores: estado.valores, ids: estado.ids });
          const idsOk = bd.actualizadas ?? estado.ids;
          const rechazada = estado.ids.some(i => bd.fallaIds.includes(i));
          const error = rechazada ? { code: 'P0001', message: 'La categoría no sirve para este tipo.' } : bd.updateError;
          return Promise.resolve({ data: error ? null : idsOk.map(id => ({ id })), error }).then(ok);
        }
        const data = bd.filas.filter(f => estado.ids.includes(f.id as string));
        return Promise.resolve({ data: bd.leerError ? null : data, error: bd.leerError }).then(ok);
      };
      return c;
    },
  },
}));
vi.mock('../src/services/movimiento-edicion-service.js', () => ({ anularMovimientoBanca: bd.anular, editarMovimientoBanca: bd.editar }));
vi.mock('../src/services/categoria-service.js', () => ({ listarCategorias: async () => ({ categorias: bd.categorias }) }));
vi.mock('../src/services/banca-acceso-service.js', () => ({ accesoBancas: async () => bd.acceso }));
vi.mock('../src/services/proveedor-oculto.js', () => ({
  leerIdsOcultosDeTabla: async () => { if (bd.ocultosError) throw new Error('boom'); return bd.ocultos; },
}));
vi.mock('../src/services/auditoria-service.js', () => ({ registrarAuditoria: bd.auditoria, nombreDeUsuario: async () => 'Ana' }));
vi.mock('../src/services/idempotencia-service.js', () => ({ ejecutarIdempotente: vi.fn(), responderErrorIdempotencia: vi.fn() }));
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, clienteIp: () => 'ip' }));

import { anularMasivo, cambiarCategoriaMasivo, cambiarNotaMasivo, ejecutarLoteIdempotente, PRESUPUESTO_LOTE_MS } from '../src/services/movimientos-masivo-service.js';
import * as idem from '../src/services/idempotencia-service.js';

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CAT = id(900);
const actor = { userId: 'u1', email: 'a@b.c', rol: 'superadmin' as const };
const fila = (n: number, extra: Fila = {}): Fila => ({
  id: id(n), tipo: 'egreso', anulado: false, subtipo: null, grupo_id: null, banca_origen_id: 'b1', banca_destino_id: null,
  proveedor_id: null, categoria_id: null, comision_de_id: null, mesa_comision_de_id: null, ...extra,
});

beforeEach(() => {
  bd.filas = []; bd.leerError = null; bd.actualizadas = null; bd.updateError = null; bd.updates = [];
  bd.usuario = { rol: 'superadmin', activo: true }; bd.usuarioError = null; bd.fallaIds = []; bd.anulado = null; bd.filtros = []; bd.acceso = { ver: null, editar: null };
  bd.ocultos = []; bd.ocultosError = false;
  bd.categorias = [{ id: CAT, nombre: 'Viáticos', tipo: 'EGRESO', color: '#111111', padreId: null, activo: true }];
  bd.anular.mockReset().mockResolvedValue({ movimiento: {}, autorizadoPor: null, cambios: {} });
  bd.editar.mockReset().mockResolvedValue({ movimiento: {}, autorizadoPor: null, cambios: {} });
  bd.auditoria.mockReset().mockResolvedValue(true);
});

describe('anularMasivo', () => {
  const entrada = { ids: [id(1), id(2), id(3)], motivo: 'Error de carga' };

  it('solo el superadmin: otro rol recibe 403 y no se anula nada', async () => {
    for (const rol of ['administracion', 'trabajador']) {
      bd.usuario = { rol, activo: true };
      const r = await anularMasivo(entrada, { ...actor, rol: rol as 'trabajador' }, { puedeMesaCambio: true });
      expect(r).toMatchObject({ codigo: 403 });
    }
    expect(bd.anular).not.toHaveBeenCalled();
  });

  it('un JWT de superadmin con el rol ya degradado en la base se rechaza', async () => {
    bd.usuario = { rol: 'administracion', activo: true };
    expect(await anularMasivo(entrada, actor, { puedeMesaCambio: true })).toMatchObject({ codigo: 403 });
    expect(bd.anular).not.toHaveBeenCalled();
  });

  it('un usuario inactivo o inexistente se rechaza', async () => {
    bd.usuario = { rol: 'superadmin', activo: false };
    expect(await anularMasivo(entrada, actor, { puedeMesaCambio: true })).toMatchObject({ codigo: 403 });
    bd.usuario = null;
    expect(await anularMasivo(entrada, actor, { puedeMesaCambio: true })).toMatchObject({ codigo: 403 });
    expect(bd.anular).not.toHaveBeenCalled();
  });

  it('anula cada movimiento con el camino individual, sin llave, en orden', async () => {
    const r = await anularMasivo(entrada, actor, { puedeMesaCambio: true });
    expect(r).toMatchObject({ operacion: 'anular', solicitados: 3, aplicados: 3, rechazados: 0 });
    expect(bd.anular.mock.calls.map(c => c[0])).toEqual(entrada.ids);
    expect(bd.anular.mock.calls[0][1]).toBe('Error de carga');
    expect(bd.anular.mock.calls[0][2]).toEqual({ userId: 'u1', email: 'a@b.c', rol: 'superadmin' });
    expect(bd.anular.mock.calls[0][2].llave).toBeUndefined();
    expect(bd.anular.mock.calls[0][3]).toEqual({ puedeMesaCambio: true });
  });

  it('informa por ítem: ya anulado, mesa sin permiso, comisión, inexistente', async () => {
    bd.anular
      .mockResolvedValueOnce({ movimiento: {}, autorizadoPor: null, cambios: {} })
      .mockResolvedValueOnce({ error: 'Este movimiento ya fue anulado.', codigo: 409 })
      .mockResolvedValueOnce({ error: 'Movimiento no encontrado.', codigo: 404 });
    const r = await anularMasivo(entrada, actor, { puedeMesaCambio: false });
    expect(r).toMatchObject({ aplicados: 1, rechazados: 2 });
    if ('error' in r) throw new Error('inesperado');
    expect(r.resultados.map(x => [x.estado, x.codigo])).toEqual([['aplicado', null], ['rechazado', 409], ['rechazado', 404]]);
    expect(r.resultados[1].motivo).toMatch(/ya fue anulado/);
  });

  it('una excepción en un ítem no corta el lote ni se reporta como aplicada', async () => {
    bd.anular.mockResolvedValueOnce({ movimiento: {} }).mockRejectedValueOnce(new Error('red')).mockResolvedValueOnce({ movimiento: {} });
    const r = await anularMasivo(entrada, actor, { puedeMesaCambio: true });
    if ('error' in r) throw new Error('inesperado');
    expect(r.resultados.map(x => x.estado)).toEqual(['aplicado', 'rechazado', 'aplicado']);
    expect(r.resultados[1].codigo).toBe(500);
  });

  it('lleva la advertencia de historial al ítem y al lote', async () => {
    bd.anular.mockResolvedValueOnce({ movimiento: {}, advertencia: 'sin historial' });
    const r = await anularMasivo({ ids: [id(1)], motivo: 'x' }, actor, { puedeMesaCambio: true });
    if ('error' in r) throw new Error('inesperado');
    expect(r.resultados[0].advertencia).toBe('sin historial');
    expect(r.advertencia).toMatch(/1 de 1/);
  });

  it('lo que no alcanza en el presupuesto de tiempo se informa como no procesado (503), sin anularlo', async () => {
    let t = 0;
    const ahora = () => { const v = t; t += PRESUPUESTO_LOTE_MS / 2 + 1; return v; };
    const r = await anularMasivo({ ids: [id(1), id(2), id(3), id(4)], motivo: 'x' }, actor, { puedeMesaCambio: true, ahora });
    if ('error' in r) throw new Error('inesperado');
    expect(r.resultados.some(x => x.codigo === 503)).toBe(true);
    expect(bd.anular.mock.calls.length).toBeLessThan(4);
    expect(r.resultados).toHaveLength(4);
  });
});

describe('cambiarNotaMasivo', () => {
  it('solo superadmin (editar el concepto exige llave en el flujo individual)', async () => {
    bd.usuario = { rol: 'administracion', activo: true };
    expect(await cambiarNotaMasivo({ ids: [id(1)], nota: 'x' }, actor)).toMatchObject({ codigo: 403 });
    expect(bd.editar).not.toHaveBeenCalled();
  });

  it('edita SOLO la descripción de cada movimiento por el camino individual', async () => {
    const r = await cambiarNotaMasivo({ ids: [id(1), id(2)], nota: 'Viáticos de noviembre' }, actor);
    expect(r).toMatchObject({ operacion: 'nota', aplicados: 2 });
    for (const llamada of bd.editar.mock.calls) {
      expect(llamada[1]).toEqual({ descripcion: 'Viáticos de noviembre' });
      expect(llamada[2].llave).toBeUndefined();
    }
  });

  it('rechazos individuales (mesa, comisión de otro, de un pago) quedan por ítem', async () => {
    bd.editar.mockResolvedValueOnce({ error: 'Este movimiento forma parte de un pago o cobro', codigo: 409 }).mockResolvedValueOnce({ movimiento: {} });
    const r = await cambiarNotaMasivo({ ids: [id(1), id(2)], nota: 'n' }, actor);
    expect(r).toMatchObject({ aplicados: 1, rechazados: 1 });
  });
});

describe('cambiarCategoriaMasivo', () => {
  it('cambia la categoría de varios egresos en UNA sentencia y audita cada uno', async () => {
    bd.filas = [fila(1), fila(2), fila(3, { categoria_id: CAT })];
    const r = await cambiarCategoriaMasivo({ ids: [id(1), id(2), id(3)], categoriaId: CAT }, actor);
    expect(r).toMatchObject({ operacion: 'categoria', aplicados: 3, rechazados: 0 });
    expect(bd.updates).toEqual([{ valores: { categoria_id: CAT }, ids: [id(1), id(2), id(3)] }]);
    expect(bd.updates[0].valores).not.toHaveProperty('monto');
    expect(bd.auditoria).toHaveBeenCalledTimes(3);
    const audit = bd.auditoria.mock.calls[0][0];
    expect(audit).toMatchObject({ entidadTipo: 'movimiento_banca', accion: 'cambiar_categoria_masivo', usuarioId: 'u1', autorizadoPor: null });
    expect(audit.cambios).toEqual({ categoria: { antes: null, despues: 'Viáticos' } });
  });

  it('null quita la categoría', async () => {
    bd.filas = [fila(1, { categoria_id: CAT })];
    const r = await cambiarCategoriaMasivo({ ids: [id(1)], categoriaId: null }, actor);
    expect(r).toMatchObject({ aplicados: 1 });
    expect(bd.updates[0].valores).toEqual({ categoria_id: null });
    expect(bd.auditoria.mock.calls[0][0].cambios).toEqual({ categoria: { antes: 'Viáticos', despues: null } });
  });

  it('mezcla: inexistente, anulado, transferencia, pago, comisión y duplicado de cuenta sin permiso', async () => {
    bd.usuario = { rol: 'trabajador', activo: true };
    bd.acceso = { ver: new Set(['b1', 'b2']), editar: new Set(['b1']) };
    bd.filas = [
      fila(1), fila(2, { anulado: true }), fila(3, { tipo: 'transferencia', banca_destino_id: 'b2' }),
      fila(4, { subtipo: 'pago' }), fila(5, { comision_de_id: 'x' }), fila(6, { banca_origen_id: 'b2' }),
      fila(7, { banca_origen_id: 'b9' }),
    ];
    const ids = [id(1), id(2), id(3), id(4), id(5), id(6), id(7), id(8)];
    const r = await cambiarCategoriaMasivo({ ids, categoriaId: CAT }, { ...actor, rol: 'trabajador' });
    if ('error' in r) throw new Error('inesperado');
    expect(r.resultados.map(x => x.codigo)).toEqual([null, 409, 403, 409, 409, 403, 403, 404]);
    expect(r.aplicados).toBe(1);
    expect(bd.updates[0].ids).toEqual([id(1)]);
    expect(bd.auditoria).toHaveBeenCalledTimes(1);
  });

  it('una categoría que no sirve para el tipo se rechaza por ítem (400) y no se escribe', async () => {
    bd.filas = [fila(1, { tipo: 'ingreso' })];
    const r = await cambiarCategoriaMasivo({ ids: [id(1)], categoriaId: CAT }, actor);
    if ('error' in r) throw new Error('inesperado');
    expect(r.resultados[0]).toMatchObject({ estado: 'rechazado', codigo: 400 });
    expect(bd.updates).toHaveLength(0);
  });

  it('una categoría inexistente o archivada se rechaza', async () => {
    bd.filas = [fila(1)];
    const inexistente = await cambiarCategoriaMasivo({ ids: [id(1)], categoriaId: id(901) }, actor);
    expect(inexistente).toMatchObject({ aplicados: 0 });
    bd.categorias = [{ ...bd.categorias[0], activo: false }];
    expect(await cambiarCategoriaMasivo({ ids: [id(1)], categoriaId: CAT }, actor)).toMatchObject({ aplicados: 0 });
    expect(bd.updates).toHaveLength(0);
  });

  it('un proveedor oculto hace que el movimiento no exista para quien no es superadmin', async () => {
    bd.usuario = { rol: 'administracion', activo: true };
    bd.ocultos = ['p1'];
    bd.filas = [fila(1, { proveedor_id: 'p1' }), fila(2, { proveedor_id: 'p2' })];
    const r = await cambiarCategoriaMasivo({ ids: [id(1), id(2)], categoriaId: CAT }, { ...actor, rol: 'administracion' });
    if ('error' in r) throw new Error('inesperado');
    expect(r.resultados.map(x => x.codigo)).toEqual([404, null]);
  });

  it('si no se puede verificar la visibilidad falla cerrado (503) sin escribir', async () => {
    bd.usuario = { rol: 'administracion', activo: true };
    bd.ocultosError = true;
    bd.filas = [fila(1)];
    expect(await cambiarCategoriaMasivo({ ids: [id(1)], categoriaId: CAT }, actor)).toMatchObject({ codigo: 503 });
    expect(bd.updates).toHaveLength(0);
  });

  it('un movimiento que se anuló mientras tanto no cuenta como aplicado', async () => {
    bd.filas = [fila(1), fila(2)];
    bd.actualizadas = [id(1)];
    const r = await cambiarCategoriaMasivo({ ids: [id(1), id(2)], categoriaId: CAT }, actor);
    if ('error' in r) throw new Error('inesperado');
    expect(r.resultados.map(x => x.estado)).toEqual(['aplicado', 'rechazado']);
    expect(r.resultados[1].codigo).toBe(409);
    expect(bd.auditoria).toHaveBeenCalledTimes(1);
  });

  it('error al leer o al escribir: nada queda aplicado y se informa', async () => {
    bd.leerError = { message: 'x' };
    expect(await cambiarCategoriaMasivo({ ids: [id(1)], categoriaId: CAT }, actor)).toMatchObject({ codigo: 503 });
    bd.leerError = null;
    bd.filas = [fila(1)];
    bd.updateError = { message: 'x' };
    const r = await cambiarCategoriaMasivo({ ids: [id(1)], categoriaId: CAT }, actor);
    expect(r).toMatchObject({ aplicados: 0, rechazados: 1 });
    expect(bd.auditoria).not.toHaveBeenCalled();
  });

  it('si el historial falla, el cambio queda y se avisa', async () => {
    bd.filas = [fila(1)];
    bd.auditoria.mockResolvedValue(false);
    const r = await cambiarCategoriaMasivo({ ids: [id(1)], categoriaId: CAT }, actor);
    if ('error' in r) throw new Error('inesperado');
    expect(r.aplicados).toBe(1);
    expect(r.resultados[0].advertencia).toBeTruthy();
    expect(r.advertencia).toBeTruthy();
  });

  it('un usuario inactivo no puede cambiar nada', async () => {
    bd.usuario = { rol: 'trabajador', activo: false };
    expect(await cambiarCategoriaMasivo({ ids: [id(1)], categoriaId: CAT }, actor)).toMatchObject({ codigo: 403 });
    expect(bd.updates).toHaveLength(0);
  });
});

describe('robustez (revisión de seguridad)', () => {
  it('el presupuesto por llamada es de 8 s como máximo (la función serverless es corta)', () => {
    expect(PRESUPUESTO_LOTE_MS).toBeLessThanOrEqual(8_000);
  });

  it('si no se puede leer el usuario responde 503 (no un 403 engañoso) y no hace nada', async () => {
    bd.usuarioError = { message: 'caída' };
    expect(await anularMasivo({ ids: [id(1)], motivo: 'x' }, actor, { puedeMesaCambio: true })).toMatchObject({ codigo: 503 });
    expect(await cambiarCategoriaMasivo({ ids: [id(1)], categoriaId: CAT }, actor)).toMatchObject({ codigo: 503 });
    expect(bd.anular).not.toHaveBeenCalled();
  });

  it('la categoría repite en el UPDATE las condiciones de la evaluación (vigente, manual, no comisión, no transferencia)', async () => {
    bd.filas = [fila(1)];
    await cambiarCategoriaMasivo({ ids: [id(1)], categoriaId: CAT }, actor);
    for (const col of ['anulado', 'subtipo', 'grupo_id', 'comision_de_id', 'mesa_comision_de_id', 'tipo']) expect(bd.filtros, col).toContain(col);
  });

  it('si la base rechaza una fila (trigger de categoría por tipo), solo ESA fila sale rechazada y las demás se aplican', async () => {
    bd.filas = [fila(1), fila(2), fila(3)];
    bd.fallaIds = [id(2)];
    const r = await cambiarCategoriaMasivo({ ids: [id(1), id(2), id(3)], categoriaId: CAT }, actor);
    if ('error' in r) throw new Error('inesperado');
    expect(r.resultados.map(x => x.estado)).toEqual(['aplicado', 'rechazado', 'aplicado']);
    expect(r.resultados[1]).toMatchObject({ codigo: 409, motivo: 'La categoría no sirve para este tipo.' });
    expect(bd.auditoria).toHaveBeenCalledTimes(2);
  });

  it('dos lotes con los mismos movimientos: el segundo sale rechazado ("ya anulado") sin repetir nada', async () => {
    bd.anular
      .mockResolvedValueOnce({ movimiento: {}, autorizadoPor: null, cambios: {} })
      .mockResolvedValueOnce({ error: 'Este movimiento ya fue anulado.', codigo: 409 });
    const primero = await anularMasivo({ ids: [id(1)], motivo: 'A' }, actor, { puedeMesaCambio: true });
    const segundo = await anularMasivo({ ids: [id(1)], motivo: 'B' }, actor, { puedeMesaCambio: true, retomada: () => false });
    expect(primero).toMatchObject({ aplicados: 1 });
    expect(segundo).toMatchObject({ aplicados: 0, rechazados: 1 });
  });

  it('reintento de un envío cortado: lo que el intento anterior ya anuló (mismo usuario y motivo) se cuenta como aplicado', async () => {
    bd.anular.mockResolvedValue({ error: 'Este movimiento ya fue anulado.', codigo: 409 });
    bd.anulado = { anulado: true, anulado_por: 'u1', anulado_motivo: 'Error' };
    const r = await anularMasivo({ ids: [id(1)], motivo: 'Error' }, actor, { puedeMesaCambio: true, retomada: () => true });
    expect(r).toMatchObject({ aplicados: 1, rechazados: 0 });
  });

  it('...pero no si lo anuló otro usuario u otro motivo, ni si no es una retoma', async () => {
    bd.anular.mockResolvedValue({ error: 'Este movimiento ya fue anulado.', codigo: 409 });
    bd.anulado = { anulado: true, anulado_por: 'otro', anulado_motivo: 'Error' };
    expect(await anularMasivo({ ids: [id(1)], motivo: 'Error' }, actor, { puedeMesaCambio: true, retomada: () => true })).toMatchObject({ aplicados: 0 });
    bd.anulado = { anulado: true, anulado_por: 'u1', anulado_motivo: 'Otro motivo' };
    expect(await anularMasivo({ ids: [id(1)], motivo: 'Error' }, actor, { puedeMesaCambio: true, retomada: () => true })).toMatchObject({ aplicados: 0 });
    bd.anulado = { anulado: true, anulado_por: 'u1', anulado_motivo: 'Error' };
    expect(await anularMasivo({ ids: [id(1)], motivo: 'Error' }, actor, { puedeMesaCambio: true, retomada: () => false })).toMatchObject({ aplicados: 0 });
  });

  it('transferencia con mesa de cambio: el permiso mesa_cambio:ver se reenvía tal cual al camino individual', async () => {
    bd.anular.mockResolvedValueOnce({ error: 'Esta transferencia usa una mesa de cambio: para anularla necesitas además acceso a la mesa de cambio.', codigo: 403 });
    const sin = await anularMasivo({ ids: [id(1)], motivo: 'x' }, actor, { puedeMesaCambio: false });
    expect(bd.anular.mock.calls[0][3]).toEqual({ puedeMesaCambio: false });
    expect(sin).toMatchObject({ aplicados: 0 });
    if ('error' in sin) throw new Error('inesperado');
    expect(sin.resultados[0]).toMatchObject({ codigo: 403 });
    await anularMasivo({ ids: [id(2)], motivo: 'x' }, actor, { puedeMesaCambio: true });
    expect(bd.anular.mock.calls[1][3]).toEqual({ puedeMesaCambio: true });
  });
});

describe('ejecutarLoteIdempotente: reintento tras 0 aplicados', () => {
  const informe0 = { operacion: 'anular' as const, solicitados: 1, aplicados: 0, rechazados: 1, resultados: [{ id: id(1), estado: 'rechazado' as const, motivo: 'Saldo insuficiente', codigo: 409 }] };
  const informe1 = { ...informe0, aplicados: 1, rechazados: 0, resultados: [{ id: id(1), estado: 'aplicado' as const, motivo: null, codigo: null }] };

  it('un lote sin ningún aplicado se entrega a la idempotencia como ERROR (reintentable), con su informe', async () => {
    const ejecutar = vi.mocked(idem.ejecutarIdempotente);
    ejecutar.mockImplementationOnce(async (_id, _tipo, _u, fn) => ({ resultado: await fn(), repetida: false }));
    const envio = await ejecutarLoteIdempotente({} as never, 'anular', id(500), 'u1', async () => informe0);
    expect(envio?.resultado).toMatchObject({ codigo: 409, error: expect.stringContaining('No se anuló ningún registro'), informe: informe0 });
    expect('error' in (envio?.resultado ?? {})).toBe(true);
  });

  it('con algo aplicado se guarda como éxito (sin clave error)', async () => {
    const ejecutar = vi.mocked(idem.ejecutarIdempotente);
    ejecutar.mockImplementationOnce(async (_id, _tipo, _u, fn) => ({ resultado: await fn(), repetida: false }));
    const envio = await ejecutarLoteIdempotente({} as never, 'anular', id(500), 'u1', async () => informe1);
    expect(envio?.resultado).toBe(informe1);
  });

  it('el reintento con el MISMO id vuelve a ejecutar y ya no recibe el rechazo viejo', async () => {
    // Simula la idempotencia real: un resultado con "error" no se guarda; uno sin "error" sí.
    const guardados = new Map<string, unknown>();
    vi.mocked(idem.ejecutarIdempotente).mockImplementation(async (clave, _t, _u, fn) => {
      if (guardados.has(clave)) return { resultado: guardados.get(clave) as never, repetida: true };
      const resultado = await fn();
      if (!(resultado && typeof resultado === 'object' && 'error' in resultado)) guardados.set(clave, resultado);
      return { resultado, repetida: false };
    });
    let saldoArreglado = false;
    const fn = async () => (saldoArreglado ? informe1 : informe0);
    const primero = await ejecutarLoteIdempotente({} as never, 'anular', id(501), 'u1', fn);
    expect(primero?.resultado).toHaveProperty('error');
    saldoArreglado = true;
    const segundo = await ejecutarLoteIdempotente({} as never, 'anular', id(501), 'u1', fn);
    expect(segundo?.resultado).toMatchObject({ aplicados: 1 });
  });

  it('avisa a fn si el envío retoma uno anterior (la idempotencia consulta buscarExistente solo en las retomas)', async () => {
    vi.mocked(idem.ejecutarIdempotente).mockImplementationOnce(async (_c, _t, _u, fn, opciones) => {
      await opciones?.buscarExistente?.();
      return { resultado: await fn(), repetida: false };
    });
    let vista: boolean | null = null;
    await ejecutarLoteIdempotente({} as never, 'anular', id(502), 'u1', async retomada => { vista = retomada(); return informe1; });
    expect(vista).toBe(true);
  });
});
