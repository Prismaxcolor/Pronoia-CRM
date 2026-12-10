import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Modal from '../../../components/Modal';
import { formatearFecha } from '../../../lib/formato';
import { rutaDetalleMovimiento } from '../../cochinito/detalle-movimiento';
import type { ContextoEstadisticas } from './contexto';
import { estadoDetalle } from './estadisticas-enlaces';
import { COLOR_SIN_CATEGORIA } from './estadisticas-logica';
import { FILAS_POR_TANDA, filasVisibles, ordenarFilasDialogo, type FilaDialogo } from './estadisticas-registros-dialogo';
import IconoCategoria from './IconoCategoria';

interface Props {
  ctx: ContextoEstadisticas;
  filas: readonly FilaDialogo[];
  /** Título del diálogo (por defecto "Registros", como la app). */
  titulo?: string;
  /** Qué se está viendo ("Hogar, jardín · ÚLTIMOS 30 DÍAS"): orienta a quien abre el diálogo. */
  subtitulo?: string;
  onCerrar: () => void;
}

function FilaRegistro({ f, ctx, ids, search }: { f: FilaDialogo; ctx: ContextoEstadisticas; ids: readonly string[]; search: string }) {
  const cat = f.categoriaId ? ctx.indiceCategorias.get(f.categoriaId) : undefined;
  const nombreCategoria = f.categoriaId ? cat?.nombre ?? 'Otra categoría' : 'Sin categoría';
  const negativo = f.firmado < 0;
  return (
    <li>
      <Link to={rutaDetalleMovimiento(f.id)} state={estadoDetalle(ids, search)}
        className="flex items-center gap-3 rounded-lg px-1 py-2.5 text-sm hover:bg-w-grupo focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">
        <IconoCategoria nombre={nombreCategoria} color={cat?.color ?? COLOR_SIN_CATEGORIA} imagenUrl={cat?.imagenUrl} tamano={36} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{f.descripcion.trim() || nombreCategoria}</span>
          <span className="block truncate text-xs text-w-texto2">{ctx.nombreCuenta(f.bancaId)} · {formatearFecha(f.dia)} · {nombreCategoria}</span>
        </span>
        <span className={`shrink-0 font-medium tabular-nums ${negativo && !ctx.ocultar ? 'text-w-negativo' : ''}`}>{ctx.fmtCuenta(f.bancaId, f.firmado)}</span>
        <span className="sr-only">. Ver el detalle del movimiento</span>
      </Link>
    </li>
  );
}

/** Diálogo "Registros" de Estadísticas (EST-17, EST-23): lista los movimientos de una subcategoría del Libro o TODOS los gastos
 *  del Top, de mayor a menor monto en USD. Se muestran por tandas; cada fila abre el detalle del movimiento. Los montos respetan
 *  "Ocultar cantidades". */
function RegistrosDialogo({ ctx, filas, titulo = 'Registros', subtitulo, onCerrar }: Props) {
  const [tandas, setTandas] = useState(1);
  const { search } = useLocation();
  const ordenadas = useMemo(() => ordenarFilasDialogo(filas), [filas]);
  const visibles = ordenadas.slice(0, filasVisibles(ordenadas.length, tandas));
  const ids = useMemo(() => visibles.map(f => f.id), [visibles]);
  return (
    <Modal
      onClose={onCerrar} cerrarAlClicFondo ancho="max-w-lg"
      pie={<button type="button" onClick={onCerrar} className="w-full rounded-lg bg-w-acento px-4 py-2.5 text-sm font-medium text-w-sobre-acento focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento focus-visible:ring-offset-2">Cerrar</button>}
    >
      <div className="p-4">
        <h2 className="text-lg font-bold">{titulo}</h2>
        {subtitulo && <p className="mt-0.5 text-xs uppercase tracking-wide text-w-texto2">{subtitulo}</p>}
        {ordenadas.length === 0 ? (
          <p role="status" className="py-8 text-center text-sm text-w-texto2">Aún no hay registros</p>
        ) : (
          <>
            <p className="mt-2 text-xs text-w-texto2">{visibles.length} de {ordenadas.length} · de mayor a menor monto en USD</p>
            <ol className="mt-1 divide-y divide-w-borde">{visibles.map(f => <FilaRegistro key={`${f.id}:${f.firmado}`} f={f} ctx={ctx} ids={ids} search={search} />)}</ol>
            {visibles.length < ordenadas.length && (
              <button type="button" onClick={() => setTandas(t => t + 1)}
                className="mt-2 text-sm text-w-acento underline focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">
                Mostrar {Math.min(FILAS_POR_TANDA, ordenadas.length - visibles.length)} más
              </button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

export default RegistrosDialogo;
