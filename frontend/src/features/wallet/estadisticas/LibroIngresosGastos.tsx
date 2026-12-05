import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ContextoEstadisticas } from './contexto';
import { AvisoSinEquivalente, Tarjeta, Variacion } from './elementos';
import { construirLibro, type FilaLibro, type SeccionLibro } from './estadisticas-libro';
import { filaDeMovimiento, type FilaDialogo } from './estadisticas-registros-dialogo';
import IconoCategoria from './IconoCategoria';
import RegistrosDialogo from './RegistrosDialogo';

const TD = 'px-2 py-2 text-right tabular-nums';
const CLASE_BOTON = 'flex w-full items-center gap-2 rounded text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento';

interface DialogoAbierto {
  subtitulo: string;
  filas: FilaDialogo[];
}

interface PropsFila {
  f: FilaLibro;
  seccion: SeccionLibro;
  ctx: ContextoEstadisticas;
  nivel: number;
  abiertas: ReadonlySet<string>;
  onAlternar: (id: string) => void;
  onAbrirRegistros: (f: FilaLibro) => void;
}

const idFila = (seccion: SeccionLibro, f: FilaLibro): string => `${seccion.clave}:${f.clave}`;

/** Fila del Libro y, si está abierta, sus hijas (hasta los niveles que traiga el árbol). Tocar una categoría con hijas la
 *  despliega; tocar una sin hijas (una subcategoría) abre el diálogo "Registros" con sus movimientos. */
function FilaLibroTabla({ f, seccion, ctx, nivel, abiertas, onAlternar, onAbrirRegistros }: PropsFila) {
  const id = idFila(seccion, f);
  const conHijas = f.hijas.length > 0;
  const abierta = conHijas && abiertas.has(id);
  const sentido = seccion.clave === 'gastos' ? 'gasto' : 'ingreso';
  const alTocar = (): void => (conHijas ? onAlternar(id) : onAbrirRegistros(f));
  const accion = conHijas ? `${abierta ? 'Ocultar' : 'Ver'} las subcategorías de ${f.nombre}` : `Ver los registros de ${f.nombre}`;
  return (
    <>
      <tr className={`even:bg-w-grupo ${nivel > 0 ? 'text-w-texto2' : ''}`}>
        <th scope="row" className="px-2 py-1.5 text-left font-normal" style={{ paddingLeft: `${0.5 + nivel * 1.25}rem` }}>
          <button type="button" onClick={alTocar} aria-expanded={conHijas ? abierta : undefined} className={CLASE_BOTON}>
            {conHijas ? (abierta ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />) : <span aria-hidden="true" className="w-3.5" />}
            <IconoCategoria nombre={f.nombre} color={f.color} imagenUrl={f.imagenUrl} tamano={nivel === 0 ? 26 : 20} />
            <span>{f.nombre}</span>
            <span className="sr-only">. {accion}</span>
          </button>
        </th>
        <td className={`${TD} ${seccion.clave === 'gastos' && !ctx.ocultar && f.neto < 0 ? 'text-w-negativo' : ''}`}>{ctx.fmt(f.neto)}</td>
        <td className={TD}><Variacion pct={f.variacion} sentido={sentido} sinPeriodo={ctx.anterior === null} /></td>
      </tr>
      {abierta && f.hijas.map(h => (
        <FilaLibroTabla key={h.clave} f={h} seccion={seccion} ctx={ctx} nivel={nivel + 1} abiertas={abiertas} onAlternar={onAlternar} onAbrirRegistros={onAbrirRegistros} />
      ))}
    </>
  );
}

interface PropsSeccion extends Omit<PropsFila, 'f' | 'nivel'> {
  seccion: SeccionLibro;
}

function SeccionLibroTabla({ seccion, ctx, abiertas, onAlternar, onAbrirRegistros }: PropsSeccion) {
  const sentido = seccion.clave === 'gastos' ? 'gasto' : 'ingreso';
  return (
    <section aria-label={seccion.titulo} className="mb-4 last:mb-0">
      <table className="w-full text-sm">
        <caption className="sr-only">{seccion.titulo} por categoría, en USD. Cada monto es el neto con signo de la categoría: los gastos van con signo menos.</caption>
        <thead className="sr-only"><tr><th scope="col">Categoría</th><th scope="col">Neto del período</th><th scope="col">Vs. anterior</th></tr></thead>
        <tbody>
          <tr className="border-b-2 border-w-borde bg-w-grupo font-bold">
            <th scope="row" className="px-2 py-2.5 text-left">{seccion.titulo}</th>
            <td className={`${TD} ${seccion.clave === 'gastos' && !ctx.ocultar && seccion.neto < 0 ? 'text-w-negativo' : ''}`}>{ctx.fmt(seccion.neto)}</td>
            <td className={TD}><Variacion pct={seccion.variacion} sentido={sentido} sinPeriodo={ctx.anterior === null} /></td>
          </tr>
          {seccion.filas.length === 0 && <tr><td colSpan={3} className="px-2 py-3 text-w-texto2">Sin registros en este período.</td></tr>}
          {seccion.filas.map(f => (
            <FilaLibroTabla key={f.clave} f={f} seccion={seccion} ctx={ctx} nivel={0} abiertas={abiertas} onAlternar={onAlternar} onAbrirRegistros={onAbrirRegistros} />
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Conmutador({ activo, onCambiar, etiqueta }: { activo: boolean; onCambiar: (v: boolean) => void; etiqueta: string }) {
  return (
    <button type="button" role="switch" aria-checked={activo} onClick={() => onCambiar(!activo)}
      className="mb-3 inline-flex items-center gap-2 rounded-lg text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">
      <span aria-hidden="true" className={`relative h-5 w-9 rounded-full transition-colors ${activo ? 'bg-w-acento' : 'bg-w-borde'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${activo ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
      {etiqueta}
    </button>
  );
}

/**
 * Libro de ingresos y gastos (EST-23, EST-24): neto del período con su variación (la MISMA fórmula que Flujo de caja; la app
 * muestra aquí un "+225%" incoherente que NO se copia) y, por sección, el neto con signo de cada categoría. Muestra todas las
 * categorías padre aunque valgan 0; el interruptor para ocultarlas es un extra del sistema (apagado por defecto = como la app).
 */
export default function LibroIngresosGastos({ ctx }: { ctx: ContextoEstadisticas }) {
  const [ocultarVacias, setOcultarVacias] = useState(false);
  const [abiertas, setAbiertas] = useState<ReadonlySet<string>>(new Set());
  const [dialogo, setDialogo] = useState<DialogoAbierto | null>(null);
  const libro = useMemo(() => construirLibro(ctx.actual, ctx.anterior, ctx.indiceCategorias, !ocultarVacias), [ctx.actual, ctx.anterior, ctx.indiceCategorias, ocultarVacias]);
  const alternar = (id: string): void => setAbiertas(prev => (prev.has(id) ? new Set([...prev].filter(x => x !== id)) : new Set([...prev, id])));
  const abrirRegistros = (f: FilaLibro): void => setDialogo({ subtitulo: `${f.nombre} · ${ctx.tituloPeriodo}`, filas: f.movs.map(filaDeMovimiento) });
  const propios = { ctx, abiertas, onAlternar: alternar, onAbrirRegistros: abrirRegistros };
  return (
    <Tarjeta titulo="Libro de ingresos y gastos en USD" pregunta="¿Quieres saber a dónde va tu dinero?" claveImagen={`${ocultarVacias ? 'sin-vacias' : 'con-vacias'}|${[...abiertas].sort().join(',')}`}>
      <p className="text-xs uppercase tracking-wide text-w-texto2">{ctx.tituloPeriodo} · neto (ingresos − gastos)</p>
      <p className={`text-2xl font-bold tabular-nums ${!ctx.ocultar && libro.neto < 0 ? 'text-w-negativo' : ''}`}>{ctx.fmt(libro.neto)}</p>
      <p className="mb-4 mt-1 text-sm text-w-texto2">
        {libro.netoAnterior === null ? 'Sin período anterior para comparar.' : <>vs período anterior: <Variacion pct={libro.variacionNeto} sentido="ingreso" /></>}
      </p>
      <Conmutador activo={ocultarVacias} onCambiar={setOcultarVacias} etiqueta="Ocultar categorías sin movimiento" />
      <p className="px-2 pb-1 text-xs text-w-texto2">Cada fila muestra el neto del período (ingresos suman, gastos restan) y su variación contra el período anterior. Toca una categoría para ver sus subcategorías y una subcategoría para ver sus registros.</p>
      <SeccionLibroTabla seccion={libro.ingresos} {...propios} />
      <SeccionLibroTabla seccion={libro.gastos} {...propios} />
      <p className="mt-3 text-xs text-w-texto2">
        En gastos, subir es desfavorable (rojo ▲) y bajar favorable (verde ▼); en ingresos, al revés. «---» = no hay período anterior con datos o la categoría no tenía monto antes. Un ingreso registrado en una categoría de gasto le resta a esa sección. Las variaciones de más de 1000 % se muestran acotadas.
      </p>
      {ctx.errorCategorias && <p role="note" className="mt-2 text-xs text-w-texto2">No se pudieron cargar las categorías: los montos aparecen como «Sin categoría» u «Otra categoría».</p>}
      <AvisoSinEquivalente cantidad={ctx.actual.sinEquivalente} />
      {dialogo && <RegistrosDialogo ctx={ctx} filas={dialogo.filas} subtitulo={dialogo.subtitulo} onCerrar={() => setDialogo(null)} />}
    </Tarjeta>
  );
}
