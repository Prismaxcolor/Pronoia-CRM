import { finDeDiaCaracas } from './equivalente-usd.js';
import type {
  CuentaSaldoHistorico, PuntoSaldoCuenta, PuntoSaldoTotal, SaldoHistorico, VariacionSaldo,
} from '../../../shared/types/saldo-historico.js';

/**
 * Saldo histórico diario por cuenta (puro, sin BD). TOCA DINERO (solo lectura).
 *
 * Cada movimiento deja en las cuentas el MISMO efecto que le da la función SQL reconciliar_saldo_banca
 * (docs/migration_mesa_cambio_cobro_parcial.sql), por eso el último punto de cada cuenta es bancas.saldo.
 * Toda la aritmética va en centavos enteros para no arrastrar errores de coma flotante. Cada importe se redondea a
 * centavos al leerlo, mientras el SQL suma exacto: con importes de más de 2 decimales (no los hay: las columnas son de
 * 2 decimales) la deriva sería de a lo sumo medio centavo por movimiento.
 */

export interface MovimientoSaldo {
  id: string;
  tipo: 'ingreso' | 'egreso' | 'transferencia';
  monto: number;
  montoDestino: number | null;
  /** YYYY-MM-DD (si trae hora se usa solo el día). */
  fecha: string;
  bancaOrigenId: string | null;
  bancaDestinoId: string | null;
  anulado: boolean;
  mesaEstado: 'en_proceso' | 'parcial' | 'completada' | null;
  mesaMontoCobrado: number | null;
}

export interface CuentaEntrada {
  id: string;
  nombre: string;
  moneda: string;
  archivada: boolean;
  /** bancas.saldo almacenado. */
  saldoActual: number;
}

export interface TasaCaptura {
  /** Bs por 1 USD. */
  tasa: number;
  /** Instante de la captura (ISO o formato de Postgres). */
  fecha: string;
  fuente?: string;
}

export interface EntradaSaldoHistorico {
  desde: string;
  hasta: string;
  cuentas: readonly CuentaEntrada[];
  movimientos: readonly MovimientoSaldo[];
  tasas: readonly TasaCaptura[];
  /** La petición no ve movimientos de proveedores ocultos: sin diferencia con bancas.saldo (privacidad). */
  ocultaMovimientos?: boolean;
  /** Falló o faltó la lectura de tasas (lo decide el servicio). */
  tasasNoDisponibles?: boolean;
  /** Solo estos días en la respuesta (el cálculo sigue siendo una pasada). */
  puntos?: readonly string[];
}

export interface TasaDelDia {
  /** null = no hay ninguna captura <= fin del día. */
  tasa: number | null;
  /** La captura usada se hizo ese mismo día (hora de Caracas). */
  delDia: boolean;
  /** Fuente de la captura usada; null si no hay tasa. */
  fuente: 'binance' | 'bcv' | null;
}

const MS_POR_DIA = 86_400_000;
const LARGO_DIA = 10;
const FUENTE_PREFERIDA = 'Binance';
/** Una Binance más vieja que esto pierde frente a cualquier BCV disponible. */
const MAX_DIAS_BINANCE = 3;
const MONEDA_USD = 'USD';
const MONEDA_BS = 'VES';
const MIN_CENTAVO = 0.005;

const aCentavos = (n: number): number => (Number.isFinite(n) ? Math.round(n * 100) : 0);
const deCentavos = (c: number): number => c / 100;
const redondear2 = (n: number): number => Math.sign(n) * (Math.round((Math.abs(n) + Number.EPSILON) * 100) / 100);

/** Milisegundos de una fecha ISO o del formato de Postgres ("2026-11-10 13:47:49.94+00"); NaN si no se entiende. */
export function aMs(fecha: string): number {
  const iso = fecha.trim().replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00');
  return Date.parse(iso);
}

function sumarDias(dia: string, n: number): string {
  return new Date(Date.parse(`${dia}T00:00:00Z`) + n * MS_POR_DIA).toISOString().slice(0, LARGO_DIA);
}

/** Todos los días entre `desde` y `hasta`, ambos incluidos (YYYY-MM-DD, ascendente). */
export function diasDelRango(desde: string, hasta: string): string[] {
  const total = Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / MS_POR_DIA) + 1;
  return Array.from({ length: Math.max(total, 0) }, (_, i) => sumarDias(desde, i));
}

/**
 * Efecto (en centavos) de un movimiento sobre cada cuenta, igual que reconciliar_saldo_banca:
 * ingreso suma y egreso resta en la cuenta de origen; la transferencia resta `monto` del origen y suma al destino
 * coalesce(monto_destino, monto), salvo mesa en_proceso (nada) y parcial (solo lo cobrado). Anulados: sin efecto.
 */
export function efectosDeMovimiento(m: MovimientoSaldo): Array<[string, number]> {
  if (m.anulado) return [];
  if (m.tipo === 'transferencia' && !m.bancaOrigenId) return destinoDe(m);
  if (!m.bancaOrigenId) return [];
  if (m.tipo === 'ingreso') return [[m.bancaOrigenId, aCentavos(m.monto)]];
  if (m.tipo === 'egreso') return [[m.bancaOrigenId, -aCentavos(m.monto)]];
  const salida: [string, number] = [m.bancaOrigenId, -aCentavos(m.monto)];
  // Con destino igual al origen el SQL solo aplica la rama del origen (CASE toma la primera coincidencia).
  if (m.bancaDestinoId === m.bancaOrigenId) return [salida];
  return [salida, ...destinoDe(m)];
}

function destinoDe(m: MovimientoSaldo): Array<[string, number]> {
  if (!m.bancaDestinoId) return [];
  const entrada = aCentavos(acreditadoAlDestino(m));
  return entrada === 0 ? [] : [[m.bancaDestinoId, entrada]];
}

function acreditadoAlDestino(m: MovimientoSaldo): number {
  if (m.mesaEstado === 'en_proceso') return 0;
  if (m.mesaEstado === 'parcial') return m.mesaMontoCobrado ?? 0;
  return m.montoDestino ?? m.monto;
}

interface CapturaValida { ms: number; tasa: number; esPreferida: boolean }

function capturasValidas(tasas: readonly TasaCaptura[]): CapturaValida[] {
  return tasas
    .map(t => ({ ms: aMs(t.fecha), tasa: t.tasa, esPreferida: t.fuente === FUENTE_PREFERIDA }))
    .filter(t => Number.isFinite(t.ms) && Number.isFinite(t.tasa) && t.tasa > 0)
    .sort((a, b) => a.ms - b.ms);
}

/**
 * Tasa USD->VES de cada día (D-06 a): la última captura hasta el fin del día en Caracas, prefiriendo Binance y si no
 * hay ninguna de Binance (o tiene más de 3 días), BCV; si solo hay una Binance vieja se usa igual, sin ser "del día". `delDia` es false cuando la captura es de un día anterior; `tasa` es null si aún no hay
 * ninguna. Los días deben venir en orden ascendente. No inventa tasas.
 */
export function tasasPorDia(dias: readonly string[], tasas: readonly TasaCaptura[]): Map<string, TasaDelDia> {
  const capturas = capturasValidas(tasas);
  const resultado = new Map<string, TasaDelDia>();
  let i = 0;
  let preferida: CapturaValida | null = null;
  let otra: CapturaValida | null = null;
  for (const dia of dias) {
    const fin = finDeDiaCaracas(dia);
    while (i < capturas.length && capturas[i].ms <= fin) {
      if (capturas[i].esPreferida) preferida = capturas[i]; else otra = capturas[i];
      i += 1;
    }
    const reciente = preferida && fin - preferida.ms <= MAX_DIAS_BINANCE * MS_POR_DIA ? preferida : null;
    const elegida = reciente ?? otra ?? preferida;
    resultado.set(dia, elegida
      ? { tasa: elegida.tasa, delDia: elegida.ms > fin - MS_POR_DIA, fuente: elegida.esPreferida ? 'binance' : 'bcv' }
      : { tasa: null, delDia: false, fuente: null });
  }
  return resultado;
}

/** Variación "vs período anterior": (actual - base) / |base| en porcentaje; null si la base es 0. */
export function calcularVariacion(fechaBase: string, base: number, actual: number): VariacionSaldo {
  const b = redondear2(base);
  const a = redondear2(actual);
  const porcentaje = Math.abs(b) < MIN_CENTAVO ? null : ((a - b) * 100) / Math.abs(b);
  return { fechaBase, base: b, actual: a, porcentaje };
}

interface ConversionUsd { usd: number | null; sinTasaDelDia: boolean; fuente?: 'binance' | 'bcv' }

/** Saldo en USD de una cuenta con la tasa del día. Un saldo de 0 vale 0 sin necesitar tasa. */
function aUsd(moneda: string, centavos: number, t: TasaDelDia | undefined): ConversionUsd {
  if (centavos === 0) return { usd: 0, sinTasaDelDia: false };
  if (moneda === MONEDA_USD) return { usd: deCentavos(centavos), sinTasaDelDia: false };
  if (moneda !== MONEDA_BS) return { usd: null, sinTasaDelDia: false };
  if (!t || t.tasa === null) return { usd: null, sinTasaDelDia: true };
  return { usd: redondear2(deCentavos(centavos) / t.tasa), sinTasaDelDia: !t.delDia, ...(t.fuente ? { fuente: t.fuente } : {}) };
}

interface Acumulados {
  /** Saldo (centavos) al cierre del día anterior a `desde`, por cuenta. */
  apertura: Map<string, number>;
  /** Movimiento neto (centavos) por cuenta y por índice de día dentro del rango. */
  porDia: Map<string, number[]>;
}

/** Una sola pasada sobre los movimientos: los anteriores a `desde` alimentan la apertura, los del rango el neto diario. */
function acumular(e: EntradaSaldoHistorico, dias: readonly string[]): Acumulados {
  const indice = new Map(dias.map((d, i) => [d, i]));
  const apertura = new Map(e.cuentas.map(c => [c.id, 0]));
  const porDia = new Map(e.cuentas.map(c => [c.id, new Array<number>(dias.length).fill(0)]));
  for (const m of e.movimientos) {
    const dia = m.fecha.slice(0, LARGO_DIA);
    if (dia > e.hasta) continue;
    for (const [id, centavos] of efectosDeMovimiento(m)) {
      const neto = porDia.get(id);
      if (!neto) continue;
      if (dia < e.desde) apertura.set(id, (apertura.get(id) ?? 0) + centavos);
      else neto[indice.get(dia) as number] += centavos;
    }
  }
  return { apertura, porDia };
}

function puntoDeCuenta(fecha: string, moneda: string, centavos: number, t: TasaDelDia | undefined): PuntoSaldoCuenta {
  const c = aUsd(moneda, centavos, t);
  const base: PuntoSaldoCuenta = { fecha, saldo: deCentavos(centavos), saldoUsd: c.usd };
  return { ...base, ...(c.sinTasaDelDia ? { sinTasaDelDia: true as const } : {}), ...(c.fuente ? { fuenteTasa: c.fuente } : {}) };
}

function construirCuenta(
  cuenta: CuentaEntrada, acum: Acumulados, dias: readonly string[], fechaBase: string, tasas: ReadonlyMap<string, TasaDelDia>, oculta: boolean,
): { cuenta: CuentaSaldoHistorico; centavosPorDia: number[]; centavosBase: number } {
  const centavosBase = acum.apertura.get(cuenta.id) ?? 0;
  let corrido = centavosBase;
  const centavosPorDia = (acum.porDia.get(cuenta.id) ?? []).map(n => { corrido += n; return corrido; });
  const serie = dias.map((d, i) => puntoDeCuenta(d, cuenta.moneda, centavosPorDia[i], tasas.get(d)));
  const ultimo = serie.at(-1);
  const saldoFinal = ultimo?.saldo ?? deCentavos(centavosBase);
  // Quien no ve los ocultos recibe su propio saldo visible: con bancas.saldo la diferencia revelaría el neto oculto.
  const saldoActual = oculta ? saldoFinal : cuenta.saldoActual;
  const base = aUsd(cuenta.moneda, centavosBase, tasas.get(fechaBase)).usd;
  const actualUsd = ultimo?.saldoUsd ?? null;
  return {
    centavosPorDia, centavosBase,
    cuenta: {
      bancaId: cuenta.id, nombre: cuenta.nombre, moneda: cuenta.moneda, archivada: cuenta.archivada,
      saldoActual, diferenciaConSaldoActual: oculta ? null : redondear2(saldoFinal - cuenta.saldoActual), serie,
      variacion: calcularVariacion(fechaBase, deCentavos(centavosBase), saldoFinal),
      variacionUsd: base !== null && actualUsd !== null ? calcularVariacion(fechaBase, base, actualUsd) : null,
    },
  };
}

/** Suma en USD de las cuentas convertibles en un día; cuenta las que no se pudieron convertir. */
function totalDelDia(fecha: string, convertidas: readonly ConversionUsd[]): PuntoSaldoTotal {
  const sinConversion = convertidas.filter(c => c.usd === null).length;
  const suma = convertidas.reduce((s, c) => s + aCentavos(c.usd ?? 0), 0);
  const punto: PuntoSaldoTotal = { fecha, saldoUsd: deCentavos(suma) };
  return {
    ...punto,
    ...(convertidas.some(c => c.sinTasaDelDia) ? { sinTasaDelDia: true as const } : {}),
    ...(sinConversion > 0 ? { cuentasSinConversion: sinConversion } : {}),
  };
}

/** Deja solo los días pedidos (ordenados, sin repetir) en `dias` y en cada serie. */
function proyectarPuntos(r: SaldoHistorico, puntos: readonly string[]): SaldoHistorico {
  const pedidos = new Set(puntos);
  const dias = r.dias.filter(d => pedidos.has(d));
  const quedan = <T extends { fecha: string }>(serie: readonly T[]): T[] => serie.filter(p => pedidos.has(p.fecha));
  return {
    ...r, dias,
    cuentas: r.cuentas.map(c => ({ ...c, serie: quedan(c.serie) })),
    total: { ...r.total, serie: quedan(r.total.serie) },
  };
}

export function calcularSaldoHistorico(e: EntradaSaldoHistorico): SaldoHistorico {
  const dias = diasDelRango(e.desde, e.hasta);
  const fechaBase = sumarDias(e.desde, -1);
  const oculta = e.ocultaMovimientos === true;
  const tasas = tasasPorDia([fechaBase, ...dias], e.tasas);
  const acum = acumular(e, dias);
  const construidas = e.cuentas.map(c => ({ entrada: c, ...construirCuenta(c, acum, dias, fechaBase, tasas, oculta) }));
  const convertir = (indice: number | null, fecha: string): ConversionUsd[] =>
    construidas.map(x => aUsd(x.entrada.moneda, indice === null ? x.centavosBase : x.centavosPorDia[indice], tasas.get(fecha)));
  const serieTotal = dias.map((d, i) => totalDelDia(d, convertir(i, d)));
  const puntoBase = totalDelDia(fechaBase, convertir(null, fechaBase));
  const ultimo = serieTotal.at(-1) ?? puntoBase;
  // Con cuentas sin convertir en la base o en el último día la comparación no es homogénea: no se calcula.
  const incompleto = (puntoBase.cuentasSinConversion ?? 0) > 0 || (ultimo.cuentasSinConversion ?? 0) > 0;
  const completo: SaldoHistorico = {
    ocultaMovimientos: oculta, tasasNoDisponibles: e.tasasNoDisponibles === true,
    desde: e.desde, hasta: e.hasta, dias,
    cuentas: construidas.map(x => x.cuenta),
    total: { serie: serieTotal, variacion: incompleto ? null : calcularVariacion(fechaBase, puntoBase.saldoUsd, ultimo.saldoUsd) },
  };
  return e.puntos ? proyectarPuntos(completo, e.puntos) : completo;
}
