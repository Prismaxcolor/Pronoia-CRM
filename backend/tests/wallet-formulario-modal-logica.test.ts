import { describe, it, expect } from 'vitest';
import {
  avisoFechaFutura, calcularComisionAuto, cuentaInicial, esFechaValida, leerMonto, leerUltimaCuenta,
  montoDestinoSugerido, montoParaVistaPrevia, payloadMovimiento, planComisionAuto, problemaDeFecha, problemaDeMonto,
  primerProblema, recordarUltimaCuenta, resumenMonto, textoCantidadObjetivo, textoReglaComision, textoMontoDestino, tieneOperacionPendiente, tipoCategoriaDe, tipoDeInicial, vistaDelProblema,
  type AlmacenTexto, type DatosEnvio,
} from '../../frontend/src/features/cochinito/formulario/movimiento-logica';
import { FORMULARIO_MESA_VACIO } from '../../frontend/src/features/cochinito/transferencia-mesa';
import type { EntradaValidacion } from '../../frontend/src/features/cochinito/validar-movimiento';
import { calcularComisionAutomatica, totalConComisionAutomatica } from '../src/utils/comision-automatica';

/** Almacén en memoria que imita localStorage. */
const almacenFalso = (inicial: Record<string, string> = {}): AlmacenTexto & { datos: Record<string, string> } => {
  const datos = { ...inicial };
  return { datos, getItem: c => datos[c] ?? null, setItem: (c, v) => { datos[c] = v; } };
};
const almacenRoto: AlmacenTexto = {
  getItem: () => { throw new Error('bloqueado'); },
  setItem: () => { throw new Error('bloqueado'); },
};

describe('tipo inicial del modal', () => {
  it('Gasto por defecto: ausente, vacío o desconocido abren en egreso (nunca sin tipo)', () => {
    expect(tipoDeInicial(undefined)).toBe('egreso');
    expect(tipoDeInicial(null)).toBe('egreso');
    expect(tipoDeInicial('')).toBe('egreso');
    expect(tipoDeInicial('COSA')).toBe('egreso');
    expect(tipoDeInicial('toString')).toBe('egreso');
  });

  it('mapea las pestañas de la app a los tipos del sistema', () => {
    expect(tipoDeInicial('GASTO')).toBe('egreso');
    expect(tipoDeInicial('INGRESO')).toBe('ingreso');
    expect(tipoDeInicial('TRANSFERENCIA')).toBe('transferencia');
  });

  it('las transferencias no llevan categoría', () => {
    expect(tipoCategoriaDe('egreso')).toBe('GASTO');
    expect(tipoCategoriaDe('ingreso')).toBe('INGRESO');
    expect(tipoCategoriaDe('transferencia')).toBeNull();
  });
});

describe('cuenta por defecto (D-17)', () => {
  const bancas = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('usa la seleccionada en Inicio/Detalle si se puede registrar en ella', () => {
    expect(cuentaInicial({ bancas, bancaInicialId: 'b', ultimaUsadaId: 'c' })).toBe('b');
  });

  it('sin cuenta de partida usa la última usada por la persona', () => {
    expect(cuentaInicial({ bancas, ultimaUsadaId: 'c' })).toBe('c');
  });

  it('NUNCA toma la primera de la lista: sin pista queda vacía', () => {
    expect(cuentaInicial({ bancas })).toBe('');
    expect(cuentaInicial({ bancas, ultimaUsadaId: null })).toBe('');
  });

  it('ignora cuentas que ya no se pueden usar (no editable, archivada, borrada)', () => {
    expect(cuentaInicial({ bancas, bancaInicialId: 'zzz', ultimaUsadaId: 'c' })).toBe('c');
    expect(cuentaInicial({ bancas, bancaInicialId: 'zzz', ultimaUsadaId: 'yyy' })).toBe('');
    expect(cuentaInicial({ bancas: [], bancaInicialId: 'a', ultimaUsadaId: 'a' })).toBe('');
  });

  it('recuerda la última cuenta por usuario y no mezcla personas', () => {
    const almacen = almacenFalso();
    recordarUltimaCuenta('u1', 'b', almacen);
    recordarUltimaCuenta('u2', 'c', almacen);
    expect(leerUltimaCuenta('u1', almacen)).toBe('b');
    expect(leerUltimaCuenta('u2', almacen)).toBe('c');
    expect(leerUltimaCuenta('u3', almacen)).toBeNull();
  });

  it('no lanza sin almacenamiento o con almacenamiento bloqueado', () => {
    expect(() => recordarUltimaCuenta('u1', 'b', null)).not.toThrow();
    expect(() => recordarUltimaCuenta('u1', 'b', almacenRoto)).not.toThrow();
    expect(leerUltimaCuenta('u1', null)).toBeNull();
    expect(leerUltimaCuenta('u1', almacenRoto)).toBeNull();
  });

  it('no guarda una cuenta vacía', () => {
    const almacen = almacenFalso();
    recordarUltimaCuenta('u1', '', almacen);
    expect(Object.keys(almacen.datos)).toHaveLength(0);
  });
});

describe('lectura del monto de la calculadora', () => {
  it('vacío', () => {
    expect(leerMonto('')).toEqual({ estado: 'vacio' });
    expect(leerMonto('   ')).toEqual({ estado: 'vacio' });
  });

  it('un número resuelto, con decimales y sin ellos', () => {
    expect(leerMonto('100')).toEqual({ estado: 'ok', numero: 100 });
    expect(leerMonto('12.5')).toEqual({ estado: 'ok', numero: 12.5 });
    expect(leerMonto('0')).toEqual({ estado: 'ok', numero: 0 });
    expect(leerMonto('0.01')).toEqual({ estado: 'ok', numero: 0.01 });
  });

  it('12 dígitos enteros es el tope: 999999999999.99 pasa, 1000000000000 es error', () => {
    expect(leerMonto('999999999999.99')).toEqual({ estado: 'ok', numero: 999999999999.99 });
    expect(leerMonto('1000000000000')).toEqual({ estado: 'error' });
  });

  it('una operación sin terminar NO se guarda: queda pendiente con su vista previa', () => {
    expect(leerMonto('100−30×2')).toEqual({ estado: 'pendiente', vistaPrevia: 140 });
    expect(leerMonto('5+')).toEqual({ estado: 'pendiente', vistaPrevia: 5 });
    expect(leerMonto('12.5+3')).toEqual({ estado: 'pendiente', vistaPrevia: 15.5 });
  });

  it('dividir entre cero o una expresión rota es error', () => {
    expect(leerMonto('5÷0')).toEqual({ estado: 'error' });
    expect(leerMonto('abc')).toEqual({ estado: 'error' });
  });

  it('el signo inicial no cuenta como operación; el resultado negativo se deja pasar a la validación', () => {
    expect(tieneOperacionPendiente('-5')).toBe(false);
    expect(tieneOperacionPendiente('−5')).toBe(false);
    expect(tieneOperacionPendiente('5-')).toBe(true);
    expect(tieneOperacionPendiente('1.5×2')).toBe(true);
    expect(tieneOperacionPendiente('150')).toBe(false);
    expect(leerMonto('-5')).toEqual({ estado: 'ok', numero: -5 });
  });

  it('el resultado de una operación ya resuelta (tras "=") es un número listo', () => {
    // La calculadora deja "140" en el campo después de "="; ya no hay operador.
    expect(leerMonto('140')).toEqual({ estado: 'ok', numero: 140 });
  });

  it('problemaDeMonto solo habla de pendiente y error; lo demás lo valida validarMovimiento', () => {
    expect(problemaDeMonto(leerMonto('100−30×'))?.mensaje).toMatch(/Pulsa =/);
    expect(problemaDeMonto(leerMonto('5÷0'))?.mensaje).toMatch(/no es válida/);
    expect(problemaDeMonto(leerMonto(''))).toBeNull();
    expect(problemaDeMonto(leerMonto('0'))).toBeNull();
    expect(problemaDeMonto(leerMonto('10'))).toBeNull();
  });

  it('la vista previa para avisos usa el número, la vista previa o 0', () => {
    expect(montoParaVistaPrevia(leerMonto('10'))).toBe(10);
    expect(montoParaVistaPrevia(leerMonto('10+5'))).toBe(15);
    expect(montoParaVistaPrevia(leerMonto('5÷0'))).toBe(0);
    expect(montoParaVistaPrevia(leerMonto(''))).toBe(0);
  });
});

describe('monto destino sugerido (la comparación con el código previo está en wallet-formulario-caracterizacion.test.ts)', () => {
  it('USD a Bs multiplica y Bs a USD divide', () => {
    expect(montoDestinoSugerido('USD', 100, 36.5)).toBeCloseTo(3650, 10);
    expect(montoDestinoSugerido('VES', 3650, 36.5)).toBeCloseTo(100, 10);
  });

  it('sin tasa válida o sin monto no hay sugerencia (no se inventa)', () => {
    expect(montoDestinoSugerido('USD', 100, undefined)).toBeNull();
    expect(montoDestinoSugerido('USD', 100, 0)).toBeNull();
    expect(montoDestinoSugerido('USD', 100, -36)).toBeNull();
    expect(montoDestinoSugerido('USD', 100, Number.NaN)).toBeNull();
    expect(montoDestinoSugerido('USD', 100, Number.POSITIVE_INFINITY)).toBeNull();
    expect(montoDestinoSugerido('USD', 0, 36.5)).toBeNull();
  });

  it('el campo muestra lo escrito si la persona lo tocó, y si no la sugerencia a 2 decimales', () => {
    expect(textoMontoDestino(true, '4000.5', 3650)).toBe('4000.5');
    expect(textoMontoDestino(true, '', 3650)).toBe('');
    expect(textoMontoDestino(false, 'x', 3650)).toBe('3650.00');
    expect(textoMontoDestino(false, 'x', 1 / 3)).toBe('0.33');
    expect(textoMontoDestino(false, 'x', null)).toBe('');
  });

  it('la franja "Cantidad objetivo" usa la moneda destino y el formato que se le pase', () => {
    const fmt = (n: number): string => n.toFixed(2).replace('.', ',');
    expect(textoCantidadObjetivo('VES', 3650, fmt)).toBe('Cantidad objetivo ≈ Bs 3650,00');
    expect(textoCantidadObjetivo('USD', 100, fmt)).toBe('Cantidad objetivo ≈ $100,00');
    expect(textoCantidadObjetivo('USD', Number.NaN, fmt)).toBe('Cantidad objetivo ≈ $0,00');
  });
});

describe('comisión automática (espejo del servidor)', () => {
  const CITI = { tasa: 0.003, minimo: 0 };
  const REGLAS = [CITI, { tasa: 0.003, minimo: 14 }, { tasa: 0, minimo: 25 }, { tasa: 0.1, minimo: 0 }, { tasa: 0.0275, minimo: 1.5 }];
  const MONTOS = [0.01, 0.35, 0.5, 1, 2.5, 9.99, 100, 333.33, 1000, 1234.56, 4999.99, 10000, 123456.78, 999999999999.99];

  it('da lo mismo que backend/src/utils/comision-automatica.ts en todos los casos de la tabla', () => {
    for (const regla of REGLAS) {
      for (const monto of MONTOS) {
        expect(calcularComisionAuto(monto, regla)).toBe(calcularComisionAutomatica(monto, regla));
      }
    }
  });

  it('da lo mismo que el servidor en 2000 montos generados (redondeo a centavos)', () => {
    let semilla = 12345;
    const siguiente = (): number => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };
    for (let i = 0; i < 2000; i += 1) {
      const monto = Math.round(siguiente() * 5_000_000) / 100;
      const regla = REGLAS[i % REGLAS.length]!;
      expect(calcularComisionAuto(monto, regla)).toBe(calcularComisionAutomatica(monto, regla));
    }
  });

  it('casos borde: cero, negativo, NaN y un centavo', () => {
    expect(calcularComisionAuto(0, CITI)).toBe(0);
    expect(calcularComisionAuto(-5, CITI)).toBe(0);
    expect(calcularComisionAuto(Number.NaN, CITI)).toBe(0);
    expect(calcularComisionAuto(Number.POSITIVE_INFINITY, CITI)).toBe(0);
    expect(calcularComisionAuto(0.01, CITI)).toBe(0.01);
  });

  it('plan: el total es monto + comisión a centavos y coincide con el del servidor', () => {
    for (const monto of MONTOS) {
      const plan = planComisionAuto({ tipo: 'egreso', regla: CITI, monto, mesaActiva: false });
      expect(plan?.total).toBe(totalConComisionAutomatica(monto, CITI));
      expect(plan?.comision).toBe(calcularComisionAutomatica(monto, CITI));
    }
    expect(planComisionAuto({ tipo: 'egreso', regla: CITI, monto: 1000, mesaActiva: false })).toEqual({ comision: 3, total: 1003 });
  });

  it('también aplica a transferencias (toda salida), pero no a ingresos ni con mesa de cambio', () => {
    expect(planComisionAuto({ tipo: 'transferencia', regla: CITI, monto: 1000, mesaActiva: false })).toEqual({ comision: 3, total: 1003 });
    expect(planComisionAuto({ tipo: 'ingreso', regla: CITI, monto: 1000, mesaActiva: false })).toBeNull();
    expect(planComisionAuto({ tipo: 'transferencia', regla: CITI, monto: 1000, mesaActiva: true })).toBeNull();
  });

  it('sin regla, regla vacía, regla ausente o monto no positivo no hay comisión', () => {
    expect(planComisionAuto({ tipo: 'egreso', regla: null, monto: 100, mesaActiva: false })).toBeNull();
    expect(planComisionAuto({ tipo: 'egreso', regla: undefined, monto: 100, mesaActiva: false })).toBeNull();
    expect(planComisionAuto({ tipo: 'egreso', regla: { tasa: 0, minimo: 0 }, monto: 100, mesaActiva: false })).toBeNull();
    expect(planComisionAuto({ tipo: 'egreso', regla: CITI, monto: 0, mesaActiva: false })).toBeNull();
    expect(planComisionAuto({ tipo: 'egreso', regla: CITI, monto: -1, mesaActiva: false })).toBeNull();
    expect(planComisionAuto({ tipo: 'egreso', regla: CITI, monto: Number.NaN, mesaActiva: false })).toBeNull();
  });
});

describe('fecha', () => {
  it('solo acepta fechas reales AAAA-MM-DD', () => {
    expect(esFechaValida('2026-11-20')).toBe(true);
    expect(esFechaValida('2028-02-29')).toBe(true);
    expect(esFechaValida('2026-02-29')).toBe(false);
    expect(esFechaValida('2026-13-01')).toBe(false);
    expect(esFechaValida('')).toBe(false);
    expect(esFechaValida('20/11/2026')).toBe(false);
  });

  it('una fecha vacía es un problema en la vista de detalles', () => {
    expect(problemaDeFecha('')).toMatchObject({ campo: 'general', vista: 'detalles' });
    expect(problemaDeFecha('2026-11-20')).toBeNull();
  });

  it('avisa (sin bloquear) si es posterior a hoy', () => {
    expect(avisoFechaFutura('2026-11-21', '2026-11-20')).toMatch(/posterior a hoy/);
    expect(avisoFechaFutura('2026-11-20', '2026-11-20')).toBeNull();
    expect(avisoFechaFutura('2026-11-19', '2026-11-20')).toBeNull();
    expect(avisoFechaFutura('', '2026-11-20')).toBeNull();
  });
});

describe('payload hacia el servidor (valores literales; el cotejo con el modal previo está en wallet-formulario-caracterizacion.test.ts)', () => {
  const base: DatosEnvio = {
    tipo: 'egreso', bancaId: 'b1', bancaDestinoId: 'b2', monto: 100.5, montoDestino: null, moneda: 'USD',
    descripcion: '  pago  ', referencia: ' R-1 ', fecha: '2026-11-20', registradoPor: 'u1', entidadId: 'p1',
    comprobantes: ['https://x/1.jpg'], categoriaId: 'c1', llevaComision: undefined, clientRequestId: 'uuid-1',
  };

  it('egreso con proveedor: bancaDestino null, proveedorId, sin clienteId, sin llevaComision', () => {
    expect(payloadMovimiento(base)).toEqual({
      tipo: 'egreso', bancaId: 'b1', bancaDestinoId: null, monto: 100.5, montoDestino: null, moneda: 'USD',
      descripcion: 'pago', referencia: 'R-1', fecha: '2026-11-20', registradoPor: 'u1', proveedorId: 'p1', clienteId: null,
      comprobantes: ['https://x/1.jpg'], categoriaId: 'c1', clientRequestId: 'uuid-1',
    });
    expect('llevaComision' in payloadMovimiento(base)).toBe(false);
  });

  it('ingreso con cliente: clienteId y no proveedorId; sin atribución quedan en null', () => {
    expect(payloadMovimiento({ ...base, tipo: 'ingreso' })).toMatchObject({ proveedorId: null, clienteId: 'p1', bancaDestinoId: null });
    expect(payloadMovimiento({ ...base, entidadId: '' })).toMatchObject({ proveedorId: null, clienteId: null });
  });

  it('transferencia: lleva la cuenta destino, el monto destino y ninguna atribución', () => {
    const p = payloadMovimiento({ ...base, tipo: 'transferencia', montoDestino: 3650, moneda: 'USD', categoriaId: null });
    expect(p).toMatchObject({ tipo: 'transferencia', bancaDestinoId: 'b2', montoDestino: 3650, proveedorId: null, clienteId: null, categoriaId: null });
  });

  it('llevaComision solo viaja si se ofreció la pregunta, tanto Sí como No', () => {
    expect(payloadMovimiento({ ...base, llevaComision: true })).toMatchObject({ llevaComision: true });
    expect(payloadMovimiento({ ...base, llevaComision: false })).toMatchObject({ llevaComision: false });
  });

  it('el clientRequestId es el que se le pasa (uno por apertura) y no cambia al armar el payload dos veces', () => {
    const a = payloadMovimiento(base);
    const b = payloadMovimiento({ ...base, monto: 200 });
    expect(a.clientRequestId).toBe('uuid-1');
    expect(b.clientRequestId).toBe('uuid-1');
  });

  it('no muta los datos de entrada', () => {
    const copia = JSON.parse(JSON.stringify(base)) as DatosEnvio;
    payloadMovimiento(base);
    expect(base).toEqual(copia);
  });
});
