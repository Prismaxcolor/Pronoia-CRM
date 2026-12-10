/** Lógica pura del formulario de cuenta de la Wallet nueva (sin React): estado inicial y qué campos se envían al guardar.
 *  TOCA DINERO (valor inicial). Se prueba en backend/tests/wallet-cuentas-formulario.test.ts. */
import type { Banca } from '@shared/types/index.js';
import type { EstadoCamposWallet } from './BancaWalletCampos';
import { grupoWalletParaGuardar, parsearNumero, validarUmbrales, type TipoWallet } from '../wallet/wallet-tipos-cuenta';

/** Largo máximo del nombre: el mismo en la pantalla y en el backend (HAL-08; antes 80 aquí y 100 allá). */
export const MAX_NOMBRE_CUENTA = 100;
export const MOTIVO_VALOR_INICIAL = 'Valor inicial de la cuenta';
const TOPE_VALOR_INICIAL = 1_000_000_000_000;

export function estadoInicialWallet(banca?: Banca | null): EstadoCamposWallet {
  return {
    tipoWallet: banca?.tipoWallet ?? '',
    numeroCuenta: banca?.numeroCuenta ?? '',
    valorInicial: '',
    minimoActivo: banca?.saldoMinimo != null,
    minimo: banca?.saldoMinimo != null ? String(banca.saldoMinimo) : '',
    maximoActivo: banca?.saldoMaximo != null,
    maximo: banca?.saldoMaximo != null ? String(banca.saldoMaximo) : '',
  };
}

export interface CamposWalletAGuardar {
  tipoWallet?: TipoWallet | null;
  grupoWallet?: ReturnType<typeof grupoWalletParaGuardar>;
  numeroCuenta?: string | null;
  saldoMinimo?: number | null;
  saldoMaximo?: number | null;
}

export type ResultadoCamposWallet =
  | { ok: true; campos: CamposWalletAGuardar; valorInicial: number | null }
  | { ok: false; error: string };

/** Valor inicial: vacío o 0 = sin ingreso de apertura; negativo, con más de 2 decimales o no numérico = error. */
export function leerValorInicial(texto: string): { ok: true; valor: number | null } | { ok: false; error: string } {
  if (texto.trim() === '') return { ok: true, valor: null };
  const n = parsearNumero(texto);
  if (n === null) return { ok: false, error: 'El valor inicial debe ser un número.' };
  if (n < 0) return { ok: false, error: 'El valor inicial no puede ser negativo.' };
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return { ok: false, error: 'El valor inicial admite como máximo 2 decimales.' };
  if (n > TOPE_VALOR_INICIAL) return { ok: false, error: 'El valor inicial es demasiado grande.' };
  return { ok: true, valor: n === 0 ? null : Math.round(n * 100) / 100 };
}

/**
 * Qué se envía al guardar. Con `disponible=false` (migración sin aplicar) no se envía ningún campo nuevo.
 * Con un tipo elegido, el grupo se guarda junto (null para el grupo "Otro"); sin tipo, el grupo existente no se toca.
 */
export function resolverCamposWallet(e: EstadoCamposWallet, opciones: { creando: boolean; disponible: boolean }): ResultadoCamposWallet {
  const inicial = opciones.creando ? leerValorInicial(e.valorInicial) : { ok: true as const, valor: null };
  if (!inicial.ok) return inicial;
  if (!opciones.disponible) return { ok: true, campos: {}, valorInicial: inicial.valor };
  const umbrales = validarUmbrales(e);
  if (!umbrales.ok) return umbrales;
  const tipo = e.tipoWallet === '' ? null : e.tipoWallet;
  const numero = e.numeroCuenta.trim();
  return {
    ok: true,
    valorInicial: inicial.valor,
    campos: {
      tipoWallet: tipo,
      ...(tipo ? { grupoWallet: grupoWalletParaGuardar(tipo) } : {}),
      numeroCuenta: numero === '' ? null : numero,
      saldoMinimo: umbrales.saldoMinimo,
      saldoMaximo: umbrales.saldoMaximo,
    },
  };
}
