import type { TipoWallet } from './banca-wallet.js';

export type TipoBanca = 'banco_nacional' | 'banco_internacional' | 'exchange' | 'efectivo';

/** Regla de comisión automática de una cuenta: se carga sola en cada salida de dinero (comision_auto_* en bancas). */
export interface ComisionAutomaticaBanca {
  /** Fracción del monto: 0.003 = 0.3 %. 0 si la comisión es solo un monto fijo. */
  tasa: number;
  /** Comisión mínima, en la moneda de la cuenta. 0 si es solo porcentaje. */
  minimo: number;
}

/** Grupo de la cuenta en la Wallet nueva. */
export type GrupoWallet = 'efectivo' | 'corriente' | 'ahorros' | 'inversiones' | 'general';

export interface Banca {
  /** Grupo de la Wallet nueva; null o ausente = se deduce del tipo de cuenta. */
  grupoWallet?: GrupoWallet | null;
  id: string;
  nombre: string;
  tipo: TipoBanca;
  saldo: number;
  moneda: string;
  descripcion: string;
  archivada: boolean;
  /** Clave de la paleta (lib/color-banca) o hex #RRGGBB; null = sin color. */
  color?: string | null;
  /** Chat de Telegram al que van los avisos de esta banca; null = grupo general de cajas. */
  telegramChatId?: string | null;
  /** false = el superadmin apagó los avisos de Telegram de los movimientos de esta cuenta; ausente = activos. */
  telegramReportesActivos?: boolean;
  /** URL pública de la imagen de la cuenta (logo / foto de la caja); null o ausente = sin imagen. */
  imagenUrl?: string | null;
  /**
   * Solo en GET /cochinito/bancas: false = el usuario tiene acceso de solo consulta (no puede registrar
   * movimientos, pagos ni cobros con esta cuenta). Ausente = sin información (se asume editable).
   */
  puedeEditar?: boolean;
  /** Comisión automática de la cuenta; null o ausente = sin comisión automática (o migración sin aplicar). */
  comisionAuto?: ComisionAutomaticaBanca | null;
  /** Tipo de cuenta de la Wallet nueva (10 tipos); null = se deduce de `grupoWallet`/`tipo`; ausente = migración sin aplicar. */
  tipoWallet?: TipoWallet | null;
  /** Número de cuenta bancaria (texto libre, opcional). */
  numeroCuenta?: string | null;
  /** Aviso en pantalla cuando el saldo cae por debajo de esta cantidad (moneda de la cuenta); null = apagado. Sin notificaciones push (D-21). */
  saldoMinimo?: number | null;
  /** Aviso en pantalla cuando el saldo supera esta cantidad; null = apagado. */
  saldoMaximo?: number | null;
  /** Posición GLOBAL de la cuenta (D-11 b); null = sin orden guardado; ausente = migración sin aplicar. */
  orden?: number | null;
}
