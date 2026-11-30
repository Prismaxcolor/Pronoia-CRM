import { supabaseAdmin } from '../config/supabase.js';
import { esObjetoInexistente } from '../utils/migracion-pendiente.js';
import { esMensajeDeNegocio, MENSAJE_ERROR_GENERICO } from '../utils/errores-bd.js';
import { logger } from '../utils/logger.js';
import { idsProveedoresOcultos } from './proveedor-oculto.js';
import { construirCatalogo, type CatalogoMotor, type EntidadMotor, type ReglaMotor } from '../utils/entidades-motor.js';
import { TIPOS_FICHA, type FichasDeEntidad, type TipoFicha } from '../utils/entidades-acceso.js';

/** Lectura y mapeo de lo que el motor y los servicios de etiquetas necesitan (catálogo, fichas, reglas, cuentas con dueño). */

export type FalloEntidades = { error: string; codigo: number };

export const MENSAJE_ENTIDADES_PENDIENTE =
  'Las etiquetas por persona aún no están habilitadas en la base de datos (falta aplicar migration_entidades_wallet.sql).';

/** Topes de lectura (el catálogo ronda las 50 filas; el tope solo acota la consulta). */
const LIMITE_ENTIDADES = 2000;
const LIMITE_FICHAS = 5000;
const LIMITE_REGLAS = 5000;
const LIMITE_CUENTAS = 500;

interface ErrorBd { code?: string; message?: string }

/** Traduce un error de BD a un fallo con código HTTP, sin filtrar mensajes internos. */
export function falloBd(error: ErrorBd, contexto: string): FalloEntidades {
  if (esObjetoInexistente(error)) return { error: MENSAJE_ENTIDADES_PENDIENTE, codigo: 503 };
  if (error.code === '23505') return { error: 'Ya existe una persona o entidad con ese nombre.', codigo: 409 };
  if (esMensajeDeNegocio(error)) return { error: error.message as string, codigo: 409 };
  logger.error({ evento: 'entidades_wallet_error', contexto, codigoBd: error.code, mensaje: error.message });
  return { error: MENSAJE_ERROR_GENERICO, codigo: 500 };
}

export const esFallo = (x: unknown): x is FalloEntidades => typeof x === 'object' && x !== null && 'codigo' in x && 'error' in x;

export interface FilaEntidad {
  id: string;
  nombre: string;
  nombreNorm: string;
  clase: 'persona' | 'empresa' | 'vehiculo' | 'otra';
  roles: string[];
  color: string | null;
  activo: boolean;
  origen: 'sistema' | 'siembra_app' | 'manual';
  creadoPor: string | null;
  creadoEn: string;
}

export interface CatalogoCargado {
  filas: FilaEntidad[];
  fichas: ReadonlyMap<string, FichasDeEntidad>;
  reglas: ReglaMotor[];
  /** banca_id -> entidad dueña de la cuenta. */
  duenos: ReadonlyMap<string, string>;
  motor: CatalogoMotor;
  /** Proveedores ocultos PARA ESTA PETICIÓN (vacío para superadmin y procesos internos). */
  ocultos: ReadonlySet<string>;
}

type Fila = Record<string, unknown>;

const COLUMNA_FICHA: Record<TipoFicha, string> = {
  proveedor: 'proveedor_id', cliente: 'cliente_id', cambista: 'cambista_id', trabajador: 'trabajador_id', vehiculo: 'vehiculo_id',
};

export function mapFilaEntidad(r: Fila): FilaEntidad {
  return {
    id: r.id as string,
    nombre: r.nombre as string,
    nombreNorm: (r.nombre_norm as string | undefined) ?? '',
    clase: r.clase as FilaEntidad['clase'],
    roles: Array.isArray(r.roles) ? (r.roles as string[]) : [],
    color: (r.color as string | null) ?? null,
    activo: r.activo !== false,
    origen: r.origen as FilaEntidad['origen'],
    creadoPor: (r.creado_por as string | null) ?? null,
    creadoEn: r.created_at as string,
  };
}

export function mapRegla(r: Fila): ReglaMotor {
  return {
    id: r.id as string,
    tipo: r.tipo as ReglaMotor['tipo'],
    patronNorm: (r.patron_norm as string) ?? '',
    bancaId: (r.banca_id as string | null) ?? null,
    categoriaId: (r.categoria_id as string | null) ?? null,
    entidadId: (r.entidad_id as string | null) ?? null,
    accion: r.accion as ReglaMotor['accion'],
    aciertos: Number(r.aciertos ?? 0),
    desaciertos: Number(r.desaciertos ?? 0),
    origen: r.origen as ReglaMotor['origen'],
    activa: r.activa !== false,
    confirmadores: Array.isArray(r.confirmadores) ? (r.confirmadores as string[]) : [],
    desactivadores: Array.isArray(r.desactivadores) ? (r.desactivadores as string[]) : [],
    aprobada: r.aprobada !== false,
  };
}

/** Fichas de cada entidad: las columnas propias más las fichas adicionales (entidad_fichas). */
function armarFichas(filasCrudas: readonly Fila[], extras: readonly Fila[]): Map<string, FichasDeEntidad> {
  const mapa = new Map<string, Record<TipoFicha, string[]>>();
  const de = (id: string): Record<TipoFicha, string[]> => {
    const actual = mapa.get(id) ?? { proveedor: [], cliente: [], cambista: [], trabajador: [], vehiculo: [] };
    mapa.set(id, actual);
    return actual;
  };
  for (const f of filasCrudas) {
    for (const t of TIPOS_FICHA) {
      const ficha = f[COLUMNA_FICHA[t]];
      if (typeof ficha === 'string') de(f.id as string)[t].push(ficha);
    }
  }
  for (const x of extras) {
    const tipo = x.tipo as TipoFicha;
    if (TIPOS_FICHA.includes(tipo)) de(x.entidad_id as string)[tipo].push(x.ficha_id as string);
  }
  return mapa;
}

export function entidadesParaMotor(filas: readonly FilaEntidad[], fichas: ReadonlyMap<string, FichasDeEntidad>): EntidadMotor[] {
  const vacio: FichasDeEntidad = { proveedor: [], cliente: [], cambista: [], trabajador: [], vehiculo: [] };
  return filas.map(f => {
    const x = fichas.get(f.id) ?? vacio;
    return {
      id: f.id, nombre: f.nombre, activo: f.activo,
      fichas: { proveedorIds: x.proveedor, clienteIds: x.cliente, cambistaIds: x.cambista, trabajadorIds: x.trabajador, vehiculoIds: x.vehiculo },
    };
  });
}

/** Carga catálogo + fichas + reglas + cuentas con dueño y arma el índice del motor. 503 si falta la migración. */
export async function cargarCatalogo(): Promise<CatalogoCargado | FalloEntidades> {
  const [ent, fic, reg, cue] = await Promise.all([
    supabaseAdmin.from('entidades_wallet').select('*').order('nombre').limit(LIMITE_ENTIDADES),
    supabaseAdmin.from('entidad_fichas').select('*').limit(LIMITE_FICHAS),
    supabaseAdmin.from('entidad_reglas').select('*').limit(LIMITE_REGLAS),
    supabaseAdmin.from('banca_entidad').select('banca_id, entidad_id').limit(LIMITE_CUENTAS),
  ]);
  const error = ent.error ?? fic.error ?? reg.error ?? cue.error;
  if (error) return falloBd(error, 'cargar_catalogo');
  let ocultos: string[];
  try {
    ocultos = await idsProveedoresOcultos();
  } catch {
    return { error: 'No se pudo verificar la visibilidad de los proveedores. Intenta de nuevo.', codigo: 503 };
  }
  const crudas = (ent.data as Fila[] | null) ?? [];
  const filas = crudas.map(mapFilaEntidad);
  const fichas = armarFichas(crudas, (fic.data as Fila[] | null) ?? []);
  const reglas = ((reg.data as Fila[] | null) ?? []).map(mapRegla);
  const duenos = new Map(((cue.data as Fila[] | null) ?? []).map(c => [c.banca_id as string, c.entidad_id as string] as const));
  return { filas, fichas, reglas, duenos, ocultos: new Set(ocultos), motor: construirCatalogo(entidadesParaMotor(filas, fichas), reglas) };
}
