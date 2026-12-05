import type { CostosInventario } from '@shared/types/inventario-pantalla.js';
import { formatearKg } from '../../../lib/formato';
import { MONTO_OCULTO, formatearMonto } from '../wallet-grupos';
import BloquePanorama, { Aviso } from './BloquePanorama';
import { CATEGORIAS_CHATARRA_ELECTRONICA } from './panorama-config';
import { resumirInventario, type GrupoInventario } from './panorama-inventario';
import type { EstadoCarga } from './usePanoramaDatos';

function FilaGrupo({ g, ocultar }: { g: GrupoInventario; ocultar: boolean }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2 text-sm">
      <span className="min-w-0">
        <span className="block truncate text-w-texto">{g.categoria}</span>
        <span className="block text-xs text-w-texto2">
          {formatearKg(g.kg)}{g.kgSinCosto > 0 ? ` · ${formatearKg(g.kgSinCosto)} sin costo cargado` : ''}
        </span>
      </span>
      <span className="shrink-0 font-medium tabular-nums text-w-texto">{ocultar ? MONTO_OCULTO : formatearMonto(g.valorUsd, 'USD')}</span>
    </li>
  );
}

/** Inventario valorizado A COSTO (facturas de compra o costo de referencia), no a precio de venta. */
export default function SeccionInventario({ costos, ocultar }: { costos: EstadoCarga<CostosInventario>; ocultar: boolean }) {
  return (
    <BloquePanorama
      titulo="Inventario valorizado"
      queEstasViendo="Cuánto vale lo que hay en el galpón a costo de compra (kg × costo promedio de las facturas de compra, o el costo de referencia si se cargó). No es precio de venta."
      estado={costos}
    >
      {dato => {
        const r = resumirInventario(dato);
        if (r.estado === 'vacio') return <p className="text-sm text-w-texto2">No hay existencias en el galpón.</p>;
        if (r.estado === 'sinCosto') {
          return <Aviso>Sin costo cargado: hay {formatearKg(r.total.kg)} en existencia pero ningún producto tiene costo en facturas ni de referencia, así que no se puede valorizar.</Aviso>;
        }
        return (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl bg-w-tarjeta p-4">
                <p className="text-xs text-w-texto2">Chatarra electrónica ({CATEGORIAS_CHATARRA_ELECTRONICA.join(', ')})</p>
                <p className="text-2xl font-bold tabular-nums text-w-texto">{ocultar ? MONTO_OCULTO : formatearMonto(r.electronica.valorUsd, 'USD')}</p>
                <p className="text-xs text-w-texto2">{formatearKg(r.electronica.kg)}</p>
              </div>
              <div className="rounded-2xl bg-w-tarjeta p-4">
                <p className="text-xs text-w-texto2">Inventario total a costo</p>
                <p className="text-2xl font-bold tabular-nums text-w-texto">{ocultar ? MONTO_OCULTO : formatearMonto(r.total.valorUsd, 'USD')}</p>
                <p className="text-xs text-w-texto2">{formatearKg(r.total.kg)}</p>
              </div>
            </div>
            {r.estado === 'parcial' && (
              <Aviso>{r.total.productosSinCosto} productos ({formatearKg(r.total.kgSinCosto)}) no tienen costo cargado y no suman: el valor real es mayor.</Aviso>
            )}
            <ul className="divide-y divide-w-borde rounded-2xl bg-w-tarjeta px-4" aria-label="Valor por categoría">
              {r.grupos.map(g => <FilaGrupo key={g.categoria} g={g} ocultar={ocultar} />)}
            </ul>
          </div>
        );
      }}
    </BloquePanorama>
  );
}
