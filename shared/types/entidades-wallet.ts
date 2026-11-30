/**
 * Etiquetas por persona/entidad del Wallet (lista cerrada, asignación automática con aprendizaje).
 * Contrato de la API /api/cochinito/entidades*. Espejo en backend/src/services/entidades-wallet-service.ts y
 * backend/src/utils/entidades-motor.ts (el backend no importa valores de shared).
 * Diseño: clients/PRONOIA/wallet-espejo/L-etiquetas-por-persona-diseno.md.
 */

export type ClaseEntidad = 'persona' | 'empresa' | 'vehiculo' | 'otra';
export type OrigenEntidad = 'sistema' | 'siembra_app' | 'manual';

/** Quién ve el nombre: sin permiso sobre la ficha solo se ve el rol (`enmascarada`), como el chip de tercero. */
export interface EntidadWallet {
  id: string;
  nombre: string;
  clase: ClaseEntidad;
  /** Roles en texto ("Proveedor", "Personal"...), derivados de las fichas vinculadas y de los roles guardados. */
  roles: string[];
  /** Hex #RRGGBB en mayúsculas; null si no tiene. */
  color: string | null;
  activo: boolean;
  origen: OrigenEntidad;
  /** true = existe en el catálogo pero sin ficha contable (por ejemplo, creada desde la siembra de la app). */
  sinFicha: boolean;
}

export interface ListadoEntidades {
  entidades: EntidadWallet[];
  total: number;
  limite: number;
  desplazamiento: number;
}

export type EstadoAsignacion = 'automatica' | 'confirmada' | 'no_aplica' | 'importada';
export type FuenteAsignacion = 'estructural' | 'traslado' | 'categoria' | 'alias' | 'regla' | 'manual' | 'importacion';
export type RolAsignacion = 'principal' | 'secundaria';

export interface AsignacionMovimiento {
  movimientoId: string;
  rol: RolAsignacion;
  /** null solo cuando estado = 'no_aplica'. */
  entidadId: string | null;
  entidadNombre: string | null;
  /** Hex #RRGGBB de la entidad; null si no tiene o si solo se ve su rol (sin permiso sobre la ficha). */
  color: string | null;
  estado: EstadoAsignacion;
  fuente: FuenteAsignacion;
  /** 0 a 1; null si la puso una persona. */
  puntaje: number | null;
}

/** GET /entidades/asignaciones (por `ids` o por `desde`+`hasta`). `siguiente` = desplazamiento de la próxima página (solo por rango). */
export interface RespuestaAsignaciones {
  asignaciones: AsignacionMovimiento[];
  siguiente?: number | null;
}

export type MotivoCola = 'sin_senal' | 'ambigua' | 'confianza_media';
export type EstadoCola = 'pendiente' | 'pospuesta' | 'resuelta';

/** Una opción para elegir. entidadId null = "No aplica". */
export interface SugerenciaEntidad {
  entidadId: string | null;
  nombre: string;
  puntaje: number;
  /** Texto corto de por qué ("dice 'IE' en la nota", "la categoría es VEHICULO UNO"). */
  motivo: string;
}

export interface MovimientoDeCola {
  id: string;
  tipo: 'ingreso' | 'egreso' | 'transferencia';
  monto: number;
  moneda: string;
  descripcion: string;
  fecha: string;
  categoriaId: string | null;
  bancaOrigenId: string;
  bancaDestinoId: string | null;
}

export interface ItemColaSinIdentificar {
  movimiento: MovimientoDeCola;
  motivo: MotivoCola;
  estado: EstadoCola;
  /** Hasta 3, de más a menos probable. */
  sugerencias: SugerenciaEntidad[];
  creadoEn: string;
}

export interface PaginaColaSinIdentificar {
  items: ItemColaSinIdentificar[];
  /** Total visible para quien consulta (no cuenta lo que no puede ver). */
  total: number;
  limite: number;
  desplazamiento: number;
}

/** Cuerpo de PUT /movimientos/:id/entidades. `principal.noAplica` = "no hay una persona". */
export interface AsignarEntidadesBody {
  principal: { entidadId: string } | { noAplica: true };
  /** Máximo una; no puede ser la misma que la principal ni acompañar a "No aplica". null = quitarla. */
  secundaria?: { entidadId: string } | null;
}

export interface ResultadoAsignacion {
  ok: true;
  /** false = ya estaba así (reintento): no se auditó ni se aprendió otra vez. */
  cambio: boolean;
  asignaciones: AsignacionMovimiento[];
}

export interface ResultadoReevaluacion {
  asignadas: number;
  sugeridas: number;
  preguntar: number;
  omitidas: number;
  /** Ids que no se pudieron procesar (no encontrados o con error). */
  fallidas: number;
}

export interface SugerenciaParaBorrador {
  decision: 'asignar' | 'sugerir' | 'preguntar';
  sugerencias: SugerenciaEntidad[];
  /** Nombres que parecen personas y no están en el catálogo ("¿agregar al catálogo?"). El sistema nunca los crea. */
  nombresNoReconocidos: string[];
}
