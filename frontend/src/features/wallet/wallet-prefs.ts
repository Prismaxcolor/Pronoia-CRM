import { localOperacion } from '../../lib/operacion-galpon';
import { createContext, useContext, useMemo } from 'react';
import { AuthContext } from '../../hooks/use-auth-context';

/** Preferencias de la Wallet nueva. Se guardan por usuario en este navegador (no viajan al servidor). */
export interface PrefsGuardadas {
  /** Enmascara todos los montos de la pantalla (útil con gente mirando). Es el ÚNICO enmascarado de montos. */
  ocultarCantidades: boolean;
  /** Claves de los grupos de cuentas colapsados en la pantalla Cuentas. */
  gruposColapsados: string[];
}

export const PREFS_POR_DEFECTO: PrefsGuardadas = { ocultarCantidades: false, gruposColapsados: [] };

const soloTextos = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Clave de localOperacion: una por usuario, para que cada persona conserve lo suyo. */
export const clavePrefsWallet = (usuarioId: string | undefined): string => `wallet-prefs:${usuarioId ?? 'anonimo'}`;

/**
 * Lee las preferencias guardadas con seguridad: cualquier texto roto o inesperado vuelve a los valores por defecto.
 *
 * PRIVACIDAD (migración): hasta la ronda anterior cada cuenta tenía su propio "ojo" que enmascaraba su monto
 * (`cuentasOcultas`). Ese control se retiró (D-04: el ojo ahora es el selector de cuentas). Para que ningún monto que
 * alguien dejó oculto quede visible por sorpresa, quien tenía AL MENOS una cuenta oculta pasa a "Ocultar cantidades"
 * global; puede apagarlo cuando quiera con el botón de siempre.
 */
export function leerPrefs(texto: string | null): PrefsGuardadas {
  if (!texto) return PREFS_POR_DEFECTO;
  try {
    const v: unknown = JSON.parse(texto);
    if (typeof v !== 'object' || v === null) return PREFS_POR_DEFECTO;
    const o = v as Record<string, unknown>;
    const teniaCuentasOcultas = Array.isArray(o.cuentasOcultas) && o.cuentasOcultas.length > 0;
    return {
      ocultarCantidades: o.ocultarCantidades === true || teniaCuentasOcultas,
      gruposColapsados: soloTextos(o.gruposColapsados),
    };
  } catch {
    return PREFS_POR_DEFECTO;
  }
}

/** Agrega o quita un id de la lista sin mutarla. */
export function alternarId(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id];
}

// ---------------------------------------------------------------------------------------------------------------
// Selección global de cuentas (D-04). Lógica pura: se prueba en backend/tests/wallet-seleccion-cuentas.test.ts.
// Vacía = "Todo" (sin filtro). La leen Inicio, Cuentas y Registros con `useSeleccionCuentas()` (Estadísticas: pendiente de T4).
// ---------------------------------------------------------------------------------------------------------------

/** Clave de localOperacion de la selección de cuentas: una por usuario. */
export const claveSeleccionWallet = (usuarioId: string | undefined): string => `wallet-seleccion:${usuarioId ?? 'anonimo'}`;

/** Ids de la selección guardada; texto roto o inesperado = sin selección. Sin textos vacíos ni repetidos. */
export function leerSeleccion(texto: string | null): string[] {
  if (!texto) return [];
  try {
    const v: unknown = JSON.parse(texto);
    return [...new Set(soloTextos(v).filter(id => id !== ''))];
  } catch {
    return [];
  }
}

export const serializarSeleccion = (ids: readonly string[]): string => JSON.stringify(ids);

/** Tocar una cuenta: en modo normal la selección se MUEVE a esa cuenta (tocar la ya elegida no la quita); en modo múltiple suma o quita. */
export function tocarCuenta(actual: readonly string[], id: string, modoMultiple: boolean): string[] {
  return modoMultiple ? alternarId(actual, id) : [id];
}

/** Mantener pulsada una cuenta: la suma a la selección (nunca la quita). */
export function mantenerCuenta(actual: readonly string[], id: string): string[] {
  return actual.includes(id) ? [...actual] : [...actual, id];
}

/** Si ya están todas las cuentas dadas las quita; si no, las suma (sin duplicar). */
export function alternarVariasEnSeleccion(actual: readonly string[], ids: readonly string[]): string[] {
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) return [...actual];
  if (unicos.every(id => actual.includes(id))) return actual.filter(id => !unicos.includes(id));
  return [...actual, ...unicos.filter(id => !actual.includes(id))];
}

/** Deja solo los ids que existen (cuentas archivadas, sin permiso o borradas salen). Si no queda ninguno, vuelve a "Todo". */
export function depurarSeleccion(actual: readonly string[], idsDisponibles: readonly string[]): string[] {
  const validos = new Set(idsDisponibles);
  return actual.filter(id => validos.has(id));
}

/** Estado de la selección en curso: los ids y si una pulsación larga empezó el modo múltiple con una sola cuenta. */
export interface EstadoSeleccion {
  ids: string[];
  multipleForzado: boolean;
}

/** Estado tras cambiar los ids. El modo múltiple forzado solo vive mientras haya alguna cuenta elegida: al quedar vacía
 *  la selección se apaga solo, sin importar cómo se vació (quitar la última, "Quitar selección", depurar). `forzar` lo fija. */
export function estadoTrasCambio(actual: EstadoSeleccion, ids: readonly string[], forzar?: boolean): EstadoSeleccion {
  return { ids: [...ids], multipleForzado: ids.length > 0 && (forzar ?? actual.multipleForzado) };
}

/** Selección múltiple en curso: 2 o más cuentas, o una sola empezada con pulsación larga. */
export const esModoMultiple = (e: EstadoSeleccion): boolean => e.ids.length > 1 || (e.multipleForzado && e.ids.length > 0);

/** La selección global solo admite cuentas NO archivadas (las archivadas se ven solo yendo a su detalle o por el filtro de Registros). */
export const idsSeleccionables = (bancas: readonly { id: string; archivada?: boolean }[]): string[] =>
  bancas.filter(b => !b.archivada).map(b => b.id);

export type EstadoCuentaSeleccion = 'sin-seleccion' | 'seleccionada' | 'gris';

/** Cómo se pinta una cuenta: sin selección todas en su color; con selección, la elegida en color y las demás en gris. */
export function estadoCuentaEnSeleccion(seleccionadas: ReadonlySet<string>, id: string): EstadoCuentaSeleccion {
  if (seleccionadas.size === 0) return 'sin-seleccion';
  return seleccionadas.has(id) ? 'seleccionada' : 'gris';
}

export const textoCuentasSeleccionadas = (n: number): string => `${n} ${n === 1 ? 'cuenta seleccionada' : 'cuentas seleccionadas'}`;

/**
 * Selección global de cuentas. CONTRATO: `seleccionadas` vacío = "Todo". La leen Inicio, Cuentas y Registros; Estadísticas todavía NO
 * (el cableado es de la tanda T4: hoy Estadísticas ignora la selección y muestra todas las cuentas).
 * Persistente por usuario (localStorage). Puede contener ids de cuentas que ya no existen: filtra con `depurarSeleccion`
 * contra las cuentas que cargaste antes de usarla.
 */
export interface SeleccionCuentas {
  seleccionadas: ReadonlySet<string>;
  /** Suma o quita UNA cuenta (selección múltiple). */
  alternar: (id: string) => void;
  /** Suma varias cuentas; si ya estaban todas, las quita. */
  alternarVarias: (ids: readonly string[]) => void;
  /** Vuelve a "Todo". */
  limpiar: () => void;
  /** true cuando hay un filtro global activo (al menos una cuenta elegida). */
  esSeleccionGlobal: boolean;
  /** Reemplaza la selección completa (p. ej. al elegir cuentas en un selector o al depurar ids viejos). */
  establecer: (ids: readonly string[]) => void;
  /** Hay selección múltiple en curso (2 o más cuentas, o se empezó con pulsación larga): tocar suma o quita en vez de mover. */
  modoMultiple: boolean;
  /** Toque en el ojo o el mosaico de una cuenta (única que se mueve; múltiple suma o quita). */
  tocar: (id: string) => void;
  /** Pulsación larga en una cuenta: la suma y entra en modo múltiple. */
  mantener: (id: string) => void;
}

export const SeleccionCuentasContext = createContext<SeleccionCuentas | null>(null);

export function useSeleccionCuentas(): SeleccionCuentas {
  const ctx = useContext(SeleccionCuentasContext);
  if (!ctx) throw new Error('useSeleccionCuentas debe usarse dentro de WalletShell');
  return ctx;
}

export interface PrefsWallet {
  ocultarCantidades: boolean;
  alternarOcultarCantidades: () => void;
  gruposColapsados: ReadonlySet<string>;
  alternarGrupoColapsado: (clave: string) => void;
}

export const PrefsWalletContext = createContext<PrefsWallet | null>(null);

export function useWalletPrefs(): PrefsWallet {
  const ctx = useContext(PrefsWalletContext);
  if (!ctx) throw new Error('useWalletPrefs debe usarse dentro de WalletShell');
  return ctx;
}

/** Lo que necesitan las pantallas que solo LEEN la privacidad (p. ej. el detalle de un movimiento). */
export interface PrefsLectura {
  ocultarCantidades: boolean;
}

export const prefsDeLectura = (p: PrefsGuardadas): PrefsLectura => ({ ocultarCantidades: p.ocultarCantidades });

function leerGuardadas(clave: string): PrefsGuardadas {
  try {
    return leerPrefs(localOperacion.getItem(clave));
  } catch {
    return PREFS_POR_DEFECTO;
  }
}

/**
 * Como useWalletPrefs pero NO lanza fuera de WalletShell: sirve a pantallas compartidas con la Wallet clásica (el detalle
 * de un movimiento). Dentro del provider usa sus valores en vivo; fuera lee lo guardado en este navegador para el usuario
 * (si nunca ocultó nada, no se enmascara nada y todo queda como en la clásica).
 */
export function useWalletPrefsOpcional(): PrefsLectura {
  const ctx = useContext(PrefsWalletContext);
  const usuarioId = useContext(AuthContext)?.usuario?.id;
  const guardadas = useMemo(() => (ctx ? null : prefsDeLectura(leerGuardadas(clavePrefsWallet(usuarioId)))), [ctx, usuarioId]);
  return ctx ?? guardadas ?? prefsDeLectura(PREFS_POR_DEFECTO);
}
