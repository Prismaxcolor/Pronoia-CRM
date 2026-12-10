/** Agrupación de la lista de Registros por día, semana ISO o mes (lógica pura, sin React).
 *  Se prueba en backend/tests/wallet-registros-grupos.test.ts. Solo presentación: no toca saldos ni reglas de negocio. */

import type { Movimiento } from '@shared/types/index.js';
import { diaDe } from '../../../lib/cochinito-kpis';
import { diaMesMayusculas, type Granularidad } from '../wallet-periodos';
import { etiquetaRangoSemana, masRecientePrimero, semanaIsoDe } from './registros-logica';

const DIA_MS = 86400000;
const MESES_CORTOS = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'] as const;

export interface GrupoRegistros {
  /** Clave estable y ordenable (día, lunes de la semana o "AAAA-MM"). */
  clave: string;
  /** Encabezado en mayúsculas: "HOY", "AYER", "16 NOV", "SEMANA 47", "NOV 2026". */
  etiqueta: string;
  /** Texto secundario (solo semanas: "9 – 15 nov"). */
  detalle: string | null;
  movimientos: Movimiento[];
}

const aIso = (d: Date): string => d.toISOString().slice(0, 10);
const ayerDe = (hoy: string): string => aIso(new Date(new Date(`${hoy}T00:00:00Z`).getTime() - DIA_MS));

interface Cabecera { clave: string; etiqueta: string; detalle: string | null }

function cabeceraDe(dia: string, granularidad: Granularidad, hoy: string): Cabecera {
  if (granularidad === 'dia') {
    const etiqueta = dia === hoy ? 'HOY' : dia === ayerDe(hoy) ? 'AYER' : diaMesMayusculas(dia, hoy);
    return { clave: dia, etiqueta, detalle: null };
  }
  if (granularidad === 'semana') {
    const s = semanaIsoDe(dia);
    return { clave: s.lunes, etiqueta: `SEMANA ${s.semana}`, detalle: etiquetaRangoSemana(s.lunes, s.domingo) };
  }
  return { clave: dia.slice(0, 7), etiqueta: `${MESES_CORTOS[Number(dia.slice(5, 7)) - 1]} ${dia.slice(0, 4)}`, detalle: null };
}

/**
 * Agrupa por día, semana ISO (lunes a domingo) o mes, del grupo más reciente al más antiguo; dentro de cada grupo,
 * fecha desc, hora de registro desc, id. No muta la entrada. Ignora movimientos sin fecha. `hoy` es "AAAA-MM-DD".
 */
export function agruparRegistros(movimientos: readonly Movimiento[], granularidad: Granularidad, hoy: string): GrupoRegistros[] {
  const porClave = new Map<string, GrupoRegistros>();
  for (const m of [...movimientos].filter(x => diaDe(x)).sort(masRecientePrimero)) {
    const cab = cabeceraDe(diaDe(m), granularidad, hoy);
    const grupo = porClave.get(cab.clave);
    if (grupo) grupo.movimientos.push(m);
    else porClave.set(cab.clave, { ...cab, movimientos: [m] });
  }
  return [...porClave.values()].sort((a, b) => b.clave.localeCompare(a.clave));
}

/** Filas por tanda de la carga continua: la lista puede tener miles de filas y no se pintan todas de una vez. */
export const FILAS_POR_TANDA = 60;

/**
 * Cuántos grupos se pintan para mostrar al menos `maxFilas` filas: grupos completos (un día o semana no se corta a la
 * mitad) y siempre al menos uno. `tamanos` es la cantidad de filas de cada grupo, en orden.
 */
export function cantidadGruposVisibles(tamanos: readonly number[], maxFilas: number): number {
  let acumuladas = 0;
  for (let i = 0; i < tamanos.length; i += 1) {
    if (acumuladas >= maxFilas) return i;
    acumuladas += tamanos[i];
  }
  return tamanos.length;
}
