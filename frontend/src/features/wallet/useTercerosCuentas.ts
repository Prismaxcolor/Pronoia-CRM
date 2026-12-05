import { useMemo } from 'react';
import type { RespuestaSaldos } from '@shared/types/saldos.js';
import { useAuth } from '../../hooks/use-auth-context';
import { useDashboardCarga } from '../dashboard/useDashboardCarga';
import { listarSaldosClientes, listarSaldosProveedores } from '../../services/saldos-service';
import { construirCuentasTerceros, type CuentasTerceros } from './wallet-terceros-cuentas';

export interface TercerosCuentas extends CuentasTerceros {
  cargando: boolean;
  /** Fuentes que fallaron al leerse (no incluye las que simplemente no se pueden ver por permisos). */
  fuentesConError: readonly ('cliente' | 'proveedor')[];
  recargar: () => void;
}

/**
 * Terceros (proveedores y clientes) como cuentas de solo lectura, con sus saldos del estado de cuenta (INI-24).
 * Cada fuente exige su propio permiso (proveedores:ver, clientes:ver): sin él no se pide ni se muestra nada.
 * Punto de integración para Inicio: `totalUsd` es la parte de terceros del saldo total; ver `totalConTerceros`.
 */
export function useTercerosCuentas(habilitado = true): TercerosCuentas {
  const { tienePermiso } = useAuth();
  const proveedores = useDashboardCarga<RespuestaSaldos>({ permitido: habilitado && tienePermiso('proveedores', 'ver'), cargar: listarSaldosProveedores });
  const clientes = useDashboardCarga<RespuestaSaldos>({ permitido: habilitado && tienePermiso('clientes', 'ver'), cargar: listarSaldosClientes });
  const datos = useMemo(() => construirCuentasTerceros({
    proveedores: proveedores.estado === 'listo' ? proveedores.dato : null,
    clientes: clientes.estado === 'listo' ? clientes.dato : null,
  }), [proveedores, clientes]);
  const fuentesConError: ('cliente' | 'proveedor')[] = [];
  if (clientes.estado === 'error') fuentesConError.push('cliente');
  if (proveedores.estado === 'error') fuentesConError.push('proveedor');
  return {
    ...datos,
    cargando: proveedores.estado === 'cargando' || clientes.estado === 'cargando',
    fuentesConError,
    recargar: () => { proveedores.recargar(); clientes.recargar(); },
  };
}
