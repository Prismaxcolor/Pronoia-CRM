/**
 * Lógica pura de la calculadora del formulario "+" (espejo de la app Wallet; A-registros §2.2).
 * Se prueba en backend/tests/wallet-formulario-calculadora.test.ts.
 *
 * Reglas: evaluación de IZQUIERDA A DERECHA sin precedencia (100 − 30 × 2 = 140), máximo 12 dígitos enteros,
 * máximo 2 decimales al escribir, ÷ por 0 = "Error", el resultado se redondea a 2 decimales.
 */

export const MAX_DIGITOS_ENTEROS = 12;
export const MAX_DECIMALES = 2;
const LIMITE_RESULTADO = 10 ** MAX_DIGITOS_ENTEROS;
/** Evita restos binarios (0.1 + 0.2) en los pasos intermedios sin perder precisión útil. */
const DECIMALES_INTERNOS = 10;

export type Operador = '+' | '−' | '×' | '÷';
export type TeclaCalculadora = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | Operador | '⌫' | '=';

/** Teclado en el orden de la app: 7 8 9 ÷ / 4 5 6 × / 1 2 3 − / . 0 ⌫ + / = */
export const FILAS_TECLADO: ReadonlyArray<ReadonlyArray<TeclaCalculadora>> = [
  ['7', '8', '9', '÷'],
  ['4', '5', '6', '×'],
  ['1', '2', '3', '−'],
  ['.', '0', '⌫', '+'],
  ['='],
];

export type ResultadoEvaluacion = { ok: true; valor: number } | { ok: false; error: 'Error' };

export interface EstadoCalculadora {
  /** Expresión con operadores + − × ÷ y punto decimal; sin separadores de miles. '' = vacía (se ve "0"). */
  readonly expresion: string;
  /** Hubo un error (÷ por 0 o desborde): se muestra "Error" hasta la siguiente tecla. */
  readonly error: boolean;
  /** Lo último fue "=": un dígito reemplaza el resultado, un operador lo continúa. */
  readonly recienEvaluado: boolean;
}

export const ESTADO_INICIAL: EstadoCalculadora = { expresion: '', error: false, recienEvaluado: false };

const ALIAS_OPERADOR: Readonly<Record<string, Operador>> = { '+': '+', '-': '−', '−': '−', '–': '−', '*': '×', x: '×', '×': '×', '/': '÷', '÷': '÷' };
const FALLO: ResultadoEvaluacion = { ok: false, error: 'Error' };

const esOperador = (c: string): boolean => Object.prototype.hasOwnProperty.call(ALIAS_OPERADOR, c);
const CIFRAS_SIGNIFICATIVAS = 15;
/**
 * Redondeo comercial (mitad hacia arriba, en valor absoluto) sin el error binario de toFixed: 1.005 × 100 vale
 * 100.49999999999999, así que `toFixed(2)` daría 1.00; `toPrecision(15)` lo normaliza a 100.500000000000 antes de redondear (15 cifras: cubre 12 enteros + 2 decimales sin perder los centavos).
 */
const redondear = (n: number, decimales: number): number => {
  const factor = 10 ** decimales;
  const r = Math.sign(n) * Math.round(Number((Math.abs(n) * factor).toPrecision(CIFRAS_SIGNIFICATIVAS))) / factor;
  return r === 0 ? 0 : r;
};

function aplicar(a: number, op: Operador, b: number): number | null {
  if (op === '+') return a + b;
  if (op === '−') return a - b;
  if (op === '×') return a * b;
  return b === 0 ? null : a / b;
}

const NUMERO_VALIDO = /^-?(\d*\.?\d+|\d+\.)$/;

/** Parte la expresión en números y operadores; null si es inválida. Admite un signo "-" inicial y un operador final suelto. */
function tokenizar(expr: string): { numeros: number[]; operadores: Operador[] } | null {
  const limpia = expr.replace(/[\s,]/g, '');
  const numeros: number[] = [];
  const operadores: Operador[] = [];
  let actual = '';
  for (let i = 0; i < limpia.length; i += 1) {
    const c = limpia[i]!;
    const esSigno = i === 0 && ALIAS_OPERADOR[c] === '−';
    if (esOperador(c) && !esSigno) {
      if (!NUMERO_VALIDO.test(actual)) return null;
      numeros.push(Number(actual));
      operadores.push(ALIAS_OPERADOR[c]!);
      actual = '';
    } else {
      actual += c;
    }
  }
  if (actual !== '') {
    if (!NUMERO_VALIDO.test(actual)) return null;
    numeros.push(Number(actual));
  }
  if (numeros.length === 0) return null;
  // Un operador final sin segundo operando se ignora (como en una calculadora).
  return { numeros, operadores: operadores.slice(0, numeros.length - 1) };
}

/** Evalúa de izquierda a derecha sin precedencia. Redondea a 2 decimales; ÷ por 0, expresión inválida o más de 12 dígitos enteros dan Error. */
export function evaluarExpresion(expr: string): ResultadoEvaluacion {
  const t = tokenizar(expr);
  if (!t) return FALLO;
  let acumulado = t.numeros[0]!;
  for (let i = 0; i < t.operadores.length; i += 1) {
    const siguiente = aplicar(acumulado, t.operadores[i]!, t.numeros[i + 1]!);
    if (siguiente === null || !Number.isFinite(siguiente)) return FALLO;
    acumulado = redondear(siguiente, DECIMALES_INTERNOS);
  }
  const valor = redondear(acumulado, MAX_DECIMALES);
  if (!Number.isFinite(valor) || Math.abs(valor) >= LIMITE_RESULTADO) return FALLO;
  return { ok: true, valor: valor === 0 ? 0 : valor };
}

/** Número como texto de expresión: sin ceros sobrantes ni notación científica ("140", "15.5"). */
export function numeroATexto(n: number): string {
  return String(redondear(n, MAX_DECIMALES));
}

/** Índice donde empieza el último operando (tras el último operador que no sea el signo inicial). */
function inicioOperando(expresion: string): number {
  for (let i = expresion.length - 1; i > 0; i -= 1) if (esOperador(expresion[i]!)) return i + 1;
  return 0;
}

function pulsarDigito(estado: EstadoCalculadora, digito: string): EstadoCalculadora {
  if (estado.error || estado.recienEvaluado) return { ...ESTADO_INICIAL, expresion: digito };
  const operando = estado.expresion.slice(inicioOperando(estado.expresion)).replace('-', '');
  const [enteros = '', decimales] = operando.split('.');
  if (decimales !== undefined) {
    if (decimales.length >= MAX_DECIMALES) return estado;
  } else if (operando === '0') {
    return { ...estado, expresion: estado.expresion.slice(0, -1) + digito };
  } else if (enteros.length >= MAX_DIGITOS_ENTEROS) {
    return estado;
  }
  return { ...estado, expresion: estado.expresion + digito };
}

function pulsarPunto(estado: EstadoCalculadora): EstadoCalculadora {
  if (estado.error || estado.recienEvaluado) return { ...ESTADO_INICIAL, expresion: '0.' };
  const operando = estado.expresion.slice(inicioOperando(estado.expresion));
  if (operando.includes('.')) return estado;
  const sinNumero = operando === '' || operando === '-';
  return { ...estado, expresion: estado.expresion + (sinNumero ? '0.' : '.') };
}

function pulsarOperador(estado: EstadoCalculadora, op: Operador): EstadoCalculadora {
  if (estado.error || estado.expresion === '' || estado.expresion === '-') return estado;
  const ultimo = estado.expresion.slice(-1);
  if (esOperador(ultimo)) return { ...estado, expresion: estado.expresion.slice(0, -1) + op };
  const limpia = ultimo === '.' ? estado.expresion.slice(0, -1) : estado.expresion;
  return { expresion: limpia + op, error: false, recienEvaluado: false };
}

function pulsarBorrar(estado: EstadoCalculadora): EstadoCalculadora {
  if (estado.error) return ESTADO_INICIAL;
  return { ...estado, expresion: estado.expresion.slice(0, -1), recienEvaluado: false };
}

function pulsarIgual(estado: EstadoCalculadora): EstadoCalculadora {
  if (estado.error || estado.expresion === '') return estado;
  const r = evaluarExpresion(estado.expresion);
  if (!r.ok) return { expresion: '', error: true, recienEvaluado: false };
  return { expresion: numeroATexto(r.valor), error: false, recienEvaluado: true };
}

/** Nuevo estado tras pulsar una tecla (no muta el anterior). Acepta también * - / como alias de × − ÷. */
export function pulsarTecla(estado: EstadoCalculadora, tecla: string): EstadoCalculadora {
  if (/^\d$/.test(tecla)) return pulsarDigito(estado, tecla);
  if (tecla === '.' || tecla === ',') return pulsarPunto(estado);
  if (tecla === '⌫') return pulsarBorrar(estado);
  if (tecla === '=') return pulsarIgual(estado);
  const op = ALIAS_OPERADOR[tecla];
  return op ? pulsarOperador(estado, op) : estado;
}

export interface EstiloNumero {
  readonly miles: string;
  readonly decimal: string;
}
/** Formato de la calculadora de la app (123,456.78). `ESTILO_ES_VE` sirve para mostrar montos con el formato del sistema. */
export const ESTILO_CALCULADORA: EstiloNumero = { miles: ',', decimal: '.' };
export const ESTILO_ES_VE: EstiloNumero = { miles: '.', decimal: ',' };

/** Da formato a UN operando escrito ("1234.5" → "1,234.5"; conserva el punto final y los ceros que se están tecleando). Vacío = "0". */
export function formatearMonto(operando: string, estilo: EstiloNumero = ESTILO_CALCULADORA): string {
  if (operando === '') return '0';
  const negativo = operando.startsWith('-');
  const [enteros = '', decimales] = operando.replace('-', '').split('.');
  const conMiles = (enteros === '' ? '0' : enteros).replace(/\B(?=(\d{3})+(?!\d))/g, estilo.miles);
  const cola = decimales === undefined ? '' : `${estilo.decimal}${decimales}`;
  return `${negativo ? '-' : ''}${conMiles}${cola}`;
}

/** Operando que se ve en grande: el que se está escribiendo (si la expresión acaba en operador, el anterior). */
export function operandoVisible(estado: EstadoCalculadora, estilo: EstiloNumero = ESTILO_CALCULADORA): string {
  if (estado.error) return 'Error';
  const e = estado.expresion;
  const base = e !== '' && esOperador(e.slice(-1)) ? e.slice(0, -1) : e;
  return formatearMonto(base.slice(inicioOperando(base)), estilo);
}

/** Parte pendiente que se ve pequeña arriba ("100 − 30 ×"); '' si no hay operación en curso. */
export function operacionPendiente(estado: EstadoCalculadora, estilo: EstiloNumero = ESTILO_CALCULADORA): string {
  const e = estado.expresion;
  const inicio = inicioOperando(e);
  if (estado.error || inicio === 0) return '';
  return e
    .slice(0, inicio)
    .replace(/\d+\.?\d*/g, n => formatearMonto(n, estilo))
    .replace(/([+−×÷])/g, ' $1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Valor numérico actual (con la operación en curso resuelta); null si está vacío o en error. */
export function numeroDeEstado(estado: EstadoCalculadora): number | null {
  if (estado.error || estado.expresion === '') return null;
  const r = evaluarExpresion(estado.expresion);
  return r.ok ? r.valor : null;
}

/** Estado a partir de un texto de monto (p. ej. lo que guardó el modal); un texto no válido da estado vacío. */
export function estadoDesdeValor(valor: string): EstadoCalculadora {
  const limpio = valor.trim();
  if (limpio === '' || !evaluarExpresion(limpio).ok) return ESTADO_INICIAL;
  return { expresion: limpio, error: false, recienEvaluado: false };
}
