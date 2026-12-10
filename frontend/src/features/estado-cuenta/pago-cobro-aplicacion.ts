import type { EstadoCuenta } from '../../services/estado-cuenta-service';
import type { ItemPagoMultiple } from '../../services/pago-service';

export type ModoPagoCobro = 'todo' | 'parcial' | 'adelanto';
export interface FacturaPendiente {
  id: string;
  referencia: string | null;
  montoUsd: number;
}

export const centavos = (monto: number) => Math.round(monto * 100);

export function documentosParaPagar(cuenta: EstadoCuenta | null) {
  const facturas: FacturaPendiente[] = [];
  const cargos: ItemPagoMultiple[] = [];
  const creditos: ItemPagoMultiple[] = [];
  for (const entrada of cuenta?.entradas ?? []) {
    const pendiente = entrada.facturaPendiente ?? 0;
    if (entrada.tipo === 'factura' && entrada.facturaId && pendiente > 0) {
      facturas.push({ id: entrada.facturaId, referencia: entrada.referencia, montoUsd: pendiente });
      cargos.push({ tipo: 'factura', id: entrada.facturaId, montoUsd: pendiente });
    }
    const notaDisponible = entrada.notaDisponible ?? 0;
    if (entrada.notaId && !entrada.anulada && !entrada.pagada && notaDisponible > 0) {
      if (entrada.tipo === 'nota_debito') cargos.push({ tipo: 'nota_debito', id: entrada.notaId, montoUsd: notaDisponible });
      if (entrada.tipo === 'nota_credito') creditos.push({ tipo: 'nota_credito', id: entrada.notaId, montoUsd: notaDisponible });
    }
    const adelantoDisponible = entrada.adelantoDisponible ?? 0;
    if (entrada.tipo === 'adelanto' && entrada.pagoId && adelantoDisponible > 0) {
      creditos.push({ tipo: 'adelanto', id: entrada.pagoId, montoUsd: adelantoDisponible });
    }
  }
  return { facturas, cargos, creditos };
}

function aplicarHasta(documentos: readonly ItemPagoMultiple[], limite: number) {
  const items: ItemPagoMultiple[] = [];
  let disponible = limite;
  for (const documento of documentos) {
    if (disponible <= 0) break;
    const monto = Math.min(disponible, centavos(documento.montoUsd));
    if (monto > 0) items.push({ ...documento, montoUsd: monto / 100 });
    disponible -= monto;
  }
  return { items, aplicado: limite - disponible };
}

const itemFactura = ({ id, montoUsd }: Pick<FacturaPendiente, 'id' | 'montoUsd'>): ItemPagoMultiple => ({ tipo: 'factura', id, montoUsd });

export function prepararAdelantos(facturas: readonly FacturaPendiente[], creditos: readonly ItemPagoMultiple[]) {
  const deuda = facturas.reduce((suma, f) => suma + centavos(f.montoUsd), 0);
  const adelantos = aplicarHasta(creditos.filter(c => c.tipo === 'adelanto'), deuda);
  const cubierta = aplicarHasta(facturas.map(itemFactura), adelantos.aplicado);
  const porFactura = new Map(cubierta.items.map(f => [f.id, centavos(f.montoUsd)]));
  const pendientes = facturas.map(f => ({
    ...f, montoUsd: (centavos(f.montoUsd) - (porFactura.get(f.id) ?? 0)) / 100,
  })).filter(f => f.montoUsd > 0);
  return { pendientes, porFactura, adelantos: adelantos.items, total: adelantos.aplicado / 100 };
}

export function aplicarParcialPorFactura(
  montoUsd: number,
  facturas: readonly FacturaPendiente[],
  cruce: ReturnType<typeof prepararAdelantos>,
): ItemPagoMultiple[] {
  const efectivo = aplicarHasta(facturas.map(itemFactura), centavos(montoUsd));
  const aplicaciones = new Map(cruce.porFactura);
  for (const item of efectivo.items) {
    aplicaciones.set(item.id, (aplicaciones.get(item.id) ?? 0) + centavos(item.montoUsd));
  }
  return [
    ...Array.from(aplicaciones, ([id, monto]) => itemFactura({ id, montoUsd: monto / 100 })),
    ...cruce.adelantos,
  ];
}

export function aplicarPagoAlaCuenta(
  montoUsd: number, cargos: readonly ItemPagoMultiple[], creditos: readonly ItemPagoMultiple[],
): ItemPagoMultiple[] {
  const efectivo = centavos(montoUsd);
  const cargosDisponibles = cargos.reduce((total, cargo) => total + centavos(cargo.montoUsd), 0);
  const aplicacionCreditos = aplicarHasta(creditos, Math.max(0, cargosDisponibles - efectivo));
  const aplicacionCargos = aplicarHasta(cargos, efectivo + aplicacionCreditos.aplicado);
  return [...aplicacionCargos.items, ...aplicacionCreditos.items];
}

/** Wallet separa aplicaciones y anticipos o adelantos y descarta tramos de un centavo. */
export function cajaCuadraConPago(
  montoUsd: number, bancas: readonly { montoUsd: number }[], items: readonly ItemPagoMultiple[],
): boolean {
  if (bancas.reduce((total, banca) => total + centavos(banca.montoUsd), 0) !== centavos(montoUsd)) return false;
  let porAplicar = items.reduce((total, item) =>
    total + centavos(item.montoUsd) * (item.tipo === 'factura' || item.tipo === 'nota_debito' ? 1 : -1), 0);
  if (porAplicar === 1) return false;
  for (const banca of bancas) {
    const monto = centavos(banca.montoUsd);
    const pago = Math.min(porAplicar, monto);
    if (pago === 1 || monto - pago === 1) return false;
    porAplicar -= pago;
  }
  return porAplicar === 0;
}
