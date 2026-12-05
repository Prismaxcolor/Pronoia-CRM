import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Servicio del saldo histórico con la BD simulada: permisos por cuenta, lecturas únicas (sin N+1), proveedores
 * ocultos, errores de lectura y tasas. TOCA DINERO (solo lectura).
 */

type Fila = Record<string, unknown>;
const bd = vi.hoisted(() => ({
  bancas: [] as Fila[],
  movimientos: [] as Fila[],
  tasas: [] as Fila[],
  errorMovimientos: null as { message: string; code?: string } | null,
  errorTasas: false,
  llamadas: [] as string[],
  filtros: [] as Array<[string, ...unknown[]]>,
  ocultos: [] as string[],
}));

vi.mock('../src/config/supabase.js', () => ({
  supabaseAdmin: {
    from: (tabla: string) => {
      bd.llamadas.push(tabla);
      const c: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'gte', 'lte', 'lt', 'order', 'or', 'in', 'not']) {
        c[m] = (...args: unknown[]) => { bd.filtros.push([`${tabla}.${m}`, ...args]); return c; };
      }
      const filas = (): Fila[] => (tabla === 'bancas' ? bd.bancas : tabla === 'movimientos' ? bd.movimientos : bd.tasas);
      c.range = (d: number, h: number) => {
        if (tabla === 'movimientos' && bd.errorMovimientos) return Promise.resolve({ data: null, error: bd.errorMovimientos });
        if (tabla === 'tasas_cambio' && bd.errorTasas) return Promise.resolve({ data: null, error: { message: 'tasas caídas' } });
        return Promise.resolve({ data: filas().slice(d, h + 1), error: null });
      };
      c.limit = () => Promise.resolve({ data: [], error: null });
      return c;
    },
  },
}));
vi.mock('../src/services/proveedor-oculto.js', () => ({
  idsProveedoresOcultos: async () => bd.ocultos,
  peticionOcultaOcultos: () => false,
  sinProveedoresOcultos: (q: Record<string, (...a: unknown[]) => unknown>, ocultos: string[], col: string) => (ocultos.length ? q.not(col, 'in', `(${ocultos.join(',')})`) : q),
}));
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, clienteIp: () => '127.0.0.1' }));

const { obtenerSaldoHistorico } = await import('../src/services/saldo-historico-service.js');

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const Z = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const filtro = (o: Partial<{ desde: string; hasta: string; bancas: string[]; incluirArchivadas: boolean }> = {}) =>
  ({ desde: '2026-11-08', hasta: '2026-11-10', bancas: [] as string[], incluirArchivadas: false, ...o });
const banca = (id: string, o: Fila = {}): Fila => ({ id, nombre: `Cuenta ${id.slice(0, 1)}`, moneda: 'USD', saldo: 0, archivada: false, ...o });
const mov = (o: Fila): Fila => ({ id: `m${Math.random()}`, tipo: 'ingreso', monto: 100, monto_destino: null, fecha: '2026-11-09', banca_origen_id: A, banca_destino_id: null, anulado: false, mesa_estado: null, mesa_monto_cobrado: null, ...o });

beforeEach(() => {
  bd.bancas = [banca(A, { saldo: 100 }), banca(B, { moneda: 'VES', saldo: 0 }), banca(Z, { archivada: true })];
  bd.movimientos = [mov({})];
  bd.tasas = [];
  bd.errorMovimientos = null;
  bd.errorTasas = false;
  bd.llamadas = [];
  bd.filtros = [];
  bd.ocultos = [];
});

describe('obtenerSaldoHistorico', () => {
  it('sin cuentas pedidas devuelve las visibles sin archivadas; el último punto coincide con bancas.saldo', async () => {
    const r = await obtenerSaldoHistorico(filtro(), null);
    if ('error' in r) throw new Error(r.error);
    expect(r.saldoHistorico.cuentas.map(c => c.bancaId)).toEqual([A, B]);
    const a = r.saldoHistorico.cuentas[0];
    expect(a.serie.at(-1)!.saldo).toBe(100);
    expect(a.diferenciaConSaldoActual).toBe(0);
  });

  it('incluirArchivadas añade las archivadas', async () => {
    const r = await obtenerSaldoHistorico(filtro({ incluirArchivadas: true }), null);
    if ('error' in r) throw new Error(r.error);
    expect(r.saldoHistorico.cuentas.map(c => c.bancaId)).toEqual([A, B, Z]);
  });

  it('solo cuentas permitidas: las demás no salen ni se consultan', async () => {
    const r = await obtenerSaldoHistorico(filtro(), new Set([A]));
    if ('error' in r) throw new Error(r.error);
    expect(r.saldoHistorico.cuentas.map(c => c.bancaId)).toEqual([A]);
    expect(bd.llamadas).not.toContain('tasas_cambio'); // sin cuentas en Bs no se leen tasas
    expect(bd.filtros.some(f => f[0] === 'movimientos.or' && String(f[1]).includes(B))).toBe(false);
  });

  it('pedir una cuenta sin acceso responde 403 y no lee movimientos', async () => {
    const r = await obtenerSaldoHistorico(filtro({ bancas: [B] }), new Set([A]));
    expect(r).toEqual({ error: 'No tienes acceso a esa cuenta/caja.', codigo: 403 });
    expect(bd.llamadas).not.toContain('movimientos');
  });

  it('pedir una cuenta inexistente responde 404', async () => {
    const r = await obtenerSaldoHistorico(filtro({ bancas: ['dddddddd-dddd-4ddd-8ddd-dddddddddddd'] }), null);
    expect(r).toEqual({ error: 'Cuenta no encontrada.', codigo: 404 });
  });

  it('una cuenta archivada pedida de forma explícita sí entra', async () => {
    const r = await obtenerSaldoHistorico(filtro({ bancas: [Z] }), null);
    if ('error' in r) throw new Error(r.error);
    expect(r.saldoHistorico.cuentas).toHaveLength(1);
  });

  it('acota los movimientos en la BD con las cuentas pedidas y hasta la fecha final', async () => {
    await obtenerSaldoHistorico(filtro({ bancas: [A] }), null);
    expect(bd.filtros).toContainEqual(['movimientos.lte', 'fecha', '2026-11-10']);
    expect(bd.filtros).toContainEqual(['movimientos.eq', 'anulado', false]);
    expect(bd.filtros).toContainEqual(['movimientos.or', `banca_origen_id.in.(${A}),banca_destino_id.in.(${A})`]);
  });

  it('sin N+1: una lectura de bancas y una de movimientos aunque haya muchos días y cuentas', async () => {
    await obtenerSaldoHistorico(filtro({ desde: '2025-11-20', hasta: '2026-11-20' }), null);
    expect(bd.llamadas.filter(t => t === 'bancas')).toHaveLength(1);
    expect(bd.llamadas.filter(t => t === 'movimientos')).toHaveLength(1);
    expect(bd.llamadas.filter(t => t === 'tasas_cambio').length).toBeLessThanOrEqual(4); // 2 fuentes x (rango + previa)
  });

  it('pagina los movimientos (más de 1000 filas) sin perder ninguna', async () => {
    bd.movimientos = Array.from({ length: 2500 }, () => mov({ monto: 1 }));
    const r = await obtenerSaldoHistorico(filtro({ bancas: [A] }), null);
    if ('error' in r) throw new Error(r.error);
    expect(r.saldoHistorico.cuentas[0].serie.at(-1)!.saldo).toBe(2500);
  });

  it('excluye los proveedores ocultos para quien no los ve', async () => {
    bd.ocultos = ['prov-oculto'];
    await obtenerSaldoHistorico(filtro(), null);
    expect(bd.filtros).toContainEqual(['movimientos.not', 'proveedor_id', 'in', '(prov-oculto)']);
  });

  it('un fallo de lectura responde 500 genérico sin filtrar el mensaje de la BD', async () => {
    bd.errorMovimientos = { message: 'relation "x" secreto', code: '42P01' };
    const r = await obtenerSaldoHistorico(filtro(), null);
    expect(r).toEqual({ error: 'No se pudo completar la operación. Intenta de nuevo.', codigo: 500 });
  });

  it('si fallan las tasas la serie sale, las cuentas en Bs quedan sin USD y la respuesta lo AVISA', async () => {
    // Antes el fallo se tragaba en silencio y el total en USD salía parcial sin aviso (hallazgo de la revisión):
    // ahora tasasNoDisponibles es true y el total lleva cuentasSinConversion por día.
    bd.errorTasas = true;
    bd.movimientos = [mov({ banca_origen_id: B, monto: 5000 })];
    const r = await obtenerSaldoHistorico(filtro({ bancas: [B] }), null);
    if ('error' in r) throw new Error(r.error);
    const p = r.saldoHistorico.cuentas[0].serie.at(-1)!;
    expect(p).toMatchObject({ saldo: 5000, saldoUsd: null, sinTasaDelDia: true });
    expect(r.saldoHistorico.tasasNoDisponibles).toBe(true);
    expect(r.saldoHistorico.total.serie.at(-1)!.cuentasSinConversion).toBe(1);
  });

  it('cuenta Bs con tasa de cada día: convierte con la tasa del día de la BD', async () => {
    bd.tasas = [{ tasa: '1000', fecha: '2026-11-09T15:00:00+00:00', fuente: 'Binance' }, { tasa: '1250', fecha: '2026-11-10T15:00:00+00:00', fuente: 'Binance' }];
    bd.movimientos = [mov({ banca_origen_id: B, monto: 5000, fecha: '2026-11-08' })];
    const r = await obtenerSaldoHistorico(filtro({ bancas: [B] }), null);
    if ('error' in r) throw new Error(r.error);
    const serie = r.saldoHistorico.cuentas[0].serie;
    expect(serie.map(p => p.saldoUsd)).toEqual([null, 5, 4]);
    expect(serie[1].sinTasaDelDia).toBeUndefined();
  });

  it('sin cuentas visibles devuelve la estructura vacía (no error)', async () => {
    const r = await obtenerSaldoHistorico(filtro(), new Set<string>());
    if ('error' in r) throw new Error(r.error);
    expect(r.saldoHistorico.cuentas).toEqual([]);
    expect(r.saldoHistorico.total.serie).toHaveLength(3);
  });

  it('acepta las bancas permitidas como promesa (consulta de accesos en paralelo)', async () => {
    const r = await obtenerSaldoHistorico(filtro(), Promise.resolve(new Set([A])));
    if ('error' in r) throw new Error(r.error);
    expect(r.saldoHistorico.cuentas).toHaveLength(1);
  });
});
