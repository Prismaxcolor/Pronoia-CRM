/**
 * Lógica pura de las etiquetas por persona/entidad en el Wallet (lista cerrada, sin texto libre): secciones del selector
 * (sugerida, recientes, todas), recientes por usuario, asignaciones por movimiento, chips de la fila de Registros y filtro
 * "Personas". Sin React ni red. Se prueba en backend/tests/wallet-etiquetas-logica.test.ts.
 * Diseño: clients/PRONOIA/wallet-espejo/L-etiquetas-por-persona-diseno.md (sección 3).
 */
import type { AsignacionMovimiento, EntidadWallet, SugerenciaEntidad } from '@shared/types/entidades-wallet.js';

export const MAX_RECIENTES = 6;
export const MAX_SUGERENCIAS = 3;
/** Valores fijos del filtro "Personas" en la URL, junto a los ids de entidad. */
export const FILTRO_SIN_IDENTIFICAR = 'sin';
export const FILTRO_NO_APLICA = 'noaplica';
export const TEXTO_SIN_IDENTIFICAR = 'Sin identificar';

/** Minúsculas y sin tildes: "Briceño" y "briceno" coinciden. */
export function normalizarBusqueda(texto: string): string {
  return texto.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}

// ---------------------------------------------------------------------------
// Selector de persona
// ---------------------------------------------------------------------------

export interface SeccionesSelector {
  sugeridas: EntidadWallet[];
  recientes: EntidadWallet[];
  todas: EntidadWallet[];
}

export interface EntradaSecciones {
  entidades: readonly EntidadWallet[];
  sugeridasIds: readonly string[];
  recientesIds: readonly string[];
  busqueda: string;
  /** Ids que no se ofrecen (p. ej. la principal al elegir la segunda persona). */
  excluirIds?: readonly string[];
}

const porNombre = (a: EntidadWallet, b: EntidadWallet): number => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' });

/**
 * Secciones del selector. Solo entidades activas; sin repetir ninguna entre secciones. Con texto de búsqueda no hay
 * "sugerida" ni "recientes": una sola lista de resultados ordenada por nombre.
 */
export function armarSecciones(e: EntradaSecciones): SeccionesSelector {
  const fuera = new Set(e.excluirIds ?? []);
  const q = normalizarBusqueda(e.busqueda);
  const disponibles = e.entidades.filter(x => x.activo && !fuera.has(x.id));
  if (q !== '') {
    return { sugeridas: [], recientes: [], todas: disponibles.filter(x => normalizarBusqueda(x.nombre).includes(q)).sort(porNombre) };
  }
  const porId = new Map(disponibles.map(x => [x.id, x] as const));
  const usadas = new Set<string>();
  const tomar = (ids: readonly string[], max: number): EntidadWallet[] => {
    const salida: EntidadWallet[] = [];
    for (const id of ids) {
      const x = porId.get(id);
      if (!x || usadas.has(id) || salida.length >= max) continue;
      usadas.add(id);
      salida.push(x);
    }
    return salida;
  };
  const sugeridas = tomar(e.sugeridasIds, MAX_SUGERENCIAS);
  const recientes = tomar(e.recientesIds, MAX_RECIENTES);
  return { sugeridas, recientes, todas: disponibles.filter(x => !usadas.has(x.id)).sort(porNombre) };
}

/** Recientes de un usuario: el último elegido va primero, sin repetidos, hasta `max`. Devuelve un arreglo nuevo. */
export function registrarReciente(ids: readonly string[], id: string, max = MAX_RECIENTES): string[] {
  return [id, ...ids.filter(x => x !== id)].slice(0, max);
}

/** Lee el valor guardado (JSON) sin fiarse de él: lo que no sea una lista de textos se descarta. */
export function leerRecientes(crudo: string | null, max = MAX_RECIENTES): string[] {
  if (!crudo) return [];
  try {
    const dato: unknown = JSON.parse(crudo);
    if (!Array.isArray(dato)) return [];
    return [...new Set(dato.filter((x): x is string => typeof x === 'string' && x !== ''))].slice(0, max);
  } catch {
    return [];
  }
}

/**
 * Una lectura de asignaciones solo vale para la consulta que la pidió (período, cuentas y versión de la lista). Con otra consulta
 * en curso se descarta TODO lo anterior (mapa vacío y `completo: false`): nunca se afirma «Sin identificar» con datos de otro período
 * ni de antes de guardar.
 */
export function lecturaVigente<T extends { clave: string; version: unknown }>(estado: T, clave: string, version: unknown, vacia: T): T {
  return estado.clave === clave && estado.version === version ? estado : vacia;
}

export const claveRecientes = (usuarioId: string | undefined): string => `wallet:personas-recientes:${usuarioId ?? 'anonimo'}`;

/** Atajo de teclado en el selector: mueve la opción activa sin salirse de la lista. */
export function moverActivo(actual: number, delta: number, total: number): number {
  if (total <= 0) return -1;
  if (actual < 0) return delta > 0 ? 0 : total - 1;
  return Math.min(total - 1, Math.max(0, actual + delta));
}

// ---------------------------------------------------------------------------
// Sugerencias
// ---------------------------------------------------------------------------

export interface SugerenciasAgrupadas {
  /** Hasta 3 personas distintas, de más a menos probable. */
  personas: SugerenciaEntidad[];
  /** El sistema sugiere "No aplica" (lo dejan en la lista aparte, nunca ocupa uno de los 3 lugares). */
  sugiereNoAplica: boolean;
}

/** Une repetidos (misma persona: gana el mayor puntaje y se juntan los motivos), ordena y recorta a 3. */
export function agruparSugerencias(lista: readonly SugerenciaEntidad[]): SugerenciasAgrupadas {
  const porId = new Map<string, SugerenciaEntidad>();
  for (const s of lista) {
    if (s.entidadId === null) continue;
    const previa = porId.get(s.entidadId);
    if (!previa) { porId.set(s.entidadId, s); continue; }
    const motivo = previa.motivo === s.motivo || s.motivo === '' ? previa.motivo : `${previa.motivo}; ${s.motivo}`;
    porId.set(s.entidadId, { ...previa, puntaje: Math.max(previa.puntaje, s.puntaje), motivo });
  }
  const personas = [...porId.values()].sort((a, b) => b.puntaje - a.puntaje).slice(0, MAX_SUGERENCIAS);
  return { personas, sugiereNoAplica: lista.some(s => s.entidadId === null) };
}

export type NivelProbabilidad = 'muy_probable' | 'probable' | 'posible';

export function nivelDeProbabilidad(puntaje: number): NivelProbabilidad {
  if (puntaje >= 0.9) return 'muy_probable';
  return puntaje >= 0.6 ? 'probable' : 'posible';
}

export const TEXTO_PROBABILIDAD: Record<NivelProbabilidad, string> = { muy_probable: 'Muy probable', probable: 'Probable', posible: 'Posible' };

// ---------------------------------------------------------------------------
// Asignaciones por movimiento y chips de Registros
// ---------------------------------------------------------------------------

export interface ParAsignaciones {
  principal?: AsignacionMovimiento;
  secundaria?: AsignacionMovimiento;
}

export type MapaAsignaciones = ReadonlyMap<string, ParAsignaciones>;

/** Agrupa la lista del servidor por movimiento (principal y secundaria). Una repetida reemplaza a la anterior. */
export function agruparAsignaciones(lista: readonly AsignacionMovimiento[]): Map<string, ParAsignaciones> {
  const mapa = new Map<string, ParAsignaciones>();
  for (const a of lista) mapa.set(a.movimientoId, { ...mapa.get(a.movimientoId), [a.rol]: a });
  return mapa;
}

/** Suma lo recién leído al mapa anterior sin mutarlo: lo nuevo de un movimiento reemplaza todo lo anterior de ese movimiento. */
export function fusionarAsignaciones(base: MapaAsignaciones, nuevas: readonly AsignacionMovimiento[]): Map<string, ParAsignaciones> {
  const resultado = new Map(base);
  const nuevoPorMov = agruparAsignaciones(nuevas);
  for (const [id, par] of nuevoPorMov) resultado.set(id, par);
  return resultado;
}

export type OrigenChip = 'automatica' | 'confirmada' | 'importada';

export interface ChipPersona {
  clave: string;
  texto: string;
  /** Hex #RRGGBB de la persona; null = neutro (sin color o solo se ve su rol). */
  color: string | null;
  origen: OrigenChip;
  secundaria: boolean;
  /** Texto para lector de pantalla y tooltip. */
  descripcion: string;
}

/**
 * ¿Se puede afirmar que a este movimiento le falta la persona? Solo si se leyó todo el rango y no es una transferencia: de una
 * transferencia el servidor solo devuelve la persona si el usuario ve AMBAS cuentas, así que su ausencia no prueba nada.
 */
export const ausenciaConocida = (tipo: string, rangoCompleto: boolean): boolean => rangoCompleto && tipo !== 'transferencia';

export interface ChipsDeMovimiento {
  chips: ChipPersona[];
  /** Se sabe que el movimiento no tiene persona y no es "No aplica". */
  sinIdentificar: boolean;
}

const TEXTO_ORIGEN: Record<OrigenChip, string> = {
  automatica: 'puesta por el sistema', confirmada: 'confirmada', importada: 'importada, pendiente de aprobar',
};

function chipDe(a: AsignacionMovimiento, secundaria: boolean): ChipPersona | null {
  if (a.estado === 'no_aplica' || !a.entidadNombre) return null;
  const origen: OrigenChip = a.estado;
  const rol = secundaria ? 'Segunda persona' : 'Persona';
  return {
    clave: `${a.movimientoId}-${a.rol}`, texto: a.entidadNombre, color: a.color, origen, secundaria,
    descripcion: `${rol}: ${a.entidadNombre}, ${TEXTO_ORIGEN[origen]}`,
  };
}

/**
 * Chips de la fila (máximo 2: la principal y la secundaria). "No aplica" no muestra chip. `conocido` = ya se cargaron las
 * asignaciones de este movimiento: sin saberlo no se afirma "Sin identificar". Un anulado nunca lo muestra.
 */
export function chipsDeMovimiento(par: ParAsignaciones | undefined, ctx: { conocido: boolean; anulado: boolean }): ChipsDeMovimiento {
  const principal = par?.principal;
  const chips = [principal ? chipDe(principal, false) : null, par?.secundaria ? chipDe(par.secundaria, true) : null]
    .filter((c): c is ChipPersona => c !== null);
  return { chips, sinIdentificar: ctx.conocido && !ctx.anulado && !principal };
}

/** Nombres de las personas del movimiento, para que la búsqueda de Registros las encuentre. */
export function textoPersonas(par: ParAsignaciones | undefined): string {
  return [par?.principal?.entidadNombre, par?.secundaria?.entidadNombre].filter((x): x is string => Boolean(x)).join(' ');
}

// ---------------------------------------------------------------------------
// Filtro "Personas"
// ---------------------------------------------------------------------------

export interface FiltroPersonas {
  ids: ReadonlySet<string>;
  sinIdentificar: boolean;
  noAplica: boolean;
}

/** Lee los valores del parámetro de la URL ("id1,id2,sin,noaplica"). */
export function filtroPersonasDe(valores: readonly string[]): FiltroPersonas {
  return {
    ids: new Set(valores.filter(v => v !== FILTRO_SIN_IDENTIFICAR && v !== FILTRO_NO_APLICA && v !== '')),
    sinIdentificar: valores.includes(FILTRO_SIN_IDENTIFICAR),
    noAplica: valores.includes(FILTRO_NO_APLICA),
  };
}

export const hayFiltroPersonas = (f: FiltroPersonas): boolean => f.ids.size > 0 || f.sinIdentificar || f.noAplica;

/**
 * ¿Pasa el movimiento el filtro? Coincide por persona principal o secundaria; "Sin identificar" solo si se sabe que no tiene
 * (`conocido`); "No aplica" si la principal es "No aplica". Sin filtro, todo pasa.
 */
export function pasaFiltroPersonas(par: ParAsignaciones | undefined, f: FiltroPersonas, conocido: boolean): boolean {
  if (!hayFiltroPersonas(f)) return true;
  const { principal, secundaria } = par ?? {};
  if (principal?.entidadId && f.ids.has(principal.entidadId)) return true;
  if (secundaria?.entidadId && f.ids.has(secundaria.entidadId)) return true;
  if (f.noAplica && principal?.estado === 'no_aplica') return true;
  return f.sinIdentificar && conocido && !principal;
}

/** Cuántos valores activos cuenta el filtro (para el contador del botón "Filtros"): una sola entrada si hay alguno. */
export function contarFiltroPersonas(valores: readonly string[]): number {
  return hayFiltroPersonas(filtroPersonasDe(valores)) ? 1 : 0;
}

/** Texto corto del filtro para el diálogo ("Oscar +2", "Sin identificar"). */
export function resumenFiltroPersonas(valores: readonly string[], nombres: ReadonlyMap<string, string>): string {
  const f = filtroPersonasDe(valores);
  const partes = [
    ...[...f.ids].map(id => nombres.get(id) ?? 'Persona'),
    ...(f.sinIdentificar ? [TEXTO_SIN_IDENTIFICAR] : []),
    ...(f.noAplica ? ['No aplica'] : []),
  ];
  if (partes.length === 0) return 'Todas';
  return partes.length === 1 ? partes[0] : `${partes[0]} +${partes.length - 1}`;
}

/** Alterna un valor en la lista del filtro sin mutarla. */
export function alternarValorPersonas(valores: readonly string[], valor: string): string[] {
  return valores.includes(valor) ? valores.filter(v => v !== valor) : [...valores, valor];
}
