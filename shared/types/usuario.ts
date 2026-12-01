export const ROLES = ['superadmin', 'administracion', 'trabajador'] as const;
export type RolUsuario = (typeof ROLES)[number];

export interface Usuario {
  id: string;
  authId: string;
  nombre: string;
  email: string;
  rol: RolUsuario;
  permisos: Permiso[];
  activo: boolean;
  creadoEn: string;
  /** Color del sistema: 'azul' o null (verde por defecto). */
  temaMarca?: 'azul' | null;
  /** Telegram enlazado (para avisos privados). El chat id solo llega al propio usuario y a superadmin. */
  telegramVinculado?: boolean;
  puedeVolverAlPanelGeneral?: boolean;
  telegramLinkedAt?: string | null;
  telegramChatId?: string | null;
}

/** Espejo de backend/src/utils/permisos.ts (ver el comentario ahí sobre por
 *  qué esta lista está duplicada en vez de importada). */
export const RECURSOS = [
  'dashboard',
  'productos',
  'categorias',
  'taras',
  'vehiculos',
  'almacenes',
  'listas_precios',
  'cochinito',
  'mesa_cambio',
  'nomina',
  'facturacion',
  'usuarios',
  'clientes',
  'proveedores',
  'pesaje',
  'traslados',
  'transformaciones',
  'despachos',
  'packing_list',
  'toma_fisica',
  'panorama',
] as const;
export type Recurso = (typeof RECURSOS)[number];

export const ACCIONES = ['ver', 'crear', 'editar', 'eliminar'] as const;
export type Accion = (typeof ACCIONES)[number];

export interface Permiso {
  recurso: Recurso;
  accion: Accion;
}

/** Permisos por defecto de cada rol.
 *
 * Antes de esta expansión, 'productos' cubría también categorías, taras,
 * almacenes, listas de precios y transformaciones; 'pesaje' cubría también
 * traslados. Al separarlos en recursos propios, cada rol conserva
 * exactamente el mismo nivel de acceso que ya tenía por esa vía indirecta —
 * esto NO es un endurecimiento ni una relajación de permisos, solo los hace
 * editables por separado. Si Julio quiere niveles distintos por recurso,
 * ahora se puede ajustar por usuario con el switch de permisos
 * personalizados. */
export const PERMISOS_POR_ROL: Record<RolUsuario, Permiso[]> = {
  superadmin: [
    { recurso: 'dashboard', accion: 'ver' },
    { recurso: 'productos', accion: 'ver' }, { recurso: 'productos', accion: 'crear' }, { recurso: 'productos', accion: 'editar' }, { recurso: 'productos', accion: 'eliminar' },
    { recurso: 'categorias', accion: 'ver' }, { recurso: 'categorias', accion: 'crear' }, { recurso: 'categorias', accion: 'editar' }, { recurso: 'categorias', accion: 'eliminar' },
    { recurso: 'taras', accion: 'ver' }, { recurso: 'taras', accion: 'crear' }, { recurso: 'taras', accion: 'editar' }, { recurso: 'taras', accion: 'eliminar' },
    { recurso: 'vehiculos', accion: 'ver' }, { recurso: 'vehiculos', accion: 'crear' }, { recurso: 'vehiculos', accion: 'editar' }, { recurso: 'vehiculos', accion: 'eliminar' },
    { recurso: 'almacenes', accion: 'ver' }, { recurso: 'almacenes', accion: 'crear' }, { recurso: 'almacenes', accion: 'editar' }, { recurso: 'almacenes', accion: 'eliminar' },
    { recurso: 'listas_precios', accion: 'ver' }, { recurso: 'listas_precios', accion: 'crear' }, { recurso: 'listas_precios', accion: 'editar' }, { recurso: 'listas_precios', accion: 'eliminar' },
    { recurso: 'facturacion', accion: 'ver' }, { recurso: 'facturacion', accion: 'crear' }, { recurso: 'facturacion', accion: 'editar' },
    { recurso: 'cochinito', accion: 'ver' }, { recurso: 'cochinito', accion: 'crear' }, { recurso: 'cochinito', accion: 'editar' }, { recurso: 'cochinito', accion: 'eliminar' },
    { recurso: 'mesa_cambio', accion: 'ver' }, { recurso: 'mesa_cambio', accion: 'crear' }, { recurso: 'mesa_cambio', accion: 'editar' }, { recurso: 'mesa_cambio', accion: 'eliminar' },
    { recurso: 'nomina', accion: 'ver' }, { recurso: 'nomina', accion: 'crear' }, { recurso: 'nomina', accion: 'editar' }, { recurso: 'nomina', accion: 'eliminar' },
    { recurso: 'usuarios', accion: 'ver' }, { recurso: 'usuarios', accion: 'crear' }, { recurso: 'usuarios', accion: 'editar' }, { recurso: 'usuarios', accion: 'eliminar' },
    { recurso: 'clientes', accion: 'ver' }, { recurso: 'clientes', accion: 'crear' }, { recurso: 'clientes', accion: 'editar' }, { recurso: 'clientes', accion: 'eliminar' },
    { recurso: 'proveedores', accion: 'ver' }, { recurso: 'proveedores', accion: 'crear' }, { recurso: 'proveedores', accion: 'editar' }, { recurso: 'proveedores', accion: 'eliminar' },
    { recurso: 'pesaje', accion: 'ver' }, { recurso: 'pesaje', accion: 'crear' }, { recurso: 'pesaje', accion: 'editar' }, { recurso: 'pesaje', accion: 'eliminar' },
    { recurso: 'traslados', accion: 'ver' }, { recurso: 'traslados', accion: 'crear' }, { recurso: 'traslados', accion: 'editar' }, { recurso: 'traslados', accion: 'eliminar' },
    { recurso: 'transformaciones', accion: 'ver' }, { recurso: 'transformaciones', accion: 'crear' }, { recurso: 'transformaciones', accion: 'editar' }, { recurso: 'transformaciones', accion: 'eliminar' },
    { recurso: 'despachos', accion: 'ver' }, { recurso: 'despachos', accion: 'crear' }, { recurso: 'despachos', accion: 'editar' }, { recurso: 'despachos', accion: 'eliminar' },
    { recurso: 'packing_list', accion: 'editar' },
    { recurso: 'toma_fisica', accion: 'ver' }, { recurso: 'toma_fisica', accion: 'crear' }, { recurso: 'toma_fisica', accion: 'editar' }, { recurso: 'toma_fisica', accion: 'eliminar' },
    { recurso: 'panorama', accion: 'ver' }, { recurso: 'panorama', accion: 'crear' }, { recurso: 'panorama', accion: 'editar' }, { recurso: 'panorama', accion: 'eliminar' },
  ],
  administracion: [
    { recurso: 'dashboard', accion: 'ver' },
    { recurso: 'productos', accion: 'ver' },
    { recurso: 'categorias', accion: 'ver' },
    { recurso: 'taras', accion: 'ver' },
    { recurso: 'vehiculos', accion: 'ver' },
    { recurso: 'almacenes', accion: 'ver' },
    { recurso: 'listas_precios', accion: 'ver' },
    { recurso: 'facturacion', accion: 'ver' }, { recurso: 'facturacion', accion: 'crear' }, { recurso: 'facturacion', accion: 'editar' },
    { recurso: 'cochinito', accion: 'ver' }, { recurso: 'cochinito', accion: 'crear' }, { recurso: 'cochinito', accion: 'editar' },
    { recurso: 'clientes', accion: 'ver' }, { recurso: 'clientes', accion: 'crear' }, { recurso: 'clientes', accion: 'editar' },
    { recurso: 'proveedores', accion: 'ver' }, { recurso: 'proveedores', accion: 'crear' }, { recurso: 'proveedores', accion: 'editar' },
    { recurso: 'pesaje', accion: 'ver' }, { recurso: 'pesaje', accion: 'crear' }, { recurso: 'pesaje', accion: 'editar' },
    { recurso: 'traslados', accion: 'ver' }, { recurso: 'traslados', accion: 'crear' }, { recurso: 'traslados', accion: 'editar' },
    { recurso: 'transformaciones', accion: 'ver' },
    { recurso: 'despachos', accion: 'ver' }, { recurso: 'despachos', accion: 'crear' }, { recurso: 'despachos', accion: 'editar' },
    { recurso: 'packing_list', accion: 'editar' },
    { recurso: 'toma_fisica', accion: 'ver' }, { recurso: 'toma_fisica', accion: 'crear' }, { recurso: 'toma_fisica', accion: 'editar' },
  ],
  trabajador: [
    { recurso: 'productos', accion: 'ver' }, { recurso: 'productos', accion: 'crear' }, { recurso: 'productos', accion: 'editar' },
    { recurso: 'categorias', accion: 'ver' }, { recurso: 'categorias', accion: 'crear' }, { recurso: 'categorias', accion: 'editar' },
    { recurso: 'taras', accion: 'ver' }, { recurso: 'taras', accion: 'crear' }, { recurso: 'taras', accion: 'editar' },
    { recurso: 'vehiculos', accion: 'ver' }, { recurso: 'vehiculos', accion: 'crear' }, { recurso: 'vehiculos', accion: 'editar' },
    { recurso: 'almacenes', accion: 'ver' }, { recurso: 'almacenes', accion: 'crear' }, { recurso: 'almacenes', accion: 'editar' },
    { recurso: 'listas_precios', accion: 'ver' }, { recurso: 'listas_precios', accion: 'crear' }, { recurso: 'listas_precios', accion: 'editar' },
    { recurso: 'clientes', accion: 'ver' },
    { recurso: 'proveedores', accion: 'ver' },
    { recurso: 'pesaje', accion: 'ver' }, { recurso: 'pesaje', accion: 'crear' },
    { recurso: 'traslados', accion: 'ver' }, { recurso: 'traslados', accion: 'crear' },
    { recurso: 'transformaciones', accion: 'ver' }, { recurso: 'transformaciones', accion: 'crear' },
    { recurso: 'despachos', accion: 'ver' },
    { recurso: 'toma_fisica', accion: 'ver' }, { recurso: 'toma_fisica', accion: 'crear' },
  ],
};

export function tienePermiso(permisos: Permiso[], recurso: Recurso, accion: Accion): boolean {
  return permisos.some(p => p.recurso === recurso && p.accion === accion);
}
