import { ArrowLeft, CheckCheck } from 'lucide-react';
import type { EvaluacionSeleccion } from './registros-seleccion-multiple';
import { textoConteo } from './registros-seleccion-multiple';

interface Props {
  cantidad: number;
  evaluacion: EvaluacionSeleccion;
  onSalir: () => void;
  onSeleccionarTodo: () => void;
  onCategoria: () => void;
  onNota: () => void;
  onAnular: () => void;
}

const BOTON = 'inline-flex items-center gap-1.5 rounded-lg border border-w-borde bg-w-tarjeta px-3 py-1.5 text-sm font-medium text-w-texto focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento disabled:opacity-50';

/** Barra de la selección múltiple (REG-47): salir, conteo, "Seleccionar todo" y las acciones masivas. */
function BarraSeleccionRegistros({ cantidad, evaluacion, onSalir, onSeleccionarTodo, onCategoria, onNota, onAnular }: Props) {
  const sinCategoria = evaluacion.categoria.length === 0 || evaluacion.tipoCategoria === 'mixto';
  const motivoCategoria = evaluacion.tipoCategoria === 'mixto' ? 'Elige solo ingresos o solo egresos para cambiar la categoría.' : undefined;
  const sinAnular = evaluacion.anular.length === 0;
  return (
    <div className="mb-3">
      <div role="toolbar" aria-label="Acciones sobre los registros seleccionados" className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onSalir} aria-label="Salir de la selección" className={BOTON}><ArrowLeft size={16} aria-hidden="true" /></button>
        <span role="status" className="mr-auto text-base font-semibold text-w-texto">{textoConteo(cantidad)}<span className="sr-only"> seleccionados</span></span>
        <button type="button" onClick={onSeleccionarTodo} className={BOTON}><CheckCheck size={16} aria-hidden="true" />Seleccionar todo</button>
        <button type="button" onClick={onCategoria} disabled={sinCategoria} title={motivoCategoria} className={BOTON}>Cambiar categoría</button>
        <button type="button" onClick={onNota} disabled={sinAnular} className={BOTON}>Nota</button>
        <button type="button" onClick={onAnular} disabled={sinAnular} className={`${BOTON} !border-red-300 text-red-700`}>Anular</button>
      </div>
      {(evaluacion.motivoSinAnular || evaluacion.motivoSinCategoria || evaluacion.excluidos > 0) && (
        <p className="mt-2 text-xs text-w-texto2">
          {evaluacion.excluidos > 0 && <>{textoConteo(evaluacion.excluidos)} de la selección no admite{evaluacion.excluidos === 1 ? '' : 'n'} cambios (anulados, comisiones, pagos o cuentas sin autorización) y se omite{evaluacion.excluidos === 1 ? '' : 'n'}. </>}
          {evaluacion.motivoSinCategoria} {evaluacion.motivoSinAnular}
        </p>
      )}
    </div>
  );
}

export default BarraSeleccionRegistros;
