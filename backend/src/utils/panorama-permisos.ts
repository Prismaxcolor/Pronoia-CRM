/**
 * Panorama requiere el rol de superadmin. Dentro del módulo, el recurso `panorama` identifica las acciones sobre
 * inversiones. Los datos de terceros, mesa e inventario mantienen el permiso de su propio endpoint.
 * Espejo en frontend/src/features/wallet/panorama/panorama-permisos.ts (un test comprueba que no se desincronicen).
 */
import type { Accion, Recurso } from './permisos.js';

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
