/** Lógica pura (sin React) de las gráficas de saldo de la Wallet nueva: "Tendencia del saldo" del Inicio (INI-21) y gráfico del
 *  detalle de cuenta (CTA-13/14). Convierte la respuesta de GET /api/cochinito/saldo-historico en puntos dibujables.
 *  LECTURA de cifras de dinero: nunca se inventa un dato (sin tasa o sin conversión el punto queda vacío, no se rellena).
 *  Se prueba en backend/tests/wallet-saldo-grafica.test.ts. */

import type { Banca } from '@shared/types/index.js';
import type { CuentaSaldoHistorico, SaldoHistorico, VariacionSaldo } from '@shared/types/saldo-historico.js';
import { formatearCompacto } from '../../../lib/formato';
import { MONTO_OCULTO, formatearMonto } from '../wallet-grupos';
import { rangoDePeriodo, type RangoFechas } from '../wallet-periodos';

export interface PuntoGrafica {
  fecha: string;
  /** null = ese día no se pudo convertir a USD: no se dibuja ni se inventa. */
  valor: number | null;
  /** La tasa usada no es de ese día (USD de cuentas en Bs). */
  sinTasa: boolean;
}

/** Período de la tendencia de Inicio y del detalle de cuenta: "últimos 30 días" de la app = 31 días con ambos extremos (D-03). */
export const rangoTendencia = (hoy: Date): RangoFechas => rangoDePeriodo('30D', hoy);

const ES_FINITO = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Serie del saldo total en USD (cuentas propias). Sin datos o respuesta ausente: lista vacía. */
export function puntosDeTotal(s: SaldoHistorico | null | undefined): PuntoGrafica[] {
  return (s?.total.serie ?? []).map(p => ({ fecha: p.fecha, valor: ES_FINITO(p.saldoUsd) ? p.saldoUsd : null, sinTasa: p.sinTasaDelDia === true }));
}

/** Serie de UNA cuenta en su moneda nativa (no necesita tasa, por eso `sinTasa` es siempre false). */
export function puntosDeCuenta(c: Pick<CuentaSaldoHistorico, 'serie'> | null | undefined): PuntoGrafica[] {
  return (c?.serie ?? []).map(p => ({ fecha: p.fecha, valor: ES_FINITO(p.saldo) ? p.saldo : null, sinTasa: false }));
}

export const cuentaDeSaldoHistorico = (s: SaldoHistorico | null | undefined, bancaId: string): CuentaSaldoHistorico | undefined =>
  s?.cuentas.find(c => c.bancaId === bancaId);

export type EstadoGrafica = 'cargando' | 'error' | 'vacio' | 'listo';

/** Qué se ve: esqueleto mientras carga sin datos, error con reintento, "sin datos" si no hay ningún punto dibujable, o la gráfica. */
export function estadoGrafica(e: { cargando: boolean; error: string | null; puntos: readonly PuntoGrafica[] }): EstadoGrafica {
  if (e.error) return 'error';
  if (e.cargando) return 'cargando';
  // Sin ningún dato, o con todos los días en cero (sin movimientos reales): una línea plana no dice nada.
  return e.puntos.some(p => p.valor !== null && p.valor !== 0) ? 'listo' : 'vacio';
}

/** Mínimo y máximo que debe cubrir el eje Y (incluye el saldo mínimo para que su línea roja siempre se vea). */
export function dominioY(puntos: readonly PuntoGrafica[], minimo: number | null): { min: number; max: number } {
  const valores = puntos.map(p => p.valor).filter(ES_FINITO);
  if (ES_FINITO(minimo)) valores.push(minimo);
  if (valores.length === 0) return { min: 0, max: 0 };
  return { min: Math.min(...valores), max: Math.max(...valores) };
}

/** Saldo mínimo a dibujar: solo si la cuenta lo tiene (finito). Está en la moneda de la cuenta, igual que la serie nativa. */
export const umbralMinimoGrafica = (b: Pick<Banca, 'saldoMinimo'>): number | null => (ES_FINITO(b.saldoMinimo) ? b.saldoMinimo : null);

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const;

/** "21 oct" (con el año si no es el de `hoyIso`: "21 oct 2025"). Fecha mal formada: "—". */
export function etiquetaDiaCorta(fecha: string, hoyIso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return '—';
  const mes = MESES[Number(fecha.slice(5, 7)) - 1];
  if (!mes) return '—';
  const base = `${Number(fecha.slice(8, 10))} ${mes}`;
  return fecha.slice(0, 4) === hoyIso.slice(0, 4) ? base : `${base} ${fecha.slice(0, 4)}`;
}

/** Etiquetas del eje X: cada día "21 oct" y el de hoy "Hoy". */
export const etiquetasEjeSaldo = (puntos: readonly PuntoGrafica[], hoyIso: string): string[] =>
  puntos.map(p => (p.fecha === hoyIso ? 'Hoy' : etiquetaDiaCorta(p.fecha, hoyIso)));

/** Monto para pantalla: enmascarado con "Ocultar cantidades", "—" si no hay dato. */
export function textoMontoGrafica(valor: number | null, moneda: string, ocultar: boolean): string {
  if (valor === null || !Number.isFinite(valor)) return '—';
  return ocultar ? MONTO_OCULTO : formatearMonto(valor, moneda);
}

/** Marca del eje Y ("100 mil"); con las cantidades ocultas no hay números en el eje. */
export const marcaEjeY = (valor: number, ocultar: boolean): string => (ocultar ? '' : formatearCompacto(valor));

/** Días con tasa no del día y días sin conversión (el total los deja fuera de la suma o usa la última tasa conocida). */
export function resumenSinTasa(puntos: readonly PuntoGrafica[]): { diasSinTasa: number; diasSinDato: number } {
  return {
    diasSinTasa: puntos.filter(p => p.valor !== null && p.sinTasa).length,
    diasSinDato: puntos.filter(p => p.valor === null).length,
  };
}

/** Frase sobre días con la última tasa conocida; null si no hay nada que avisar. */
export function avisoSinTasa(puntos: readonly PuntoGrafica[]): string | null {
  const { diasSinTasa } = resumenSinTasa(puntos);
  if (diasSinTasa === 0) return null;
  return `${diasSinTasa} ${diasSinTasa === 1 ? 'día usa' : 'días usan'} la última tasa conocida (sin tasa del día).`;
}

/** Lo mínimo que hace falta de la respuesta para hablar de tasas (compatible con el contrato anterior y el nuevo). */
export interface EntradaTasas {
  cuentas: readonly Pick<CuentaSaldoHistorico, 'nombre' | 'serie'>[];
  total: { serie: readonly { cuentasSinConversion?: number }[] };
  /** No se pudieron leer las tasas: las cuentas en bolívares no están en el total. */
  tasasNoDisponibles?: boolean;
}

export interface AvisosTasa {
  /** El total del último día NO incluye alguna cuenta: nunca se presenta como completo. */
  parcial: boolean;
  /** Nombres (sin montos) de las cuentas que el último día quedaron fuera del total. */
  excluidas: string[];
  avisos: string[];
}

const listaNombres = (n: readonly string[]): string => n.map(x => `«${x}»`).join(', ');

/** Tres estados: tasa del día (sin aviso), "última tasa conocida" y "sin tasa: la cuenta X no está en el total". */
export function avisosDeTasa(s: EntradaTasas, puntosTotal: readonly PuntoGrafica[]): AvisosTasa {
  const excluidas = s.cuentas.filter(c => c.serie.length > 0 && c.serie[c.serie.length - 1].saldoUsd === null).map(c => c.nombre);
  const avisos: string[] = [];
  const parcial = s.tasasNoDisponibles === true || excluidas.length > 0;
  if (s.tasasNoDisponibles === true) {
    avisos.push('No se pudieron leer las tasas de cambio: las cuentas en bolívares no están incluidas en el total.');
  } else if (excluidas.length > 0) {
    avisos.push(excluidas.length === 1
      ? `Sin tasa: la cuenta ${listaNombres(excluidas)} no está incluida en el total.`
      : `Sin tasa: las cuentas ${listaNombres(excluidas)} no están incluidas en el total.`);
  } else if (s.total.serie.some(p => (p.cuentasSinConversion ?? 0) > 0)) {
    avisos.push('En algunos días del gráfico había cuentas sin tasa que no están sumadas.');
  }
  const ultima = avisoSinTasa(puntosTotal);
  if (ultima) avisos.push(ultima);
  return { parcial, excluidas, avisos };
}

const TOLERANCIA_DIFERENCIA = 0.005;

/**
 * Aviso de que el gráfico no cuadra con el saldo actual. PRIVACIDAD: solo cuando el servidor confirma que la persona ve TODOS
 * los movimientos (`ocultaMovimientos === false`) y entrega la diferencia; en cualquier otro caso (oculta, ausente, null) no hay
 * texto ni cálculo alguno que delate que existen movimientos ocultos. El cliente nunca calcula la diferencia.
 */
export function avisoDiferencia(
  cuentas: readonly { diferenciaConSaldoActual?: number | null }[],
  ocultaMovimientos: boolean | undefined,
): string | null {
  if (ocultaMovimientos !== false) return null;
  const n = cuentas.filter(c => ES_FINITO(c.diferenciaConSaldoActual) && Math.abs(c.diferenciaConSaldoActual) > TOLERANCIA_DIFERENCIA).length;
  if (n === 0) return null;
  return `El gráfico no cuadra con el saldo actual de ${n === 1 ? 'una cuenta' : `${n} cuentas`}.`;
}

export interface VariacionVista {
  /** Porcentaje sin redondear; null = sin comparación (se muestra "---"). */
  pct: number | null;
  /** Día contra el que se compara (cierre del día anterior al inicio del período). */
  fechaBase: string | null;
  /** Por qué no hay porcentaje (para el tooltip); null si lo hay. */
  motivo: string | null;
}

/** Variación "vs período anterior": (saldo hoy - saldo de la base) / |base|, la fórmula de la app. Base 0 o base con cuentas sin conversión = "---". */
export function variacionVista(v: VariacionSaldo | null | undefined): VariacionVista {
  if (!v) return { pct: null, fechaBase: null, motivo: 'Sin datos para comparar.' };
  if (ES_FINITO(v.porcentaje)) return { pct: v.porcentaje, fechaBase: v.fechaBase, motivo: null };
  const motivo = v.base === 0
    ? 'Sin base de comparación: el saldo del período anterior era cero.'
    : 'Sin comparación: el período anterior tiene cuentas sin tasa que no se pudieron convertir.';
  return { pct: null, fechaBase: v.fechaBase, motivo };
}

/** Banderas del contrato nuevo de la respuesta; ausentes en el contrato anterior (se leen sin depender de que el tipo ya las declare). */
export function banderasSaldo(s: SaldoHistorico | null | undefined): { ocultaMovimientos: boolean | undefined; tasasNoDisponibles: boolean } {
  const x = (s ?? {}) as { ocultaMovimientos?: boolean; tasasNoDisponibles?: boolean };
  return { ocultaMovimientos: x.ocultaMovimientos, tasasNoDisponibles: x.tasasNoDisponibles === true };
}
