import { describe, it, expect, vi } from 'vitest';

const m = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('../../frontend/src/services/api-client', () => {
  class ApiError extends Error {
    status: number;
    reintentar: boolean;
    constructor(message: string, status: number, reintentar = false) { super(message); this.status = status; this.reintentar = reintentar; }
  }
  return { apiFetch: m.apiFetch, ApiError };
});

import { evaluarExpresion, numeroATexto } from '../../frontend/src/features/cochinito/formulario/calculadora-logica';
import {
  avisoDeTasa, cuentaInicial, leerMonto, leerMontoCampo, MENSAJE_MILES, MENSAJE_SIN_SESION,
  nuevoIdIntento, primerProblema,
} from '../../frontend/src/features/cochinito/formulario/movimiento-logica';
import { estadoDeError, resultadoDesconocido } from '../../frontend/src/services/resultado-desconocido';
import { registrarMovimiento } from '../../frontend/src/services/comision-bancaria-service';
import { crearTransferenciaMesa } from '../../frontend/src/services/transferencia-mesa-service';
import { ApiError } from '../../frontend/src/services/api-client';

const valor = (expr: string): number | 'Error' => { const r = evaluarExpresion(expr); return r.ok ? r.valor : 'Error'; };

describe('redondeo comercial de la calculadora (punto medio)', () => {
  it.each([
    ['10.05×0.1', 1.01], ['1.005+0', 1.01], ['2.675+0', 2.68], ['1.115+0', 1.12], ['0.285+0', 0.29], ['8.345+0', 8.35],
    ['0.125+0', 0.13], ['1.255×1', 1.26], ['4.35×0.1', 0.44], ['0.045+0', 0.05],
  ])('%s = %s (mitad hacia arriba, sin el error binario de toFixed)', (expr, esperado) => {
    expect(valor(expr)).toBe(esperado);
  });

  it('en negativos redondea en valor absoluto (simétrico) y no deja -0', () => {
    expect(valor('0−1.005')).toBe(-1.01);
    expect(valor('0−0.004')).toBe(0);
    expect(Object.is(valor('0−0.004'), -0)).toBe(false);
  });

  it('no estropea lo que ya está bien: sumas decimales, divisiones y el tope de 12 dígitos', () => {
    expect(valor('0.1+0.2')).toBe(0.3);
    expect(valor('5÷3')).toBe(1.67);
    expect(valor('1÷3×3')).toBe(1);
    expect(valor('100−30×2')).toBe(140);
    expect(valor('12.5+3')).toBe(15.5);
    expect(valor('999999999999.99')).toBe(999999999999.99);
    expect(valor('999999999999.99+0')).toBe(999999999999.99);
    expect(valor('999999999999.99+0.01')).toBe('Error');
    expect(valor('5÷0')).toBe('Error');
  });

  it('numeroATexto usa el mismo redondeo', () => {
    expect(numeroATexto(1.005)).toBe('1.01');
    expect(numeroATexto(140)).toBe('140');
    expect(numeroATexto(15.5)).toBe('15.5');
  });
});

describe('borrar hasta el signo', () => {
  it('"-" solo equivale a vacío ("introduce la cantidad"), no a operación inválida', () => {
    expect(leerMonto('-')).toEqual({ estado: 'vacio' });
    expect(leerMonto('−')).toEqual({ estado: 'vacio' });
    expect(leerMonto('-5')).toEqual({ estado: 'ok', numero: -5 });
  });
});

describe('cuentas archivadas no se ofrecen como cuenta inicial', () => {
  const bancas = [{ id: 'a', archivada: true }, { id: 'b', archivada: false }, { id: 'c' }];
  it('ni la de partida ni la última usada si están archivadas', () => {
    expect(cuentaInicial({ bancas, bancaInicialId: 'a', ultimaUsadaId: 'b' })).toBe('b');
    expect(cuentaInicial({ bancas, bancaInicialId: 'a', ultimaUsadaId: 'a' })).toBe('');
    expect(cuentaInicial({ bancas, ultimaUsadaId: 'c' })).toBe('c');
  });
});

describe('monto escrito a mano (edición)', () => {
  it.each([['1234.5', 1234.5], ['1234,5', 1234.5], ['0.01', 0.01], ['100', 100], ['999999999999.99', 999999999999.99]])('acepta %s', (t, n) => {
    expect(leerMontoCampo(t)).toEqual({ ok: true, numero: n });
  });

  it.each(['Infinity', '-Infinity', '1e3', '1E3', '0x10', 'abc', '1 000', '$100', '12,5,5', '1..5', '-5', ' '])('rechaza %j', t => {
    expect(leerMontoCampo(t).ok).toBe(false);
  });

  it('un monto vacío pide la cantidad', () => {
    expect(leerMontoCampo('')).toEqual({ ok: false, error: 'Por favor, introduce la cantidad.' });
  });

  it('1.234,56 y 1,234.56 dan un mensaje claro de miles (no se adivina)', () => {
    expect(leerMontoCampo('1.234,56')).toEqual({ ok: false, error: MENSAJE_MILES });
    expect(leerMontoCampo('1,234.56')).toEqual({ ok: false, error: MENSAJE_MILES });
    expect(leerMontoCampo('1.234.567,89')).toEqual({ ok: false, error: MENSAJE_MILES });
  });

  it('más de 2 decimales y más de 12 enteros se rechazan', () => {
    // "10.005" es ambiguo (¿diez con cinco milésimas o diez mil cinco?): se pide aclararlo en vez de adivinar.
    expect(leerMontoCampo('10.005')).toEqual({ ok: false, error: MENSAJE_MILES });
    expect(leerMontoCampo('10.0051')).toMatchObject({ ok: false, error: expect.stringContaining('2 decimales') });
    expect(leerMontoCampo('1000000000000')).toMatchObject({ ok: false, error: expect.stringContaining('12 dígitos') });
  });

  it('un valor guardado sin tocar pasa aunque tenga más decimales (no impide editar la nota)', () => {
    expect(leerMontoCampo('0.123456', '0.123456')).toEqual({ ok: true, numero: 0.123456 });
    expect(leerMontoCampo('0.1234567', '0.123456').ok).toBe(false);
  });
});

describe('identificador del intento sin contexto seguro', () => {
  const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it('usa randomUUID si existe', () => {
    expect(nuevoIdIntento({ randomUUID: () => '11111111-1111-4111-8111-111111111111' } as Crypto)).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('sin randomUUID (http, no seguro) arma un UUID v4 con getRandomValues', () => {
    const c = { getRandomValues: (a: Uint8Array) => { a.forEach((_, i) => { a[i] = (i * 37 + 11) % 256; }); return a; } } as unknown as Crypto;
    expect(nuevoIdIntento(c)).toMatch(V4);
  });

  it('sin crypto alguno sigue dando un v4 válido y distinto cada vez', () => {
    const ids = new Set(Array.from({ length: 50 }, () => nuevoIdIntento(undefined as unknown as Crypto)));
    expect(ids.size).toBe(50);
    ids.forEach(id => expect(id).toMatch(V4));
  });

  it('el id real del entorno es válido', () => {
    expect(nuevoIdIntento()).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('qué fallos dejan el resultado en duda (cliente)', () => {
  it('sin respuesta (red, tiempo agotado) y 5xx/408 = desconocido; 4xx = definitivo', () => {
    expect(resultadoDesconocido(new TypeError('Failed to fetch'))).toBe(true);
    expect(resultadoDesconocido(new DOMException('aborted', 'AbortError'))).toBe(true);
    expect(resultadoDesconocido(new ApiError('x', 500))).toBe(true);
    expect(resultadoDesconocido(new ApiError('x', 502))).toBe(true);
    expect(resultadoDesconocido(new ApiError('x', 503))).toBe(true);
    expect(resultadoDesconocido(new ApiError('x', 408))).toBe(true);
    for (const s of [400, 401, 403, 404, 409, 422, 429]) expect(resultadoDesconocido(new ApiError('x', s))).toBe(false);
  });

  it('NUEVO-1: un 409 "se está procesando" (reintentar: true) es DESCONOCIDO; un 409 de negocio o de conflicto no', () => {
    expect(resultadoDesconocido(new ApiError('Esta operación se está procesando.', 409, true))).toBe(true);
    expect(resultadoDesconocido(new ApiError('Saldo insuficiente', 409, false))).toBe(false);
    expect(resultadoDesconocido(new ApiError('Este identificador ya se usó para otra cosa.', 409))).toBe(false);
    expect(estadoDeError(new ApiError('x', 409, true))).toBe(409);
    expect(estadoDeError(new TypeError('x'))).toBeUndefined();
  });

  it('un 200 sin movimiento NO es éxito: queda en duda (el servidor pudo guardar)', async () => {
    for (const cuerpo of [{}, null, { movimiento: {} }, { movimiento: null }]) {
      m.apiFetch.mockResolvedValueOnce(cuerpo);
      expect(await registrarMovimiento({} as never)).toMatchObject({ desconocido: true, error: expect.stringContaining('Registros') });
    }
    for (const cuerpo of [{}, null, { transferencia: {} }, { transferencia: { movimiento: {} } }]) {
      m.apiFetch.mockResolvedValueOnce(cuerpo);
      expect(await crearTransferenciaMesa({} as never)).toMatchObject({ desconocido: true });
    }
    m.apiFetch.mockResolvedValueOnce({ transferencia: { movimiento: { id: 't1' } } });
    expect(await crearTransferenciaMesa({} as never)).not.toHaveProperty('error');
  });

  it('registrarMovimiento y crearTransferenciaMesa informan `desconocido` según el fallo', async () => {
    m.apiFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await registrarMovimiento({} as never)).toMatchObject({ desconocido: true });
    m.apiFetch.mockRejectedValueOnce(new ApiError('Saldo insuficiente', 409));
    expect(await registrarMovimiento({} as never)).toEqual({ error: 'Saldo insuficiente', desconocido: false, status: 409 });
    m.apiFetch.mockRejectedValueOnce(new ApiError('Esta operación se está procesando.', 409, true));
    expect(await registrarMovimiento({} as never)).toMatchObject({ desconocido: true, status: 409 });
    m.apiFetch.mockRejectedValueOnce(new ApiError('Error 500', 500));
    expect(await crearTransferenciaMesa({} as never)).toMatchObject({ desconocido: true });
    m.apiFetch.mockRejectedValueOnce(new ApiError('Cambista inactivo', 409));
    expect(await crearTransferenciaMesa({} as never)).toMatchObject({ error: 'Cambista inactivo', desconocido: false });
  });

  it('un éxito no trae la marca', async () => {
    m.apiFetch.mockResolvedValueOnce({ movimiento: { id: 'x' }, comision: null });
    expect(await registrarMovimiento({} as never)).not.toHaveProperty('error');
  });
});

describe('tasa faltante o vieja', () => {
  const ahora = new Date('2026-11-20T12:00:00Z');
  it('sin tasa y con fallo: avisa para escribir el monto a mano; sin fallo aún (cargando) no avisa', () => {
    expect(avisoDeTasa(undefined, true, ahora)).toMatch(/escribe a mano/);
    expect(avisoDeTasa(undefined, false, ahora)).toBeNull();
  });
  it('tasa vigente: sin aviso; vieja (> 36 h) o sin fecha: avisa', () => {
    expect(avisoDeTasa({ valor: 36.5, fecha: '2026-11-20T08:00:00Z' }, false, ahora)).toBeNull();
    expect(avisoDeTasa({ valor: 36.5, fecha: '2026-11-18T08:00:00Z' }, false, ahora)).toMatch(/36 horas/);
    expect(avisoDeTasa({ valor: 36.5 }, false, ahora)).toMatch(/cuándo/);
    expect(avisoDeTasa({ valor: 36.5, fecha: 'basura' }, false, ahora)).toMatch(/cuándo/);
  });
});

describe('sin sesión no se envía', () => {
  it('sin id de usuario el primer problema es la sesión (no se manda registradoPor vacío)', () => {
    const p = primerProblema({
      lectura: leerMonto('10'), categoriasCargando: false, fecha: '2026-11-20', usuarioId: undefined,
      validacion: {
        tipo: 'egreso', banca: { moneda: 'USD', saldo: 100 }, monto: 10, bloqueoComision: null,
        planComision: { ok: true, aplica: false, comision: 0, totalDebitado: 10 }, categoriaFalta: null, destino: undefined,
        monedasDistintas: false, montoDestino: 0, mesa: { activa: false, form: { cambistaId: '' } as never },
      },
    });
    expect(p?.mensaje).toBe(MENSAJE_SIN_SESION);
  });
});
