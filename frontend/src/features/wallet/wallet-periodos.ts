/** Períodos de la Wallet nueva: rápidos (7D, 30D, 12S, 6M, 1A), "Todo", calendario con ‹ › (Hoy, Esta semana, Este mes,
 *  Este año) y rango personalizado. Lógica pura: el "hoy" se pasa de afuera (fecha UTC a medianoche, como la entrega
 *  hoyLocal) para poder probarla. Se prueba en backend/tests/wallet-periodos.test.ts y wallet-registros-periodos.test.ts.
 *
 *  D-03: los períodos móviles cuentan ambos extremos como la app de referencia (7D = 8 días, 30D = 31, 12S = 85;
 *  6M y 1A empiezan el mismo día de hace 6 meses / 1 año, también incluido). El largo vive en UNA constante. */

import { periodoAnterior } from '../../lib/cochinito-kpis';
import { esFechaIso } from '../../lib/formato';

export type ClavePeriodo = '7D' | '30D' | '12S' | '6M' | '1A';

export interface DefPeriodo {
  clave: ClavePeriodo;
  etiqueta: string;
  /** Texto de la cabecera de las tarjetas: "ÚLTIMOS 30 DÍAS". */
  titulo: string;
}

export const PERIODOS: readonly DefPeriodo[] = [
  { clave: '7D', etiqueta: '7D', titulo: 'ÚLTIMOS 7 DÍAS' },
  { clave: '30D', etiqueta: '30D', titulo: 'ÚLTIMOS 30 DÍAS' },
  { clave: '12S', etiqueta: '12S', titulo: 'ÚLTIMAS 12 SEMANAS' },
  { clave: '6M', etiqueta: '6M', titulo: 'ÚLTIMOS 6 MESES' },
  { clave: '1A', etiqueta: '1A', titulo: 'ÚLTIMO 1 AÑO' },
];

export const PERIODO_POR_DEFECTO: ClavePeriodo = '30D';

/** Días que cuenta cada período móvil en días (ambos extremos incluidos). ÚNICA fuente del largo (D-03). La app mide
 *  8/31/85 (C-estadisticas §1.2); A-registros §1.8 dice "últimos 7 días" y se descarta por lo medido en C. */
export const DIAS_PERIODO_MOVIL = { '7D': 8, '30D': 31, '12S': 85 } as const;

export interface RangoFechas {
  desde: string;
  hasta: string;
}

const DIA_MS = 86400000;
const aIso = (d: Date): string => d.toISOString().slice(0, 10);
const aFecha = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const sumarDias = (d: Date, dias: number): Date => new Date(d.getTime() + dias * DIA_MS);

/** Resta meses (o años = 12 meses) sin desbordar: el 31 de agosto menos 6 meses es el 28/29 de febrero, no el 3 de marzo. */
function restarMeses(hoy: Date, meses: number): Date {
  const total = hoy.getUTCFullYear() * 12 + hoy.getUTCMonth() - meses;
  const anio = Math.floor(total / 12);
  const mes = total - anio * 12;
  const ultimoDia = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes, Math.min(hoy.getUTCDate(), ultimoDia)));
}

/** Rango [desde, hasta] del período que termina hoy (ambos extremos incluidos). */
export function rangoDePeriodo(clave: ClavePeriodo, hoy: Date): RangoFechas {
  const hasta = aIso(hoy);
  switch (clave) {
    case '7D':
    case '30D':
    case '12S': return { desde: aIso(sumarDias(hoy, -(DIAS_PERIODO_MOVIL[clave] - 1))), hasta };
    case '6M': return { desde: aIso(restarMeses(hoy, 6)), hasta };
    case '1A': return { desde: aIso(restarMeses(hoy, 12)), hasta };
  }
}

/** Período inmediatamente anterior, de igual duración (para "vs período anterior"). */
export function rangoPeriodoAnterior(rango: RangoFechas): RangoFechas {
  return periodoAnterior(rango.desde, rango.hasta);
}

/** Mismo período de hace un año: el día final se mueve 12 meses atrás (sin desbordar) y se conserva la cantidad de días,
 *  para que cada día del período actual tenga su par por posición. */
export function rangoMismoPeriodoAnioPasado(rango: RangoFechas): RangoFechas {
  const hasta = restarMeses(aFecha(rango.hasta), 12);
  const dias = Math.round((aFecha(rango.hasta).getTime() - aFecha(rango.desde).getTime()) / DIA_MS);
  return { desde: aIso(new Date(hasta.getTime() - dias * DIA_MS)), hasta: aIso(hasta) };
}

/** Clave válida a partir de un texto (p. ej. un parámetro de la URL); cualquier otra cosa da el período por defecto. */
export function periodoDesdeTexto(valor: string | null | undefined): ClavePeriodo {
  const v = (valor ?? '').toUpperCase();
  return PERIODOS.find(p => p.clave === v)?.clave ?? PERIODO_POR_DEFECTO;
}

export function tituloPeriodo(clave: ClavePeriodo): string {
  return PERIODOS.find(p => p.clave === clave)?.titulo ?? '';
}

// ---------------------------------------------------------------------------
// Extensión para Registros: "Todo", calendario y rango personalizado. Se AGREGA sin tocar lo anterior
// (Estadísticas sigue usando PERIODOS / periodoDesdeTexto con los cinco períodos rápidos).
// ---------------------------------------------------------------------------

export type ClavePeriodoRegistros = ClavePeriodo | 'TODO';

export const PERIODOS_REGISTROS: readonly { clave: ClavePeriodoRegistros; etiqueta: string; titulo: string }[] = [
  ...PERIODOS,
  { clave: 'TODO', etiqueta: 'Todo', titulo: 'TODO EL HISTORIAL' },
];

/** Fecha de inicio de "Todo": anterior a cualquier movimiento real. */
export const DESDE_TODO = '1900-01-01';

/** Unidad del período calendario de la app ("Hoy", "Esta semana", "Este mes", "Este año"). */
export type UnidadCalendario = 'hoy' | 'semana' | 'mes' | 'anio';

export const UNIDADES_CALENDARIO: readonly { clave: UnidadCalendario; etiqueta: string; titulo: string }[] = [
  { clave: 'hoy', etiqueta: 'Hoy', titulo: 'HOY' },
  { clave: 'semana', etiqueta: 'Esta semana', titulo: 'ESTA SEMANA' },
  { clave: 'mes', etiqueta: 'Este mes', titulo: 'ESTE MES' },
  { clave: 'anio', etiqueta: 'Este año', titulo: 'ESTE AÑO' },
];

/** Unidad calendario por defecto al abrir la pestaña (la app abre en "Esta semana"). */
export const UNIDAD_CALENDARIO_POR_DEFECTO: UnidadCalendario = 'semana';
/** Tope de retroceso con ‹ (evita fechas absurdas en una URL pegada a mano). */
export const MAX_RETROCESO_CALENDARIO = 1200;

export type SeleccionPeriodo =
  | { tipo: 'rapido'; clave: ClavePeriodoRegistros }
  | { tipo: 'calendario'; unidad: UnidadCalendario; desplazamiento: number }
  | { tipo: 'personalizado'; rango: RangoFechas };

/** Rango válido: dos fechas AAAA-MM-DD reales y desde <= hasta; si no, null. */
export function rangoPersonalizado(desde: string | null | undefined, hasta: string | null | undefined): RangoFechas | null {
  if (!esFechaIso(desde) || !esFechaIso(hasta) || desde > hasta) return null;
  return { desde, hasta };
}

const esUnidad = (v: string | undefined): v is UnidadCalendario => UNIDADES_CALENDARIO.some(u => u.clave === v);

/** Retroceso del calendario a partir de un texto: entero <= 0 (no se avanza al futuro); cualquier otra cosa da 0. */
export function desplazamientoDeTexto(valor: string | null | undefined): number {
  const n = Number(valor);
  if (valor == null || valor.trim() === '' || !Number.isInteger(n)) return 0;
  return Math.max(-MAX_RETROCESO_CALENDARIO, Math.min(0, n));
}

/** Selección de período a partir de los parámetros de la URL: un rango válido manda sobre `cal` y este sobre `p`;
 *  `p` desconocido da 30D. */
export function seleccionDePeriodo(valores: { p?: string; desde?: string; hasta?: string; cal?: string; off?: string }): SeleccionPeriodo {
  const rango = rangoPersonalizado(valores.desde, valores.hasta);
  if (rango) return { tipo: 'personalizado', rango };
  if (esUnidad(valores.cal)) return { tipo: 'calendario', unidad: valores.cal, desplazamiento: desplazamientoDeTexto(valores.off) };
  const v = (valores.p ?? '').toUpperCase();
  const clave = PERIODOS_REGISTROS.find(p => p.clave === v)?.clave ?? PERIODO_POR_DEFECTO;
  return { tipo: 'rapido', clave };
}

/** Parámetros de URL de una selección (los demás quedan undefined para borrarlos). Siempre escribe el período elegido,
 *  incluso el de por defecto, para que Registros lo recuerde. */
export function paramsDeSeleccion(sel: SeleccionPeriodo): { p?: string; desde?: string; hasta?: string; cal?: string; off?: string } {
  if (sel.tipo === 'personalizado') return { p: undefined, desde: sel.rango.desde, hasta: sel.rango.hasta, cal: undefined, off: undefined };
  if (sel.tipo === 'calendario') {
    return { p: undefined, desde: undefined, hasta: undefined, cal: sel.unidad, off: sel.desplazamiento === 0 ? undefined : String(sel.desplazamiento) };
  }
  return { p: sel.clave, desde: undefined, hasta: undefined, cal: undefined, off: undefined };
}

/** Selección calendario movida `pasos` períodos (‹ = -1, › = +1). Nunca pasa de hoy ni del tope de retroceso. */
export function moverCalendario(sel: Extract<SeleccionPeriodo, { tipo: 'calendario' }>, pasos: number): SeleccionPeriodo {
  const desplazamiento = Math.max(-MAX_RETROCESO_CALENDARIO, Math.min(0, sel.desplazamiento + pasos));
  return { ...sel, desplazamiento };
}

/** Rango de la unidad calendario desplazada `desplazamiento` unidades (<= 0). Semana: lunes a domingo. */
export function rangoCalendario(unidad: UnidadCalendario, desplazamiento: number, hoy: Date): RangoFechas {
  switch (unidad) {
    case 'hoy': {
      const d = aIso(sumarDias(hoy, desplazamiento));
      return { desde: d, hasta: d };
    }
    case 'semana': {
      const lunes = sumarDias(hoy, -((hoy.getUTCDay() + 6) % 7) + desplazamiento * 7);
      return { desde: aIso(lunes), hasta: aIso(sumarDias(lunes, 6)) };
    }
    case 'mes': {
      const primero = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() + desplazamiento, 1));
      return { desde: aIso(primero), hasta: aIso(new Date(Date.UTC(primero.getUTCFullYear(), primero.getUTCMonth() + 1, 0))) };
    }
    case 'anio': {
      const anio = hoy.getUTCFullYear() + desplazamiento;
      return { desde: `${String(anio).padStart(4, '0')}-01-01`, hasta: `${String(anio).padStart(4, '0')}-12-31` };
    }
  }
}

const MESES_CORTOS = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'] as const;
const MESES_LARGOS = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'] as const;

/** "13 NOV" (con el año si no es el de `hoy`: "13 NOV 2025"). */
export function diaMesMayusculas(iso: string, hoy: string): string {
  const anio = Number(iso.slice(0, 4));
  const base = `${Number(iso.slice(8, 10))} ${MESES_CORTOS[Number(iso.slice(5, 7)) - 1]}`;
  return anio === Number(hoy.slice(0, 4)) ? base : `${base} ${anio}`;
}

/** "13 NOV — HOY" o "13 NOV — 20 NOV" (formato de la app para el rango personalizado). */
export function etiquetaRangoPersonalizado(rango: RangoFechas, hoy: string): string {
  const fin = rango.hasta === hoy ? 'HOY' : diaMesMayusculas(rango.hasta, hoy);
  return `${diaMesMayusculas(rango.desde, hoy)} — ${fin}`;
}

/** Título del calendario: el de la unidad en el período actual; al retroceder, el nombre del período ("OCTUBRE 2026"). */
export function tituloCalendario(unidad: UnidadCalendario, desplazamiento: number, hoy: Date): string {
  const def = UNIDADES_CALENDARIO.find(u => u.clave === unidad);
  if (desplazamiento === 0 || !def) return def?.titulo ?? '';
  const rango = rangoCalendario(unidad, desplazamiento, hoy);
  const hoyIso = aIso(hoy);
  switch (unidad) {
    case 'hoy': return desplazamiento === -1 ? 'AYER' : diaMesMayusculas(rango.desde, hoyIso);
    case 'semana': return `${diaMesMayusculas(rango.desde, hoyIso)} — ${diaMesMayusculas(rango.hasta, hoyIso)}`;
    case 'mes': return `${MESES_LARGOS[Number(rango.desde.slice(5, 7)) - 1]} ${rango.desde.slice(0, 4)}`;
    case 'anio': return rango.desde.slice(0, 4);
  }
}

/** Rango y título de una selección. "Todo" va de DESDE_TODO a hoy. */
export function resolverSeleccionPeriodo(sel: SeleccionPeriodo, hoy: Date): { rango: RangoFechas; titulo: string } {
  const hoyIso = aIso(hoy);
  if (sel.tipo === 'personalizado') return { rango: sel.rango, titulo: etiquetaRangoPersonalizado(sel.rango, hoyIso) };
  if (sel.tipo === 'calendario') {
    return { rango: rangoCalendario(sel.unidad, sel.desplazamiento, hoy), titulo: tituloCalendario(sel.unidad, sel.desplazamiento, hoy) };
  }
  if (sel.clave === 'TODO') return { rango: { desde: DESDE_TODO, hasta: hoyIso }, titulo: 'TODO EL HISTORIAL' };
  return { rango: rangoDePeriodo(sel.clave, hoy), titulo: tituloPeriodo(sel.clave) };
}

/** Cómo se agrupa la lista de Registros: 7D y calendario corto por día; 30D, 12S y rango por semana ISO; 6M, 1A y Todo por mes. */
export type Granularidad = 'dia' | 'semana' | 'mes';

export function granularidadDeSeleccion(sel: SeleccionPeriodo): Granularidad {
  if (sel.tipo === 'personalizado') return 'semana';
  if (sel.tipo === 'calendario') return sel.unidad === 'hoy' || sel.unidad === 'semana' ? 'dia' : sel.unidad === 'mes' ? 'semana' : 'mes';
  if (sel.clave === '7D') return 'dia';
  return sel.clave === '30D' || sel.clave === '12S' ? 'semana' : 'mes';
}
