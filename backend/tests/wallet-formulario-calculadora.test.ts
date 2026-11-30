import { describe, it, expect } from 'vitest';
import {
  ESTADO_INICIAL, ESTILO_ES_VE, FILAS_TECLADO, estadoDesdeValor, evaluarExpresion, formatearMonto, numeroDeEstado,
  operacionPendiente, operandoVisible, pulsarTecla, type EstadoCalculadora,
} from '../../frontend/src/features/cochinito/formulario/calculadora-logica';

const teclear = (teclas: string, desde: EstadoCalculadora = ESTADO_INICIAL): EstadoCalculadora =>
  [...teclas].reduce((e, t) => pulsarTecla(e, t), desde);
const pantalla = (teclas: string): string => operandoVisible(teclear(teclas));

describe('evaluarExpresion', () => {
  it('evalúa de izquierda a derecha sin precedencia', () => {
    expect(evaluarExpresion('100-30*2')).toEqual({ ok: true, valor: 140 });
    expect(evaluarExpresion('2+3×4')).toEqual({ ok: true, valor: 20 });
    expect(evaluarExpresion('12.5+3')).toEqual({ ok: true, valor: 15.5 });
  });
  it('divide entre cero da Error', () => {
    expect(evaluarExpresion('5÷0')).toEqual({ ok: false, error: 'Error' });
    expect(evaluarExpresion('5/0')).toEqual({ ok: false, error: 'Error' });
    expect(evaluarExpresion('5÷2−2.5÷0')).toEqual({ ok: false, error: 'Error' });
  });
  it('redondea a 2 decimales (no 16)', () => {
    expect(evaluarExpresion('1÷3')).toEqual({ ok: true, valor: 0.33 });
    expect(evaluarExpresion('2÷3')).toEqual({ ok: true, valor: 0.67 });
    expect(evaluarExpresion('0.1+0.2')).toEqual({ ok: true, valor: 0.3 });
  });
  it('acepta signos y alias; admite resultado negativo y cero', () => {
    expect(evaluarExpresion('5-8')).toEqual({ ok: true, valor: -3 });
    expect(evaluarExpresion('-5+8')).toEqual({ ok: true, valor: 3 });
    expect(evaluarExpresion('5−5')).toEqual({ ok: true, valor: 0 });
    expect(Object.is((evaluarExpresion('-0') as { valor: number }).valor, -0)).toBe(false);
  });
  it('ignora un operador final y las comas de miles', () => {
    expect(evaluarExpresion('5+')).toEqual({ ok: true, valor: 5 });
    expect(evaluarExpresion('1,234.5+1')).toEqual({ ok: true, valor: 1235.5 });
  });
  it('rechaza lo inválido', () => {
    for (const x of ['', '+', '-', '5++3', '×5', 'abc', '1.2.3', '5+a', '1e5']) {
      expect(evaluarExpresion(x)).toEqual({ ok: false, error: 'Error' });
    }
  });
  it('desborda a Error con más de 12 dígitos enteros', () => {
    expect(evaluarExpresion('999999999999')).toEqual({ ok: true, valor: 999999999999 });
    expect(evaluarExpresion('999999999999+1')).toEqual({ ok: false, error: 'Error' });
    expect(evaluarExpresion('999999999999×10')).toEqual({ ok: false, error: 'Error' });
  });
});

describe('pulsarTecla: escritura', () => {
  it('formatea miles y corta a 2 decimales', () => {
    expect(pantalla('123456.789')).toBe('123,456.78');
    expect(teclear('123456.789').expresion).toBe('123456.78');
  });
  it('ignora un segundo punto', () => {
    expect(pantalla('1..5')).toBe('1.5');
    expect(pantalla('1.5.3')).toBe('1.53');
  });
  it('colapsa ceros a la izquierda', () => {
    expect(pantalla('007')).toBe('7');
    expect(pantalla('000')).toBe('0');
    expect(pantalla('0.05')).toBe('0.05');
    expect(pantalla('100')).toBe('100');
  });
  it('tope de 12 dígitos enteros', () => {
    expect(pantalla('1234567890123')).toBe('123,456,789,012');
    expect(pantalla('9999999999999')).toBe('999,999,999,999');
    expect(pantalla('999999999999.99')).toBe('999,999,999,999.99');
  });
  it('el punto inicial pone 0.', () => {
    expect(pantalla('.')).toBe('0.');
    expect(pantalla('.5')).toBe('0.5');
  });
  it('conserva el punto y ceros finales mientras se teclea', () => {
    expect(pantalla('1234.')).toBe('1,234.');
    expect(pantalla('1234.50')).toBe('1,234.50');
  });
  it('vacío se ve 0', () => {
    expect(operandoVisible(ESTADO_INICIAL)).toBe('0');
  });
});

describe('pulsarTecla: borrar', () => {
  it('quita un carácter a la vez, incluido el punto, hasta vacío', () => {
    let e = teclear('12.5');
    e = pulsarTecla(e, '⌫');
    expect(e.expresion).toBe('12.');
    e = pulsarTecla(e, '⌫');
    expect(e.expresion).toBe('12');
    e = pulsarTecla(pulsarTecla(e, '⌫'), '⌫');
    expect(e.expresion).toBe('');
    expect(pulsarTecla(e, '⌫').expresion).toBe('');
  });
  it('borra el operador y recupera el operando anterior', () => {
    expect(operandoVisible(teclear('12+⌫'.replace('⌫', '⌫')))).toBe('12');
  });
  it('tras un Error limpia todo', () => {
    expect(pulsarTecla(teclear('5÷0='), '⌫')).toEqual(ESTADO_INICIAL);
  });
});

describe('pulsarTecla: operaciones', () => {
  it('100 − 30 × 2 = 140', () => {
    const e = teclear('100−30×2=');
    expect(e.expresion).toBe('140');
    expect(operandoVisible(e)).toBe('140');
  });
  it('12.5 + 3 = 15.5 y mientras se escribe el segundo solo se ve ese operando', () => {
    expect(operandoVisible(teclear('12.5+3'))).toBe('3');
    expect(operacionPendiente(teclear('12.5+3'))).toBe('12.5 +');
    expect(teclear('12.5+3=').expresion).toBe('15.5');
  });
  it('5 ÷ 0 = muestra Error', () => {
    const e = teclear('5÷0=');
    expect(e.error).toBe(true);
    expect(operandoVisible(e)).toBe('Error');
    expect(numeroDeEstado(e)).toBeNull();
  });
  it('1 ÷ 3 = muestra 0.33 al pulsar igual', () => {
    expect(operandoVisible(teclear('1÷3='))).toBe('0.33');
  });
  it('después de Error, un dígito empieza de nuevo', () => {
    expect(teclear('7', teclear('5÷0=')).expresion).toBe('7');
  });
  it('un dígito tras "=" reemplaza el resultado; un operador lo continúa', () => {
    expect(teclear('2+2=9').expresion).toBe('9');
    expect(teclear('2+2=×3=').expresion).toBe('12');
    expect(teclear('2+2=.').expresion).toBe('0.');
  });
  it('un operador seguido de otro reemplaza al anterior', () => {
    expect(teclear('5+×3=').expresion).toBe('15');
    expect(teclear('5+').expresion).toBe('5+');
  });
  it('un operador sin operando previo se ignora', () => {
    expect(teclear('+').expresion).toBe('');
    expect(teclear('×5').expresion).toBe('5');
  });
  it('quita el punto colgante al pulsar un operador', () => {
    expect(teclear('5.+2=').expresion).toBe('7');
  });
  it('acepta * - / como alias', () => {
    expect(teclear('100-30*2=').expresion).toBe('140');
    expect(teclear('9/3=').expresion).toBe('3');
  });
  it('el segundo operando respeta sus propios límites', () => {
    expect(teclear('1+007').expresion).toBe('1+7');
    expect(teclear('1+1.234').expresion).toBe('1+1.23');
    expect(teclear('1+1234567890123').expresion).toBe('1+123456789012');
  });
  it('resultado negativo se puede seguir operando', () => {
    const e = teclear('5−8=');
    expect(e.expresion).toBe('-3');
    expect(operandoVisible(e)).toBe('-3');
    expect(teclear('+10=', e).expresion).toBe('7');
  });
  it('desborde al pulsar igual da Error', () => {
    expect(teclear('999999999999+1=').error).toBe(true);
  });
  it('ignora teclas desconocidas y no muta el estado previo', () => {
    const e = teclear('12');
    const copia = { ...e };
    expect(pulsarTecla(e, 'q')).toBe(e);
    pulsarTecla(e, '3');
    expect(e).toEqual(copia);
  });
});

describe('numeroDeEstado y estadoDesdeValor', () => {
  it('resuelve la operación en curso', () => {
    expect(numeroDeEstado(teclear('12.5+3'))).toBe(15.5);
    expect(numeroDeEstado(teclear('5+'))).toBe(5);
  });
  it('vacío es null y cero es 0 (la validación del monto es del modal)', () => {
    expect(numeroDeEstado(ESTADO_INICIAL)).toBeNull();
    expect(numeroDeEstado(teclear('0'))).toBe(0);
  });
  it('restaura el estado desde un texto y descarta texto inválido', () => {
    expect(estadoDesdeValor('15.5').expresion).toBe('15.5');
    expect(estadoDesdeValor('  ')).toEqual(ESTADO_INICIAL);
    expect(estadoDesdeValor('abc')).toEqual(ESTADO_INICIAL);
  });
});

describe('formatearMonto', () => {
  it('separador de miles automático', () => {
    expect(formatearMonto('1')).toBe('1');
    expect(formatearMonto('1234')).toBe('1,234');
    expect(formatearMonto('1234567.8')).toBe('1,234,567.8');
    expect(formatearMonto('-1234')).toBe('-1,234');
  });
  it('estilo es-VE del sistema', () => {
    expect(formatearMonto('1234567.5', ESTILO_ES_VE)).toBe('1.234.567,5');
  });
  it('vacío y punto inicial', () => {
    expect(formatearMonto('')).toBe('0');
    expect(formatearMonto('.5')).toBe('0.5');
  });
});

describe('teclado', () => {
  it('tiene el orden de la app', () => {
    expect(FILAS_TECLADO.map(f => f.join(' '))).toEqual(['7 8 9 ÷', '4 5 6 ×', '1 2 3 −', '. 0 ⌫ +', '=']);
  });
});
