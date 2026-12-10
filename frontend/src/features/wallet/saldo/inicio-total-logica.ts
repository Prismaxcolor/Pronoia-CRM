/** Total del Inicio con terceros (INI-24) en forma de vista: qué cifra mostrar y con qué rótulo. Lógica pura. TOCA DINERO (lectura).
 *
 *  Reglas:
 *   - Con cuentas elegidas (selección global) el total es SOLO de esas cuentas: los terceros no son cuentas y no entran.
 *   - Sin permiso para ver proveedores ni clientes: solo cajas, sin mensaje de error (no es un fallo).
 *   - Mientras cargan los terceros o si una fuente permitida falla NO se muestra un total parcial: se muestran las cajas y el motivo.
 *   - Nunca se duplica: total con terceros = cajas + terceros, cada uno una sola vez, sumados a centavos. */

import { mensajeFuenteFallida, totalConTerceros } from '../wallet-terceros-cuentas';
import type { OrigenTercero } from '../panorama/panorama-terceros';

export type EstadoTotalInicio = 'solo-cajas' | 'cargando' | 'error' | 'con-terceros';

export interface EntradaTotalInicio {
  /** Total en USD de las cuentas propias de la base mostrada (ya calculado con `totalEnUsd`). */
  cajasUsd: number;
  /** Hay cuentas elegidas en la selección global. */
  hayCuentasSeleccionadas: boolean;
  permisos: { proveedores: boolean; clientes: boolean };
  terceros: { totalUsd: number; cargando: boolean; fuentesConError: readonly OrigenTercero[] };
}

export interface TotalInicioVista {
  estado: EstadoTotalInicio;
  cajasUsd: number;
  /** Solo con estado 'con-terceros'. */
  tercerosUsd: number | null;
  /** Cifra grande: con terceros si se puede; si no, las cajas. */
  totalUsd: number;
  /** "Clientes y proveedores", "Clientes" o "Proveedores" según los permisos; null sin permisos. */
  etiquetaTerceros: string | null;
  /** Texto de error o de carga para mostrar bajo el total; null si no hay nada que decir. */
  nota: string | null;
}

export function etiquetaTerceros(p: EntradaTotalInicio['permisos']): string | null {
  if (p.clientes && p.proveedores) return 'Clientes y proveedores';
  if (p.clientes) return 'Clientes';
  return p.proveedores ? 'Proveedores' : null;
}

const redondear2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

function soloCajas(e: EntradaTotalInicio, estado: EstadoTotalInicio, nota: string | null): TotalInicioVista {
  const cajasUsd = redondear2(e.cajasUsd);
  return { estado, cajasUsd, tercerosUsd: null, totalUsd: cajasUsd, etiquetaTerceros: etiquetaTerceros(e.permisos), nota };
}

export function totalInicioVista(e: EntradaTotalInicio): TotalInicioVista {
  const etiqueta = etiquetaTerceros(e.permisos);
  if (e.hayCuentasSeleccionadas || etiqueta === null) return { ...soloCajas(e, 'solo-cajas', null), etiquetaTerceros: null };
  if (e.terceros.fuentesConError.length > 0) {
    const nota = e.terceros.fuentesConError.map(mensajeFuenteFallida).join(' ');
    return soloCajas(e, 'error', `${nota} El total no incluye terceros.`);
  }
  if (e.terceros.cargando) return soloCajas(e, 'cargando', 'Sumando los saldos de terceros…');
  const tercerosUsd = redondear2(e.terceros.totalUsd);
  return {
    estado: 'con-terceros',
    cajasUsd: redondear2(e.cajasUsd),
    tercerosUsd,
    totalUsd: totalConTerceros(e.cajasUsd, tercerosUsd),
    etiquetaTerceros: etiqueta,
    nota: null,
  };
}
