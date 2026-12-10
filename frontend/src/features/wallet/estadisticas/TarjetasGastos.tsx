import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import ControlSegmentado from '../../../components/ui/ControlSegmentado';
import { formatearFecha } from '../../../lib/formato';
import { rutaDetalleMovimiento } from '../../cochinito/detalle-movimiento';
import type { ContextoEstadisticas } from './contexto';
import { AvisoSinEquivalente, Leyenda, Tarjeta, Vacio } from './elementos';
import { estadoDetalle } from './estadisticas-enlaces';
import { serieGastosPorTipo, type VistaGastos } from './estadisticas-gastos';
import { montoConSigno } from './estadisticas-informes';
import { COLOR_SIN_CATEGORIA, granularidadPara, tituloVacio, topGastos, type MovUsd } from './estadisticas-logica';
import { terminaHoy } from './estadisticas-curvas';
import { filaDeGasto } from './estadisticas-registros-dialogo';
import GraficaGastos from './graficas-gastos';
import { COLOR_GASTO_TOTAL, SERIES_TIPO } from './graficas-estilos';
import IconoCategoria from './IconoCategoria';
import RegistrosDialogo from './RegistrosDialogo';

const TOP_INICIAL = 5;
const VISTAS = [{ valor: 'total', etiqueta: 'Total' }, { valor: 'tipo', etiqueta: 'Por tipo' }] as const;

interface PropsAlcance {
  ctx: ContextoEstadisticas;
  /** Gastos que se muestran: todos los del período o los de la porción seleccionada de la dona. */
  egresos: readonly MovUsd[];
  /** "Gastos financieros" cuando se limita a una porción de la dona; null = todos los gastos. */
  alcance: string | null;
}

const rotuloAlcance = (alcance: string | null): string => (alcance ? ` · de ${alcance}` : '');

/** Tendencia de gastos por tramo; "Por tipo" apila pagos, adelantos y otros egresos (como en la Wallet clásica). Se limita a la
 *  porción seleccionada de la dona (EST-14). */
export function TendenciaGastos({ ctx, egresos, alcance }: PropsAlcance) {
  const [vista, setVista] = useState<VistaGastos>('total');
  const gran = granularidadPara(ctx.rango);
  const puntos = useMemo(() => serieGastosPorTipo(ctx.rango, egresos, gran), [ctx.rango, egresos, gran]);
  const hayOtros = puntos.some(p => p.otros > 0);
  const series = SERIES_TIPO.filter(s => s.clave !== 'otros' || hayOtros);
  return (
    <Tarjeta titulo="Tendencia de gastos" pregunta="¿Cuánto gasto en cada tramo y en qué tipo de egreso?" claveImagen={`${vista}|${alcance ?? ''}`}>
      {egresos.length === 0 ? (
        <Vacio titulo={tituloVacio('gastos', ctx.actual.sinEquivalenteEgresos)} detalle="Cuando registres egresos en USD entre estas fechas, verás aquí su evolución." />
      ) : (
        <>
          <p className="mb-2 text-xs uppercase tracking-wide text-w-texto2">{ctx.tituloPeriodo}{rotuloAlcance(alcance)}</p>
          <div className="mb-3"><ControlSegmentado opciones={VISTAS} valor={vista} onCambiar={setVista} etiquetaAria="Cómo ver los gastos" /></div>
          <GraficaGastos puntos={puntos} vista={vista} granularidad={gran} terminaHoy={terminaHoy(ctx.rango, ctx.hoy)} ocultar={ctx.ocultar} fmt={v => ctx.fmt(v)}
            etiquetaAria={vista === 'tipo' ? 'Gastos por tramo en USD, apilados en pagos, adelantos y otros egresos' : 'Gastos por tramo en USD'} />
          <Leyenda items={vista === 'tipo' ? series.map(s => ({ etiqueta: s.etiqueta, color: s.color })) : [{ etiqueta: 'Gastos', color: COLOR_GASTO_TOTAL }]} />
          <p className="mt-2 text-xs text-w-texto2">Toca o pasa el cursor sobre un tramo (o usa las flechas) para ver su detalle. Montos en USD.</p>
          <AvisoSinEquivalente cantidad={ctx.actual.sinEquivalenteEgresos} />
        </>
      )}
    </Tarjeta>
  );
}

function FilaTop({ m, i, ctx, ids, search }: { m: MovUsd; i: number; ctx: ContextoEstadisticas; ids: readonly string[]; search: string }) {
  const cat = m.categoriaId ? ctx.indiceCategorias.get(m.categoriaId) : undefined;
  const nombreCategoria = m.categoriaId ? cat?.nombre ?? 'Otra categoría' : 'Sin categoría';
  const titulo = m.descripcion.trim() || nombreCategoria;
  return (
    <li>
      <Link to={rutaDetalleMovimiento(m.id)} state={estadoDetalle(ids, search)}
        className="flex items-center gap-3 rounded-lg px-1 py-2.5 text-sm hover:bg-w-grupo focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">
        <IconoCategoria nombre={nombreCategoria} color={cat?.color ?? COLOR_SIN_CATEGORIA} imagenUrl={cat?.imagenUrl} tamano={36} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium"><span className="mr-2 text-w-texto2">{i + 1}.</span>{titulo}</span>
          <span className="block truncate text-xs text-w-texto2">{ctx.nombreCuenta(m.bancaId)} · {formatearFecha(m.dia)} · {nombreCategoria}</span>
        </span>
        <span className={`shrink-0 font-medium tabular-nums ${ctx.esCuentaOculta(m.bancaId) ? '' : 'text-w-negativo'}`}>{ctx.fmtCuenta(m.bancaId, montoConSigno(m.usd, 'egreso'))}</span>
        <span className="sr-only">. Ver el detalle del movimiento</span>
      </Link>
    </li>
  );
}

/** Los 5 gastos más grandes (de la porción seleccionada de la dona, si hay una). "Mostrar más" abre el diálogo "Registros" con
 *  TODOS los gastos de esa selección, de mayor a menor monto (EST-17); cada fila abre el detalle del movimiento. */
export function TopGastos({ ctx, egresos, alcance }: PropsAlcance) {
  const [dialogo, setDialogo] = useState(false);
  const { search } = useLocation();
  const visibles = useMemo(() => topGastos(egresos, TOP_INICIAL), [egresos]);
  const ids = useMemo(() => visibles.map(m => m.id), [visibles]);
  return (
    <Tarjeta titulo="Top 5 gastos" pregunta="¿Cuáles fueron mis gastos más grandes?" claveImagen={alcance ?? ''}>
      {visibles.length === 0 ? <Vacio titulo={tituloVacio('gastos', ctx.actual.sinEquivalenteEgresos)} detalle="Aquí aparecerán los egresos más grandes." /> : (
        <>
          <p className="mb-1 text-xs uppercase tracking-wide text-w-texto2">{ctx.tituloPeriodo}{rotuloAlcance(alcance)}</p>
          <ol className="divide-y divide-w-borde">{visibles.map((m, i) => <FilaTop key={m.id} m={m} i={i} ctx={ctx} ids={ids} search={search} />)}</ol>
          {egresos.length > TOP_INICIAL && (
            <button type="button" onClick={() => setDialogo(true)} aria-haspopup="dialog" data-no-imagen
              className="mt-2 text-sm font-medium uppercase tracking-wide text-w-acento focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">
              Mostrar más
            </button>
          )}
          {dialogo && (
            <RegistrosDialogo ctx={ctx} filas={egresos.map(filaDeGasto)} subtitulo={`Gastos · ${ctx.tituloPeriodo}${rotuloAlcance(alcance)}`} onCerrar={() => setDialogo(false)} />
          )}
        </>
      )}
    </Tarjeta>
  );
}
