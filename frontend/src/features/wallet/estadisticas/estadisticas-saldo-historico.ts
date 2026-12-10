/** Saldo histórico de Estadísticas (EST-01, EST-02, EST-26): fechas de comparación, consultas por tramos, unión de respuestas y
 *  cálculo de variaciones. Lógica pura sobre el contrato `shared/types/saldo-historico.ts`; se prueba en
 *  backend/tests/wallet-estadisticas-saldo-historico.test.ts. TOCA DINERO (lectura).
 *
 *  Regla de la app (C§0.6, verificada con 5 períodos): variación = (saldo en la fecha de referencia − saldo en la fecha base)
 *  / |saldo en la fecha base|, con fecha base = referencia − N días, N = días del período CONTANDO ambos extremos
 *  (7D = 8 días, 30D = 31, 12S = 85). Equivale al día anterior al inicio del período. En calendario manda la unidad:
 *  "Esta semana" = mismo día de la semana pasada, "Este mes" = mismo día del mes anterior (y "Este año", del año anterior).
 *  Base 0 o sin dato = sin variación ("---"). Nunca se inventa una tasa: los puntos sin tasa del día se marcan. */

import type { CuentaSaldoHistorico, PuntoSaldoCuenta, PuntoSaldoTotal, SaldoHistorico } from '@shared/types/saldo-historico.js';
import type { RangoFechas, SeleccionPeriodo } from '../wallet-periodos';

/** Máximo de días (ambos extremos) que admite UNA consulta al servidor. */
export const MAX_DIAS_CONSULTA = 367;
const DIA_MS = 86400000;
/** Diferencias menores a un centavo no se avisan. */
const TOLERANCIA_DIFERENCIA = 0.005;

/** Campos del contrato nuevo (shared/types/saldo-historico.ts) que pueden faltar en un servidor anterior. Un campo ausente se
 *  trata como "no se sabe" y NUNCA como "todo bien": solo `ocultaMovimientos === false` permite avisar de diferencias. */
export type RespuestaSaldo = Omit<SaldoHistorico, 'cuentas'> & {
  cuentas: ReadonlyArray<Omit<CuentaSaldoHistorico, 'diferenciaConSaldoActual'> & { diferenciaConSaldoActual: number | null }>;
  ocultaMovimientos?: boolean;
  tasasNoDisponibles?: boolean;
};

const aMs = (iso: string): number => new Date(`${iso}T00:00:00Z`).getTime();
const aIso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
export const sumarDiasIso = (iso: string, dias: number): string => aIso(aMs(iso) + dias * DIA_MS);

/** Mismo día de hace `meses` meses; si ese mes no tiene el día (31 de marzo - 1 mes) cae en el último día del mes. */
export function mismoDiaHaceMeses(iso: string, meses: number): string {
  const f = new Date(`${iso}T00:00:00Z`);
  const total = f.getUTCFullYear() * 12 + f.getUTCMonth() - meses;
  const anio = Math.floor(total / 12);
  const mes = total - anio * 12;
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return aIso(Date.UTC(anio, mes, Math.min(f.getUTCDate(), ultimo)));
}

export interface FechasComparacion {
  /** Día del saldo "actual": hoy, o el último día del período si ya terminó. Nunca en el futuro. */
  ref: string;
  /** Día del saldo contra el que se compara. */
  base: string;
}

/** Fechas del saldo actual y del saldo base según el tipo de período (ver la regla arriba). */
export function fechasDeComparacion(sel: SeleccionPeriodo, rango: RangoFechas, hoyIso: string): FechasComparacion {
  const ref = rango.hasta > hoyIso ? hoyIso : rango.hasta;
  if (sel.tipo !== 'calendario') return { ref, base: sumarDiasIso(rango.desde, -1) };
  switch (sel.unidad) {
    case 'hoy': return { ref, base: sumarDiasIso(ref, -1) };
    case 'semana': return { ref, base: sumarDiasIso(ref, -7) };
    case 'mes': return { ref, base: mismoDiaHaceMeses(ref, 1) };
    case 'anio': return { ref, base: mismoDiaHaceMeses(ref, 12) };
  }
}

/** Parte [desde, hasta] en tramos consecutivos de a lo más `max` días (ambos extremos). Rango inválido = ninguno. */
export function tramosDeRango(rango: RangoFechas, max = MAX_DIAS_CONSULTA): RangoFechas[] {
  if (!(rango.desde <= rango.hasta) || max < 1 || Number.isNaN(aMs(rango.desde)) || Number.isNaN(aMs(rango.hasta))) return [];
  const tramos: RangoFechas[] = [];
  for (let ini = rango.desde; ini <= rango.hasta; ini = sumarDiasIso(ini, max)) {
    const fin = sumarDiasIso(ini, max - 1);
    tramos.push({ desde: ini, hasta: fin < rango.hasta ? fin : rango.hasta });
  }
  return tramos;
}

/** Una petición al servidor: un rango y, opcionalmente, solo algunos días de él (`puntos=fecha1,fecha2`). */
export interface ConsultaSaldo extends RangoFechas {
  puntos?: string[];
}

export interface ConsultasSaldo extends FechasComparacion {
  consultas: ConsultaSaldo[];
}

const diasEntre = (a: string, b: string): number => Math.round((aMs(b) - aMs(a)) / DIA_MS) + 1;

/** Consultas necesarias. `serie`: todo el período hasta `ref` (por tramos si pasa de 367 días) y, aparte, el día base.
 *  `puntos`: solo los días `base` y `ref` (Activos solo necesita esos dos saldos): UNA petición con `puntos=` si ambos caben en
 *  367 días; si no (p. ej. "Este año"), dos de un día. Un servidor sin `puntos` devuelve el rango entero: sigue siendo correcto. */
export function consultasDeSaldo(sel: SeleccionPeriodo, rango: RangoFechas, hoyIso: string, modo: 'serie' | 'puntos'): ConsultasSaldo {
  const f = fechasDeComparacion(sel, rango, hoyIso);
  if (modo === 'puntos') {
    const unaSola = f.base <= f.ref && diasEntre(f.base, f.ref) <= MAX_DIAS_CONSULTA;
    return { ...f, consultas: unaSola ? [{ desde: f.base, hasta: f.ref, puntos: [...new Set([f.base, f.ref])] }] : [{ desde: f.base, hasta: f.base }, { desde: f.ref, hasta: f.ref }] };
  }
  const principal = modo === 'serie' ? tramosDeRango({ desde: rango.desde, hasta: f.ref }) : [];
  const cubreBase = principal.some(t => t.desde <= f.base && f.base <= t.hasta);
  return { ...f, consultas: cubreBase ? principal : [{ desde: f.base, hasta: f.base }, ...principal] };
}

// ---------------------------------------------------------------- unir respuestas

export interface CuentaUnida {
  bancaId: string;
  nombre: string;
  moneda: string;
  archivada: boolean;
  puntos: ReadonlyMap<string, PuntoSaldoCuenta>;
  /** `diferenciaConSaldoActual` de la respuesta que llega hasta `ref`; null si ninguna llega (no se puede verificar). */
  diferencia: number | null;
}

export interface SaldoUnido {
  /** Alguna respuesta dice que el usuario NO ve ciertos movimientos ocultos (true), que los ve todos (false) o no lo dice (undefined). */
  ocultaMovimientos: boolean | undefined;
  /** El servidor no pudo leer las tasas: las cuentas en bolívares no están en ningún total. */
  tasasNoDisponibles: boolean;
  total: ReadonlyMap<string, PuntoSaldoTotal>;
  cuentas: readonly CuentaUnida[];
}

/** Une varias respuestas (tramos y día base) en un solo mapa por día. No muta lo recibido. Si una cuenta aparece en varias, se
 *  conservan todos sus puntos. */
export function unirTramos(resps: readonly RespuestaSaldo[], ref: string): SaldoUnido {
  const total = new Map<string, PuntoSaldoTotal>();
  const cuentas = new Map<string, { base: RespuestaSaldo['cuentas'][number]; puntos: Map<string, PuntoSaldoCuenta>; diferencia: number | null }>();
  for (const r of resps) {
    for (const p of r.total.serie) total.set(p.fecha, p);
    for (const c of r.cuentas) {
      const previa = cuentas.get(c.bancaId) ?? { base: c, puntos: new Map<string, PuntoSaldoCuenta>(), diferencia: null };
      for (const p of c.serie) previa.puntos.set(p.fecha, p);
      cuentas.set(c.bancaId, { ...previa, diferencia: r.hasta === ref ? c.diferenciaConSaldoActual : previa.diferencia });
    }
  }
  return {
    ocultaMovimientos: resps.some(r => r.ocultaMovimientos === true) ? true : resps.length > 0 && resps.every(r => r.ocultaMovimientos === false) ? false : undefined,
    tasasNoDisponibles: resps.some(r => r.tasasNoDisponibles === true),
    total,
    cuentas: [...cuentas.values()].map(({ base: c, puntos, diferencia }) => ({
      bancaId: c.bancaId, nombre: c.nombre, moneda: c.moneda, archivada: c.archivada, puntos, diferencia,
    })),
  };
}

// ---------------------------------------------------------------- variaciones

/** (actual − base) / |base| × 100. null si falta algún extremo, no es un número válido o la base es 0 ("---"). */
export function variacionSaldo(actual: number | null | undefined, base: number | null | undefined): number | null {
  if (actual == null || base == null || !Number.isFinite(actual) || !Number.isFinite(base) || base === 0) return null;
  return ((actual - base) / Math.abs(base)) * 100;
}

export interface PuntoTendencia {
  fecha: string;
  usd: number;
  /** Alguna cuenta en bolívares usó una tasa que no es de ese día. */
  sinTasaDelDia: boolean;
}

export interface TendenciaSaldo {
  /** Un punto por día con dato entre el inicio del período y `ref`. */
  puntos: PuntoTendencia[];
  /** Saldo total en USD en `ref` y en `base`; null si el servidor no trajo ese día. */
  actual: number | null;
  base: number | null;
  variacion: number | null;
  /** Por qué no hay variación aunque haya saldo: la base o el saldo actual no incluyen todas las cuentas (o no hay tasas). */
  razonSinVariacion: 'sin-base' | 'base-parcial' | 'actual-parcial' | 'sin-tasas' | null;
  /** Días del período sin dato (no se dibujan; no se rellenan con ceros). */
  diasSinDato: number;
  /** Puntos que usan una tasa que no es del día. */
  puntosSinTasa: number;
  /** Cuentas que no se pudieron convertir a USD en `ref` (quedan fuera del total). */
  cuentasSinConversion: number;
}

/** Una variación entre dos totales solo es válida si AMBOS incluyen a las mismas cuentas: con cuentas sin conversión en la base o
 *  en el saldo actual (o sin tasas) el total es parcial y se prefiere "---" a una cifra engañosa. */
function razonSinVariacion(u: SaldoUnido, f: FechasComparacion, base: number | null): TendenciaSaldo['razonSinVariacion'] {
  if (u.tasasNoDisponibles) return 'sin-tasas';
  if (base === null || variacionSaldo(1, base) === null) return 'sin-base';
  if ((u.total.get(f.base)?.cuentasSinConversion ?? 0) > 0) return 'base-parcial';
  if ((u.total.get(f.ref)?.cuentasSinConversion ?? 0) > 0) return 'actual-parcial';
  return null;
}

export function tendenciaDeSaldo(u: SaldoUnido, rango: RangoFechas, f: FechasComparacion): TendenciaSaldo {
  const puntos: PuntoTendencia[] = [];
  let diasSinDato = 0;
  for (let d = rango.desde; d <= f.ref; d = sumarDiasIso(d, 1)) {
    const p = u.total.get(d);
    if (!p) { diasSinDato += 1; continue; }
    puntos.push({ fecha: d, usd: p.saldoUsd, sinTasaDelDia: p.sinTasaDelDia === true });
  }
  const actual = u.total.get(f.ref)?.saldoUsd ?? null;
  const base = u.total.get(f.base)?.saldoUsd ?? null;
  const razon = razonSinVariacion(u, f, base);
  return {
    puntos, actual, base, variacion: razon === null ? variacionSaldo(actual, base) : null, razonSinVariacion: razon, diasSinDato,
    puntosSinTasa: puntos.filter(p => p.sinTasaDelDia).length,
    cuentasSinConversion: u.total.get(f.ref)?.cuentasSinConversion ?? 0,
  };
}

export interface VariacionCuenta {
  actual: number | null;
  base: number | null;
  /** null = sin base (0 o sin dato) o sin conversión a USD en algún extremo: la pastilla muestra "--- %". */
  porcentaje: number | null;
}

/** Variación en USD de cada cuenta entre `base` y `ref` (pastilla de Activos, EST-26). */
export function variacionesPorCuenta(u: SaldoUnido, f: FechasComparacion): Map<string, VariacionCuenta> {
  return new Map(u.cuentas.map(c => {
    const actual = c.puntos.get(f.ref)?.saldoUsd ?? null;
    const base = c.puntos.get(f.base)?.saldoUsd ?? null;
    return [c.bancaId, { actual, base, porcentaje: variacionSaldo(actual, base) }];
  }));
}

/** Variación de un grupo de cuentas: suma de sus saldos USD actuales contra la suma de sus bases. Si a alguna le falta un
 *  extremo el grupo no tiene variación (no se compara una suma incompleta). Grupo vacío = null. */
export function variacionDeGrupo(ids: readonly string[], v: ReadonlyMap<string, VariacionCuenta>): number | null {
  if (ids.length === 0) return null;
  let actual = 0;
  let base = 0;
  for (const id of ids) {
    const x = v.get(id);
    if (!x || x.actual === null || x.base === null) return null;
    actual += x.actual;
    base += x.base;
  }
  return variacionSaldo(actual, base);
}

export interface CuentaDescuadrada {
  bancaId: string;
  nombre: string;
  moneda: string;
  /** Último punto de la serie menos el saldo actual de la cuenta, en su moneda. */
  diferencia: number;
}

/** Cuentas cuya serie histórica no cuadra con su saldo de hoy (p. ej. proveedores ocultos que el usuario no ve). Solo se puede
 *  verificar cuando el período llega a HOY: en un período pasado la diferencia es normal y no se avisa. */
export function cuentasDescuadradas(u: SaldoUnido, ref: string, hoyIso: string): CuentaDescuadrada[] {
  // PRIVACIDAD: quien no ve todos los movimientos (o el servidor no lo dice) nunca recibe este aviso: nombrar cuentas con
  // diferencia revelaría que existen movimientos ocultos. El cliente tampoco calcula ninguna diferencia por su cuenta.
  if (ref !== hoyIso || u.ocultaMovimientos !== false) return [];
  return u.cuentas
    .filter((c): c is CuentaUnida & { diferencia: number } => c.diferencia !== null && Math.abs(c.diferencia) > TOLERANCIA_DIFERENCIA)
    .map(c => ({ bancaId: c.bancaId, nombre: c.nombre, moneda: c.moneda, diferencia: c.diferencia }));
}

// ---------------------------------------------------------------- eje Y con autoescala

export interface EjeAuto {
  min: number;
  max: number;
  ticks: number[];
}

function pasoBonito(rango: number, maxTicks: number): number {
  const bruto = rango / Math.max(1, maxTicks);
  const exp = Math.floor(Math.log10(bruto));
  const f = bruto / 10 ** exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * 10 ** exp;
}

/** Eje Y que NO fuerza el cero (la app autoescala: 7D 60k-150k): cubre [min, max] con marcas en múltiplos de un paso bonito.
 *  Una serie plana (o de un solo punto) se centra con un margen para que no quede pegada al borde. */
export function ejeAutoescala(minDato: number, maxDato: number, maxTicks = 4): EjeAuto {
  const lo = Number.isFinite(minDato) ? minDato : 0;
  const hi = Number.isFinite(maxDato) ? maxDato : 0;
  const bajo = Math.min(lo, hi);
  const alto = Math.max(lo, hi);
  const margen = alto === bajo ? Math.max(1, Math.abs(alto) * 0.1) : 0;
  const paso = pasoBonito(alto + margen - (bajo - margen), maxTicks);
  const limpio = (n: number): number => Number(n.toPrecision(12));
  const min = limpio(Math.floor(limpio((bajo - margen) / paso)) * paso);
  const max = limpio(Math.ceil(limpio((alto + margen) / paso)) * paso);
  const ticks: number[] = [];
  for (let t = min; t <= max + paso / 2; t += paso) ticks.push(limpio(Math.round(t / paso) * paso));
  return { min, max, ticks };
}
