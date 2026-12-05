import type { RespuestaSaldos } from '@shared/types/saldos.js';
import type { CambistaConSaldo } from '@shared/types/mesa-cambio.js';
import type { Trabajador } from '@shared/types/nomina.js';
import type { TicketPesaje } from '@shared/types/index.js';
import type { FacturaCV } from '../../services/factura-cv-service';
import type { ResumenInventario } from '../../services/inventario-resumen-service';
import type { MetricaCompraLinea } from '../../services/metricas-service';
import type { BancaMinima } from '../../lib/dashboard-kpis';
import { saldosPorMoneda } from '../../lib/dashboard-kpis';
import { resumirFacturas } from '../../lib/facturas-kpis';
import { leerInforme } from '../../services/api-client';
import { totalesMesa } from '../mesa-cambio/mesa-cambio-lista';

export type TipoInforme = 'inicio' | 'compras' | 'ventas' | 'materiales' | 'inventario' | 'caja' | 'proveedores' | 'clientes' | 'merma' | 'mesa' | 'nomina' | 'pesaje';
export type Indicador = { id: string; titulo: string; valor: number; unidad: 'USD' | 'Bs' | 'kg' | '' };
export type InformeOperacion = {
  indicadores: Indicador[];
  facturas?: FacturaCV[];
  materiales?: { nombre: string; kg: number; costo: number }[];
  lineasCompra?: MetricaCompraLinea[];
};

export function tipoInforme(ruta: string, seccion: string | null): TipoInforme | null {
  if (ruta === '/') return 'inicio';
  if (ruta === '/metricas') return seccion === 'inventario' ? 'inventario' : 'materiales';
  if (ruta === '/compras') return 'compras';
  if (ruta === '/ventas') return 'ventas';
  if (ruta === '/inventario' || ruta === '/inventario-legacy') return 'inventario';
  if (['/wallet', '/wallet/cuentas', '/wallet/estadisticas', '/cochinito', '/cochinito/reportes', '/wallet/reportes'].includes(ruta)) return 'caja';
  if (ruta === '/proveedores') return 'proveedores';
  if (ruta === '/clientes') return 'clientes';
  if (ruta === '/transformaciones' || ruta === '/transformaciones/merma') return 'merma';
  if (ruta === '/mesa-cambio') return 'mesa';
  if (ruta === '/nomina') return 'nomina';
  if (ruta === '/pesaje') return 'pesaje';
  return null;
}

export async function cargarInforme(tipo: TipoInforme, token: string | null, desde: string, hasta: string): Promise<InformeOperacion> {
  const rango = new URLSearchParams({ desde, hasta });
  const indicador = (id: string, titulo: string, valor: number, unidad: Indicador['unidad']): Indicador => ({ id, titulo, valor, unidad });
  const compras = () => leerInforme<{ lineas: MetricaCompraLinea[] }>(`/api/metricas/compras?${rango}`, token);
  if (tipo === 'mesa') {
    const { cambistas } = await leerInforme<{ cambistas: CambistaConSaldo[] }>('/api/mesa-cambio/cambistas', token);
    const t = totalesMesa(cambistas.filter(c => c.activo));
    return { indicadores: [indicador('cobrar', 'Por cobrar', t.porCobrar, 'USD'), indicador('pagar', 'Por pagar', t.seLesDebe, 'USD')] };
  }
  if (tipo === 'nomina') {
    const { trabajadores } = await leerInforme<{ trabajadores: Trabajador[] }>('/api/nomina/trabajadores', token);
    return { indicadores: [indicador('personal', 'Personal activo', trabajadores.filter(t => t.activo).length, '')] };
  }
  if (tipo === 'pesaje') {
    const [abiertos, listos] = await Promise.all([
      leerInforme<{ tickets: TicketPesaje[] }>('/api/tickets-pesaje?tipo=compra&estado=bruto', token),
      leerInforme<{ tickets: TicketPesaje[] }>('/api/tickets-pesaje?tipo=compra&estado=completo&soloNoFacturados=true', token),
    ]);
    return { indicadores: [
      indicador('abiertos', 'Pesajes de compra por completar', abiertos.tickets.length, ''),
      indicador('listos', 'Pesajes de compra por facturar', listos.tickets.length, ''),
    ] };
  }
  if (tipo === 'merma') {
    const { resumen } = await leerInforme<{ resumen: ResumenInventario }>('/api/inventario/resumen', token);
    if (resumen.parcial) throw new Error('La lectura de mermas está incompleta.');
    const m = resumen.merma.actual;
    return { indicadores: [
      indicador('transformaciones', 'Transformaciones del periodo actual', m.transformaciones, ''),
      indicador('entrada', 'Peso de entrada', m.kgEntrada, 'kg'),
      indicador('salida', 'Merma registrada', m.kgMerma, 'kg'),
    ] };
  }
  if (tipo === 'inventario') {
    const { resumen: r } = await leerInforme<{ resumen: ResumenInventario }>('/api/inventario/resumen', token);
    if (r.parcial) throw new Error('El inventario está incompleto. Vuelve a cargar para comprobar el total.');
    return { indicadores: [
      indicador('stock', 'Existencias', r.totalKg, 'kg'),
      indicador('materiales', 'Materiales sueltos', r.materiales.totalKg, 'kg'),
      indicador('lotes', 'Existencias en lotes', r.lotes.totalKg, 'kg'),
      ...(r.valor ? [
        indicador('costo-materiales', 'Materiales a costo', r.valor.costoMateriales.valorUsd, 'USD'),
        indicador('lotes-venta', 'Valor estimado de los lotes', r.valor.ventaEstimadaLotes.valorUsd, 'USD'),
      ] : []),
    ] };
  }
  if (tipo === 'compras' || tipo === 'ventas') {
    const recurso = tipo === 'compras' ? 'facturas-compra' : 'facturas-venta';
    const { facturas } = await leerInforme<{ facturas: FacturaCV[] }>(`/api/${recurso}?${rango}`, token);
    const r = resumirFacturas(facturas, tipo === 'compras' ? 'compra' : 'venta');
    return { facturas, indicadores: [
      indicador('monto', 'Total facturado', r.total, 'USD'),
      ...(tipo === 'compras' ? [
        indicador('pagado', 'Pagado', r.pagado, 'USD'),
        indicador('pendiente', 'Pendiente de pago', r.pendiente, 'USD'),
      ] : []),
      indicador('documentos', 'Facturas vigentes', r.facturadas, ''),
    ] };
  }
  if (tipo === 'proveedores' || tipo === 'clientes') {
    const { totales: t } = await leerInforme<RespuestaSaldos>(`/api/${tipo}/saldos`, token);
    return { indicadores: [
      indicador('pendiente', tipo === 'proveedores' ? 'Por pagar' : 'Por cobrar', t.porPagar ?? t.porCobrar ?? 0, 'USD'),
      indicador('adelantos', 'Adelantos pendientes de aplicar', t.adelantoDisponible, 'USD'),
      indicador('saldo', 'Saldo neto', t.saldo, 'USD'),
    ] };
  }
  if (tipo === 'materiales') {
    const { lineas } = await compras();
    const materiales = new Map<string, { nombre: string; kg: number; costo: number }>();
    for (const l of lineas) {
      const clave = l.productoId ?? l.nombreProducto;
      const material = materiales.get(clave) ?? { nombre: l.nombreProducto, kg: 0, costo: 0 };
      material.kg += l.kg;
      material.costo += l.costo;
      materiales.set(clave, material);
    }
    return { indicadores: [
      indicador('peso', 'Kilos comprados', lineas.reduce((s, l) => s + l.kg, 0), 'kg'),
      indicador('costo', 'Costo de compra', lineas.reduce((s, l) => s + l.costo, 0), 'USD'),
    ], materiales: [...materiales.values()].sort((a, b) => b.kg - a.kg), lineasCompra: lineas };
  }
  const { bancas } = await leerInforme<{ bancas: BancaMinima[] }>('/api/cochinito/bancas', token);
  const moneda = saldosPorMoneda(bancas);
  const indicadores = [
    indicador('usd', 'Saldo de cuentas en USD', moneda.usd, 'USD'),
    indicador('ves', 'Saldo de cuentas en bolívares', moneda.ves, 'Bs'),
  ];
  if (tipo === 'inicio') {
    const [{ lineas }, { totales }] = await Promise.all([compras(), leerInforme<RespuestaSaldos>('/api/proveedores/saldos', token)]);
    indicadores.unshift(
      indicador('peso', 'Kilos comprados', lineas.reduce((s, l) => s + l.kg, 0), 'kg'),
      indicador('pendiente', 'Por pagar a proveedores', totales.porPagar ?? 0, 'USD'),
    );
    return { indicadores, lineasCompra: lineas };
  }
  return { indicadores };
}
