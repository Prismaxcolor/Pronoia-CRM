import { describe, it, expect, vi, beforeEach } from 'vitest';

type Err = { code?: string; message: string } | null;
const bd = vi.hoisted(() => ({
  filas: [] as Array<Record<string, unknown>>,
  errorSelect: null as Err,
  errorUpdate: (_id: string): Err => null,
  updates: [] as Array<{ id: string; valor: unknown }>,
}));

vi.mock('../src/config/supabase.js', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => Promise.resolve({ data: bd.errorSelect ? null : bd.filas, error: bd.errorSelect }),
      }),
      update: (valor: Record<string, unknown>) => ({
        eq: (_col: string, id: string) => {
          const error = bd.errorUpdate(id);
          if (!error) bd.updates.push({ id, valor: valor.taras_detalle });
          return Promise.resolve({ error });
        },
      }),
    }),
  },
}));
const advertir = vi.hoisted(() => vi.fn());
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: advertir, error: vi.fn() } }));

import {
  guardarTarasSalidas, leerTarasSalidas, esColumnaAusente, mensajeTarasNoGuardadas, MENSAJE_TARAS_NO_GUARDADAS,
} from '../src/services/transformacion-taras-service.js';

const desglose = (kg: number) => [{ tipo: 'manual' as const, nombre: 'Manual', kg }];
const fila = (id: string, tara: number) => ({ id, producto_id: 'p1', lote_destino_id: null, peso_bruto: 10, tara, created_at: '2026-11-01T00:00:00Z' });
const salida = (tara: number) => ({ productoId: 'p1', pesoBruto: 10, tara, tarasDetalle: desglose(tara) });

beforeEach(() => {
  bd.filas = []; bd.errorSelect = null; bd.errorUpdate = () => null; bd.updates = []; advertir.mockClear();
});

describe('guardarTarasSalidas', () => {
  it('no consulta nada y no avisa si ninguna salida trae desglose', async () => {
    expect(await guardarTarasSalidas('t1', [{ pesoBruto: 10, tara: 1 }])).toBeUndefined();
    expect(bd.updates).toEqual([]);
  });

  it('guarda todas las salidas y no devuelve advertencia', async () => {
    bd.filas = [fila('a', 1), fila('b', 2)];
    expect(await guardarTarasSalidas('t1', [salida(1), salida(2)])).toBeUndefined();
    expect(bd.updates.map(u => u.id)).toEqual(['a', 'b']);
  });

  it('con error parcial sigue con las demás y cuenta guardadas y fallidas', async () => {
    bd.filas = [fila('a', 1), fila('b', 2), fila('c', 3)];
    bd.errorUpdate = id => (id === 'a' ? { code: '57014', message: 'timeout' } : null);
    const msg = await guardarTarasSalidas('t1', [salida(1), salida(2), salida(3)]);
    expect(bd.updates.map(u => u.id)).toEqual(['b', 'c']);
    expect(msg).toContain('de 1 salida');
    expect(msg).toContain('se guardó el de 2');
    expect(msg).not.toContain('migration_');
    expect(advertir).toHaveBeenCalledWith(expect.objectContaining({ transformacionId: 't1', code: '57014' }));
  });

  it('con columna ausente (42703) indica aplicar la migración', async () => {
    bd.filas = [fila('a', 1)];
    bd.errorUpdate = () => ({ code: '42703', message: 'column "taras_detalle" does not exist' });
    expect(await guardarTarasSalidas('t1', [salida(1)])).toBe(MENSAJE_TARAS_NO_GUARDADAS);
  });

  it('si falla la lectura de filas avisa de todas las salidas con desglose', async () => {
    bd.errorSelect = { code: '08006', message: 'conexión' };
    const msg = await guardarTarasSalidas('t1', [salida(1), salida(2)]);
    expect(msg).toContain('de 2 salidas');
  });

  it('cuenta como no guardada la salida sin fila que coincida', async () => {
    bd.filas = [fila('a', 1)];
    const msg = await guardarTarasSalidas('t1', [salida(1), salida(9)]);
    expect(msg).toContain('de 1 salida');
  });
});

describe('esColumnaAusente y mensajeTarasNoGuardadas', () => {
  it('detecta por código o por texto', () => {
    expect(esColumnaAusente({ code: '42703', message: 'x' })).toBe(true);
    expect(esColumnaAusente({ message: 'column foo.taras_detalle does not exist' })).toBe(true);
    expect(esColumnaAusente({ code: '23505', message: 'duplicado' })).toBe(false);
  });
  it('sin fallos no hay mensaje; singular y plural', () => {
    expect(mensajeTarasNoGuardadas(2, 0, false)).toBeUndefined();
    expect(mensajeTarasNoGuardadas(0, 1, false)).toBe('La transformación se completó, pero no se pudo guardar el desglose de taras de 1 salida.');
    expect(mensajeTarasNoGuardadas(0, 3, false)).toContain('3 salidas');
  });
});

describe('leerTarasSalidas', () => {
  it('descarta el desglose que no cuadra con la tara de la fila', async () => {
    bd.filas = [
      { id: 'ok', tara: 1.2, taras_detalle: desglose(1.2) },
      { id: 'viejo', tara: 2, taras_detalle: desglose(1.2) },
    ];
    expect(Array.from((await leerTarasSalidas('t1')).keys())).toEqual(['ok']);
  });

  it('no registra aviso con columna ausente pero sí con otros errores', async () => {
    bd.errorSelect = { code: '42703', message: 'column x does not exist' };
    expect((await leerTarasSalidas('t1')).size).toBe(0);
    expect(advertir).not.toHaveBeenCalled();
    bd.errorSelect = { code: '08006', message: 'conexión' };
    await leerTarasSalidas('t1');
    expect(advertir).toHaveBeenCalledWith(expect.objectContaining({ evento: 'transformacion_taras_no_leidas' }));
  });
});
