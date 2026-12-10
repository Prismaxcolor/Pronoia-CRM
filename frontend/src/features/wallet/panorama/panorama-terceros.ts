/** Por cobrar / por pagar del Panorama a partir de los saldos de proveedores y clientes (lógica pura, TOCA DINERO).
 *
 *  Signo del saldo (shared/types/saldos.ts): positivo = hay deuda pendiente; negativo = saldo a favor del tercero.
 *   - Cliente  saldo > 0 → NOS DEBEN (facturas sin cobrar).      Cliente   saldo < 0 → DEBEMOS (anticipo recibido).
 *   - Proveedor saldo > 0 → DEBEMOS (facturas sin pagar).        Proveedor saldo < 0 → NOS DEBEN (adelanto / pago de más).
 *  Un mismo tercero que es cliente y proveedor son dos filas: no se compensan (no hay vínculo en el sistema). */
import type { RespuestaSaldos, SaldoEntidad } from '@shared/types/saldos.js';
import { UMBRAL_SALDO_USD } from './panorama-config';

export type OrigenTercero = 'cliente' | 'proveedor';
export type MotivoTercero = 'factura_pendiente' | 'saldo_a_favor' | 'por_pagar' | 'anticipo_cliente';

export interface FilaTercero {
  origen: OrigenTercero;
  id: string;
  nombre: string;
  /** Siempre positivo: cuánto nos deben o cuánto debemos, en USD. */
  montoUsd: number;
  motivo: MotivoTercero;
  antiguedadDias: number | null;
  ultimaOperacion: string | null;
  /** Ruta del estado de cuenta de este tercero. */
  rutaEstadoCuenta: string;
}

export interface ListaTerceros {
  filas: readonly FilaTercero[];
  /** Suma de `montoUsd` a centavos. */
  totalUsd: number;
}

export interface ParTerceros {
  nosDeben: ListaTerceros;
  debemos: ListaTerceros;
  /** Fuentes que no se pudieron leer: las listas NO las incluyen. */
  fuentesFaltantes: readonly OrigenTercero[];
  /** Saldos con número no válido que se descartaron (no se suman). */
  descartados: number;
}

const aCentavos = (n: number): number => Math.round((n + Number.EPSILON) * 100);
const deCentavos = (c: number): number => c / 100;

export const rutaEstadoCuenta = (origen: OrigenTercero, id: string): string =>
  `/${origen === 'cliente' ? 'clientes' : 'proveedores'}/${id}/estado-cuenta`;

function motivoDe(origen: OrigenTercero, saldo: number): MotivoTercero {
  if (origen === 'cliente') return saldo > 0 ? 'factura_pendiente' : 'anticipo_cliente';
  return saldo > 0 ? 'por_pagar' : 'saldo_a_favor';
}

/** Un saldo positivo de cliente o negativo de proveedor es dinero que nos deben. */
const nosDebenSegunSigno = (origen: OrigenTercero, saldo: number): boolean => (origen === 'cliente' ? saldo > 0 : saldo < 0);

function aFila(origen: OrigenTercero, s: SaldoEntidad): FilaTercero {
  return {
    origen,
    id: s.entidadId,
    nombre: s.nombre,
    montoUsd: deCentavos(Math.abs(aCentavos(s.saldo))),
    motivo: motivoDe(origen, s.saldo),
    antiguedadDias: s.antiguedadMasVieja ?? null,
    ultimaOperacion: s.ultimaOperacion ?? null,
    rutaEstadoCuenta: rutaEstadoCuenta(origen, s.entidadId),
  };
}

const porMontoDesc = (a: FilaTercero, b: FilaTercero): number => b.montoUsd - a.montoUsd || a.nombre.localeCompare(b.nombre, 'es');

function aLista(filas: FilaTercero[]): ListaTerceros {
  const ordenadas = [...filas].sort(porMontoDesc);
  return { filas: ordenadas, totalUsd: deCentavos(ordenadas.reduce((acc, f) => acc + aCentavos(f.montoUsd), 0)) };
}

interface Reparto {
  nosDeben: FilaTercero[];
  debemos: FilaTercero[];
  descartados: number;
}

function repartir(origen: OrigenTercero, resp: RespuestaSaldos | null, acc: Reparto): void {
  if (!resp) return;
  for (const s of resp.saldos) {
    if (!Number.isFinite(s.saldo)) { acc.descartados += 1; continue; }
    if (Math.abs(s.saldo) < UMBRAL_SALDO_USD) continue;
    (nosDebenSegunSigno(origen, s.saldo) ? acc.nosDeben : acc.debemos).push(aFila(origen, s));
  }
}

/** Reparte los saldos en "nos deben" y "debemos". Una respuesta ausente (sin permiso, error o cargando) cuenta como
 *  fuente faltante: sus terceros no entran y quien muestre el total debe avisarlo. */
export function construirTerceros(entrada: { proveedores: RespuestaSaldos | null; clientes: RespuestaSaldos | null }): ParTerceros {
  const acc: Reparto = { nosDeben: [], debemos: [], descartados: 0 };
  repartir('cliente', entrada.clientes, acc);
  repartir('proveedor', entrada.proveedores, acc);
  const fuentesFaltantes: OrigenTercero[] = [];
  if (!entrada.clientes) fuentesFaltantes.push('cliente');
  if (!entrada.proveedores) fuentesFaltantes.push('proveedor');
  return { nosDeben: aLista(acc.nosDeben), debemos: aLista(acc.debemos), fuentesFaltantes, descartados: acc.descartados };
}

/** Primeras `n` filas (n inválido o negativo = ninguna) y cuántas quedan fuera. */
export function tomarTop(lista: ListaTerceros, n: number): { visibles: readonly FilaTercero[]; ocultas: number } {
  const limite = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return { visibles: lista.filas.slice(0, limite), ocultas: Math.max(0, lista.filas.length - limite) };
}
