/** Períodos de Estadísticas (EST-03, EST-15): la misma selección que Registros (rápido, calendario con ‹ ›, rango) pero sin
 *  "Todo", y los dos períodos anteriores que usa la app. Lógica pura; se prueba en backend/tests/wallet-estadisticas-periodo-filtros.test.ts.
 *
 *  - `anterior`: el período anterior COMPLETO. Lo usan Flujo, Saldo e Informes (C§0.7, C§5.3: en "Este mes" Flujo compara con
 *    el mes anterior entero).
 *  - `anteriorHastaFecha`: lo usa Gastos ("vs periodo anterior hasta la fecha"). Si el período en curso todavía no terminó
 *    (calendario con días futuros) se recorta el anterior al mismo número de días transcurridos (1-20 nov contra 1-20 oct).
 *    En los períodos móviles (7D, 30D, 12S…) y en los ya terminados coincide con `anterior`. */

import type { Movimiento } from '@shared/types/index.js';
import { hayHistorialComparable, primeraFecha } from '../../../lib/cochinito-kpis';
import {
  PERIODO_POR_DEFECTO, rangoCalendario, rangoMismoPeriodoAnioPasado, rangoPeriodoAnterior, resolverSeleccionPeriodo, seleccionDePeriodo,
  type RangoFechas, type SeleccionPeriodo,
} from '../wallet-periodos';

const DIA_MS = 86400000;
const aFecha = (iso: string): number => new Date(`${iso}T00:00:00Z`).getTime();
const aIso = (t: number): string => new Date(t).toISOString().slice(0, 10);

export interface PeriodosEstadisticas {
  rango: RangoFechas;
  titulo: string;
  anterior: RangoFechas;
  anteriorHastaFecha: RangoFechas;
  anioPasado: RangoFechas;
}

/** Selección a partir de los parámetros de la URL. "Todo" no existe en Estadísticas: cae al período por defecto. */
export function seleccionEstadisticas(valores: { p?: string; desde?: string; hasta?: string; cal?: string; off?: string }): SeleccionPeriodo {
  const sel = seleccionDePeriodo(valores);
  return sel.tipo === 'rapido' && sel.clave === 'TODO' ? { tipo: 'rapido', clave: PERIODO_POR_DEFECTO } : sel;
}

/** Período anterior completo: la unidad calendario anterior (mes anterior, semana pasada…) o, si no es calendario, el mismo
 *  número de días inmediatamente antes. */
export function anteriorDeSeleccion(sel: SeleccionPeriodo, rango: RangoFechas, hoy: Date): RangoFechas {
  return sel.tipo === 'calendario' ? rangoCalendario(sel.unidad, sel.desplazamiento - 1, hoy) : rangoPeriodoAnterior(rango);
}

const diasTranscurridos = (desde: string, hasta: string): number => Math.round((aFecha(hasta) - aFecha(desde)) / DIA_MS) + 1;

/** Anterior recortado al mismo número de días que lleva el período en curso; sin días futuros es el anterior completo. */
export function rangoAnteriorHastaLaFecha(sel: SeleccionPeriodo, rango: RangoFechas, anterior: RangoFechas, hoy: Date): RangoFechas {
  const hoyIso = aIso(hoy.getTime());
  if (sel.tipo !== 'calendario' || rango.hasta <= hoyIso) return anterior;
  const corridos = diasTranscurridos(rango.desde, hoyIso);
  const tope = aIso(aFecha(anterior.desde) + (corridos - 1) * DIA_MS);
  return { desde: anterior.desde, hasta: tope < anterior.hasta ? tope : anterior.hasta };
}

export function periodosDeSeleccion(sel: SeleccionPeriodo, hoy: Date): PeriodosEstadisticas {
  const { rango, titulo } = resolverSeleccionPeriodo(sel, hoy);
  const anterior = anteriorDeSeleccion(sel, rango, hoy);
  return {
    rango,
    titulo,
    anterior,
    anteriorHastaFecha: rangoAnteriorHastaLaFecha(sel, rango, anterior, hoy),
    anioPasado: rangoMismoPeriodoAnioPasado(rango),
  };
}

/** Días entre los que se divide el total para el "Promedio (Día)". Móviles (7D, 30D, 12S) y períodos ya terminados: todos los
 *  días del período con ambos extremos (8/31/85, D-03, medido en la app). Calendario EN CURSO ("Este mes" a día 20): solo los días
 *  TRANSCURRIDOS hasta hoy, porque dividir entre los días que faltan por vivir subestimaría el promedio. La app no se midió en
 *  "Este mes"/"Esta semana"/"Este año" (C§10): es un supuesto del sistema, no una copia. Nunca menos de 1. */
export function diasParaPromedio(rango: RangoFechas, hoyIso: string): number {
  const hasta = rango.hasta > hoyIso ? hoyIso : rango.hasta;
  return Math.max(1, diasTranscurridos(rango.desde, hasta));
}

/** ¿Hay historial para comparar con el período anterior? Los datos deben empezar a más tardar el día en que ese período empieza.
 *  `historial` son los movimientos de las cuentas elegidas SIN filtro rápido (ver `movimientosParaHistorial`). */
export function historialComparable(historial: readonly Movimiento[], anterior: RangoFechas): boolean {
  return hayHistorialComparable(primeraFecha(historial.filter(m => !m.anulado)), anterior);
}
