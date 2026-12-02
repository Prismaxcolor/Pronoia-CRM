import SelectLegible from '../../../components/SelectLegible';
import type { Banca } from '@shared/types/index.js';
import PeriodoSelector from '../PeriodoSelector';
import { FiltroCuentas } from '../registros/FiltrosRegistros';
import type { ClavePeriodo, RangoFechas, SeleccionPeriodo, UnidadCalendario } from '../wallet-periodos';
import { OPCIONES_FILTRO_RAPIDO, rapidoDesdeTexto, type FiltroRapidoEst } from './estadisticas-filtros';

interface Props {
  seleccion: SeleccionPeriodo;
  rango: RangoFechas;
  /** Cuentas que se pueden elegir (activas, más las archivadas que ya estén elegidas por la URL). */
  cuentas: readonly Banca[];
  cuentasElegidas: readonly string[];
  rapido: FiltroRapidoEst | undefined;
  onElegirRapido: (clave: ClavePeriodo) => void;
  onElegirRango: (rango: { desde?: string; hasta?: string }) => void;
  onElegirCalendario: (unidad: UnidadCalendario, desplazamiento: number) => void;
  onElegirCuentas: (ids: string[]) => void;
  onElegirFiltro: (valor: FiltroRapidoEst | undefined) => void;
}

const CAMPO = 'rounded-lg border border-w-borde bg-w-tarjeta px-3 py-2 text-sm text-w-texto focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento';

/** La "hoja" de Estadísticas (C§1.2): período, cuentas y filtro rápido. Es una sola y vale para TODAS las pestañas. */
function HojaEstadisticas({ seleccion, rango, cuentas, cuentasElegidas, rapido, onElegirRapido, onElegirRango, onElegirCalendario, onElegirCuentas, onElegirFiltro }: Props) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3" role="group" aria-label="Período, cuentas y filtro de las estadísticas">
      <PeriodoSelector seleccion={seleccion} rangoActual={rango} onElegirRapido={onElegirRapido} onElegirRango={onElegirRango} onElegirCalendario={onElegirCalendario} />
      <FiltroCuentas cuentas={cuentas} elegidas={cuentasElegidas} onCambiar={onElegirCuentas} />
      <label className="flex items-center gap-2 text-sm text-w-texto2">
        <span>Filtro</span>
        <SelectLegible value={rapido ?? ''} onChange={e => onElegirFiltro(rapidoDesdeTexto(e.target.value))} className={CAMPO}>
          <option value="">Ninguno</option>
          {OPCIONES_FILTRO_RAPIDO.map(o => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
        </SelectLegible>
      </label>
    </div>
  );
}

export default HojaEstadisticas;
