/** Tipos de cuenta de la Wallet nueva (los 10 de la app, en su orden). Se guardan en `bancas.tipo_wallet`.
 *  El backend repite esta lista (no importa valores de shared); un test compara ambas. */
export const TIPOS_WALLET = [
  'cuenta_general',
  'efectivo',
  'cuenta_corriente',
  'tarjeta_credito',
  'cuenta_ahorros',
  'bono',
  'seguro',
  'inversion',
  'prestamo',
  'hipoteca',
] as const;

export type TipoWallet = (typeof TIPOS_WALLET)[number];

/** Grupo de la pantalla Cuentas: los 5 guardados en `grupo_wallet` más "otro" (solo se deduce del tipo, no se guarda). */
export type ClaveGrupoCuentas = 'efectivo' | 'corriente' | 'ahorros' | 'inversiones' | 'general' | 'otro';
