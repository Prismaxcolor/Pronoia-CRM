import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  MENSAJE_AJUSTE_ARCHIVADA, MENSAJE_AJUSTE_DECIMALES, MENSAJE_AJUSTE_NEGATIVO, MENSAJE_AJUSTE_SALDO_CAMBIO,
  MENSAJE_AJUSTE_SIN_DIFERENCIA, TIPOS_WALLET_DEUDA, descripcionDeAjuste, mismoObjetivo, permiteSaldoNegativo, planificarAjusteSaldo, saldoCoincide,
} from '../src/utils/ajuste-saldo.js';
import { ajustarSaldoSchema, TIPOS_WALLET } from '../src/schemas/banca-wallet.js';
import { TIPOS_DEUDA, esTipoDeuda } from '../../frontend/src/features/wallet/wallet-tipos-cuenta';
import { errorDeMotivo, textoVistaPrevia, vistaPreviaAjuste } from '../../frontend/src/features/wallet/wallet-ajuste-saldo';

/** TOCA DINERO: "Ajustar saldo" (D-07 b). Reglas puras, esquema y servicio (con la BD y el camino de movimientos simulados). */

const entrada = (p: Partial<Parameters<typeof planificarAjusteSaldo>[0]> = {}) =>
  ({ saldoActual: 100, saldoEsperado: 100, saldoObjetivo: 150, archivada: false, ...p });

describe('planificarAjusteSaldo: reglas puras', () => {
  it('objetivo mayor que el saldo: ingreso por la diferencia', () => {
    expect(planificarAjusteSaldo(entrada())).toEqual({ ok: true, tipo: 'ingreso', monto: 50, saldoAntes: 100, saldoDespues: 150 });
  });

  it('objetivo menor que el saldo: egreso por la diferencia', () => {
    expect(planificarAjusteSaldo(entrada({ saldoObjetivo: 40 }))).toEqual({ ok: true, tipo: 'egreso', monto: 60, saldoAntes: 100, saldoDespues: 40 });
  });

  it('diferencia cero: no crea nada (409)', () => {
    expect(planificarAjusteSaldo(entrada({ saldoObjetivo: 100 }))).toEqual({ ok: false, codigo: 409, error: MENSAJE_AJUSTE_SIN_DIFERENCIA });
  });

  it('una diferencia menor a medio centavo por ruido de coma flotante cuenta como cero', () => {
    expect(planificarAjusteSaldo(entrada({ saldoActual: 0.1 + 0.2, saldoEsperado: 0.1 + 0.2, saldoObjetivo: 0.3 }))).toMatchObject({ ok: false, codigo: 409 });
  });

  it('decimales: la diferencia se calcula en centavos exactos (sin 0.30000000000000004)', () => {
    const r = planificarAjusteSaldo(entrada({ saldoActual: 0.1, saldoEsperado: 0.1, saldoObjetivo: 0.3 }));
    expect(r).toMatchObject({ ok: true, tipo: 'ingreso', monto: 0.2, saldoDespues: 0.3 });
  });

  it('ajustar a cero un saldo positivo: egreso por todo el saldo', () => {
    expect(planificarAjusteSaldo(entrada({ saldoObjetivo: 0 }))).toMatchObject({ ok: true, tipo: 'egreso', monto: 100, saldoDespues: 0 });
  });

  it('objetivo negativo: rechazado en cuentas que no son de deuda', () => {
    expect(planificarAjusteSaldo(entrada({ saldoObjetivo: -5 }))).toEqual({ ok: false, codigo: 400, error: MENSAJE_AJUSTE_NEGATIVO });
    expect(planificarAjusteSaldo(entrada({ saldoObjetivo: -5, permiteNegativo: false }))).toMatchObject({ ok: false, codigo: 400 });
  });

  it('cuenta de deuda: tarjeta en -300 corregida a -250 es un ingreso de 50; también se puede ir de positivo a negativo', () => {
    expect(planificarAjusteSaldo(entrada({ saldoActual: -300, saldoEsperado: -300, saldoObjetivo: -250, permiteNegativo: true })))
      .toEqual({ ok: true, tipo: 'ingreso', monto: 50, saldoAntes: -300, saldoDespues: -250 });
    expect(planificarAjusteSaldo(entrada({ saldoObjetivo: -20, permiteNegativo: true })))
      .toMatchObject({ ok: true, tipo: 'egreso', monto: 120, saldoDespues: -20 });
  });

  it('los tipos de deuda son exactamente tarjeta de crédito, préstamo e hipoteca (backend = frontend)', () => {
    expect([...TIPOS_WALLET_DEUDA]).toEqual(['tarjeta_credito', 'prestamo', 'hipoteca']);
    expect([...TIPOS_DEUDA]).toEqual([...TIPOS_WALLET_DEUDA]);
    for (const t of TIPOS_WALLET) expect(permiteSaldoNegativo(t), t).toBe(esTipoDeuda(t));
    expect(permiteSaldoNegativo(null)).toBe(false);
    expect(permiteSaldoNegativo(undefined)).toBe(false);
  });

  it('saldo actual negativo (cuenta ya desfasada): se puede ajustar hacia un objetivo válido', () => {
    expect(planificarAjusteSaldo(entrada({ saldoActual: -20, saldoEsperado: -20, saldoObjetivo: 30 }))).toMatchObject({ ok: true, tipo: 'ingreso', monto: 50 });
  });

  it('más de 2 decimales en el objetivo: rechazado, no se redondea en silencio', () => {
    expect(planificarAjusteSaldo(entrada({ saldoObjetivo: 150.005 }))).toEqual({ ok: false, codigo: 400, error: MENSAJE_AJUSTE_DECIMALES });
  });

  it('cuenta archivada: rechazada (409)', () => {
    expect(planificarAjusteSaldo(entrada({ archivada: true }))).toEqual({ ok: false, codigo: 409, error: MENSAJE_AJUSTE_ARCHIVADA });
  });

  it('el saldo cambió entre que la persona lo vio y el envío: rechazado (409), no se ajusta contra otra cifra', () => {
    expect(planificarAjusteSaldo(entrada({ saldoActual: 130 }))).toEqual({ ok: false, codigo: 409, error: MENSAJE_AJUSTE_SALDO_CAMBIO });
  });

  it('valores no finitos: rechazados (400)', () => {
    expect(planificarAjusteSaldo(entrada({ saldoObjetivo: NaN }))).toMatchObject({ ok: false, codigo: 400 });
    expect(planificarAjusteSaldo(entrada({ saldoObjetivo: Infinity }))).toMatchObject({ ok: false, codigo: 400 });
    expect(planificarAjusteSaldo(entrada({ saldoActual: NaN }))).toMatchObject({ ok: false, codigo: 400 });
  });

  it('invariante: saldo antes + (ingreso) o - (egreso) del monto = objetivo, para muchos pares', () => {
    for (const actual of [0, 0.01, 12.34, 999.99, 100000.5]) {
      for (const objetivo of [0, 0.01, 0.3, 12.35, 5000, 100000.51]) {
        const r = planificarAjusteSaldo({ saldoActual: actual, saldoEsperado: actual, saldoObjetivo: objetivo, archivada: false });
        if (!r.ok) { expect(Math.round(actual * 100)).toBe(Math.round(objetivo * 100)); continue; }
        const final = r.tipo === 'ingreso' ? Math.round(actual * 100) + Math.round(r.monto * 100) : Math.round(actual * 100) - Math.round(r.monto * 100);
        expect(final).toBe(Math.round(objetivo * 100));
        expect(r.monto).toBeGreaterThan(0);
      }
    }
  });
});

describe('utilidades del ajuste', () => {
  it('la descripción lleva el prefijo y el motivo sin espacios sobrantes', () => {
    expect(descripcionDeAjuste('  conteo de caja ')).toBe('Ajuste de saldo: conteo de caja');
  });

  it('saldoCoincide compara a centavos', () => {
    expect(saldoCoincide(0.1 + 0.2, 0.3)).toBe(true);
    expect(saldoCoincide(10.01, 10)).toBe(false);
  });
});

describe('ajustarSaldoSchema', () => {
  const ok = { saldoObjetivo: 10, saldoActual: 0, motivo: 'conteo' };

  it('acepta un cuerpo válido con o sin clientRequestId', () => {
    expect(ajustarSaldoSchema.safeParse(ok).success).toBe(true);
    expect(ajustarSaldoSchema.safeParse({ ...ok, clientRequestId: '44444444-4444-4444-8444-444444444444' }).success).toBe(true);
  });

  it('el motivo es obligatorio (mínimo 3 caracteres tras recortar) y tiene tope', () => {
    expect(ajustarSaldoSchema.safeParse({ ...ok, motivo: '  ab ' }).success).toBe(false);
    expect(ajustarSaldoSchema.safeParse({ ...ok, motivo: '' }).success).toBe(false);
    expect(ajustarSaldoSchema.safeParse({ ...ok, motivo: 'x'.repeat(151) }).success).toBe(false);
    expect(ajustarSaldoSchema.safeParse({ ...ok, motivo: 'x'.repeat(150) }).success).toBe(true);
  });

  it('el esquema ya no fija el signo (lo decide el servicio por tipo de cuenta) pero rechaza no numérico, gigante y falta de saldoActual', () => {
    expect(ajustarSaldoSchema.safeParse({ ...ok, saldoObjetivo: -250 }).success).toBe(true);
    expect(ajustarSaldoSchema.safeParse({ ...ok, saldoObjetivo: -1e13 }).success).toBe(false);
    expect(ajustarSaldoSchema.safeParse({ ...ok, saldoObjetivo: '10' }).success).toBe(false);
    expect(ajustarSaldoSchema.safeParse({ ...ok, saldoObjetivo: 1e13 }).success).toBe(false);
    expect(ajustarSaldoSchema.safeParse({ saldoObjetivo: 10, motivo: 'conteo' }).success).toBe(false);
  });
});

describe('vista previa del frontend = plan del backend', () => {
  it('coinciden en tipo, monto y rechazos para los mismos datos', () => {
    const casos: Array<[number, string]> = [[100, '150'], [100, '40'], [100, '100'], [100, '-1'], [0.1, '0.3'], [100, '150,50'], [100, '1.234'], [100, ''], [100, 'abc']];
    for (const [actual, texto] of casos) {
      const f = vistaPreviaAjuste(actual, texto);
      const objetivo = Number(texto.replace(',', '.'));
      const b = texto.trim() === '' || Number.isNaN(objetivo)
        ? null
        : planificarAjusteSaldo({ saldoActual: actual, saldoEsperado: actual, saldoObjetivo: objetivo, archivada: false });
      if (b === null) { expect(f.ok).toBe(false); continue; }
      expect(f.ok).toBe(b.ok);
      if (f.ok && b.ok) { expect(f.tipo).toBe(b.tipo); expect(f.monto).toBe(b.monto); }
    }
  });

  it('el texto de la vista previa nombra el tipo, el monto y la categoría', () => {
    const v = vistaPreviaAjuste(100, '40');
    expect(v.ok && textoVistaPrevia(v, n => `$${n}`)).toBe('Se registrará un egreso de $60 con la categoría "Ajuste de saldo".');
  });

  it('errorDeMotivo exige entre 3 y 150 caracteres', () => {
    expect(errorDeMotivo('  ')).not.toBeNull();
    expect(errorDeMotivo('ok')).not.toBeNull();
    expect(errorDeMotivo('conteo')).toBeNull();
    expect(errorDeMotivo('x'.repeat(151))).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Servicio. La BD se simula con un almacén en memoria cuya función `ajustar_saldo_banca` reproduce la semántica de la
// función SQL: UNA sección crítica por cuenta (el `for update`), comparación del saldo esperado y, solo entonces, insert.
// Lo que se prueba aquí es el cableado del servicio y la lógica; el texto de la función SQL se prueba en
// migracion-cuentas-tipos-orden-umbrales.test.ts.
// ---------------------------------------------------------------------------------------------------------------

type Cuenta = { saldo: number; moneda: string; archivada: boolean; tipo_wallet?: string | null };
const m = vi.hoisted(() => ({
  cuenta: null as unknown as { saldo: number; moneda: string; archivada: boolean; tipo_wallet?: string | null } | null,
  errorLectura: false,
  insertados: [] as Array<{ tipo: string; monto: number; categoria: string | null; descripcion: string; moneda: string }>,
  llamadasRpc: [] as Array<Record<string, unknown>>,
  rpcFalla: null as null | { code?: string; message: string },
  /** Cola de exclusión mutua: simula el bloqueo de fila de `select ... for update`. */
  cola: Promise.resolve() as Promise<unknown>,
  listarCategorias: vi.fn(),
  validarCategoria: vi.fn(),
  obtenerMovimiento: vi.fn(),
}));

vi.mock('../src/config/supabase.js', () => ({
  supabaseAdmin: {
    from: () => {
      const b: Record<string, unknown> = {
        select: () => b,
        eq: () => b,
        maybeSingle: async () => (m.errorLectura ? { data: null, error: { message: 'x' } } : { data: m.cuenta ? { ...m.cuenta } : null, error: null }),
      };
      return b;
    },
    rpc: (nombre: string, args: Record<string, unknown>) => {
      m.llamadasRpc.push({ nombre, ...args });
      if (m.rpcFalla) return Promise.resolve({ data: null, error: m.rpcFalla });
      const turno = m.cola.then(async () => {
        const c = m.cuenta as Cuenta;
        await Promise.resolve();
        if (Math.round(c.saldo * 100) !== Math.round(Number(args.p_saldo_esperado) * 100)) {
          return { data: { conflicto: true, saldoActual: c.saldo }, error: null };
        }
        const objetivo = Number(args.p_saldo_objetivo);
        const dif = Math.round(objetivo * 100) - Math.round(c.saldo * 100);
        const tipo = dif > 0 ? 'ingreso' : 'egreso';
        m.insertados.push({ tipo, monto: Math.abs(dif) / 100, categoria: args.p_categoria_id as string | null, descripcion: String(args.p_descripcion), moneda: c.moneda });
        const antes = c.saldo;
        c.saldo = objetivo;
        return { data: { movimientoId: `mov-${m.insertados.length}`, saldoAnterior: antes, saldoResultante: c.saldo }, error: null };
      });
      m.cola = turno.catch(() => undefined);
      return turno.then(data => data);
    },
  },
}));
vi.mock('../src/services/banca-service.js', () => ({ obtenerMovimiento: m.obtenerMovimiento }));
vi.mock('../src/services/categoria-service.js', () => ({ listarCategorias: m.listarCategorias, validarCategoriaDeMovimiento: m.validarCategoria }));
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, clienteIp: () => '127.0.0.1' }));

const { ajustarSaldoBanca, MENSAJE_AJUSTE_SIN_CATEGORIA, MENSAJE_AJUSTE_PENDIENTE, MENSAJE_AJUSTE_SALDO_CAMBIO_SQL } = await import('../src/services/ajuste-saldo-service.js');

const BANCA = '55555555-5555-4555-8555-555555555555';
const CAT = '66666666-6666-4666-8666-666666666666';
const categoria = { id: CAT, nombre: 'Ajuste de saldo', tipo: 'AMBOS', color: '#475569', padreId: null, activo: true, imagenUrl: null, creadoEn: '' };
const pedido = { saldoObjetivo: 150, saldoActual: 100, motivo: 'diferencia de caja' };

beforeEach(() => {
  m.cuenta = { saldo: 100, moneda: 'USD', archivada: false };
  m.errorLectura = false;
  m.insertados = [];
  m.llamadasRpc = [];
  m.rpcFalla = null;
  m.cola = Promise.resolve();
  m.listarCategorias.mockReset().mockResolvedValue({ categorias: [categoria] });
  m.validarCategoria.mockReset().mockResolvedValue(null);
  m.obtenerMovimiento.mockReset().mockImplementation(async (id: string) => ({ id, tipo: 'x', monto: 0 }));
});

describe('ajustarSaldoBanca (servicio)', () => {
  it('llama a la función SQL atómica UNA vez con el saldo esperado, el objetivo, el motivo, la categoría y la fecha', async () => {
    const r = await ajustarSaldoBanca(BANCA, pedido, 'user-1');
    expect(m.llamadasRpc).toHaveLength(1);
    expect(m.llamadasRpc[0]).toMatchObject({
      nombre: 'ajustar_saldo_banca', p_banca_id: BANCA, p_saldo_esperado: 100, p_saldo_objetivo: 150, p_motivo: 'diferencia de caja',
      p_descripcion: 'Ajuste de saldo: diferencia de caja', p_usuario: 'user-1', p_categoria_id: CAT,
    });
    expect(String(m.llamadasRpc[0].p_fecha)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r).toMatchObject({ saldoAnterior: 100, saldoResultante: 150, saldoObjetivo: 150, movimiento: { id: 'mov-1' } });
    expect(m.insertados).toEqual([{ tipo: 'ingreso', monto: 50, categoria: CAT, descripcion: 'Ajuste de saldo: diferencia de caja', moneda: 'USD' }]);
  });

  it('un egreso en una cuenta en Bs usa la moneda de la cuenta (la fija la función SQL desde la fila, no el cliente)', async () => {
    m.cuenta = { saldo: 1000.5, moneda: 'VES', archivada: false };
    await ajustarSaldoBanca(BANCA, { ...pedido, saldoActual: 1000.5, saldoObjetivo: 900 }, 'user-1');
    expect(m.insertados[0]).toMatchObject({ tipo: 'egreso', monto: 100.5, moneda: 'VES' });
    expect(m.llamadasRpc[0]).not.toHaveProperty('p_moneda');
  });

  it('la auditoría ya no la hace el servicio: la función SQL la inserta en la misma transacción (sin advertencia de auditoría)', async () => {
    const r = await ajustarSaldoBanca(BANCA, pedido, 'user-1');
    expect('advertencia' in r).toBe(false);
  });

  it('diferencia cero, archivada, inexistente, lectura fallida, saldo cambiado y objetivo negativo: no llegan a la función SQL', async () => {
    expect(await ajustarSaldoBanca(BANCA, { ...pedido, saldoObjetivo: 100 }, 'u')).toMatchObject({ error: MENSAJE_AJUSTE_SIN_DIFERENCIA, codigo: 409 });
    m.cuenta = { saldo: 100, moneda: 'USD', archivada: true };
    expect(await ajustarSaldoBanca(BANCA, pedido, 'u')).toEqual({ error: MENSAJE_AJUSTE_ARCHIVADA, codigo: 409 });
    m.cuenta = null;
    expect(await ajustarSaldoBanca(BANCA, pedido, 'u')).toMatchObject({ codigo: 404 });
    m.errorLectura = true;
    expect(await ajustarSaldoBanca(BANCA, pedido, 'u')).toMatchObject({ codigo: 503 });
    m.errorLectura = false;
    m.cuenta = { saldo: 130, moneda: 'USD', archivada: false };
    expect(await ajustarSaldoBanca(BANCA, pedido, 'u')).toMatchObject({ codigo: 409, error: MENSAJE_AJUSTE_SALDO_CAMBIO });
    m.cuenta = { saldo: 100, moneda: 'USD', archivada: false };
    expect(await ajustarSaldoBanca(BANCA, { ...pedido, saldoObjetivo: -10 }, 'u')).toMatchObject({ codigo: 400 });
    expect(m.llamadasRpc).toHaveLength(0);
    expect(m.insertados).toHaveLength(0);
  });

  it('sin la categoría "Ajuste de saldo" FALLA CERRADO: 409 que nombra la migración y no llama a la función SQL', async () => {
    m.listarCategorias.mockResolvedValue({ categorias: [] });
    const r = await ajustarSaldoBanca(BANCA, pedido, 'u');
    expect(r).toEqual({ error: MENSAJE_AJUSTE_SIN_CATEGORIA, codigo: 409 });
    expect(MENSAJE_AJUSTE_SIN_CATEGORIA).toContain('migration_cuentas_tipos_orden_umbrales.sql');
    expect(m.llamadasRpc).toHaveLength(0);
  });

  it('categoría archivada, con tipo incompatible, hija de otra o ilegible: también falla cerrado', async () => {
    m.validarCategoria.mockResolvedValue({ error: 'tipo', codigo: 400 });
    expect(await ajustarSaldoBanca(BANCA, pedido, 'u')).toMatchObject({ codigo: 409 });
    m.validarCategoria.mockResolvedValue(null);
    m.listarCategorias.mockResolvedValue({ categorias: [{ ...categoria, activo: false }] });
    expect(await ajustarSaldoBanca(BANCA, pedido, 'u')).toMatchObject({ codigo: 409 });
    m.listarCategorias.mockResolvedValue({ categorias: [{ ...categoria, id: 'hija', padreId: 'otro' }] });
    expect(await ajustarSaldoBanca(BANCA, pedido, 'u')).toMatchObject({ codigo: 409 });
    m.listarCategorias.mockResolvedValue({ error: 'x', codigo: 503 });
    expect(await ajustarSaldoBanca(BANCA, pedido, 'u')).toMatchObject({ codigo: 409 });
    expect(m.insertados).toHaveLength(0);
  });

  it('función SQL ausente (migración sin aplicar): 503 con el nombre del archivo y sin movimiento', async () => {
    m.rpcFalla = { code: 'PGRST202', message: 'Could not find the function public.ajustar_saldo_banca' };
    const r = await ajustarSaldoBanca(BANCA, pedido, 'u');
    expect(r).toEqual({ error: MENSAJE_AJUSTE_PENDIENTE, codigo: 503 });
    expect(MENSAJE_AJUSTE_PENDIENTE).toContain('migration_cuentas_tipos_orden_umbrales.sql');
  });

  it('lock_timeout (55P03): 409 "ocupada", sin movimiento y sin filtrar detalles', async () => {
    m.rpcFalla = { code: '55P03', message: 'canceling statement due to lock timeout on relation bancas' };
    const r = await ajustarSaldoBanca(BANCA, pedido, 'u');
    expect(r).toMatchObject({ codigo: 409, error: expect.stringContaining('ocupada') });
    expect(JSON.stringify(r)).not.toContain('relation');
    expect(m.insertados).toHaveLength(0);
  });

  it('un `raise exception` de negocio de la función SQL sale como 409 con su mensaje; otro error, 500 genérico sin filtrar detalles', async () => {
    m.rpcFalla = { code: 'P0001', message: 'El saldo final no coincide con el indicado: el ajuste se canceló.' };
    expect(await ajustarSaldoBanca(BANCA, pedido, 'u')).toMatchObject({ codigo: 409, error: expect.stringContaining('no coincide') });
    m.rpcFalla = { code: '08006', message: 'connection to server at 10.0.0.1 lost' };
    const r = await ajustarSaldoBanca(BANCA, pedido, 'u');
    expect(r).toMatchObject({ codigo: 500 });
    expect(JSON.stringify(r)).not.toContain('10.0.0.1');
  });

  it('si el movimiento se creó pero no se puede leer de vuelta: error claro que pide revisar antes de repetir', async () => {
    m.obtenerMovimiento.mockResolvedValue(null);
    const r = await ajustarSaldoBanca(BANCA, pedido, 'u');
    expect(r).toMatchObject({ codigo: 500, error: expect.stringContaining('antes de repetirlo') });
  });
});

describe('saldo negativo solo en cuentas de deuda (servicio)', () => {
  it('una tarjeta de crédito en -300 se corrige a -250: ingreso de 50 y saldo final -250', async () => {
    m.cuenta = { saldo: -300, moneda: 'USD', archivada: false, tipo_wallet: 'tarjeta_credito' };
    const r = await ajustarSaldoBanca(BANCA, { ...pedido, saldoActual: -300, saldoObjetivo: -250 }, 'u1');
    expect(r).toMatchObject({ saldoAnterior: -300, saldoResultante: -250 });
    expect(m.insertados[0]).toMatchObject({ tipo: 'ingreso', monto: 50 });
  });

  it('préstamo e hipoteca también admiten negativo; efectivo, corriente, general, bono, seguro, inversión y sin tipo NO (400, sin llamar a SQL)', async () => {
    for (const t of ['prestamo', 'hipoteca']) {
      m.cuenta = { saldo: 0, moneda: 'USD', archivada: false, tipo_wallet: t };
      expect(await ajustarSaldoBanca(BANCA, { ...pedido, saldoActual: 0, saldoObjetivo: -10 }, 'u1'), t).toMatchObject({ saldoResultante: -10 });
    }
    m.insertados = [];
    for (const t of ['efectivo', 'cuenta_corriente', 'cuenta_general', 'cuenta_ahorros', 'bono', 'seguro', 'inversion', null]) {
      m.cuenta = { saldo: 0, moneda: 'USD', archivada: false, tipo_wallet: t };
      expect(await ajustarSaldoBanca(BANCA, { ...pedido, saldoActual: 0, saldoObjetivo: -10 }, 'u1'), String(t)).toMatchObject({ codigo: 400 });
    }
    expect(m.insertados).toHaveLength(0);
  });

  it('la lectura de la cuenta incluye el tipo de cuenta', async () => {
    m.cuenta = { saldo: 100, moneda: 'USD', archivada: false, tipo_wallet: 'efectivo' };
    expect(await ajustarSaldoBanca(BANCA, pedido, 'u1')).toMatchObject({ saldoResultante: 150 });
  });
});

describe('concurrencia: dos ajustes simultáneos (TOCTOU)', () => {
  it('dos personas ven 100 y piden 150 con ids distintos: UN solo ajuste (+50), el segundo sale como conflicto y el saldo final es el objetivo', async () => {
    const resultados = await Promise.all([
      ajustarSaldoBanca(BANCA, pedido, 'user-1'),
      ajustarSaldoBanca(BANCA, pedido, 'user-2'),
    ]);
    expect(resultados.filter(r => !('error' in r))).toHaveLength(1);
    expect(resultados.filter(r => 'error' in r)).toEqual([{ error: MENSAJE_AJUSTE_SALDO_CAMBIO_SQL, codigo: 409 }]);
    expect(m.insertados).toHaveLength(1);
    expect(m.insertados[0]).toMatchObject({ tipo: 'ingreso', monto: 50 });
    expect((m.cuenta as Cuenta).saldo).toBe(150);
  });

  it('el 409 por saldo cambiado es explícito: "vuelve a leerlo"', () => {
    expect(MENSAJE_AJUSTE_SALDO_CAMBIO_SQL).toMatch(/vuelve a leerlo/);
  });

  it('con tres ajustes simultáneos hacia objetivos distintos solo gana uno y el saldo final es exactamente el objetivo del ganador', async () => {
    const r = await Promise.all([
      ajustarSaldoBanca(BANCA, { ...pedido, saldoObjetivo: 150 }, 'u1'),
      ajustarSaldoBanca(BANCA, { ...pedido, saldoObjetivo: 40 }, 'u2'),
      ajustarSaldoBanca(BANCA, { ...pedido, saldoObjetivo: 0 }, 'u3'),
    ]);
    const ganadores = r.filter(x => !('error' in x));
    expect(ganadores).toHaveLength(1);
    expect(m.insertados).toHaveLength(1);
    expect((m.cuenta as Cuenta).saldo).toBe((ganadores[0] as { saldoObjetivo: number }).saldoObjetivo);
    expect((m.cuenta as Cuenta).saldo).toBeGreaterThanOrEqual(0);
  });

  it('un movimiento ajeno que entra entre la lectura del servicio y la sección crítica cambia el saldo: el ajuste NO se inserta', async () => {
    const llamada = ajustarSaldoBanca(BANCA, pedido, 'u1');
    // El servicio ya leyó 100 (primera barrera); otro movimiento entra antes de que la función SQL tome el bloqueo.
    await Promise.resolve();
    (m.cuenta as Cuenta).saldo = 120;
    expect(await llamada).toEqual({ error: MENSAJE_AJUSTE_SALDO_CAMBIO_SQL, codigo: 409 });
    expect(m.insertados).toHaveLength(0);
    expect((m.cuenta as Cuenta).saldo).toBe(120);
  });

  it('reintento tras una caída de red (la función falló sin insertar): el reintento con los mismos datos crea el ajuste UNA vez', async () => {
    m.rpcFalla = { message: 'fetch failed' };
    expect(await ajustarSaldoBanca(BANCA, pedido, 'u1')).toMatchObject({ codigo: 500 });
    expect(m.insertados).toHaveLength(0);
    m.rpcFalla = null;
    expect(await ajustarSaldoBanca(BANCA, pedido, 'u1')).toMatchObject({ saldoResultante: 150 });
    expect(m.insertados).toHaveLength(1);
  });

  it('si la respuesta se perdió pero el ajuste SÍ se hizo, repetirlo da conflicto (saldo ya cambiado) y NO duplica el movimiento', async () => {
    await ajustarSaldoBanca(BANCA, pedido, 'u1');
    expect(await ajustarSaldoBanca(BANCA, pedido, 'u1')).toMatchObject({ codigo: 409 });
    expect(m.insertados).toHaveLength(1);
    expect((m.cuenta as Cuenta).saldo).toBe(150);
  });
});

describe('mismoObjetivo (mismo clientRequestId con otro objetivo)', () => {
  it('compara a centavos y rechaza valores no numéricos', () => {
    expect(mismoObjetivo(150, 150)).toBe(true);
    expect(mismoObjetivo(0.1 + 0.2, 0.3)).toBe(true);
    expect(mismoObjetivo(150, 151)).toBe(false);
    expect(mismoObjetivo(undefined, 150)).toBe(false);
    expect(mismoObjetivo('150', 150)).toBe(false);
    expect(mismoObjetivo(NaN, 150)).toBe(false);
  });
});
