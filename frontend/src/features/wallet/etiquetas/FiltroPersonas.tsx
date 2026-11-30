import { useState } from 'react';
import { useAuth } from '../../../hooks/use-auth-context';
import SelectorPersonaDialogo, { type OpcionFija } from './SelectorPersonaDialogo';
import { useCatalogoPersonas, useRecientesPersonas } from './useCatalogoPersonas';
import {
  FILTRO_NO_APLICA, FILTRO_SIN_IDENTIFICAR, TEXTO_SIN_IDENTIFICAR, alternarValorPersonas, resumenFiltroPersonas,
} from './etiquetas-logica';

interface Props {
  /** Valores del filtro: ids de personas más "sin" y "noaplica". */
  valores: readonly string[];
  onCambiar: (valores: string[]) => void;
}

const FOCO = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';

/**
 * Fila "Personas y entidades" del diálogo de filtros de Registros: elegir varias personas del catálogo cerrado, más las opciones
 * "Sin identificar" y "No aplica". Muestra tanto lo que coincide como principal o como segunda persona del movimiento.
 * Si las etiquetas no están disponibles (migración pendiente, sin permiso) la fila no aparece, salvo que ya haya un filtro puesto.
 */
function FiltroPersonas({ valores, onCambiar }: Props) {
  const { usuario } = useAuth();
  const [abierto, setAbierto] = useState(false);
  const catalogo = useCatalogoPersonas(false, true);
  const { recientesIds } = useRecientesPersonas(usuario?.id);
  if (catalogo.fallo && valores.length === 0) return null;
  const nombres = new Map(catalogo.entidades.map(e => [e.id, e.nombre] as const));
  const opciones: readonly OpcionFija[] = [
    { valor: FILTRO_SIN_IDENTIFICAR, etiqueta: TEXTO_SIN_IDENTIFICAR, descripcion: 'Movimientos que aún no tienen persona', marcada: valores.includes(FILTRO_SIN_IDENTIFICAR) },
    { valor: FILTRO_NO_APLICA, etiqueta: 'No aplica', descripcion: 'Movimientos marcados sin persona', marcada: valores.includes(FILTRO_NO_APLICA) },
  ];
  return (
    <div>
      <span className="block text-sm font-medium text-text-primary">Personas y entidades</span>
      <div className="mt-1 flex items-center gap-2">
        <button
          type="button" onClick={() => setAbierto(true)} aria-haspopup="dialog"
          className={`min-h-[44px] flex-1 truncate rounded-lg border border-border bg-surface px-3 py-2 text-left text-sm text-text-primary ${FOCO}`}
        >
          {resumenFiltroPersonas(valores, nombres)}
        </button>
        {valores.length > 0 && (
          <button type="button" onClick={() => onCambiar([])} className={`min-h-[44px] rounded-lg px-3 text-sm font-medium text-text-secondary hover:bg-surface-hover ${FOCO}`}>Quitar</button>
        )}
      </div>
      {abierto && (
        <SelectorPersonaDialogo
          titulo="Filtrar por persona" modo="varias" entidades={catalogo.entidades} cargando={catalogo.cargando} fallo={catalogo.fallo}
          onReintentar={catalogo.recargar} recientesIds={recientesIds} seleccionadas={new Set(valores)} opcionesFijas={opciones}
          puedeAgregar={usuario?.rol === 'superadmin' || usuario?.rol === 'administracion'}
          onElegir={e => onCambiar(alternarValorPersonas(valores, e.id))}
          onElegirFija={v => onCambiar(alternarValorPersonas(valores, v))}
          onCerrar={() => setAbierto(false)}
        />
      )}
    </div>
  );
}

export default FiltroPersonas;
