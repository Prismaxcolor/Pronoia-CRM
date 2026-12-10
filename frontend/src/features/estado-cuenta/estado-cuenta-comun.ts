import type { EntradaEstadoCuenta, TipoEntidad } from '../../services/estado-cuenta-service';
import type { Tono } from '../../lib/paleta';

/** Importe con 2 decimales es-VE (sin unidad: las tablas del estado de cuenta ya van en USD). */
export function fmt(n: number): string {
  return n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Rótulos del estado de cuenta simple. El sentido de "entró/salió" depende de la cuenta (decisión de Julio):
 * - Cliente: la factura de venta SALIÓ y el cobro/anticipo del cliente ENTRÓ.
 * - Proveedor (invertido): la factura del proveedor ENTRÓ (nos entra el derecho/mercancía) y el pago/adelanto que le hacemos SALIÓ (sale de nuestra caja).
 * Las notas vigentes suman en el lado de su tipo (débito con las facturas, crédito con los pagos). Los importes no cambian:
 * `cargo` = facturas y `abono` = pagos/adelantos; solo cambia el rótulo.
 */
export interface EtiquetasEntroSalio {
  /** Rótulo corto de lo facturado (columna cargo / tarjeta): "Entró" (proveedor) o "Salió" (cliente). */
  tituloCargo: string;
  /** Rótulo corto de lo pagado (columna abono / tarjeta): "Salió" (proveedor) o "Entró" (cliente). */
  tituloAbono: string;
  colCargo: string;
  colAbono: string;
  ayudaCargo: string;
  ayudaAbono: string;
  /** Qué incluye cada total, para el pie de la impresión. */
  totalCargo: string;
  totalAbono: string;
  /** Texto de ayuda del Saldo, sin depender del sentido entró/salió. */
  ayudaSaldo: string;
}

export function etiquetasEntroSalio(tipo: TipoEntidad): EtiquetasEntroSalio {
  const esProveedor = tipo === 'proveedor';
  const tituloCargo = esProveedor ? 'Entró' : 'Salió';
  const tituloAbono = esProveedor ? 'Salió' : 'Entró';
  const pagos = esProveedor ? 'pagos' : 'cobros';
  return {
    tituloCargo,
    tituloAbono,
    colCargo: `${tituloCargo} (factura)`,
    colAbono: `${tituloAbono} (${esProveedor ? 'pago' : 'cobro'})`,
    ayudaCargo: `Lo que ${tituloCargo.toLowerCase()}, en USD: las facturas (y las notas de débito vigentes). Hace subir el saldo.`,
    ayudaAbono: `Lo que ${tituloAbono.toLowerCase()}, en USD: ${pagos} (y las notas de crédito vigentes). Hace bajar el saldo.`,
    totalCargo: `Total ${tituloCargo.toLowerCase()} (facturas)`,
    totalAbono: `Total ${tituloAbono.toLowerCase()} (${pagos})`,
    ayudaSaldo: 'Lo que queda por pagar o cobrar justo después de ese movimiento, en USD. El saldo cuenta todos los movimientos, aunque filtres por tipo.',
  };
}

export const LABEL_POR_TIPO: Record<EntradaEstadoCuenta['tipo'], string> = {
  factura: 'Factura',
  pago: 'Pago',
  adelanto: 'Adelanto',
  nota_credito: 'Nota crédito',
  nota_debito: 'Nota débito',
};

export function etiquetaMovimiento(tipo: TipoEntidad, movimiento: EntradaEstadoCuenta['tipo']): string {
  if (movimiento === 'pago' || movimiento === 'adelanto') return tipo === 'proveedor' ? 'Pago' : 'Cobro';
  return LABEL_POR_TIPO[movimiento];
}

/** Qué significa cada tipo de movimiento (texto del title de su insignia). */
export const AYUDA_POR_TIPO: Record<EntradaEstadoCuenta['tipo'], string> = {
  factura: 'Factura emitida: hace subir el saldo.',
  pago: 'Pago o cobro de dinero: hace bajar el saldo.',
  adelanto: 'Dinero entregado por adelantado: hace bajar el saldo.',
  nota_credito: 'Ajuste a favor de la cuenta: hace bajar el saldo.',
  nota_debito: 'Ajuste en contra de la cuenta: hace subir el saldo.',
};

/** Una nota vigente que ya se aplicó en parte a pagos/cobros pero todavía tiene saldo por aplicar (no se puede anular). */
export function notaAplicadaEnParte(e: Pick<EntradaEstadoCuenta, 'tipo' | 'anulada' | 'pagada' | 'notaAplicada'>): boolean {
  return (e.tipo === 'nota_credito' || e.tipo === 'nota_debito') && !e.anulada && !e.pagada && (e.notaAplicada ?? 0) > 0.005;
}

/** Tono de la insignia de cada tipo (el texto de la etiqueta es lo que lo distingue; el color solo acompaña). */
export const TONO_POR_TIPO: Record<EntradaEstadoCuenta['tipo'], Tono> = {
  factura: 'aviso',
  pago: 'exito',
  adelanto: 'marca',
  nota_credito: 'info',
  nota_debito: 'neutral',
};

/** Ruta destino del detalle imprimible de una entrada del estado de cuenta,
 *  o null si esa fila no tiene detalle propio. */
export function rutaDetalle(tipo: TipoEntidad, entidadId: string, e: EntradaEstadoCuenta): string | null {
  if (e.tipo === 'factura' && e.facturaId) {
    return `${tipo === 'proveedor' ? '/compras' : '/ventas'}/${e.facturaId}`;
  }
  if ((e.tipo === 'nota_credito' || e.tipo === 'nota_debito') && e.notaId) {
    return `${tipo === 'proveedor' ? '/proveedores' : '/clientes'}/${entidadId}/notas/${e.notaId}`;
  }
  if ((e.tipo === 'pago' || e.tipo === 'adelanto') && e.pagoId) {
    return `${tipo === 'proveedor' ? '/proveedores' : '/clientes'}/${entidadId}/pagos/${e.pagoId}`;
  }
  return null;
}
