/** Textos y tonos de una fila de Registros (lógica pura). Se prueba en backend/tests/wallet-registros-texto.test.ts. */

import type { Movimiento } from '@shared/types/index.js';
import type { Tono } from '../../../lib/paleta';
import { etiquetaEstadoMesa } from '../../cochinito/detalle-movimiento';
import { formatearMonto } from '../wallet-grupos';
import type { FilaVirtual } from './registros-patas';
import { tituloMovimiento, type TonoMonto } from './registros-logica';

export const TEXTO_PENDIENTE = 'Pendiente';

/** Monto de la fila: solo lo negativo lleva signo (como la app: los ingresos y la pata entrante van SIN "+"; el color los
 *  distingue); "Pendiente" (mesa en proceso) o "—" (no se conoce). */
export function textoMontoFila(f: Pick<FilaVirtual, 'monto' | 'moneda' | 'estadoCobro'>): string {
  if (f.estadoCobro === 'pendiente') return TEXTO_PENDIENTE;
  if (f.monto == null) return '—';
  return formatearMonto(f.monto, f.moneda);
}

/** "Falta cobrar Bs 2.900,00" en las patas destino de una mesa en proceso o parcial; null en cualquier otra. */
export function textoFaltaCobrar(f: Pick<FilaVirtual, 'faltaCobrar' | 'moneda' | 'estadoCobro'>): string | null {
  if (f.estadoCobro === 'normal' || f.faltaCobrar == null) return null;
  return `Falta cobrar ${formatearMonto(f.faltaCobrar, f.moneda)}`;
}

/** Texto solo para lector de pantalla: como los ingresos van sin "+", dice si el monto es "ingreso" o "gasto". Las transferencias
 *  (ya llevan "enviada"/"recibida"), lo pendiente, lo desconocido y lo que vale cero no llevan sentido. */
export function sentidoDeMonto(f: Pick<FilaVirtual, 'monto' | 'pata' | 'estadoCobro'>): 'ingreso' | 'gasto' | null {
  if (f.pata !== 'unica' || f.estadoCobro === 'pendiente' || f.monto == null || f.monto === 0) return null;
  return f.monto > 0 ? 'ingreso' : 'gasto';
}

export function tonoDeFila(f: Pick<FilaVirtual, 'monto' | 'estadoCobro' | 'movimiento'>): TonoMonto {
  if (f.movimiento.anulado || f.estadoCobro === 'pendiente' || f.monto == null || f.monto === 0) return 'neutro';
  return f.monto > 0 ? 'positivo' : 'negativo';
}

export interface EstadoVisible { texto: string; tono: Tono }

/** Insignia de estado con texto: Anulado, En proceso, Cobro parcial o Completada (mesa). Una fila normal vigente no lleva. */
export function estadoVisible(m: Pick<Movimiento, 'anulado' | 'mesaCambistaId' | 'mesaEstado'>): EstadoVisible | null {
  if (m.anulado) return { texto: 'Anulado', tono: 'peligro' };
  const mesa = etiquetaEstadoMesa(m);
  if (mesa === 'Completada') return { texto: mesa, tono: 'exito' };
  return mesa ? { texto: mesa, tono: 'aviso' } : null;
}

export interface TerceroFila { rol: 'Proveedor' | 'Cliente'; texto: string; tono: Tono }

/** Chip del tercero: color por rol (proveedor / cliente) y siempre con texto. */
export function terceroDeFila(m: Pick<Movimiento, 'proveedorId' | 'clienteId'>, nombre: string | null): TerceroFila | null {
  const rol = m.proveedorId ? 'Proveedor' : m.clienteId ? 'Cliente' : null;
  if (!rol) return null;
  return { rol, texto: nombre ? `${rol}: ${nombre}` : rol, tono: rol === 'Proveedor' ? 'info' : 'marca' };
}

/** Título de la fila: como la app, las dos patas de una transferencia dicen "Transferir, retirar"; el resto, la categoría. */
export function tituloDeFila(f: Pick<FilaVirtual, 'pata' | 'movimiento'>, nombreCategoria: string | null): string {
  return tituloMovimiento(f.movimiento, nombreCategoria);
}

/** Texto solo para lector de pantalla: el título es igual en las dos patas, esto dice cuál es ("enviada" / "recibida"). */
export function sentidoDePata(pata: FilaVirtual['pata']): string | null {
  return pata === 'origen' ? 'enviada' : pata === 'destino' ? 'recibida' : null;
}
