import { apiFetch, ApiError } from './api-client';
import { leerGet } from './lectura-service';
import type { CategoriaDeNota } from '@shared/types/index.js';

export type TipoEntidad = 'proveedor' | 'cliente';

export interface EntradaEstadoCuenta {
  /** Instante (timestamptz ISO) de registro, para mostrar la hora junto a `fecha`. */
  instante?: string | null;
  fecha: string;
  tipo: 'factura' | 'pago' | 'adelanto' | 'nota_credito' | 'nota_debito';
  descripcion: string;
  /** Correlativo formateado (C-0001, PG-0007, AD-0003, NC-0004...). */
  referencia: string | null;
  /** Texto libre que el usuario tipeó a mano, aparte del correlativo. */
  referenciaExterna?: string | null;
  cargo: number;
  abono: number;
  /** Solo notas: id para poder anularla. Ausente para facturas/pagos. */
  notaId?: string;
  /** Solo notas: fue anulada (queda en historial; cargo/abono = 0, no afecta el saldo). */
  anulada?: boolean;
  /** Solo notas anuladas: monto original, para mostrarlo tachado. */
  montoAnulado?: number;
  /** Solo notas: ya se aplicó COMPLETA en pagos/cobros (una aplicada solo en parte sigue en false). */
  pagada?: boolean;
  /** Solo notas vigentes: monto (USD) ya aplicado a pagos/cobros (dato interno: decide si se puede anular). */
  notaAplicada?: number;
  /** Solo notas vigentes: lo que le queda por aplicar (monto - notaAplicada); 0 si ya está pagada. */
  notaDisponible?: number;
  /** Solo facturas: id para abrir el detalle. Ausente para pagos/notas. */
  facturaId?: string;
  /** USD pendiente de aplicación en una factura. */
  facturaPendiente?: number;
  /** Solo pagos/adelantos: id para abrir el comprobante imprimible. Ausente para facturas/notas. */
  pagoId?: string;
  /** Solo adelantos: cuánto ya se aplicó a facturas (dato interno de saldos; no se muestra en el estado de cuenta). */
  adelantoAplicado?: number;
  /** Solo adelantos: lo que sigue disponible. */
  adelantoDisponible?: number;
  /** Solo notas: id de la factura de compra a la que está asociada, ya resuelto. */
  facturaAsociadaId?: string | null;
  /** Solo notas: código de esa factura (C-0007). */
  facturaAsociadaCodigo?: string | null;
  /** Solo pagos/cobros/adelantos con imagen registrada: URLs de sus comprobantes. Ausente si no tiene. */
  comprobantes?: string[];
  /** Solo notas: categoría del Wallet (nombre, color, imagen); ausente si no tiene. */
  categoria?: CategoriaDeNota | null;
}

export interface EstadoCuenta {
  entidad: { id: string; tipo: TipoEntidad; nombre: string; imagenUrl?: string | null };
  entradas: EntradaEstadoCuenta[];
  /** Del periodo consultado (con rango de fechas, solo lo ocurrido dentro del rango). */
  totales: { facturado: number; pagado: number; saldo: number };
  /** Saldo real de hoy de toda la cuenta, sin importar el rango consultado. */
  saldoActual: number;
  /** Rango consultado; ausente si se pidió todo el historial. */
  periodo?: { desde: string | null; hasta: string | null };
  datosCruceIncompletos?: true;
}

/** Consulta el historial completo sin usar la caché para iniciar un pago. */
export function obtenerCuentaParaPago(tipo: TipoEntidad, id: string): Promise<EstadoCuenta> {
  const base = tipo === 'proveedor' ? '/api/proveedores' : '/api/clientes';
  return apiFetch<EstadoCuenta>(`${base}/${id}/estado-cuenta`);
}

/** Manda el estado de cuenta (PDF, versión externa) al Telegram de la entidad. Devuelve el mensaje de error si no se pudo. */
export async function enviarEstadoCuentaTelegram(tipo: TipoEntidad, id: string): Promise<{ ok: true } | { error: string }> {
  const base = tipo === 'proveedor' ? '/api/proveedores' : '/api/clientes';
  try {
    await apiFetch<{ ok: true }>(`${base}/${id}/estado-cuenta/enviar-telegram`, { method: 'POST' });
    return { ok: true };
  } catch (err) {
    return { error: err instanceof ApiError ? err.message : 'No se pudo enviar el estado de cuenta.' };
  }
}

/**
 * Estado de cuenta de un proveedor o cliente. La única diferencia entre ambos
 * es el endpoint base; la pantalla es la misma.
 */
export async function obtenerEstadoCuenta(
  tipo: TipoEntidad,
  id: string,
  desde?: string,
  hasta?: string
): Promise<EstadoCuenta | null> {
  const base = tipo === 'proveedor' ? '/api/proveedores' : '/api/clientes';
  const params = new URLSearchParams();
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  const qs = params.toString();
  try {
    return await leerGet<EstadoCuenta>(`${base}/${id}/estado-cuenta${qs ? `?${qs}` : ''}`);
  } catch {
    return null;
  }
}
