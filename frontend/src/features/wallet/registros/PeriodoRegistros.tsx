import SelectLegible from '../../../components/SelectLegible';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  PERIODOS_REGISTROS, UNIDADES_CALENDARIO, UNIDAD_CALENDARIO_POR_DEFECTO, moverCalendario,
  type RangoFechas, type SeleccionPeriodo, type UnidadCalendario,
} from '../wallet-periodos';

interface Props {
  seleccion: SeleccionPeriodo;
  /** Rango vigente: parte del rango personalizado al pasar a "Fechas". */
  rangoActual: RangoFechas;
  onElegirRapido: (clave: (typeof PERIODOS_REGISTROS)[number]['clave']) => void;
  onElegirRango: (rango: { desde?: string; hasta?: string }) => void;
  onElegirCalendario: (unidad: UnidadCalendario, desplazamiento: number) => void;
}

const BOTON = 'px-3.5 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-w-acento';
const ACTIVO = 'bg-w-acento text-w-sobre-acento';
const INACTIVO = 'bg-w-tarjeta text-w-texto2 hover:text-w-texto';
const CAMPO_FECHA = 'rounded-lg border border-w-borde bg-w-tarjeta px-2 py-1.5 text-sm text-w-texto focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento';
const FLECHA = 'rounded-lg border border-w-borde bg-w-tarjeta p-1.5 text-w-texto hover:bg-w-grupo focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento disabled:cursor-not-allowed disabled:opacity-40';

/** Cápsula del período calendario: ‹ [Esta semana ▼] › (la unidad se elige en el desplegable; las flechas van al período anterior / siguiente). */
function CalendarioRegistros({ seleccion, onElegir }: { seleccion: Extract<SeleccionPeriodo, { tipo: 'calendario' }>; onElegir: Props['onElegirCalendario'] }) {
  const mover = (pasos: number) => {
    const m = moverCalendario(seleccion, pasos);
    if (m.tipo === 'calendario') onElegir(m.unidad, m.desplazamiento);
  };
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label="Período calendario">
      <button type="button" onClick={() => mover(-1)} aria-label="Período anterior" className={FLECHA}><ChevronLeft size={16} aria-hidden="true" /></button>
      <label className="sr-only" htmlFor="registros-unidad-calendario">Unidad del período</label>
      <SelectLegible
        id="registros-unidad-calendario" value={seleccion.unidad}
        onChange={e => onElegir(e.target.value as UnidadCalendario, 0)}
        className={CAMPO_FECHA}
      >
        {UNIDADES_CALENDARIO.map(u => <option key={u.clave} value={u.clave}>{u.etiqueta}</option>)}
      </SelectLegible>
      <button type="button" onClick={() => mover(1)} disabled={seleccion.desplazamiento >= 0} aria-label="Período siguiente" className={FLECHA}><ChevronRight size={16} aria-hidden="true" /></button>
    </div>
  );
}

function RangoPersonalizado({ rango, onElegirRango }: { rango: RangoFechas; onElegirRango: Props['onElegirRango'] }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-w-texto2">
      <label className="flex items-center gap-1.5">
        Desde
        <input type="date" value={rango.desde} max={rango.hasta} onChange={e => onElegirRango({ desde: e.target.value, hasta: rango.hasta })} className={CAMPO_FECHA} />
      </label>
      <label className="flex items-center gap-1.5">
        Hasta
        <input type="date" value={rango.hasta} min={rango.desde} onChange={e => onElegirRango({ desde: rango.desde, hasta: e.target.value })} className={CAMPO_FECHA} />
      </label>
    </div>
  );
}

/** Selector de período de Registros: 7D · 30D · 12S · 6M · 1A · Todo · Calendario (Hoy / Esta semana / Este mes / Este año con ‹ ›) · Fechas (rango). */
function PeriodoRegistros({ seleccion, rangoActual, onElegirRapido, onElegirRango, onElegirCalendario }: Props) {
  const enCalendario = seleccion.tipo === 'calendario';
  const personalizado = seleccion.tipo === 'personalizado';
  const clase = (activo: boolean) => `${BOTON} ${activo ? ACTIVO : INACTIVO}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="radiogroup" aria-label="Período" className="inline-flex min-w-0 max-w-full overflow-x-auto overflow-y-hidden rounded-lg border border-w-borde scrollbar-none">
        {PERIODOS_REGISTROS.map(p => {
          const activo = seleccion.tipo === 'rapido' && seleccion.clave === p.clave;
          return (
            <button key={p.clave} type="button" role="radio" aria-checked={activo} onClick={() => onElegirRapido(p.clave)} className={clase(activo)}>
              {p.etiqueta}
            </button>
          );
        })}
        <button type="button" role="radio" aria-checked={enCalendario} onClick={() => onElegirCalendario(UNIDAD_CALENDARIO_POR_DEFECTO, 0)} className={clase(enCalendario)}>
          Calendario
        </button>
        <button type="button" role="radio" aria-checked={personalizado} onClick={() => onElegirRango(rangoActual)} className={clase(personalizado)}>
          Fechas
        </button>
      </div>
      {enCalendario && <CalendarioRegistros seleccion={seleccion} onElegir={onElegirCalendario} />}
      {personalizado && <RangoPersonalizado rango={seleccion.rango} onElegirRango={onElegirRango} />}
    </div>
  );
}

export default PeriodoRegistros;
