import { useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import type { Banca } from '@shared/types/index.js';
import { formatearPct } from '../../lib/formato';
import { useCategorias } from '../cochinito/categorias/useCategorias';
import { useHoyNegocio } from './useHoyNegocio';
import { Variacion } from './estadisticas/elementos';
import { rutaEstadisticasGastos } from './estadisticas/estadisticas-enlaces';
import { agruparPorCategoria, totalesFlujo, variacion } from './estadisticas/estadisticas-logica';
import { DonaW } from './estadisticas/graficas-w';
import { useContextoEstadisticas } from './estadisticas/useContextoEstadisticas';
import { useMovimientosWallet } from './estadisticas/useDatosEstadisticas';
import { filtrarPorCuentas } from './registros/registros-logica';

const ENLACE = 'inline-flex items-center gap-1 rounded-lg text-sm font-medium text-w-acento focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento';

interface Props {
  cuentas: readonly Banca[];
  /** Cuentas elegidas en el Inicio; vacío = todas. */
  idsSeleccionados: readonly string[];
  tasaBinance: number | null;
  cargandoTasas: boolean;
  /** "Ocultar cantidades": enmascara los montos (los porcentajes no son montos y se siguen viendo). */
  ocultar: boolean;
  /** Cambia cuando el Inicio crea, edita o anula un movimiento: la dona recarga sus datos. */
  versionDatos: number;
}

function Esqueleto() {
  return <div aria-busy="true" aria-label="Cargando la estructura de gastos" className="h-48 animate-pulse rounded-xl bg-w-grupo" />;
}

/**
 * "Estructura de gastos" del Inicio (últimos 30 días): dona de gastos por categoría principal, total y variación contra el
 * período anterior. Respeta las cuentas elegidas. Reutiliza la lógica y la dona de Estadísticas > Gastos; solo presentación.
 */
function EstructuraGastosInicio({ cuentas, idsSeleccionados, tasaBinance, cargandoTasas, ocultar, versionDatos }: Props) {
  const movs = useMovimientosWallet(true);
  const versionVista = useRef(versionDatos);
  const { recargar } = movs;
  useEffect(() => {
    if (versionVista.current !== versionDatos) { versionVista.current = versionDatos; recargar(); }
  }, [versionDatos, recargar]);
  const categorias = useCategorias();
  const { hoy } = useHoyNegocio();
  const movimientos = useMemo(() => filtrarPorCuentas(movs.movimientos, idsSeleccionados), [movs.movimientos, idsSeleccionados]);
  const ctx = useContextoEstadisticas({
    periodo: '30D', hoy, movimientos, cuentas, indiceCategorias: categorias.indice, errorCategorias: categorias.error,
    tasaBinance, cargandoTasas, ocultarCantidades: ocultar,
  });
  const filas = useMemo(() => agruparPorCategoria(ctx.actual.egresos, ctx.indiceCategorias), [ctx.actual.egresos, ctx.indiceCategorias]);
  const total = totalesFlujo(ctx.actual).egresos;
  const previo = ctx.anterior ? totalesFlujo(ctx.anterior).egresos : null;
  const mayor = filas[0];
  // Al recargar tras una acción se siguen viendo los datos anteriores (sin esqueleto) hasta que lleguen los nuevos.
  const cargando = (movs.cargando && movs.movimientos.length === 0) || categorias.cargando;

  return (
    <section aria-labelledby="estructura-gastos-titulo" className="mt-6 rounded-xl border border-w-borde bg-w-tarjeta p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="estructura-gastos-titulo" className="text-base font-medium">Estructura de gastos</h2>
        {/* INI-19: Estadísticas abre con las MISMAS cuentas elegidas aquí (`?banca=`; la URL manda sobre la selección global). */}
        <Link to={rutaEstadisticasGastos(idsSeleccionados)} className={ENLACE}>Ir más profundo <ChevronRight size={16} aria-hidden="true" /></Link>
      </div>
      {movs.error ? (
        <p role="status" className="py-4 text-center text-sm text-w-texto2">
          No se pudieron cargar los gastos. <button type="button" onClick={movs.recargar} className="font-medium text-w-acento underline">Reintentar</button>
        </p>
      ) : cargando ? <Esqueleto /> : !mayor ? (
        <p role="status" className="py-4 text-center text-sm text-w-texto2">
          Sin gastos en USD en los últimos 30 días{idsSeleccionados.length > 0 ? ' para las cuentas elegidas' : ''}.
        </p>
      ) : (
        <>
          <p className="text-xs uppercase tracking-wide text-w-texto2">Últimos 30 días · total de gastos</p>
          <p className="mb-4 text-2xl font-bold tabular-nums">
            {ctx.fmt(total)}{' '}
            <span className="text-sm">
              <Variacion pct={previo === null ? null : variacion(total, previo)} sentido="gasto" sinPeriodo={!ctx.anterior} sinPeriodoComo="nada" />
              {ctx.anterior && <span className="font-normal text-w-texto2"> vs período anterior</span>}
            </span>
          </p>
          <DonaW
            items={filas.map(f => ({ etiqueta: f.nombre, valor: f.usd, color: f.color, oculto: false }))}
            fmt={v => ctx.fmt(v)}
            etiquetaAria={`Gastos por categoría en USD. El mayor es ${mayor.nombre}.`}
            centro={(
              <>
                <span className="line-clamp-2 text-[11px] text-w-texto2">{mayor.nombre}</span>
                <span className="text-sm font-bold tabular-nums">{ctx.fmt(mayor.usd)}</span>
                <span className="text-[11px] tabular-nums text-w-texto2">{formatearPct(total > 0 ? (mayor.usd / total) * 100 : 0, 0)}</span>
              </>
            )}
          />
        </>
      )}
    </section>
  );
}

export default EstructuraGastosInicio;
