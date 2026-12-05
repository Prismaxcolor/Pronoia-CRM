/** Contrato del Panorama (inversiones con valor manual en USD). El valor NO es precio de mercado: lo escribe una persona. */

export const TIPOS_ACTIVO_SUGERIDOS = ['BTC', 'ETH', 'XRP', 'USDT', 'ORO', 'PLATA', 'OTRO'] as const;

export interface Inversion {
  id: string;
  nombre: string;
  /** Texto corto en mayúsculas (BTC, ORO, XRP...). */
  tipoActivo: string;
  valorUsd: number;
  nota: string | null;
  /** YYYY-MM-DD: día en que se valoró. */
  fechaValoracion: string;
  creadoEn: string;
  actualizadoEn: string;
}

export interface ValoracionInversion {
  id: string;
  valorUsd: number;
  fechaValoracion: string;
  nota: string | null;
  registradaEn: string;
}

export interface RespuestaInversiones {
  inversiones: Inversion[];
  /** Suma en USD de las inversiones activas, a centavos. */
  totalUsd: number;
  /** ISO 8601 del momento de la lectura. */
  calculadoEn: string;
}

/** Mensaje (503) cuando la tabla aún no existe; el frontend lo reconoce por este texto exacto. */
export const MENSAJE_INVERSIONES_SIN_MIGRACION = 'Falta aplicar la migración de inversiones (docs/migration_inversiones.sql).';
