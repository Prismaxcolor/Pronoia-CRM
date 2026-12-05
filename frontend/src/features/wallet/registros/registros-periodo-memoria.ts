import { sesionOperacion } from '../../../lib/operacion-galpon';
/** Memoria del último período elegido en Registros (REG-09: la app "recuerda el último en la sesión"). Vive en
 *  sessionStorage (se pierde al cerrar la pestaña) y solo se usa cuando la URL no trae período. Todo acceso al
 *  almacenamiento va en try/catch: en modo privado o con el almacenamiento bloqueado simplemente no recuerda. */

import { paramsDeSeleccion, seleccionDePeriodo, type SeleccionPeriodo } from '../wallet-periodos';

const CLAVE_MEMORIA = 'wallet:registros:periodo';

type ParamsPeriodo = { p?: string; desde?: string; hasta?: string; cal?: string; off?: string };

/** ¿La URL ya trae algún período? Entonces manda la URL y no la memoria. */
export function urlTienePeriodo(v: ParamsPeriodo): boolean {
  return Boolean(v.p || v.cal || (v.desde && v.hasta));
}

/** Texto a guardar de una selección (los parámetros de URL en JSON). El retroceso del calendario no se recuerda: se vuelve al período actual. */
export function serializarMemoria(sel: SeleccionPeriodo): string {
  const params = paramsDeSeleccion(sel);
  return JSON.stringify({ p: params.p, desde: params.desde, hasta: params.hasta, cal: params.cal });
}

/** Selección guardada, o null si el texto no es válido o no trae un período reconocible. Nunca lanza. */
export function leerMemoria(texto: string | null | undefined): SeleccionPeriodo | null {
  if (!texto) return null;
  try {
    const bruto: unknown = JSON.parse(texto);
    if (typeof bruto !== 'object' || bruto === null) return null;
    const o = bruto as Record<string, unknown>;
    const s = (k: string): string | undefined => (typeof o[k] === 'string' ? (o[k] as string) : undefined);
    const valores = { p: s('p'), desde: s('desde'), hasta: s('hasta'), cal: s('cal') };
    return urlTienePeriodo(valores) ? seleccionDePeriodo(valores) : null;
  } catch {
    return null;
  }
}

export function recordarPeriodo(sel: SeleccionPeriodo): void {
  try {
    sesionOperacion.setItem(CLAVE_MEMORIA, serializarMemoria(sel));
  } catch {
    /* sin almacenamiento: no se recuerda, la pantalla funciona igual */
  }
}

export function periodoRecordado(): SeleccionPeriodo | null {
  try {
    return leerMemoria(sesionOperacion.getItem(CLAVE_MEMORIA));
  } catch {
    return null;
  }
}
