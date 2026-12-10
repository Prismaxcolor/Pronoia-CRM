import { useMemo, useState } from 'react';
import ControlSegmentado from '../../../components/ui/ControlSegmentado';
import type { ContextoEstadisticas } from './contexto';
import DonaGastosProfunda from './DonaGastosProfunda';
import { Aviso, Tarjeta, Vacio } from './elementos';
import { egresosDeSeleccion, estadoVigenteParaRango, filasDelNivel, nombreSeleccion, padreVigente, type EstadoDonaProfunda, type EstadoGuardado } from './estadisticas-dona-profunda';
import { AGRUPACIONES, filasDeAgrupacion, type Agrupacion } from './estadisticas-gastos';
import { agruparPorCategoria, conVariacion, tituloVacio, type FilaCategoria, type MovUsd } from './estadisticas-logica';
import ListaProfunda from './ListaProfunda';
import { TendenciaGastos, TopGastos } from './TarjetasGastos';
import { useNombresContraparte } from './useNombresContraparte';

// "Naturaleza del gasto" (Debo / Necesito / Quiero) queda fuera: requiere una columna que aún no existe en los movimientos (EST-18, tanda T7).
// EST-13: la app solo agrupa por "Categorías" y "Etiquetas". "Subcategorías" ya no es una opción: lo cubre "Ir más profundo".
// "Cuentas" y "Proveedor/Cliente" se conservan como extras del sistema. "Etiquetas" (lista cerrada de terceros) es de la tanda T6:
// punto de montaje = una opción más en AGRUPACIONES con su rama en filasDeAgrupacion; esta pestaña no necesita más cambios.
const AGRUPACIONES_DONA = AGRUPACIONES.filter(a => a.valor !== 'subcategoria');

const TITULO_PRINCIPALES: Readonly<Record<Agrupacion, string>> = {
  categoria: 'Categorías principales',
  subcategoria: 'Subcategorías principales',
  cuenta: 'Cuentas con más gasto',
  contraparte: 'Proveedores y clientes principales',
};
const AYUDA: Readonly<Record<Agrupacion, string>> = {
  categoria: 'Toca una categoría para ver sus subcategorías; toca una subcategoría para ver sus registros. El gasto "sin subcategoría" no abre registros por sí solo: usa "Ver todos los registros" de la categoría (incluye sus subcategorías).',
  subcategoria: 'Toca una subcategoría para ver sus registros. El gasto "sin subcategoría" de una categoría no abre registros por sí solo.',
  cuenta: 'Toca una cuenta para ver sus registros del período.',
  contraparte: 'Solo lectura: Registros todavía no filtra por proveedor o cliente.',
};

function Principales({ ctx, agrupacion, filas }: { ctx: ContextoEstadisticas; agrupacion: Agrupacion; filas: readonly FilaCategoria[] }) {
  const [abiertas, setAbiertas] = useState<ReadonlySet<string>>(new Set());
  const alternar = (clave: string): void => setAbiertas(prev => (prev.has(clave) ? new Set([...prev].filter(c => c !== clave)) : new Set([...prev, clave])));
  // Las categorías abiertas cambian lo que muestra la tarjeta: entran en la clave para que la imagen compartida nunca sea una versión vieja.
  const claveImagen = `${agrupacion}|${[...abiertas].sort().join(',')}`;
  return (
    <Tarjeta titulo={TITULO_PRINCIPALES[agrupacion]} pregunta="¿Qué pesa más en mis gastos?" claveImagen={claveImagen}>
      {filas.length === 0 ? <Vacio titulo={tituloVacio('gastos', ctx.actual.sinEquivalenteEgresos)} detalle="Sin egresos no hay nada que ordenar." /> : (
        <>
          <ListaProfunda filas={filas} agrupacion={agrupacion} ctx={ctx} etiquetaAria={`${TITULO_PRINCIPALES[agrupacion]}, de mayor a menor`} abiertas={abiertas} onAlternar={alternar} />
          <p className="mt-3 text-xs text-w-texto2">{AYUDA[agrupacion]}</p>
        </>
      )}
    </Tarjeta>
  );
}

interface Alcance {
  /** Gastos a los que se limitan la Tendencia y el Top (la porción seleccionada de la dona). */
  egresos: readonly MovUsd[];
  /** "de Gastos financieros"; null = todos los gastos. */
  nombre: string | null;
}

/** Gastos de la porción seleccionada de la dona (solo agrupando por categoría; las demás agrupaciones no filtran). */
function alcanceDe(ctx: ContextoEstadisticas, agrupacion: Agrupacion, filas: readonly FilaCategoria[], estado: EstadoDonaProfunda): Alcance {
  if (agrupacion !== 'categoria' || filas.length === 0) return { egresos: ctx.actual.egresos, nombre: null };
  const nivel = filasDelNivel(filas, padreVigente(filas, estado.padre));
  return { egresos: egresosDeSeleccion(ctx.actual.egresos, ctx.indiceCategorias, filas, estado), nombre: nombreSeleccion(nivel, estado.seleccion) };
}

/** Pestaña GASTOS: la agrupación elegida vale para la dona y la lista; la porción seleccionada de la dona filtra Tendencia y Top. */
export default function TabGastos({ ctx }: { ctx: ContextoEstadisticas }) {
  const [agrupacion, setAgrupacion] = useState<Agrupacion>('categoria');
  // El estado de la dona (nivel y porción) se guarda con el rango y solo vale para él: al cambiar el período vuelve al inicio.
  const claveRango = `${ctx.rango.desde}|${ctx.rango.hasta}`;
  const [guardado, setGuardado] = useState<EstadoGuardado | null>(null);
  const estado = estadoVigenteParaRango(guardado, claveRango);
  const setEstado = (e: EstadoDonaProfunda): void => setGuardado({ clave: claveRango, estado: e });
  const contraparte = useNombresContraparte(agrupacion === 'contraparte');
  const nombreContraparte = contraparte.nombreDe;
  const filas = useMemo(() => {
    const base = filasDeAgrupacion(agrupacion, { egresos: ctx.actual.egresos, indiceCategorias: ctx.indiceCategorias, bancas: ctx.bancasConArchivadas, nombreContraparte });
    if (agrupacion !== 'categoria') return base;
    const previas = ctx.anteriorHastaFecha ? agruparPorCategoria(ctx.anteriorHastaFecha.egresos, ctx.indiceCategorias) : null;
    return conVariacion(base, previas);
  }, [agrupacion, ctx.actual.egresos, ctx.anteriorHastaFecha, ctx.indiceCategorias, ctx.bancasConArchivadas, nombreContraparte]);
  const alcance = useMemo(() => alcanceDe(ctx, agrupacion, filas, estado), [ctx, agrupacion, filas, estado]);
  const cambiarAgrupacion = (a: Agrupacion): void => { setAgrupacion(a); setGuardado(null); };
  const selector = <ControlSegmentado opciones={AGRUPACIONES_DONA} valor={agrupacion} onCambiar={cambiarAgrupacion} etiquetaAria="Agrupar los gastos por" />;
  return (
    <div className="space-y-4">
      {agrupacion === 'contraparte' && contraparte.cargando && <Aviso>Cargando los nombres de proveedores y clientes…</Aviso>}
      <DonaGastosProfunda ctx={ctx} filas={filas} agrupacion={agrupacion} selector={selector} estado={estado} onEstado={setEstado} />
      <TendenciaGastos ctx={ctx} egresos={alcance.egresos} alcance={alcance.nombre} />
      <TopGastos ctx={ctx} egresos={alcance.egresos} alcance={alcance.nombre} />
      <Principales ctx={ctx} agrupacion={agrupacion} filas={filas} />
    </div>
  );
}
