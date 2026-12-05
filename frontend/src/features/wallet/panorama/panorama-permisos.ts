/** Panorama está reservado al superadmin.
 *  Cada fuente conserva el permiso de su endpoint, incluido el recurso `panorama` para inversiones.
 *  Espejo de backend/src/utils/panorama-permisos.ts (un test los compara). */
import type { Accion, Recurso, RolUsuario } from '@shared/types/usuario.js';

export interface RequisitoPermiso {
  recurso: Recurso;
  accion: Accion;
}

export const PERMISO_INVERSIONES: Readonly<Record<'ver' | 'crear' | 'editar' | 'archivar', RequisitoPermiso>> = {
  ver: { recurso: 'panorama', accion: 'ver' },
  crear: { recurso: 'panorama', accion: 'crear' },
  editar: { recurso: 'panorama', accion: 'editar' },
  archivar: { recurso: 'panorama', accion: 'eliminar' },
};

export type SeccionPanorama = 'cajas' | 'proveedores' | 'clientes' | 'mesa' | 'inversiones' | 'inventario';

/** Permiso propio de la fuente, además del acceso de superadmin. */
export const PERMISO_POR_SECCION: Readonly<Record<SeccionPanorama, RequisitoPermiso>> = {
  cajas: { recurso: 'cochinito', accion: 'ver' },
  proveedores: { recurso: 'proveedores', accion: 'ver' },
  clientes: { recurso: 'clientes', accion: 'ver' },
  mesa: { recurso: 'mesa_cambio', accion: 'ver' },
  inversiones: PERMISO_INVERSIONES.ver,
  inventario: { recurso: 'facturacion', accion: 'ver' },
};

export type FuncionPermiso = (recurso: Recurso, accion: Accion) => boolean;

export type PermisosPanorama = Readonly<Record<SeccionPanorama, boolean>> & { readonly acceso: boolean };

/** Las fuentes quedan deshabilitadas para cualquier otro rol. */
export function permisosDelPanorama(rol: RolUsuario | undefined, tienePermiso: FuncionPermiso): PermisosPanorama {
  const acceso = rol === 'superadmin';
  const claves = Object.keys(PERMISO_POR_SECCION) as SeccionPanorama[];
  const fuentes = Object.fromEntries(
    claves.map(k => [k, acceso && tienePermiso(PERMISO_POR_SECCION[k].recurso, PERMISO_POR_SECCION[k].accion)]),
  ) as Record<SeccionPanorama, boolean>;
  return { ...fuentes, acceso };
}

/** Muestra el Panorama si el rol tiene acceso. */
export const hayAlgunaSeccionPermitida = (p: PermisosPanorama): boolean => p.acceso;

/** "Por cobrar / por pagar" necesita proveedores y/o clientes; cada fuente aporta solo si tiene su permiso. */
export const puedeVerTerceros = (p: PermisosPanorama): boolean => p.proveedores || p.clientes;
