/** Cuentas de terceros en la pantalla Cuentas (INI-24, D-01): proveedores y clientes con saldo, de SOLO LECTURA, dentro del
 *  grupo "Otro". Lógica pura (sin React); se prueba en backend/tests/wallet-cuentas-terceros.test.ts. TOCA DINERO (totales).
 *
 *  El saldo sale del estado de cuenta (GET /api/proveedores|clientes/saldos) y se muestra del LADO DE PRONOIA, como la app:
 *   - Cliente  con saldo > 0 (nos debe)   -> positivo.     - Proveedor con saldo > 0 (le debemos) -> NEGATIVO.
 *  No son cuentas reales: no se editan, no reciben movimientos y no se mezclan con el saldo de las cuentas propias. */
import type { RespuestaSaldos } from '@shared/types/saldos.js';
import { UMBRAL_SALDO_USD } from './panorama/panorama-config';
import { rutaEstadoCuenta, type OrigenTercero } from './panorama/panorama-terceros';
import { defGrupoCuentas, type SeccionGrupo } from './wallet-grupos';

export interface CuentaTercero {
  /** Clave única para listas: "cliente:<id>" o "proveedor:<id>". */
  clave: string;
  origen: OrigenTercero;
  id: string;
  nombre: string;
  /** Saldo en USD del lado de Pronoia (puede ser negativo: es dinero que Pronoia debe). */
  saldoUsd: number;
  /** Ruta del estado de cuenta de este tercero. */
  ruta: string;
}

export interface CuentasTerceros {
  cuentas: readonly CuentaTercero[];
  /** Suma de `saldoUsd` a centavos. */
  totalUsd: number;
  /** Fuentes que no se leyeron (sin permiso, error o cargando): sus terceros no entran y el total NO las incluye. */
  fuentesFaltantes: readonly OrigenTercero[];
  /** Saldos con número no válido descartados. */
  descartados: number;
}

const aCentavos = (n: number): number => Math.round((n + Number.EPSILON) * 100);

const ladoPronoia = (origen: OrigenTercero, saldo: number): number => (origen === 'cliente' ? saldo : -saldo);

function desde(origen: OrigenTercero, resp: RespuestaSaldos | null): { filas: CuentaTercero[]; descartados: number } {
  const filas: CuentaTercero[] = [];
  let descartados = 0;
  for (const s of resp?.saldos ?? []) {
    if (!Number.isFinite(s.saldo)) { descartados += 1; continue; }
    if (Math.abs(s.saldo) < UMBRAL_SALDO_USD) continue;
    filas.push({
      clave: `${origen}:${s.entidadId}`,
      origen,
      id: s.entidadId,
      nombre: s.nombre,
      saldoUsd: aCentavos(ladoPronoia(origen, s.saldo)) / 100,
      ruta: rutaEstadoCuenta(origen, s.entidadId),
    });
  }
  return { filas, descartados };
}

/** Une clientes y proveedores como cuentas de solo lectura, ordenadas por nombre. Una respuesta ausente cuenta como fuente faltante. */
export function construirCuentasTerceros(entrada: { proveedores: RespuestaSaldos | null; clientes: RespuestaSaldos | null }): CuentasTerceros {
  const c = desde('cliente', entrada.clientes);
  const p = desde('proveedor', entrada.proveedores);
  const cuentas = [...c.filas, ...p.filas].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.clave.localeCompare(b.clave));
  const fuentesFaltantes: OrigenTercero[] = [];
  if (!entrada.clientes) fuentesFaltantes.push('cliente');
  if (!entrada.proveedores) fuentesFaltantes.push('proveedor');
  return {
    cuentas,
    totalUsd: cuentas.reduce((acc, t) => acc + aCentavos(t.saldoUsd), 0) / 100,
    fuentesFaltantes,
    descartados: c.descartados + p.descartados,
  };
}

/** Agrega el grupo "Otro" (vacío de cuentas propias) cuando hay terceros y ninguna cuenta propia lo creó. No muta la entrada. */
export function asegurarGrupoOtro(secciones: readonly SeccionGrupo[], hayTerceros: boolean): SeccionGrupo[] {
  if (!hayTerceros || secciones.some(s => s.grupo.clave === 'otro')) return [...secciones];
  return [...secciones, { grupo: defGrupoCuentas('otro'), cuentas: [] }];
}

/** Total de Inicio con terceros (INI-24): cuentas propias en USD + saldo de terceros del lado de Pronoia, a centavos. */
export const totalConTerceros = (totalPropiasUsd: number, totalTercerosUsd: number): number =>
  (aCentavos(totalPropiasUsd) + aCentavos(totalTercerosUsd)) / 100;

/** Fuente de terceros que NO se pudo leer por error (distinta de "sin permiso", que no es un fallo). */
export const mensajeFuenteFallida = (origen: OrigenTercero): string =>
  `No se pudieron cargar los saldos de ${origen === 'cliente' ? 'clientes' : 'proveedores'}.`;
