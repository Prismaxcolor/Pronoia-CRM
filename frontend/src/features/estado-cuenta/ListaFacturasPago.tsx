import { fmt } from './pago-cobro-formato';
import type { FacturaPendiente } from './pago-cobro-aplicacion';

interface Props {
  facturas: FacturaPendiente[];
  seleccionadas: readonly string[];
  onToggle: (id: string) => void;
}

function ListaFacturasPago({ facturas, seleccionadas, onToggle }: Props) {
  return (
    <div role="group" aria-label="Facturas pendientes">
      <p className="mb-1 text-xs font-medium text-text-secondary">Facturas pendientes</p>
      {facturas.length === 0 ? <p className="text-xs text-text-muted">No hay facturas pendientes.</p> : (
        <div className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border">
          {facturas.map(factura => (
            <label key={factura.id} className="flex min-h-11 cursor-pointer items-center gap-2 px-3 py-2 hover:bg-surface-alt">
              <input type="checkbox" checked={seleccionadas.includes(factura.id)} onChange={() => onToggle(factura.id)}
                className="h-4 w-4 shrink-0 accent-brand-600" />
              <span className="flex-1 text-sm text-text-primary">{factura.referencia ?? factura.id.slice(0, 8)}</span>
              <span className="shrink-0 text-xs text-text-secondary">{fmt(factura.montoUsd)} USD</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export default ListaFacturasPago;
