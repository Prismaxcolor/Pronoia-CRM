/** "Saldo" de la cabecera de cada grupo de Registros (REG-11 / REG-61). Lógica pura, solo lectura: no calcula saldos,
 *  solo elige el punto de la serie de /api/cochinito/saldo-historico que corresponde al cierre del grupo.
 *  Se prueba en backend/tests/wallet-registros-saldo-grupo.test.ts. TOCA DINERO (lectura).
 *  Regla: si falta algún dato (día fuera de la serie, tasa del día, cuentas sin conversión) se muestra "—" y nunca un
 *  total parcial. Privacidad: ningún texto menciona movimientos ocultos o excluidos. */

import type { PuntoSaldoCuenta, PuntoSaldoTotal, SaldoHistorico } from '@shared/types/saldo-historico.js';
import { MONTO_OCULTO, formatearMonto } from '../wallet-grupos';
import type { Granularidad } from '../wallet-periodos';

/** El servidor admite hasta 367 días por petición (contando ambos extremos). */
export const DIAS_MAX_TRAMO = 367;
/** Más tramos que esto (≈ 8 años) no se piden: la cabecera queda solo con el ∑. */
export const MAX_TRAMOS_SALDO = 8;
const DIA_MS = 86400000;
const SIN_DATO = '—';

const esDia = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const sumarDias = (iso: string, n: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);

/** Último día del grupo (domingo de la semana, fin de mes), sin pasar de hoy: no hay serie futura. */
export function ultimoDiaDelGrupo(clave: string, granularidad: Granularidad, hoy: string): string {
  let fin = clave;
  if (granularidad === 'semana') fin = sumarDias(clave, 6);
  else if (granularidad === 'mes') {
    const siguiente = new Date(Date.UTC(Number(clave.slice(0, 4)), Number(clave.slice(5, 7)), 1));
    fin = new Date(siguiente.getTime() - DIA_MS).toISOString().slice(0, 10);
  }
  return fin > hoy ? hoy : fin;
}

const primerDiaDelGrupo = (clave: string, granularidad: Granularidad): string => (granularidad === 'mes' ? `${clave}-01` : clave);

/** Rango a pedir: del primer día del grupo más antiguo hasta hoy; null si no hay grupos o todos son futuros. */
export function rangoSaldoLista(claves: readonly string[], granularidad: Granularidad, hoy: string): { desde: string; hasta: string } | null {
  if (claves.length === 0) return null;
  const masAntiguo = claves.reduce((a, b) => (b < a ? b : a));
  const desde = primerDiaDelGrupo(masAntiguo, granularidad);
  return esDia(desde) && desde <= hoy ? { desde, hasta: hoy } : null;
}

/** Parte un rango en tramos contiguos de a lo más 367 días. Vacío si el rango es inválido. */
export function tramosDeRango(desde: string, hasta: string): { desde: string; hasta: string }[] {
  if (!esDia(desde) || !esDia(hasta) || desde > hasta) return [];
  const tramos: { desde: string; hasta: string }[] = [];
  for (let ini = desde; ini <= hasta; ini = sumarDias(ini, DIAS_MAX_TRAMO)) {
    const fin = sumarDias(ini, DIAS_MAX_TRAMO - 1);
    tramos.push({ desde: ini, hasta: fin < hasta ? fin : hasta });
  }
  return tramos;
}

export interface IndiceSaldo {
  total: ReadonlyMap<string, PuntoSaldoTotal>;
  cuentas: ReadonlyMap<string, { moneda: string; puntos: ReadonlyMap<string, PuntoSaldoCuenta> }>;
  tasasNoDisponibles: boolean;
}

/** Une las respuestas (una por tramo) en búsquedas por día. No muta la entrada. */
export function indexarSaldos(series: readonly SaldoHistorico[]): IndiceSaldo {
  const total = new Map<string, PuntoSaldoTotal>();
  const cuentas = new Map<string, { moneda: string; puntos: Map<string, PuntoSaldoCuenta> }>();
  for (const s of series) {
    for (const p of s.total.serie) total.set(p.fecha, p);
    for (const c of s.cuentas) {
      const previa = cuentas.get(c.bancaId) ?? { moneda: c.moneda, puntos: new Map<string, PuntoSaldoCuenta>() };
      for (const p of c.serie) previa.puntos.set(p.fecha, p);
      cuentas.set(c.bancaId, previa);
    }
  }
  return { total, cuentas, tasasNoDisponibles: series.some(s => s.tasasNoDisponibles) };
}

export interface CabeceraSaldo {
  /** 'ausente': no hay serie (carga fallida o pendiente): no se dibuja nada. */
  estado: 'valor' | 'sin-dato' | 'ausente';
  /** Importe formateado, enmascarado o "—". */
  texto: string;
  /** Explicación (sin cifras): qué es el saldo o por qué falta. */
  tooltip: string;
}

export interface ContextoSaldo {
  /** Cuentas del filtro efectivo; vacío = todas. Con exactamente una, el saldo es el de esa cuenta en su moneda. */
  cuentasIds: readonly string[];
  ocultar: boolean;
}

const AUSENTE: CabeceraSaldo = { estado: 'ausente', texto: '', tooltip: '' };
const sinDato = (motivo: string): CabeceraSaldo => ({ estado: 'sin-dato', texto: SIN_DATO, tooltip: motivo });
const fechaLegible = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function saldoDeUnaCuenta(indice: IndiceSaldo, id: string, fecha: string, ocultar: boolean): CabeceraSaldo {
  const cuenta = indice.cuentas.get(id);
  const punto = cuenta?.puntos.get(fecha);
  if (!cuenta || !punto) return sinDato(`No hay saldo de esta cuenta para el ${fechaLegible(fecha)}.`);
  return {
    estado: 'valor',
    texto: ocultar ? MONTO_OCULTO : formatearMonto(punto.saldo, cuenta.moneda),
    tooltip: `Saldo de la cuenta al cierre del ${fechaLegible(fecha)}, en su moneda.`,
  };
}

function saldoTotal(indice: IndiceSaldo, fecha: string, ocultar: boolean): CabeceraSaldo {
  const punto = indice.total.get(fecha);
  if (!punto) return sinDato(`No hay saldo para el ${fechaLegible(fecha)}.`);
  if (indice.tasasNoDisponibles) return sinDato('No se pudieron leer las tasas de cambio: no se puede convertir a USD el total.');
  if ((punto.cuentasSinConversion ?? 0) > 0) {
    return sinDato(`${punto.cuentasSinConversion} cuenta(s) no se pudieron convertir a USD ese día; un total parcial sería engañoso.`);
  }
  if (punto.sinTasaDelDia) return sinDato('Falta la tasa de cambio de ese día para las cuentas en bolívares.');
  return {
    estado: 'valor',
    texto: ocultar ? MONTO_OCULTO : formatearMonto(punto.saldoUsd, 'USD'),
    tooltip: `Saldo total acumulado, en USD, al cierre del ${fechaLegible(fecha)}.`,
  };
}

/** Saldo a mostrar en la cabecera de un grupo cuyo último día es `fecha`. Una cuenta: su saldo nativo; si no, el total USD. */
export function resolverSaldoGrupo(indice: IndiceSaldo | null, fecha: string, ctx: ContextoSaldo): CabeceraSaldo {
  if (!indice) return AUSENTE;
  return ctx.cuentasIds.length === 1 ? saldoDeUnaCuenta(indice, ctx.cuentasIds[0], fecha, ctx.ocultar) : saldoTotal(indice, fecha, ctx.ocultar);
}
