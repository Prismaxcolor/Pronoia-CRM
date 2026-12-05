/**
 * Persona del movimiento en el formulario "+" (lógica pura, sin React). La etiqueta NO es parte del movimiento: se asigna con
 * una llamada POSTERIOR al éxito del guardado. Si falla, el movimiento ya está creado y solo se avisa; nunca se reintenta
 * la creación por culpa de la etiqueta. Se prueba en backend/tests/wallet-etiquetas-formulario.test.ts.
 */
import type { AsignarEntidadesBody } from '@shared/types/entidades-wallet.js';

export interface PersonaElegida { entidadId: string; nombre: string }

export interface EleccionPersona {
  /** null = sin elegir; 'no_aplica' = "no hay una persona". */
  principal: PersonaElegida | 'no_aplica' | null;
  secundaria: PersonaElegida | null;
}

export const SIN_ELECCION: EleccionPersona = { principal: null, secundaria: null };

export const MENSAJE_ETIQUETA_FALLIDA =
  'El movimiento se guardó, pero no se pudo asignar la persona. Quedó en «Sin identificar»: la puedes elegir después.';
export const TEXTO_SIN_ELEGIR = 'Sin elegir';
export const TEXTO_NO_APLICA = 'No aplica';

export function elegirPrincipal(e: EleccionPersona, p: PersonaElegida): EleccionPersona {
  return { principal: p, secundaria: e.secundaria?.entidadId === p.entidadId ? null : e.secundaria };
}

export const elegirNoAplica = (): EleccionPersona => ({ principal: 'no_aplica', secundaria: null });

/** Solo hay segunda persona si ya hay una principal real y es distinta. */
export function elegirSecundaria(e: EleccionPersona, p: PersonaElegida): EleccionPersona {
  if (e.principal === null || e.principal === 'no_aplica' || e.principal.entidadId === p.entidadId) return e;
  return { ...e, secundaria: p };
}

export const quitarSecundaria = (e: EleccionPersona): EleccionPersona => ({ ...e, secundaria: null });

export const hayEleccion = (e: EleccionPersona): boolean => e.principal !== null;

export function resumenEleccion(e: EleccionPersona): string {
  if (e.principal === null) return TEXTO_SIN_ELEGIR;
  if (e.principal === 'no_aplica') return TEXTO_NO_APLICA;
  return e.secundaria ? `${e.principal.nombre} y ${e.secundaria.nombre}` : e.principal.nombre;
}

/** Cuerpo de PUT /movimientos/:id/entidades, o null si no se eligió nada (no se llama al servidor). */
export function cuerpoAsignacion(e: EleccionPersona): AsignarEntidadesBody | null {
  if (e.principal === null) return null;
  if (e.principal === 'no_aplica') return { principal: { noAplica: true } };
  return e.secundaria
    ? { principal: { entidadId: e.principal.entidadId }, secundaria: { entidadId: e.secundaria.entidadId } }
    : { principal: { entidadId: e.principal.entidadId } };
}

export interface DatosBorrador {
  tipo: 'ingreso' | 'egreso' | 'transferencia';
  descripcion: string;
  categoriaId?: string | null;
  bancaId?: string;
  bancaDestinoId?: string;
  proveedorId?: string;
  clienteId?: string;
}

export const MAX_LARGO_NOTA_SUGERENCIA = 500;

const ID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOpcional = (v: string | null | undefined): string | undefined => (v && ID_VALIDO.test(v) ? v : undefined);

/** Parámetros de GET /entidades/sugerencias a partir de lo que ya hay en el formulario (solo ids bien formados). */
export function parametrosSugerencia(d: DatosBorrador): Record<string, string> {
  const campos: Record<string, string | undefined> = {
    tipo: d.tipo,
    descripcion: d.descripcion.trim().slice(0, MAX_LARGO_NOTA_SUGERENCIA) || undefined,
    categoriaId: idOpcional(d.categoriaId),
    bancaOrigenId: idOpcional(d.bancaId),
    bancaDestinoId: d.tipo === 'transferencia' ? idOpcional(d.bancaDestinoId) : undefined,
    proveedorId: idOpcional(d.proveedorId),
    clienteId: idOpcional(d.clienteId),
  };
  return Object.fromEntries(Object.entries(campos).filter((par): par is [string, string] => par[1] !== undefined));
}

export type ResultadoEtiquetado = 'sin_eleccion' | 'ok' | 'fallo';

/**
 * Asigna la persona DESPUÉS de que el movimiento ya se guardó. NUNCA lanza ni toca el movimiento: devuelve 'fallo' si el
 * servidor la rechazó (o la red falló) para que quien llama avise con un mensaje claro.
 */
export async function asignarTrasGuardar(
  movimientoId: string | undefined,
  eleccion: EleccionPersona,
  asignar: (movimientoId: string, cuerpo: AsignarEntidadesBody) => Promise<{ error: string } | unknown>,
): Promise<ResultadoEtiquetado> {
  const cuerpo = cuerpoAsignacion(eleccion);
  if (!movimientoId || !cuerpo) return 'sin_eleccion';
  try {
    const r = await asignar(movimientoId, cuerpo);
    return typeof r === 'object' && r !== null && 'error' in r ? 'fallo' : 'ok';
  } catch {
    return 'fallo';
  }
}
