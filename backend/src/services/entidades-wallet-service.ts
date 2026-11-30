import { supabaseAdmin } from '../config/supabase.js';
import { bancasPermitidas } from './banca-acceso-service.js';
import { bancaPermitida, type BancasPermitidas } from '../utils/banca-acceso.js';
import { logger } from '../utils/logger.js';
import { normalizarTexto } from '../utils/entidades-texto.js';
import { conProveedorDelPadre } from './entidades-etiquetado-contexto.js';
import {
  nivelDeVisibilidad, movimientoEsVisible, puedeAdministrarCatalogo, rolesEnTexto, rolGenerico, NOMBRE_NO_APLICA,
  type Actor, type FichasDeEntidad, type NivelVisibilidad,
} from '../utils/entidades-acceso.js';
import {
  cargarCatalogo, esFallo, falloBd, mapFilaEntidad,
  type CatalogoCargado, type FalloEntidades, type FilaEntidad,
} from './entidades-wallet-datos.js';
import type { ActualizarEntidadInput, CrearEntidadInput, FiltroCatalogo } from '../schemas/entidades-wallet.js';

/**
 * Catálogo de personas/entidades del Wallet y lectura de las asignaciones de los movimientos.
 * Espejo de shared/types/entidades-wallet.ts (el backend no importa valores de shared).
 * Solo clasifica: no toca montos, saldos, categorías ni fichas de proveedores/clientes.
 */

export interface EntidadApi {
  id: string;
  nombre: string;
  clase: FilaEntidad['clase'];
  roles: string[];
  color: string | null;
  activo: boolean;
  origen: FilaEntidad['origen'];
  sinFicha: boolean;
}

export interface AsignacionApi {
  movimientoId: string;
  rol: 'principal' | 'secundaria';
  entidadId: string | null;
  entidadNombre: string | null;
  /** Color de la entidad (hex) solo si el actor ve su nombre; null si solo ve el rol. */
  color: string | null;
  estado: 'automatica' | 'confirmada' | 'no_aplica' | 'importada';
  fuente: 'estructural' | 'traslado' | 'categoria' | 'alias' | 'regla' | 'manual' | 'importacion';
  puntaje: number | null;
}

/** Un reintento del mismo alta (doble toque) dentro de esta ventana devuelve la entidad ya creada en vez de un 409. */
export const VENTANA_REINTENTO_ALTA_MS = 120_000;
const MAX_LARGO_NOMBRE_NORM = 80;
const MAX_MOVIMIENTOS_ASIGNACIONES = 200;

const VACIAS: FichasDeEntidad = { proveedor: [], cliente: [], cambista: [], trabajador: [], vehiculo: [] };
const fichasDe = (cat: CatalogoCargado, id: string): FichasDeEntidad => cat.fichas.get(id) ?? VACIAS;
const sinFicha = (f: FichasDeEntidad): boolean => Object.values(f).every(x => x.length === 0);

/** Nivel de visibilidad de cada entidad para este actor, calculado una vez por petición. */
export function calcularVisibilidades(cat: CatalogoCargado, actor: Actor): Map<string, NivelVisibilidad> {
  return new Map(cat.filas.map(f => [f.id, nivelDeVisibilidad(fichasDe(cat, f.id), actor, cat.ocultos)] as const));
}

export function aEntidadApi(f: FilaEntidad, fichas: FichasDeEntidad): EntidadApi {
  return {
    id: f.id, nombre: f.nombre, clase: f.clase, roles: rolesEnTexto(fichas, f.roles), color: f.color,
    activo: f.activo, origen: f.origen, sinFicha: sinFicha(fichas),
  };
}

/** Nombre que este actor puede ver de una entidad (null si debe ocultarse por completo). */
export function nombreParaActor(f: FilaEntidad, fichas: FichasDeEntidad, nivel: NivelVisibilidad | undefined): string | null {
  if (nivel === 'visible') return f.nombre;
  return nivel === 'enmascarada' ? rolGenerico(fichas) : null;
}

export async function listarEntidades(actor: Actor, filtro: FiltroCatalogo) {
  const cat = await cargarCatalogo();
  if (esFallo(cat)) return cat;
  const niveles = calcularVisibilidades(cat, actor);
  const q = normalizarTexto(filtro.busqueda);
  const visibles = cat.filas
    .filter(f => niveles.get(f.id) === 'visible' && (filtro.incluirArchivadas || f.activo))
    .filter(f => q === '' || normalizarTexto(f.nombre).includes(q))
    .map(f => aEntidadApi(f, fichasDe(cat, f.id)));
  return {
    entidades: visibles.slice(filtro.desplazamiento, filtro.desplazamiento + filtro.limite),
    total: visibles.length, limite: filtro.limite, desplazamiento: filtro.desplazamiento,
  };
}

const SIN_PERMISO_CATALOGO: FalloEntidades = { error: 'Solo superadmin y administración pueden cambiar el catálogo de personas.', codigo: 403 };
const NO_ENCONTRADA: FalloEntidades = { error: 'Persona o entidad no encontrada.', codigo: 404 };

function normalizarNombre(nombre: string): string {
  return normalizarTexto(nombre).slice(0, MAX_LARGO_NOMBRE_NORM);
}

/**
 * Mensaje ÚNICO para un nombre que no se puede guardar (vacío, o repetido con algo que quien pregunta no puede ver).
 * Debe ser idéntico en ambos casos: así un 409 no sirve para descubrir proveedores ocultos ni trabajadores de nómina.
 */
export const MENSAJE_NOMBRE_NO_DISPONIBLE = 'No se pudo guardar ese nombre. Revisa que tenga letras o números y que no esté repetido.';
const NOMBRE_NO_DISPONIBLE: FalloEntidades = { error: MENSAJE_NOMBRE_NO_DISPONIBLE, codigo: 400 };
const YA_EXISTE: FalloEntidades = { error: 'Ya existe una persona o entidad con ese nombre.', codigo: 409 };

/** Un nombre repetido solo se dice "ya existe" si la entidad con ese nombre es VISIBLE para el actor; si no, mensaje genérico. */
async function conflictoDeNombre(actor: Actor, norm: string): Promise<FalloEntidades | { reintento: true }> {
  const cat = await cargarCatalogo();
  if (esFallo(cat)) return cat;
  const choque = cat.filas.find(f => f.activo && f.nombreNorm === norm);
  if (!choque || calcularVisibilidades(cat, actor).get(choque.id) !== 'visible') return NOMBRE_NO_DISPONIBLE;
  return { reintento: true };
}

/** Alta idempotente: el mismo nombre repetido por quien lo creó hace instantes devuelve la fila existente. */
async function reintentoDeAlta(norm: string, userId: string): Promise<EntidadApi | null> {
  const { data } = await supabaseAdmin.from('entidades_wallet').select('*').eq('nombre_norm', norm).eq('activo', true).maybeSingle();
  if (!data) return null;
  const fila = mapFilaEntidad(data as Record<string, unknown>);
  const reciente = Date.now() - Date.parse(fila.creadoEn) <= VENTANA_REINTENTO_ALTA_MS;
  return fila.creadoPor === userId && reciente ? aEntidadApi(fila, VACIAS) : null;
}

export async function crearEntidad(actor: Actor, input: CrearEntidadInput): Promise<{ entidad: EntidadApi; repetida: boolean } | FalloEntidades> {
  if (!puedeAdministrarCatalogo(actor.rol)) return SIN_PERMISO_CATALOGO;
  const norm = normalizarNombre(input.nombre);
  if (norm === '') return NOMBRE_NO_DISPONIBLE;
  const { data, error } = await supabaseAdmin.from('entidades_wallet').insert({
    nombre: input.nombre, nombre_norm: norm, clase: input.clase, roles: input.roles, color: input.color,
    origen: 'manual', creado_por: actor.userId,
  }).select('*').single();
  if (error) {
    if (error.code === '23505') {
      const r = await conflictoDeNombre(actor, norm);
      if ('reintento' in r) {
        const previa = await reintentoDeAlta(norm, actor.userId);
        return previa ? { entidad: previa, repetida: true } : YA_EXISTE;
      }
      return r;
    }
    return falloBd(error, 'crear_entidad');
  }
  return { entidad: aEntidadApi(mapFilaEntidad(data as Record<string, unknown>), VACIAS), repetida: false };
}

/** Columnas a escribir; el nombre de una entidad con ficha lo manda la ficha (la sincronización lo mantiene). */
function columnasDeCambio(input: ActualizarEntidadInput, tieneFicha: boolean): Record<string, unknown> | FalloEntidades {
  if (input.nombre !== undefined && tieneFicha) {
    return { error: 'El nombre de una persona con ficha se cambia en su ficha (proveedor, cliente, nómina...).', codigo: 409 };
  }
  const cols: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.nombre !== undefined) {
    const norm = normalizarNombre(input.nombre);
    if (norm === '') return NOMBRE_NO_DISPONIBLE;
    cols.nombre = input.nombre;
    cols.nombre_norm = norm;
  }
  for (const k of ['clase', 'roles', 'color', 'activo'] as const) if (input[k] !== undefined) cols[k] = input[k];
  return cols;
}

export async function actualizarEntidad(actor: Actor, id: string, input: ActualizarEntidadInput): Promise<{ entidad: EntidadApi } | FalloEntidades> {
  if (!puedeAdministrarCatalogo(actor.rol)) return SIN_PERMISO_CATALOGO;
  const cat = await cargarCatalogo();
  if (esFallo(cat)) return cat;
  const actual = cat.filas.find(f => f.id === id);
  if (!actual || calcularVisibilidades(cat, actor).get(id) !== 'visible') return NO_ENCONTRADA;
  const fichas = fichasDe(cat, id);
  const cols = columnasDeCambio(input, !sinFicha(fichas));
  if (esFallo(cols)) return cols;
  const { data, error } = await supabaseAdmin.from('entidades_wallet').update(cols).eq('id', id).select('*').maybeSingle();
  if (error?.code === '23505') {
    const r = await conflictoDeNombre(actor, (cols.nombre_norm as string | undefined) ?? actual.nombreNorm);
    return 'reintento' in r ? YA_EXISTE : r;
  }
  if (error) return falloBd(error, 'actualizar_entidad');
  if (!data) return NO_ENCONTRADA;
  logger.info({ evento: 'entidad_wallet_actualizada', userId: actor.userId, entidadId: id, archivada: input.activo === false });
  return { entidad: aEntidadApi(mapFilaEntidad(data as Record<string, unknown>), fichas) };
}

type FilaAsignacion = {
  movimiento_id: string; rol: AsignacionApi['rol']; entidad_id: string | null; estado: AsignacionApi['estado'];
  fuente: AsignacionApi['fuente']; puntaje: number | string | null;
};

interface MovimientoBasico {
  id: string; banca_origen_id: string | null; banca_destino_id: string | null; proveedor_id: string | null;
  proveedor_padre_id?: string | null; padre_no_verificable?: boolean;
}

const COLUMNAS_MOVIMIENTO_BASICO = 'id, banca_origen_id, banca_destino_id, proveedor_id, comision_de_id, mesa_comision_de_id';

/** Convierte las filas crudas en asignaciones SIN revelar movimientos, entidades ni nombres que el actor no puede ver. */
function armarAsignaciones(
  actor: Actor, cat: CatalogoCargado, movimientos: readonly MovimientoBasico[], filas: readonly FilaAsignacion[], permitidas: BancasPermitidas,
): AsignacionApi[] {
  const visibles = new Set(movimientos.filter(m => movimientoEsVisible(m, permitidas, cat.ocultos)).map(m => m.id));
  const niveles = calcularVisibilidades(cat, actor);
  const porId = new Map(cat.filas.map(f => [f.id, f] as const));
  const salida: AsignacionApi[] = [];
  for (const a of filas) {
    if (!visibles.has(a.movimiento_id)) continue;
    const fila = a.entidad_id ? porId.get(a.entidad_id) : undefined;
    const nivel = fila ? niveles.get(fila.id) : undefined;
    const nombre = a.entidad_id === null ? NOMBRE_NO_APLICA : fila ? nombreParaActor(fila, fichasDe(cat, fila.id), nivel) : null;
    if (nombre === null) continue;
    salida.push({
      movimientoId: a.movimiento_id, rol: a.rol, entidadId: a.entidad_id, entidadNombre: a.entidad_id === null ? null : nombre,
      color: fila && nivel === 'visible' ? fila.color : null,
      estado: a.estado, fuente: a.fuente, puntaje: a.puntaje === null ? null : Number(a.puntaje),
    });
  }
  return salida;
}

/**
 * Asignaciones de varios movimientos (tope 200). Un movimiento sin acceso (cuenta restringida o proveedor oculto)
 * no aparece; una entidad oculta tampoco; una sin permiso sobre su ficha solo muestra el rol (y sin color).
 */
export async function leerAsignaciones(actor: Actor, ids: readonly string[]): Promise<{ asignaciones: AsignacionApi[] } | FalloEntidades> {
  if (ids.length === 0 || ids.length > MAX_MOVIMIENTOS_ASIGNACIONES) return { error: `Indica entre 1 y ${MAX_MOVIMIENTOS_ASIGNACIONES} movimientos.`, codigo: 400 };
  const [cat, movs, filas, permitidas] = await Promise.all([
    cargarCatalogo(),
    supabaseAdmin.from('movimientos').select(COLUMNAS_MOVIMIENTO_BASICO).in('id', ids as string[]),
    supabaseAdmin.from('movimiento_entidades').select('*').in('movimiento_id', ids as string[]),
    bancasPermitidas(actor.userId, actor.rol),
  ]);
  if (esFallo(cat)) return cat;
  if (movs.error) return falloBd(movs.error, 'asignaciones_movimientos');
  if (filas.error) return falloBd(filas.error, 'asignaciones_leer');
  const conPadre = await conProveedorDelPadre((movs.data as MovimientoBasico[] | null) ?? []);
  return { asignaciones: armarAsignaciones(actor, cat, conPadre, (filas.data as FilaAsignacion[] | null) ?? [], permitidas) };
}

/** Las cuentas viajan dentro de un filtro `.or(...)` de texto: solo pasan ids con forma de UUID (nada de comas ni paréntesis). */
const FORMA_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FiltroRangoAsignaciones { desde: string; hasta: string; bancaIds: readonly string[]; limite: number; desplazamiento: number }

/**
 * Asignaciones de los movimientos de un rango de fechas (y, opcionalmente, de ciertas cuentas), por páginas de movimientos
 * (una sola ronda por página, sin consulta por fila). `siguiente` es el desplazamiento de la próxima página o null.
 * Las cuentas pedidas a las que el actor no tiene acceso se descartan antes de consultar.
 */
/** Rondas máximas para completar una página con movimientos visibles (acota el trabajo si casi todo está oculto). */
const MAX_RONDAS_PAGINA = 5;

/**
 * La visibilidad se aplica EN la consulta (cuentas permitidas, proveedores ocultos) para que ni la página ni `siguiente` dependan
 * de movimientos que el actor no ve. Lo que la consulta no puede saber (la comisión hereda el proveedor de su movimiento padre)
 * se filtra después y la página se rellena hasta `limite` visibles; `siguiente` avanza solo sobre lo leído.
 * Devuelve null si el actor no tiene ninguna cuenta (no hay nada que leer).
 */
function consultaDeRango(f: FiltroRangoAsignaciones, cuentas: readonly string[], permitidas: BancasPermitidas, ocultos: ReadonlySet<string>) {
  let q = supabaseAdmin.from('movimientos').select(COLUMNAS_MOVIMIENTO_BASICO).gte('fecha', f.desde).lte('fecha', f.hasta);
  if (permitidas !== null) {
    const propias = [...permitidas].filter(id => FORMA_UUID.test(id));
    if (propias.length === 0) return null;
    q = q.in('banca_origen_id', propias).or(`banca_destino_id.is.null,banca_destino_id.in.(${propias.join(',')})`);
  }
  const ocultosValidos = [...ocultos].filter(id => FORMA_UUID.test(id));
  if (ocultosValidos.length > 0) q = q.or(`proveedor_id.is.null,proveedor_id.not.in.(${ocultosValidos.join(',')})`);
  if (cuentas.length > 0) {
    const lista = cuentas.join(',');
    q = q.or(`banca_origen_id.in.(${lista}),banca_destino_id.in.(${lista})`);
  }
  return q;
}

export async function leerAsignacionesPorRango(
  actor: Actor, f: FiltroRangoAsignaciones
): Promise<{ asignaciones: AsignacionApi[]; siguiente: number | null } | FalloEntidades> {
  const [cat, permitidas] = await Promise.all([cargarCatalogo(), bancasPermitidas(actor.userId, actor.rol)]);
  if (esFallo(cat)) return cat;
  const cuentas = f.bancaIds.filter(id => FORMA_UUID.test(id) && bancaPermitida(permitidas, id));
  if (f.bancaIds.length > 0 && cuentas.length === 0) return { asignaciones: [], siguiente: null };
  const visibles: MovimientoBasico[] = [];
  let cursor = f.desplazamiento;
  let hayMas = false;
  for (let ronda = 0; ronda < MAX_RONDAS_PAGINA && visibles.length < f.limite; ronda += 1) {
    const consulta = consultaDeRango(f, cuentas, permitidas, cat.ocultos);
    if (!consulta) return { asignaciones: [], siguiente: null };
    const faltan = f.limite - visibles.length;
    const movs = await consulta.order('fecha', { ascending: false }).order('id').range(cursor, cursor + faltan);
    if (movs.error) return falloBd(movs.error, 'asignaciones_rango_movimientos');
    const crudos = (movs.data as MovimientoBasico[] | null) ?? [];
    const lote = crudos.slice(0, faltan);
    hayMas = crudos.length > faltan;
    cursor += lote.length;
    const conPadre = await conProveedorDelPadre(lote);
    visibles.push(...conPadre.filter(m => movimientoEsVisible(m, permitidas, cat.ocultos)));
    if (!hayMas) break;
  }
  const siguiente = hayMas ? cursor : null;
  if (visibles.length === 0) return { asignaciones: [], siguiente };
  const filas = await supabaseAdmin.from('movimiento_entidades').select('*').in('movimiento_id', visibles.map(m => m.id));
  if (filas.error) return falloBd(filas.error, 'asignaciones_rango_leer');
  return { asignaciones: armarAsignaciones(actor, cat, visibles, (filas.data as FilaAsignacion[] | null) ?? [], permitidas), siguiente };
}
