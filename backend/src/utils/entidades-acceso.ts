/**
 * Quién ve qué en las etiquetas por persona (puro, sin base de datos). Privacidad:
 *  - una entidad vinculada a un proveedor OCULTO es oculta para quien no es superadmin (hereda en cada lectura);
 *  - una entidad con fichas solo se ve por nombre con el permiso de alguna de sus fichas; sin permiso solo se ve el
 *    rol ("Proveedor", "Personal"), igual que el chip de tercero de Registros; nunca se ofrece para elegir;
 *  - un movimiento solo es visible en la bandeja si se tiene acceso a sus cuentas y su proveedor no está oculto.
 */
import { bancaPermitida, type BancasPermitidas } from './banca-acceso.js';

export type TipoFicha = 'proveedor' | 'cliente' | 'cambista' | 'trabajador' | 'vehiculo';
export type NivelVisibilidad = 'visible' | 'enmascarada' | 'oculta';

export interface FichasDeEntidad {
  proveedor: readonly string[];
  cliente: readonly string[];
  cambista: readonly string[];
  trabajador: readonly string[];
  vehiculo: readonly string[];
}

export interface Actor {
  userId: string;
  rol: string;
  puede: (recurso: 'cochinito' | 'proveedores' | 'clientes' | 'mesa_cambio' | 'nomina' | 'vehiculos', accion: 'ver' | 'crear' | 'editar') => boolean;
}

export const TIPOS_FICHA: readonly TipoFicha[] = ['proveedor', 'cliente', 'cambista', 'trabajador', 'vehiculo'];

const PERMISO_DE_FICHA: Record<TipoFicha, 'proveedores' | 'clientes' | 'mesa_cambio' | 'nomina' | 'vehiculos'> = {
  proveedor: 'proveedores', cliente: 'clientes', cambista: 'mesa_cambio', trabajador: 'nomina', vehiculo: 'vehiculos',
};

export const ROL_GENERICO: Record<TipoFicha, string> = {
  proveedor: 'Proveedor', cliente: 'Cliente', cambista: 'Cambista', trabajador: 'Personal', vehiculo: 'Vehículo',
};

export const NOMBRE_NO_APLICA = 'No aplica';
export const NOMBRE_GENERICO_PERSONA = 'Persona';

export function tiposConFicha(f: FichasDeEntidad): TipoFicha[] {
  return TIPOS_FICHA.filter(t => f[t].length > 0);
}

/** Texto del rol cuando no se puede mostrar el nombre. */
export function rolGenerico(f: FichasDeEntidad): string {
  const tipos = tiposConFicha(f);
  return tipos.length > 0 ? ROL_GENERICO[tipos[0]] : NOMBRE_GENERICO_PERSONA;
}

/** Roles en texto de una entidad (de sus fichas y de los roles guardados), sin repetidos. */
export function rolesEnTexto(f: FichasDeEntidad, guardados: readonly string[]): string[] {
  const deFichas = tiposConFicha(f).map(t => ROL_GENERICO[t]);
  const extra = guardados.map(r => r.trim()).filter(r => r !== '').map(r => r.charAt(0).toUpperCase() + r.slice(1));
  return [...new Set([...deFichas, ...extra])];
}

/** oculta = alguna ficha de proveedor está oculta para este actor; enmascarada = tiene fichas pero ningún permiso. */
export function nivelDeVisibilidad(f: FichasDeEntidad, actor: Actor, proveedoresOcultos: ReadonlySet<string>): NivelVisibilidad {
  if (f.proveedor.some(id => proveedoresOcultos.has(id))) return 'oculta';
  const tipos = tiposConFicha(f);
  if (tipos.length === 0) return actor.puede('cochinito', 'ver') ? 'visible' : 'enmascarada';
  return tipos.some(t => actor.puede(PERMISO_DE_FICHA[t], 'ver')) ? 'visible' : 'enmascarada';
}

export interface MovimientoVisible {
  banca_origen_id?: string | null;
  banca_destino_id?: string | null;
  proveedor_id?: string | null;
  /** Proveedor del movimiento padre cuando es una comisión: un hijo de un movimiento oculto también se oculta. */
  proveedor_padre_id?: string | null;
  /** true = no se pudo leer el padre: se oculta el hijo (falla cerrado). */
  padre_no_verificable?: boolean;
}

/** ¿Este actor puede ver el movimiento en la bandeja y en las asignaciones? Cuentas sin acceso o proveedor oculto: no. */
export function movimientoEsVisible(m: MovimientoVisible, permitidas: BancasPermitidas, proveedoresOcultos: ReadonlySet<string>): boolean {
  if (m.padre_no_verificable) return false;
  if (m.proveedor_id && proveedoresOcultos.has(m.proveedor_id)) return false;
  if (m.proveedor_padre_id && proveedoresOcultos.has(m.proveedor_padre_id)) return false;
  if (m.banca_origen_id && !bancaPermitida(permitidas, m.banca_origen_id)) return false;
  if (m.banca_destino_id && !bancaPermitida(permitidas, m.banca_destino_id)) return false;
  return true;
}

/** Solo superadmin y administración agregan o archivan personas del catálogo (decisión por defecto, pregunta 6). */
export function puedeAdministrarCatalogo(rol: string): boolean {
  return rol === 'superadmin' || rol === 'administracion';
}
