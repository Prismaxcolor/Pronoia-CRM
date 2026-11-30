import { useMemo, type ReactNode } from 'react';
import { formatearPct } from '../../../lib/formato';
import { MONTO_OCULTO } from '../wallet-grupos';
import type { ContextoEstadisticas } from './contexto';
import { Aviso, AvisoSinEquivalente, Tarjeta, Vacio, Variacion } from './elementos';
import {
  CLAVE_OTROS, filasConPeso, filasDelNivel, formatearUsdEntero, padreVigente, puedeIrMasProfundo, seleccionVigente, type EstadoDonaProfunda,
} from './estadisticas-dona-profunda';
import { MAX_PORCIONES_DONA_W } from './estadisticas-dona';
import { formatearMontoFila, sustantivoAgrupacion, type Agrupacion } from './estadisticas-gastos';
import { tituloVacio, totalesFlujo, variacion, type FilaCategoria } from './estadisticas-logica';
import { DonaW } from './graficas-w';

interface Props {
  ctx: ContextoEstadisticas;
  /** Filas del nivel de categorías (con variación contra el período anterior "hasta la fecha"), o de la agrupación elegida. */
  filas: readonly FilaCategoria[];
  agrupacion: Agrupacion;
  selector: ReactNode;
  estado: EstadoDonaProfunda;
  onEstado: (estado: EstadoDonaProfunda) => void;
}

const BOTON_NIVEL = 'rounded-full border border-w-borde px-3 py-1 text-sm font-medium text-w-acento hover:bg-w-grupo focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento';
const TEXTO_VS = 'vs periodo anterior hasta la fecha';

interface Seleccion {
  nombre: string;
  usd: number;
  /** null = sin base de comparación o la porción agrupa varias ("Otros"). */
  variacion: number | null;
  porcentaje: number;
}

/** Datos del centro de la dona: la porción seleccionada (la mayor por defecto). Con "Otros" suma lo que agrupa. */
function datosCentro(nivel: readonly FilaCategoria[], clave: string | null, total: number): Seleccion | null {
  if (clave === null) return null;
  const otros = clave === CLAVE_OTROS;
  const filas = otros ? filasConPeso(nivel).slice(MAX_PORCIONES_DONA_W) : nivel.filter(f => f.clave === clave);
  if (filas.length === 0) return null;
  const usd = filas.reduce((s, f) => s + f.usd, 0);
  return { nombre: otros ? 'Otros' : filas[0].nombre, usd, variacion: otros ? null : filas[0].variacion, porcentaje: total > 0 ? (usd / total) * 100 : 0 };
}

/** Total y variación que se ven sobre la dona: los del padre al bajar de nivel, los de todos los gastos arriba. */
function totalDelNivel(ctx: ContextoEstadisticas, filasRaiz: readonly FilaCategoria[], padre: string | null): { total: number; variacion: number | null } {
  if (padre !== null) {
    const p = filasRaiz.find(f => f.clave === padre);
    if (p) return { total: p.usd, variacion: p.variacion };
  }
  const total = totalesFlujo(ctx.actual).egresos;
  const previo = ctx.anteriorHastaFecha ? totalesFlujo(ctx.anteriorHastaFecha).egresos : null;
  return { total, variacion: previo === null ? null : variacion(total, previo) };
}

/**
 * Dona de gastos (EST-13, EST-14, EST-15). Con la agrupación "Categorías": una porción por categoría padre; tocar una porción
 * (o su fila) la selecciona y cambia el centro; "Ir más profundo" baja a las hijas de la seleccionada y el botón pasa a "Atrás".
 * La Tendencia y el Top de gastos de la pestaña se filtran a la selección. Las demás agrupaciones (cuentas, proveedor/cliente)
 * no tienen niveles. La variación compara contra el período anterior "hasta la fecha" (C§5.3).
 */
export default function DonaGastosProfunda({ ctx, filas, agrupacion, selector, estado, onEstado }: Props) {
  const conNiveles = agrupacion === 'categoria';
  const padre = conNiveles ? padreVigente(filas, estado.padre) : null;
  const nivel = useMemo(() => (conNiveles ? filasDelNivel(filas, padre) : [...filas]), [conNiveles, filas, padre]);
  const clave = conNiveles ? seleccionVigente(nivel, estado.seleccion) : nivel[0]?.clave ?? null;
  const { total, variacion: variacionTotal } = totalDelNivel(ctx, filas, padre);
  const centro = datosCentro(nivel, clave, nivel.reduce((s, f) => s + f.usd, 0));
  const excluidos = ctx.actual.sinEquivalenteEgresos;
  const sustantivo = sustantivoAgrupacion(agrupacion);
  const nombrePadre = padre === null ? null : filas.find(f => f.clave === padre)?.nombre ?? null;
  const baja = conNiveles && puedeIrMasProfundo(filas, { padre, seleccion: estado.seleccion });
  const botonNivel = nombrePadre !== null
    ? <button type="button" onClick={() => onEstado({ padre: null, seleccion: padre })} className={BOTON_NIVEL}>Atrás</button>
    : baja ? <button type="button" onClick={() => onEstado({ padre: clave, seleccion: null })} className={BOTON_NIVEL}>Ir más profundo</button> : null;
  return (
    <Tarjeta titulo={`Gastos por ${sustantivo}`} pregunta="¿A dónde va mi dinero?" claveImagen={`${agrupacion}|${padre ?? ''}|${clave ?? ''}`}>
      <div className="mb-3">{selector}</div>
      {nivel.length === 0 ? (
        <>
          <Vacio titulo={tituloVacio('gastos', excluidos)} detalle="Cuando registres egresos en USD entre estas fechas, verás aquí en qué se van." />
          <AvisoSinEquivalente cantidad={excluidos} />
        </>
      ) : (
        <>
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs uppercase tracking-wide text-w-texto2">{ctx.tituloPeriodo} · {nombrePadre ? `gastos de ${nombrePadre}` : 'total de gastos'}</p>
            <div data-no-imagen className="shrink-0">{botonNivel}</div>
          </div>
          <p className="mb-4 text-2xl font-bold tabular-nums">
            {ctx.fmt(total)}{' '}
            <span className="text-sm">
              <Variacion pct={variacionTotal} sentido="gasto" sinPeriodo={!ctx.anteriorHastaFecha} sinPeriodoComo="texto" />
              {ctx.anteriorHastaFecha && <span className="font-normal text-w-texto2"> {TEXTO_VS}</span>}
            </span>
          </p>
          <DonaW
            items={nivel.map(f => ({ clave: f.clave, etiqueta: f.nombre, valor: f.usd, color: f.color, oculto: agrupacion === 'cuenta' && f.id !== null && ctx.esCuentaOculta(f.id) }))}
            fmt={(v, oculto) => (oculto ? MONTO_OCULTO : ctx.fmt(v))}
            etiquetaAria={`Gastos por ${sustantivo} en USD${padre ? ` dentro de ${nombrePadre}` : ''}. ${centro ? `Seleccionada: ${centro.nombre}.` : ''}`}
            claveSeleccion={conNiveles ? clave : null}
            onSeleccionar={conNiveles ? (c => onEstado({ padre, seleccion: c })) : undefined}
            centro={centro && (
              <>
                <span className="line-clamp-2 text-[11px] text-w-texto2">{centro.nombre}</span>
                <span className="text-sm font-bold tabular-nums">{conNiveles ? (ctx.ocultar ? MONTO_OCULTO : formatearUsdEntero(centro.usd)) : formatearMontoFila(agrupacion, nivel[0], ctx.fmt, ctx.fmtCuenta)}</span>
                <span className="text-[11px] tabular-nums text-w-texto2">{formatearPct(centro.porcentaje, 0)}</span>
                {conNiveles && <span className="text-[11px]"><Variacion pct={centro.variacion} sentido="gasto" sinPeriodo={!ctx.anteriorHastaFecha} sinPeriodoComo="nada" /></span>}
              </>
            )}
          />
          {conNiveles && <p className="mt-2 text-xs text-w-texto2">Toca una porción para seleccionarla: la Tendencia y el Top de gastos de abajo muestran solo esa selección.</p>}
          {ctx.errorCategorias && agrupacion !== 'cuenta' && agrupacion !== 'contraparte' && <Aviso>No se pudieron cargar las categorías ({ctx.errorCategorias}); los gastos aparecen como "Sin categoría" u "Otra categoría".</Aviso>}
          <AvisoSinEquivalente cantidad={excluidos} />
        </>
      )}
    </Tarjeta>
  );
}
