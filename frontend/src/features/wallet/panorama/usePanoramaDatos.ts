import type { RespuestaSaldos } from '@shared/types/saldos.js';
import { useDashboardCarga, type EstadoBloque } from '../../dashboard/useDashboardCarga';
import { listarSaldosClientes, listarSaldosProveedores } from '../../../services/saldos-service';
import {
  cargarCambistasPanorama, cargarCostosPanorama, cargarCuentasPanorama, cargarInversiones,
} from '../../../services/panorama-service';
import { useTasasUsd } from '../../cochinito/useTasasUsd';
import type { PermisosPanorama } from './panorama-permisos';

export type EstadoCarga<T> = EstadoBloque<T> & { recargar: () => void };

/** Cada fuente del Panorama carga SOLA: un permiso faltante o un error en una no tumba a las demás.
 *  Lo pesado (terceros, inventario) espera a que las cuentas hayan respondido para no competir con lo primero que se ve. */
export function usePanoramaDatos(permisos: PermisosPanorama) {
  const cajas = useDashboardCarga({ permitido: permisos.cajas, cargar: cargarCuentasPanorama });
  const pesadoListo = cajas.estado !== 'cargando';
  const proveedores = useDashboardCarga<RespuestaSaldos>({ permitido: permisos.proveedores, habilitado: pesadoListo, cargar: listarSaldosProveedores });
  const clientes = useDashboardCarga<RespuestaSaldos>({ permitido: permisos.clientes, habilitado: pesadoListo, cargar: listarSaldosClientes });
  const inventario = useDashboardCarga({ permitido: permisos.inventario, habilitado: pesadoListo, cargar: cargarCostosPanorama });
  const mesa = useDashboardCarga({ permitido: permisos.mesa, cargar: cargarCambistasPanorama });
  const inversiones = useDashboardCarga({ permitido: permisos.inversiones, cargar: cargarInversiones });
  const tasas = useTasasUsd(permisos.cajas);

  return { cajas, proveedores, clientes, inventario, mesa, inversiones, tasas };
}

export type DatosPanorama = ReturnType<typeof usePanoramaDatos>;
