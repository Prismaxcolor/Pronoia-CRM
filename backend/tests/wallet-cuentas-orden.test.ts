import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ordenarCuentasGlobal } from '../src/utils/orden-cuentas.js';
import { ordenCuentasSchema } from '../src/schemas/banca-wallet.js';

type Resp = { data: unknown; error: { code?: string; message: string } | null };
const bd = vi.hoisted(() => ({ respuestas: [] as unknown[], escrituras: [] as Array<{ tipo: string; valores: Record<string, unknown>; id?: string }>, rpcs: [] as Array<{ nombre: string; args: unknown }> }));

vi.mock('../src/config/supabase.js', () => {
  const cadena = (tipo: string, valores?: Record<string, unknown>) => {
    const registro: { tipo: string; valores: Record<string, unknown>; id?: string } = { tipo, valores: valores ?? {} };
    if (valores) bd.escrituras.push(registro);
    const resp = () => Promise.resolve(bd.respuestas.length > 0 ? (bd.respuestas.shift() as Resp) : ({ data: null, error: null } as Resp));
    const c: Record<string, unknown> = {};
    c.eq = (_col: string, v: string) => { registro.id = v; return c; };
    for (const m of ['select', 'order']) c[m] = () => c;
    c.single = resp;
    c.maybeSingle = resp;
    c.then = (ok: (r: Resp) => unknown, ko?: (e: unknown) => unknown) => resp().then(ok, ko);
    return c;
  };
  return { supabaseAdmin: { rpc: (nombre: string, args: unknown) => { bd.rpcs.push({ nombre, args }); return Promise.resolve(bd.respuestas.length > 0 ? bd.respuestas.shift() : { data: null, error: null }); }, from: () => ({ insert: (v: Record<string, unknown>) => cadena('insert', v), update: (v: Record<string, unknown>) => cadena('update', v), select: () => cadena('select') }) } };
});
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, clienteIp: () => '127.0.0.1' }));

import { actualizarBanca, crearBanca, listarBancas } from '../src/services/banca-service.js';
import { guardarOrdenCuentas, MENSAJE_ORDEN_PENDIENTE } from '../src/services/orden-cuentas-service.js';

const c = (id: string, orden: number | null, nombre = id) => ({ id, nombre, orden });

describe('orden global: reglas puras', () => {
  it('ordena por posición; las sin posición van al final por nombre; no muta', () => {
    const entrada = [c('d', null, 'Zeta'), c('b', 1), c('a', 0), c('e', null, 'Alfa')];
    expect(ordenarCuentasGlobal(entrada).map(x => x.id)).toEqual(['a', 'b', 'e', 'd']);
    expect(entrada.map(x => x.id)).toEqual(['d', 'b', 'a', 'e']);
  });

  it('una cuenta sin el campo orden se trata como sin posición', () => {
    expect(ordenarCuentasGlobal([{ id: 'x', nombre: 'X' }, c('y', 0)]).map(x => x.id)).toEqual(['y', 'x']);
  });

  it('empates de posición se resuelven por nombre', () => {
    expect(ordenarCuentasGlobal([c('b', 1, 'Beta'), c('a', 1, 'Alfa')]).map(x => x.id)).toEqual(['a', 'b']);
  });

  it('ordenCuentasSchema: uuids, sin repetir, con al menos una', () => {
    const u = '11111111-1111-4111-8111-111111111111';
    expect(ordenCuentasSchema.safeParse({ ids: [u] }).success).toBe(true);
    expect(ordenCuentasSchema.safeParse({ ids: [u, u] }).success).toBe(false);
    expect(ordenCuentasSchema.safeParse({ ids: [] }).success).toBe(false);
    expect(ordenCuentasSchema.safeParse({ ids: ['no-uuid'] }).success).toBe(false);
  });
});

beforeEach(() => { bd.respuestas = []; bd.escrituras = []; bd.rpcs = []; });

describe('guardarOrdenCuentas (servicio): una sola función SQL atómica', () => {
  const U1 = '11111111-1111-4111-8111-111111111111';
  const U2 = '22222222-2222-4222-8222-222222222222';

  it('llama a reordenar_bancas UNA vez con los ids y devuelve SOLO los ids pedidos, en ese orden', async () => {
    bd.respuestas = [{ data: [U2, U1], error: null }];
    const r = await guardarOrdenCuentas([U2, U1]);
    expect(r).toEqual({ ids: [U2, U1] });
    expect(bd.rpcs).toEqual([{ nombre: 'reordenar_bancas', args: { p_ids: [U2, U1] } }]);
  });

  it('no hace escrituras sueltas (ni N updates en paralelo): todo va dentro de la función', async () => {
    bd.respuestas = [{ data: [U1], error: null }];
    await guardarOrdenCuentas([U1]);
    expect(bd.escrituras).toHaveLength(0);
  });

  it('función o columna ausente (migración pendiente): 409 con el nombre del archivo', async () => {
    bd.respuestas = [{ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.reordenar_bancas' } }];
    const r = await guardarOrdenCuentas([U1]);
    expect(r).toEqual({ error: MENSAJE_ORDEN_PENDIENTE, codigo: 409 });
    expect(MENSAJE_ORDEN_PENDIENTE).toContain('migration_cuentas_tipos_orden_umbrales.sql');
    bd.respuestas = [{ data: null, error: { code: '42703', message: 'column bancas.orden does not exist' } }];
    expect(await guardarOrdenCuentas([U1])).toMatchObject({ codigo: 409 });
  });

  it('un `raise exception` de negocio (cuenta inexistente, repetidas) sale como 409 con su mensaje; otro error, 500 sin detalles', async () => {
    bd.respuestas = [{ data: null, error: { code: 'P0001', message: 'Alguna de las cuentas del orden no existe.' } }];
    expect(await guardarOrdenCuentas([U1])).toEqual({ error: 'Alguna de las cuentas del orden no existe.', codigo: 409 });
    bd.respuestas = [{ data: null, error: { code: '08006', message: 'host 10.1.1.1 caído' } }];
    const r = await guardarOrdenCuentas([U1]);
    expect(r).toMatchObject({ codigo: 500 });
    expect(JSON.stringify(r)).not.toContain('10.1.1.1');
  });
});

describe('banca-service con los campos de T8', () => {
  const fila = { id: 'b1', nombre: 'BNC', tipo: 'banco_nacional', saldo: 5, moneda: 'USD', descripcion: '', archivada: false };
  const base = { nombre: 'BNC', tipo: 'banco_nacional' as const, moneda: 'USD', descripcion: null };

  it('listarBancas devuelve el orden global (posición, luego nombre) y expone los campos nuevos', async () => {
    bd.respuestas = [{ data: [
      { ...fila, id: 'x', nombre: 'Zeta', orden: null, tipo_wallet: null, numero_cuenta: null, saldo_minimo: null, saldo_maximo: null },
      { ...fila, id: 'y', nombre: 'Beta', orden: 1, tipo_wallet: 'prestamo', numero_cuenta: '0102', saldo_minimo: '10.50', saldo_maximo: null },
      { ...fila, id: 'z', nombre: 'Alfa', orden: 0, tipo_wallet: 'inventado', numero_cuenta: '', saldo_minimo: null, saldo_maximo: '99' },
    ], error: null }];
    const r = await listarBancas();
    expect(r.map(b => b.id)).toEqual(['z', 'y', 'x']);
    expect(r[1]).toMatchObject({ tipoWallet: 'prestamo', numeroCuenta: '0102', saldoMinimo: 10.5, saldoMaximo: null, orden: 1 });
    expect(r[0]).toMatchObject({ tipoWallet: null, numeroCuenta: null, saldoMaximo: 99 });
    expect(r[2]).toMatchObject({ orden: null });
  });

  it('sin las columnas (migración pendiente) los campos NO viajan: el frontend sabe que no están disponibles', async () => {
    bd.respuestas = [{ data: [fila], error: null }];
    const [b] = await listarBancas();
    for (const k of ['tipoWallet', 'numeroCuenta', 'saldoMinimo', 'saldoMaximo', 'orden']) expect(k in b).toBe(false);
  });

  it('crear con tipo, número y umbrales los envía como columnas', async () => {
    bd.respuestas = [{ data: fila, error: null }];
    await crearBanca({ ...base, tipoWallet: 'seguro', numeroCuenta: '123', saldoMinimo: 0, saldoMaximo: 500 });
    expect(bd.escrituras[0].valores).toMatchObject({ tipo_wallet: 'seguro', numero_cuenta: '123', saldo_minimo: 0, saldo_maximo: 500 });
  });

  it('crear sin los campos nuevos no depende de las columnas (umbral apagado = no se escribe)', async () => {
    bd.respuestas = [{ data: fila, error: null }];
    await crearBanca({ ...base, tipoWallet: null, numeroCuenta: null, saldoMinimo: null, saldoMaximo: null });
    for (const k of ['tipo_wallet', 'numero_cuenta', 'saldo_minimo', 'saldo_maximo']) expect(k in bd.escrituras[0].valores).toBe(false);
  });

  it('crear con un umbral y sin la columna: pendiente (409) con el nombre de la migración, sin descartar en silencio', async () => {
    bd.respuestas = [{ data: null, error: { code: '42703', message: 'column "saldo_minimo" of relation "bancas" does not exist' } }];
    const r = await crearBanca({ ...base, saldoMinimo: 10 });
    expect(r).toMatchObject({ pendiente: true });
    expect('error' in r && r.error).toContain('migration_cuentas_tipos_orden_umbrales.sql');
  });

  it('editar: null apaga el umbral (se escribe null) y, sin la columna, apagarlo no estorba', async () => {
    bd.respuestas = [{ data: fila, error: null }];
    await actualizarBanca('b1', { saldoMinimo: null, saldoMaximo: null, numeroCuenta: null, tipoWallet: null });
    expect(bd.escrituras[0].valores).toEqual({ saldo_minimo: null, saldo_maximo: null, numero_cuenta: null, tipo_wallet: null });
    bd.escrituras = [];
    bd.respuestas = [
      { data: null, error: { code: '42703', message: 'column "tipo_wallet" of relation "bancas" does not exist' } },
      { data: fila, error: null },
    ];
    const r = await actualizarBanca('b1', { nombre: 'X', tipoWallet: null });
    expect(r).toMatchObject({ banca: { id: 'b1' } });
    expect(bd.escrituras[1].valores).toEqual({ nombre: 'X' });
  });

  it('editar el saldo mínimo con la columna ausente: pendiente (409)', async () => {
    bd.respuestas = [{ data: null, error: { code: '42703', message: 'column "saldo_minimo" of relation "bancas" does not exist' } }];
    expect(await actualizarBanca('b1', { saldoMinimo: 5 })).toMatchObject({ pendiente: true });
  });

  it('nunca escribe el saldo de la cuenta', async () => {
    bd.respuestas = [{ data: fila, error: null }];
    await actualizarBanca('b1', { nombre: 'X', saldoMinimo: 1 } as never);
    expect('saldo' in bd.escrituras[0].valores).toBe(false);
  });
});
