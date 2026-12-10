import type { Movimiento } from '@shared/types/index.js';
import type { RespuestaMasiva } from '@shared/types/movimientos-masivo.js';
import { textoLibreSegunPrivacidad } from './registros-privacidad';
import { enmascararNumeros, textoConteo } from './registros-seleccion-multiple';

interface Props {
  informe: RespuestaMasiva;
  movimientos: ReadonlyMap<string, Movimiento>;
  verbo: string;
  ocultarCantidades: boolean;
  onListo: () => void;
}

/** Resultado de un lote, por registro: cuántos se aplicaron y, de los rechazados, cuál fue y por qué. */
function InformeLoteMasivo({ informe, movimientos, verbo, ocultarCantidades, onListo }: Props) {
  const rechazados = informe.resultados.filter(r => r.estado === 'rechazado');
  return (
    <div className="space-y-3 p-5">
      <p role="status" className="text-sm font-medium text-text-primary">
        {informe.aplicados === 0 ? `No se ${verbo} ningún registro.` : `Se ${verbo} ${textoConteo(informe.aplicados)} de ${informe.solicitados}.`}
      </p>
      {informe.advertencia && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">{informe.advertencia}</p>}
      {rechazados.length > 0 && (
        <div>
          <p className="mb-1 text-sm font-medium text-text-primary">No se pudieron cambiar ({rechazados.length}):</p>
          <ul className="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-border bg-surface-alt p-3 text-sm">
            {rechazados.map(r => {
              const m = movimientos.get(r.id);
              const nombre = m ? textoLibreSegunPrivacidad(m.descripcion || 'Movimiento sin concepto', ocultarCantidades) : 'Registro';
              return (
                <li key={r.id}>
                  <span className="font-medium text-text-primary">{nombre}</span>{m && <span className="text-text-muted"> · {m.fecha.slice(0, 10)}</span>}
                  <span className="block text-xs text-text-secondary">{ocultarCantidades && r.motivo ? enmascararNumeros(r.motivo) : r.motivo}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <button type="button" onClick={onListo} className="w-full rounded-lg bg-brand-600 py-2.5 text-sm font-medium text-white hover:bg-brand-700">Listo</button>
    </div>
  );
}

export default InformeLoteMasivo;
