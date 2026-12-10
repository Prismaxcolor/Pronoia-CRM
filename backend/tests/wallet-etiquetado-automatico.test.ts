import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Etiquetado automático tras crear movimientos: el helper nunca lanza, respeta el interruptor, el límite de tiempo y
 * la migración pendiente (un solo aviso por proceso), y suma las comisiones hijas. El motor (service) va simulado.
 */

const m = vi.hoisted(() => ({
  reevaluar: vi.fn(),
  hijas: { data: [] as unknown, error: null as unknown, lanzar: false },
  consultas: [] as string[],
}));

vi.mock('../src/config/supabase.js', () => ({
  supabaseAdmin: {
    from: () => {
      const b: Record<string, unknown> = {};
      for (const k of ['select', 'or', 'eq', 'limit']) b[k] = (...a: unknown[]) => { if (k === 'or') m.consultas.push(String(a[0])); return b; };
      b.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
        (m.hijas.lanzar ? Promise.reject(new Error('boom')) : Promise.resolve({ data: m.hijas.data, error: m.hijas.error })).then(ok, ko);
      return b;
    },
  },
}));
vi.mock('../src/services/entidades-etiquetado-service.js', () => ({ reevaluarMovimientos: (...a: unknown[]) => m.reevaluar(...a) }));
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, clienteIp: () => '127.0.0.1' }));

const { logger } = await import('../src/utils/logger.js');
const {
  ejecutarEtiquetadoAutomatico, programarEtiquetadoAutomatico, programarEtiquetadoDeRequest, etiquetadoAutomaticoActivo,
  reiniciarEstadoEtiquetadoAutomatico, TIEMPO_MAXIMO_ETIQUETADO_MS, ESPERA_REINTENTO_MIGRACION_MS,
} = await import('../src/services/entidades-etiquetado-auto.js');
const { MENSAJE_ENTIDADES_PENDIENTE } = await import('../src/services/entidades-wallet-datos.js');

const A = 'a0000000-0000-4000-8000-000000000001';
const B = 'a0000000-0000-4000-8000-000000000002';
const HIJA = 'a0000000-0000-4000-8000-000000000003';
const actor = { userId: 'u', rol: 'administracion', puede: () => true };
const OK = { asignadas: 1, sugeridas: 0, preguntar: 0, omitidas: 0, fallidas: 0 };
const PENDIENTE = { error: MENSAJE_ENTIDADES_PENDIENTE, codigo: 503 };

beforeEach(() => {
  vi.mocked(logger.warn).mockClear();
  vi.mocked(logger.error).mockClear();
  m.reevaluar.mockReset();
  m.reevaluar.mockResolvedValue(OK);
  m.hijas.data = []; m.hijas.error = null; m.hijas.lanzar = false; m.consultas.length = 0;
  delete process.env.ETIQUETADO_AUTOMATICO;
  reiniciarEstadoEtiquetadoAutomatico();
});
afterEach(() => { vi.useRealTimers(); delete process.env.ETIQUETADO_AUTOMATICO; });

describe('interruptor ETIQUETADO_AUTOMATICO', () => {
  it('está activado por defecto y se apaga con off/false/0/no (sin importar mayúsculas)', () => {
    expect(etiquetadoAutomaticoActivo({})).toBe(true);
    expect(etiquetadoAutomaticoActivo({ ETIQUETADO_AUTOMATICO: 'on' })).toBe(true);
    for (const v of ['off', 'OFF', 'false', '0', 'no', ' off ']) expect(etiquetadoAutomaticoActivo({ ETIQUETADO_AUTOMATICO: v })).toBe(false);
  });
  it('apagado: no consulta ni evalúa nada', async () => {
    process.env.ETIQUETADO_AUTOMATICO = 'off';
    await ejecutarEtiquetadoAutomatico(actor, [A]);
    programarEtiquetadoAutomatico(actor, [A]);
    expect(m.reevaluar).not.toHaveBeenCalled();
    expect(m.consultas).toHaveLength(0);
  });
});

describe('qué movimientos evalúa', () => {
  it('evalúa los ids válidos sin repetir y suma las comisiones hijas', async () => {
    m.hijas.data = [{ id: HIJA }, { id: A }];
    await ejecutarEtiquetadoAutomatico(actor, [A, A, B, null, undefined, 'no-es-uuid']);
    expect(m.reevaluar).toHaveBeenCalledTimes(1);
    expect(m.reevaluar.mock.calls[0][1]).toEqual([A, B, HIJA]);
    expect(m.consultas[0]).toContain(`comision_de_id.in.(${A},${B})`);
  });
  it('sin ids válidos no hace nada', async () => {
    await ejecutarEtiquetadoAutomatico(actor, [null, undefined, "x'); drop table movimientos;--"]);
    expect(m.reevaluar).not.toHaveBeenCalled();
    expect(m.consultas).toHaveLength(0);
  });
  it('si falla la búsqueda de comisiones, evalúa igual los movimientos principales', async () => {
    m.hijas.lanzar = true;
    await ejecutarEtiquetadoAutomatico(actor, [A]);
    expect(m.reevaluar.mock.calls[0][1]).toEqual([A]);
  });
});

describe('nunca estorba: errores, tiempo y migración pendiente', () => {
  it('una excepción del motor no se propaga', async () => {
    m.reevaluar.mockRejectedValue(new Error('boom'));
    await expect(ejecutarEtiquetadoAutomatico(actor, [A])).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
  it('un fallo devuelto por el motor se registra como aviso y no se propaga', async () => {
    m.reevaluar.mockResolvedValue({ error: 'x', codigo: 500 });
    await expect(ejecutarEtiquetadoAutomatico(actor, [A])).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
  it('si el motor tarda más del límite, se deja de esperar y no se propaga nada (ni un rechazo tardío)', async () => {
    vi.useFakeTimers();
    let rechazar: (e: Error) => void = () => undefined;
    m.reevaluar.mockReturnValue(new Promise((_ok, ko) => { rechazar = ko; }));
    let terminado = false;
    const p = ejecutarEtiquetadoAutomatico(actor, [A]).then(() => { terminado = true; });
    await vi.advanceTimersByTimeAsync(TIEMPO_MAXIMO_ETIQUETADO_MS - 1);
    expect(terminado).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    await p;
    expect(terminado).toBe(true);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    rechazar(new Error('tarde'));
    await vi.advanceTimersByTimeAsync(10);
  });
  it('migración sin aplicar: no hace nada, avisa UNA sola vez y deja de consultar la base', async () => {
    m.reevaluar.mockResolvedValue(PENDIENTE);
    await ejecutarEtiquetadoAutomatico(actor, [A]);
    await ejecutarEtiquetadoAutomatico(actor, [A]);
    await ejecutarEtiquetadoAutomatico(actor, [B]);
    expect(m.reevaluar).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.error).not.toHaveBeenCalled();
    expect(m.consultas).toHaveLength(1);
  });
  it('pasado el plazo reintenta (por si la migración se aplicó) sin repetir el aviso; si ya existe, vuelve a la normalidad', async () => {
    vi.useFakeTimers();
    m.reevaluar.mockResolvedValue(PENDIENTE);
    await ejecutarEtiquetadoAutomatico(actor, [A]);
    await vi.advanceTimersByTimeAsync(ESPERA_REINTENTO_MIGRACION_MS + 1);
    await ejecutarEtiquetadoAutomatico(actor, [A]);
    expect(m.reevaluar).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(ESPERA_REINTENTO_MIGRACION_MS + 1);
    m.reevaluar.mockResolvedValue(OK);
    await ejecutarEtiquetadoAutomatico(actor, [A]);
    await ejecutarEtiquetadoAutomatico(actor, [B]);
    expect(m.reevaluar).toHaveBeenCalledTimes(4);
  });
});

describe('programar: síncrona, sin esperar y sin lanzar', () => {
  it('devuelve de inmediato aunque el motor nunca termine', () => {
    m.reevaluar.mockReturnValue(new Promise(() => undefined));
    expect(programarEtiquetadoAutomatico(actor, [A])).toBeUndefined();
  });
  it('evalúa en segundo plano', async () => {
    programarEtiquetadoAutomatico(actor, [A]);
    await vi.waitFor(() => expect(m.reevaluar).toHaveBeenCalledTimes(1));
  });
  it('una función de ids que lanza, o una petición sin usuario, no rompen a quien llama', () => {
    const req = { user: { sub: 'u', rol: 'administracion' } } as never;
    expect(() => programarEtiquetadoDeRequest(req, () => { throw new Error('forma inesperada'); })).not.toThrow();
    expect(() => programarEtiquetadoDeRequest({} as never, [A])).not.toThrow();
    expect(m.reevaluar).not.toHaveBeenCalled();
  });
  it('toma el actor de la petición', async () => {
    const req = { user: { sub: 'u1', rol: 'administracion' }, permisos: [] } as never;
    programarEtiquetadoDeRequest(req, () => [A]);
    await vi.waitFor(() => expect(m.reevaluar).toHaveBeenCalledTimes(1));
    expect(m.reevaluar.mock.calls[0][0]).toMatchObject({ userId: 'u1', rol: 'administracion' });
  });
});
