/** Lógica pura de los 10 tipos de cuenta de la Wallet nueva (sin React): grupo de cada tipo, color, umbrales de aviso
 *  y utilidades del formulario. Se prueba en backend/tests/wallet-cuentas-tipos.test.ts. */

import type { Banca } from '@shared/types/index.js';
import { TIPOS_WALLET, type ClaveGrupoCuentas, type TipoWallet } from '../../../../shared/types/banca-wallet.js';

export { TIPOS_WALLET };
export type { ClaveGrupoCuentas, TipoWallet };

export interface DefTipoWallet {
  clave: TipoWallet;
  etiqueta: string;
  /** Grupo de la pantalla Cuentas donde cae este tipo. */
  grupo: ClaveGrupoCuentas;
  /** Color por defecto del tipo (los 6 de la app; el resto, de su paleta de colores). */
  color: string;
  textoOscuro?: boolean;
}

/** Los 10 tipos en el orden de la app. Tarjeta, Bono, Seguro y Préstamo/Hipoteca caen en "Otro" (supuesto: B§11 no lo verificó). */
export const DEF_TIPOS_WALLET: readonly DefTipoWallet[] = [
  { clave: 'cuenta_general', etiqueta: 'Cuenta general', grupo: 'general', color: '#FFB300', textoOscuro: true },
  { clave: 'efectivo', etiqueta: 'Efectivo', grupo: 'efectivo', color: '#43A047' },
  { clave: 'cuenta_corriente', etiqueta: 'Cuenta corriente', grupo: 'corriente', color: '#6D4C41' },
  { clave: 'tarjeta_credito', etiqueta: 'Tarjeta de crédito', grupo: 'otro', color: '#455A64' },
  { clave: 'cuenta_ahorros', etiqueta: 'Cuenta de ahorros', grupo: 'ahorros', color: '#AB47BC' },
  { clave: 'bono', etiqueta: 'Bono', grupo: 'otro', color: '#00897B' },
  { clave: 'seguro', etiqueta: 'Seguro', grupo: 'otro', color: '#00695C' },
  { clave: 'inversion', etiqueta: 'Inversión', grupo: 'inversiones', color: '#039BE5' },
  { clave: 'prestamo', etiqueta: 'Préstamo', grupo: 'otro', color: '#D32F2F' },
  { clave: 'hipoteca', etiqueta: 'Hipoteca', grupo: 'otro', color: '#8D6E63' },
];

export const esTipoWallet = (v: unknown): v is TipoWallet => typeof v === 'string' && (TIPOS_WALLET as readonly string[]).includes(v);

export function defTipoWallet(tipo: TipoWallet): DefTipoWallet {
  return DEF_TIPOS_WALLET.find(t => t.clave === tipo) as DefTipoWallet;
}

export const etiquetaTipoWallet = (tipo: TipoWallet): string => defTipoWallet(tipo).etiqueta;

/** Grupo de la pantalla Cuentas que corresponde al tipo. */
export const grupoDeTipoWallet = (tipo: TipoWallet): ClaveGrupoCuentas => defTipoWallet(tipo).grupo;

/** Valor de `grupo_wallet` a guardar junto al tipo: los 5 grupos guardables; "otro" no se guarda (null). */
export function grupoWalletParaGuardar(tipo: TipoWallet | null): Exclude<ClaveGrupoCuentas, 'otro'> | null {
  if (!tipo) return null;
  const g = grupoDeTipoWallet(tipo);
  return g === 'otro' ? null : g;
}

/** Tipo canónico de un grupo (para mostrar algo en el selector de una cuenta que solo tiene grupo). */
export function tipoDeGrupo(grupo: ClaveGrupoCuentas): TipoWallet {
  switch (grupo) {
    case 'efectivo': return 'efectivo';
    case 'corriente': return 'cuenta_corriente';
    case 'ahorros': return 'cuenta_ahorros';
    case 'inversiones': return 'inversion';
    case 'otro': return 'prestamo';
    default: return 'cuenta_general';
  }
}

/**
 * Tipos de DEUDA: los únicos que pueden quedar con saldo negativo tras un ajuste (decisión por defecto, pendiente de
 * confirmar por Julio). Espejo de backend/src/utils/ajuste-saldo.ts y de la función SQL ajustar_saldo_banca.
 */
export const TIPOS_DEUDA: readonly TipoWallet[] = ['tarjeta_credito', 'prestamo', 'hipoteca'];
export const esTipoDeuda = (tipo: TipoWallet | null | undefined): boolean => !!tipo && TIPOS_DEUDA.includes(tipo);

/** Cuenta de tipo Préstamo: en Activos de Estadísticas no cuenta como activo financiero (EST-25). */
export const esCuentaPrestamo = (b: Pick<Banca, 'tipoWallet'>): boolean => b.tipoWallet === 'prestamo';

// ---------------------------------------------------------------------------------------------------------------
// Saldo mínimo / máximo (D-21): solo se guardan umbrales y se avisa en pantalla; por defecto apagados.
// ---------------------------------------------------------------------------------------------------------------

export interface EntradaUmbrales {
  minimoActivo: boolean;
  minimo: string;
  maximoActivo: boolean;
  maximo: string;
}

export type ResultadoUmbrales =
  | { ok: true; saldoMinimo: number | null; saldoMaximo: number | null }
  | { ok: false; error: string };

const TOPE_UMBRAL = 1_000_000_000_000;
const redondear2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** Número escrito por la persona ("1234.5" o "1234,5"); null si está vacío o no es un número finito. */
export function parsearNumero(texto: string): number | null {
  const limpio = texto.trim().replace(',', '.');
  if (limpio === '') return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

function leerUmbral(activo: boolean, texto: string, nombre: string): { ok: true; valor: number | null } | { ok: false; error: string } {
  if (!activo) return { ok: true, valor: null };
  const n = parsearNumero(texto);
  if (n === null) return { ok: false, error: `Escribe la cantidad del saldo ${nombre}.` };
  if (Math.abs(n) > TOPE_UMBRAL) return { ok: false, error: `El saldo ${nombre} es demasiado grande.` };
  return { ok: true, valor: redondear2(n) };
}

/** Valida los umbrales del formulario: apagado = null; con los dos encendidos, el mínimo debe ser menor que el máximo. */
export function validarUmbrales(e: EntradaUmbrales): ResultadoUmbrales {
  const min = leerUmbral(e.minimoActivo, e.minimo, 'mínimo');
  if (!min.ok) return min;
  const max = leerUmbral(e.maximoActivo, e.maximo, 'máximo');
  if (!max.ok) return max;
  if (min.valor !== null && max.valor !== null && min.valor >= max.valor) {
    return { ok: false, error: 'El saldo mínimo debe ser menor que el saldo máximo.' };
  }
  return { ok: true, saldoMinimo: min.valor, saldoMaximo: max.valor };
}

export type AvisoUmbral = { tipo: 'bajo' | 'alto'; texto: string } | null;

/** Aviso en pantalla (sin push): saldo por debajo del mínimo o por encima del máximo. Una cuenta archivada no avisa. */
export function avisoDeUmbral(b: Pick<Banca, 'saldo' | 'saldoMinimo' | 'saldoMaximo' | 'archivada'>): AvisoUmbral {
  if (b.archivada) return null;
  const saldo = redondear2(b.saldo);
  if (b.saldoMinimo != null && saldo < b.saldoMinimo) return { tipo: 'bajo', texto: 'Bajo el saldo mínimo' };
  if (b.saldoMaximo != null && saldo > b.saldoMaximo) return { tipo: 'alto', texto: 'Sobre el saldo máximo' };
  return null;
}

/** ¿La base ya tiene las columnas de esta migración? Se sabe porque el servidor las envía (aunque sea en null). */
export const cuentasSoportanTipos = (cuentas: readonly Banca[]): boolean => cuentas.length === 0 || cuentas.some(c => c.tipoWallet !== undefined);
export const cuentasSoportanOrdenGlobal = (cuentas: readonly Banca[]): boolean => cuentas.some(c => c.orden !== undefined);
