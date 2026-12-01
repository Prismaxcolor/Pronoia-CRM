import { localOperacion } from '../../../lib/operacion-galpon';
/**
 * Lógica pura del modal "+" (Nuevo registro) de la Wallet: tipo inicial, cuenta por defecto (D-17), lectura segura del
 * monto de la calculadora, monto destino sugerido, comisión automática de la cuenta, payload hacia el servidor y guardia
 * contra el doble envío. Sin React. Se prueba en backend/tests/wallet-formulario-modal-logica.test.ts.
 *
 * TOCA DINERO: el cálculo del monto destino y el payload son los MISMOS que tenía CrearMovimientoModal antes del
 * rediseño (ver los tests de equivalencia); aquí solo se extrajeron a funciones puras.
 */
import type { ComisionAutomaticaBanca } from '@shared/types/index.js';
import { evaluarExpresion } from './calculadora-logica';
import { validarMovimiento, type EntradaValidacion, type ErrorFormulario } from '../validar-movimiento';

export type TipoMovimiento = 'ingreso' | 'egreso' | 'transferencia';
/** Nombres de las pestañas de la app (el contrato con las demás pantallas: prop `tipoInicial`). */
export type TipoInicial = 'GASTO' | 'INGRESO' | 'TRANSFERENCIA';

export const TIPO_INICIAL_POR_DEFECTO: TipoInicial = 'GASTO';
const TIPO_DE_INICIAL: Readonly<Record<TipoInicial, TipoMovimiento>> = { GASTO: 'egreso', INGRESO: 'ingreso', TRANSFERENCIA: 'transferencia' };

/** Pestaña con la que abre el modal. Un valor ausente o desconocido abre en Gasto (nunca sin tipo). */
export function tipoDeInicial(inicial: string | null | undefined): TipoMovimiento {
  return Object.prototype.hasOwnProperty.call(TIPO_DE_INICIAL, inicial ?? '') ? TIPO_DE_INICIAL[inicial as TipoInicial] : 'egreso';
}

/** Tipo de categoría que se ofrece (el selector rápido usa GASTO/INGRESO); null en transferencias, que no llevan categoría. */
export function tipoCategoriaDe(tipo: TipoMovimiento): 'GASTO' | 'INGRESO' | null {
  if (tipo === 'ingreso') return 'INGRESO';
  return tipo === 'egreso' ? 'GASTO' : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cuenta por defecto (D-17): la seleccionada en Inicio/Detalle o la última usada por la persona. NUNCA la primera de la lista.
// ---------------------------------------------------------------------------------------------------------------------

export interface AlmacenTexto {
  getItem(clave: string): string | null;
  setItem(clave: string, valor: string): void;
}

const CLAVE_ULTIMA_CUENTA = 'pronoia.formulario.ultima-cuenta';
const claveUltimaCuenta = (usuarioId: string | undefined): string => `${CLAVE_ULTIMA_CUENTA}.${usuarioId ?? 'local'}`;

function almacenDelNavegador(): AlmacenTexto | null {
  try {
    return typeof localStorage === 'undefined' ? null : localOperacion;
  } catch {
    return null;
  }
}

export function leerUltimaCuenta(usuarioId: string | undefined, almacen: AlmacenTexto | null = almacenDelNavegador()): string | null {
  try {
    return almacen?.getItem(claveUltimaCuenta(usuarioId)) || null;
  } catch {
    return null;
  }
}

/** Anota la cuenta de origen del último movimiento guardado. Nunca lanza (sin almacenamiento no se recuerda y ya). */
export function recordarUltimaCuenta(usuarioId: string | undefined, bancaId: string, almacen: AlmacenTexto | null = almacenDelNavegador()): void {
  if (!bancaId || !almacen) return;
  try {
    almacen.setItem(claveUltimaCuenta(usuarioId), bancaId);
  } catch {
    // Sin almacenamiento disponible: el formulario funciona igual, solo no recuerda.
  }
}

interface EntradaCuentaInicial {
  /** Cuentas donde se puede registrar (ya filtradas por permiso y archivadas). */
  bancas: ReadonlyArray<{ id: string; archivada?: boolean }>;
  bancaInicialId?: string;
  ultimaUsadaId?: string | null;
}

/** Id de la cuenta con la que abre el formulario; '' si no hay una elegible (hay que elegirla: nunca se toma la primera). */
export function cuentaInicial({ bancas, bancaInicialId, ultimaUsadaId }: EntradaCuentaInicial): string {
  const existe = (id: string | null | undefined): id is string => !!id && bancas.some(b => b.id === id && !b.archivada);
  if (existe(bancaInicialId)) return bancaInicialId;
  return existe(ultimaUsadaId) ? ultimaUsadaId : '';
}

// ---------------------------------------------------------------------------------------------------------------------
// Lectura del monto de la calculadora
// ---------------------------------------------------------------------------------------------------------------------

export type LecturaMonto =
  | { estado: 'vacio' }
  | { estado: 'ok'; numero: number }
  /** Hay una operación sin terminar ("100 − 30 ×"): `vistaPrevia` es lo que daría, SOLO para mostrar, nunca para guardar. */
  | { estado: 'pendiente'; vistaPrevia: number }
  | { estado: 'error' };

const OPERADOR_DESPUES_DEL_PRIMER_CARACTER = /.[+\-−–×x*÷/]/;

/** ¿El texto trae una operación en curso? (un "-" inicial es el signo, no una operación). */
export function tieneOperacionPendiente(valor: string): boolean {
  return OPERADOR_DESPUES_DEL_PRIMER_CARACTER.test(valor.replace(/\s/g, ''));
}

/** Lee el texto de la calculadora. Solo un número ya resuelto ("ok") se puede guardar. */
export function leerMonto(valor: string): LecturaMonto {
  const texto = valor.trim();
  // Borrar hasta dejar solo el signo "-" equivale a vacío ("introduce la cantidad"), no a una operación inválida.
  if (texto === '' || texto === '-' || texto === '−') return { estado: 'vacio' };
  const r = evaluarExpresion(texto);
  if (!r.ok) return { estado: 'error' };
  return tieneOperacionPendiente(texto) ? { estado: 'pendiente', vistaPrevia: r.valor } : { estado: 'ok', numero: r.valor };
}

/** Número para mostrar avisos mientras se escribe (saldo, comisión): el resuelto, o la vista previa, o 0. */
export function montoParaVistaPrevia(l: LecturaMonto): number {
  if (l.estado === 'ok') return l.numero;
  return l.estado === 'pendiente' ? l.vistaPrevia : 0;
}

/** Problema del monto que no es un número resuelto (operación sin terminar o inválida); null si se puede seguir validando. */
export function problemaDeMonto(l: LecturaMonto): ErrorFormulario | null {
  if (l.estado === 'pendiente') return { campo: 'general', mensaje: 'Pulsa = para terminar la operación del monto antes de guardar.' };
  if (l.estado === 'error') return { campo: 'general', mensaje: 'La operación del monto no es válida (por ejemplo, dividir entre 0). Corrígela o bórrala.' };
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Monto destino de una transferencia entre monedas distintas (D-10: dos montos, tasa sugerida, destino editable)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Monto sugerido en la moneda destino: de USD a Bs = monto × tasa; de Bs a USD = monto ÷ tasa (misma regla de siempre).
 * Sin tasa válida o sin monto no hay sugerencia (null: nunca se inventa).
 */
export function montoDestinoSugerido(monedaOrigen: string, monto: number, tasa: number | undefined): number | null {
  if (!tasa || !Number.isFinite(tasa) || tasa <= 0 || !monto) return null;
  return monedaOrigen === 'USD' ? monto * tasa : monto / tasa;
}

/** Texto del campo "monto que llega": lo que escribió la persona, o la sugerencia a 2 decimales. */
export function textoMontoDestino(tocado: boolean, escrito: string, sugerido: number | null): string {
  if (tocado) return escrito;
  return sugerido != null ? sugerido.toFixed(2) : '';
}

const simboloMoneda = (moneda: string): string => (moneda === 'USD' ? '$' : 'Bs ');

/** Franja "Cantidad objetivo ≈ …" (FRM-14): resumen del monto que llegará a la cuenta destino; no cambia ningún cálculo. */
export function textoCantidadObjetivo(monedaDestino: string, montoDestino: number, formato: (n: number) => string): string {
  return `Cantidad objetivo ≈ ${simboloMoneda(monedaDestino)}${formato(Number.isFinite(montoDestino) ? montoDestino : 0)}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Comisión automática de la cuenta (Citibank). Espejo de backend/src/utils/comision-automatica.ts (que es la autoridad):
// el test compara ambas con los mismos casos. El formulario solo MUESTRA lo que el servidor ya cobra (D-23).
// ---------------------------------------------------------------------------------------------------------------------

const CENTAVOS_POR_UNIDAD = 100;
const CIFRAS_SIGNIFICATIVAS = 12;

/** Comisión (en la moneda de la cuenta) de un monto que sale de ella: mayor entre monto × tasa y el mínimo, a centavos, nunca < 0,01. */
export function calcularComisionAuto(monto: number, regla: ComisionAutomaticaBanca): number {
  if (!Number.isFinite(monto) || monto <= 0) return 0;
  const centavos = Math.round(monto * CENTAVOS_POR_UNIDAD);
  const porTasa = Math.round(Number((centavos * regla.tasa).toPrecision(CIFRAS_SIGNIFICATIVAS)));
  const minimo = Math.round(regla.minimo * CENTAVOS_POR_UNIDAD);
  return Math.max(porTasa, minimo, 1) / CENTAVOS_POR_UNIDAD;
}

export interface PlanComisionAuto {
  comision: number;
  /** Monto + comisión (a centavos): lo que sale de la cuenta. */
  total: number;
}

interface EntradaComisionAuto {
  tipo: TipoMovimiento;
  regla: ComisionAutomaticaBanca | null | undefined;
  monto: number;
  /** Una transferencia con mesa de cambio no pasa por la comisión automática (otra ruta del servidor). */
  mesaActiva: boolean;
}

/** La comisión automática que se cobrará con este movimiento; null si no aplica (ingreso, mesa, cuenta sin regla o sin monto). */
export function planComisionAuto({ tipo, regla, monto, mesaActiva }: EntradaComisionAuto): PlanComisionAuto | null {
  if (tipo === 'ingreso' || mesaActiva || !regla || !(monto > 0)) return null;
  if (!(regla.tasa > 0) && !(regla.minimo > 0)) return null;
  const comision = calcularComisionAuto(monto, regla);
  return { comision, total: Math.round(monto * CENTAVOS_POR_UNIDAD + comision * CENTAVOS_POR_UNIDAD) / CENTAVOS_POR_UNIDAD };
}

const MENSAJE_PORCENTAJE_DECIMALES = 3;

/** Regla en palabras: "0,3 % (mínimo $14,00)". `formato` da el número con el formato del sistema (es-VE). */
export function textoReglaComision(regla: ComisionAutomaticaBanca, moneda: string, formato: (n: number) => string): string {
  const partes: string[] = [];
  if (regla.tasa > 0) partes.push(`${formato(Number((regla.tasa * 100).toFixed(MENSAJE_PORCENTAJE_DECIMALES)))} %`);
  if (regla.minimo > 0) partes.push(`${regla.tasa > 0 ? 'mínimo ' : 'monto fijo '}${simboloMoneda(moneda)}${formato(regla.minimo)}`);
  return partes.length === 2 ? `${partes[0]} (${partes[1]})` : partes.join('');
}

/** Monto de la cabecera de la vista de detalles: "− $100,00" (gasto), "+ $100,00" (ingreso), sin signo en transferencias. */
export function resumenMonto(tipo: TipoMovimiento, moneda: string, monto: number, formato: (n: number) => string): string {
  const signo = tipo === 'egreso' ? '− ' : tipo === 'ingreso' ? '+ ' : '';
  return `${signo}${simboloMoneda(moneda)}${formato(monto)}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Fecha
// ---------------------------------------------------------------------------------------------------------------------

const FECHA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True si es una fecha real "AAAA-MM-DD". */
export function esFechaValida(fecha: string): boolean {
  const m = FECHA_ISO.exec(fecha);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

export function problemaDeFecha(fecha: string): ErrorFormulario | null {
  return esFechaValida(fecha) ? null : { campo: 'general', mensaje: 'Indica una fecha válida para el movimiento.', vista: 'detalles' };
}

/** Aviso (no bloquea, HAL-18) si la fecha es posterior a hoy: un error de año distorsiona el período. */
export function avisoFechaFutura(fecha: string, hoy: string): string | null {
  return esFechaValida(fecha) && esFechaValida(hoy) && fecha > hoy ? 'La fecha es posterior a hoy. Verifica que sea la correcta.' : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Campo de monto escrito a mano (edición): estricto, con coma decimal; sin miles, sin notación científica
// ---------------------------------------------------------------------------------------------------------------------

export const MENSAJE_MILES = 'Escribe el monto sin separador de miles, con coma o punto solo para los decimales (por ejemplo 1234,56).';
const MAX_ENTEROS = 12;
const CAMPO_MONTO = /^(\d+)(?:[.,](\d+))?$/;

export type LecturaCampo = { ok: true; numero: number } | { ok: false; error: string };

/**
 * Lee un monto escrito a mano. Acepta "1234.5" y "1234,5"; rechaza miles ("1.234,56"), notación científica ("1e3"),
 * "Infinity", letras, más de 12 enteros y más de 2 decimales. Si `original` es el texto sin tocar de un valor ya
 * guardado, se devuelve tal cual (un registro antiguo con más decimales no impide editar su nota).
 */
export function leerMontoCampo(texto: string, original?: string): LecturaCampo {
  const t = texto.trim();
  if (original !== undefined && t === original.trim() && Number.isFinite(Number(t))) return { ok: true, numero: Number(t) };
  if (t === '') return { ok: false, error: 'Por favor, introduce la cantidad.' };
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) || /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) return { ok: false, error: MENSAJE_MILES };
  const m = CAMPO_MONTO.exec(t);
  if (!m) return { ok: false, error: 'El monto debe ser un número positivo, sin letras ni símbolos.' };
  if (m[1]!.length > MAX_ENTEROS) return { ok: false, error: 'El monto admite como máximo 12 dígitos enteros.' };
  if ((m[2] ?? '').length > 2) return { ok: false, error: 'El monto admite como máximo 2 decimales (centavos).' };
  return { ok: true, numero: Number(`${m[1]}.${m[2] ?? '0'}`) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Identificador del intento y reintentos
// ---------------------------------------------------------------------------------------------------------------------

/**
 * UUID v4 del intento. `crypto.randomUUID` solo existe en contextos seguros (https/localhost); `getRandomValues` sí está
 * en cualquier contexto. Último recurso (sin crypto): Math.random, aceptable porque el id solo deduplica reintentos del mismo usuario.
 */
export function nuevoIdIntento(c: Partial<Pick<Crypto, 'randomUUID' | 'getRandomValues'>> | undefined = globalThis.crypto): string {
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); });
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const AVISO_RESULTADO_DESCONOCIDO =
  'No sabemos si el movimiento se registró (falló la conexión o el servidor no respondió). Por seguridad no se puede cambiar nada: ' +
  'pulsa Guardar para reintentar con los mismos datos (no se duplicará) o descarta el formulario y revisa Registros.';

// ---------------------------------------------------------------------------------------------------------------------
// Edad de la tasa que sugiere el monto destino
// ---------------------------------------------------------------------------------------------------------------------

const HORAS_TASA_VIEJA = 36;

/** Aviso si la tasa sugerida falta (no se pudo cargar) o es vieja; null si está bien. `fecha` en ISO. */
export function avisoDeTasa(tasa: { valor?: number; fecha?: string } | undefined, fallo: boolean, ahora: Date): string | null {
  if (!tasa || tasa.valor == null) {
    return fallo ? 'No se pudo cargar la tasa: escribe a mano el monto que llega a la cuenta destino.' : null;
  }
  const t = tasa.fecha ? Date.parse(tasa.fecha) : Number.NaN;
  if (!Number.isFinite(t)) return 'No se sabe de cuándo es la tasa sugerida: verifica el monto que llega.';
  const horas = (ahora.getTime() - t) / 3_600_000;
  return horas > HORAS_TASA_VIEJA ? `La tasa sugerida tiene más de ${HORAS_TASA_VIEJA} horas: verifica el monto que llega.` : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Primer problema del formulario completo (el botón Guardar siempre está activo y valida al pulsar)
// ---------------------------------------------------------------------------------------------------------------------

export type VistaModal = 'calculadora' | 'detalles' | 'categoria';

export const MENSAJE_CATEGORIAS_CARGANDO = 'Cargando las categorías… espera un momento y vuelve a guardar.';

interface EntradaProblema {
  lectura: LecturaMonto;
  validacion: EntradaValidacion;
  /** Las categorías aún se están cargando: sin ellas no se sabe si hay que elegir una. */
  categoriasCargando: boolean;
  fecha: string;
  /** Id de la persona con sesión: sin él no se envía (el movimiento quedaría sin quién lo registró). */
  usuarioId: string | undefined;
}

export const MENSAJE_SIN_SESION = 'No se pudo identificar tu sesión. Cierra el formulario e inicia sesión de nuevo.';

/**
 * Primer problema, en el orden en que se le pregunta a la persona: monto sin resolver, reglas del movimiento
 * (monto, saldo, comisión, categoría, destino, mesa), categorías sin cargar y fecha. null = se puede enviar.
 */
export function primerProblema({ lectura, validacion, categoriasCargando, fecha, usuarioId }: EntradaProblema): ErrorFormulario | null {
  if (!usuarioId) return { campo: 'general', mensaje: MENSAJE_SIN_SESION };
  const monto = problemaDeMonto(lectura);
  if (monto) return monto;
  const regla = validarMovimiento(validacion);
  if (regla) return regla;
  if (categoriasCargando && validacion.tipo !== 'transferencia') return { campo: 'general', mensaje: MENSAJE_CATEGORIAS_CARGANDO };
  return problemaDeFecha(fecha);
}

/** Vista donde vive el campo con el problema: los de detalles abren detalles; todo lo demás está en la calculadora. */
export function vistaDelProblema(p: ErrorFormulario): VistaModal {
  return p.vista === 'detalles' ? 'detalles' : 'calculadora';
}

// ---------------------------------------------------------------------------------------------------------------------
// Payload hacia el servidor (POST /api/cochinito/movimientos). Idéntico al que armaba el modal anterior.
// ---------------------------------------------------------------------------------------------------------------------

export interface DatosEnvio {
  tipo: TipoMovimiento;
  bancaId: string;
  bancaDestinoId: string;
  monto: number;
  /** Solo con monedas distintas; null si no. */
  montoDestino: number | null;
  /** Moneda de la cuenta de origen (el servidor la verifica contra la cuenta). */
  moneda: string;
  descripcion: string;
  referencia: string;
  fecha: string;
  registradoPor: string;
  /** Proveedor (egreso) o cliente (ingreso) al que se atribuye; '' = ninguno. */
  entidadId: string;
  comprobantes: string[];
  /** Ya resuelta: null si el tipo no lleva categoría o no hay categorías. */
  categoriaId: string | null;
  /** undefined = la comisión bancaria Sí/No no se ofrece (no se envía el campo). */
  llevaComision: boolean | undefined;
  /** UN solo id por apertura del modal: el servidor deduplica los reintentos. */
  clientRequestId: string;
}

export function payloadMovimiento(d: DatosEnvio) {
  return {
    tipo: d.tipo,
    bancaId: d.bancaId,
    bancaDestinoId: d.tipo === 'transferencia' ? d.bancaDestinoId : null,
    monto: d.monto,
    montoDestino: d.montoDestino,
    moneda: d.moneda,
    descripcion: d.descripcion.trim(),
    referencia: d.referencia.trim(),
    fecha: d.fecha,
    registradoPor: d.registradoPor,
    proveedorId: d.tipo === 'egreso' ? d.entidadId || null : null,
    clienteId: d.tipo === 'ingreso' ? d.entidadId || null : null,
    comprobantes: d.comprobantes,
    categoriaId: d.categoriaId,
    ...(d.llevaComision !== undefined ? { llevaComision: d.llevaComision } : {}),
    clientRequestId: d.clientRequestId,
  };
}
