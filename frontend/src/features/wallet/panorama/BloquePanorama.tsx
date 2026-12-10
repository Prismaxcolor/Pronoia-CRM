import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { Bloque, SkeletonBloque } from '../../../components/ui';
import type { EstadoCarga } from './usePanoramaDatos';

/** Mensaje de error con "Reintentar" (mismo aspecto que la tarjeta de error del Dashboard, que no se exporta). */
export function ErrorConReintento({ titulo, mensaje, onReintentar }: { titulo: string; mensaje: string; onReintentar: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4">
      <p className="text-sm font-medium text-red-800">{titulo}</p>
      <p className="text-xs text-red-800">{mensaje}</p>
      <button
        type="button"
        onClick={onReintentar}
        className="mt-2 flex items-center gap-1.5 rounded-lg border border-red-300 bg-surface px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
      >
        <RefreshCw size={14} aria-hidden="true" /> Reintentar
      </button>
    </div>
  );
}

export function Aviso({ children }: { children: ReactNode }) {
  return <p role="note" className="rounded-lg bg-w-grupo px-3 py-2 text-xs text-w-texto2">{children}</p>;
}

interface Props<T> {
  titulo: string;
  queEstasViendo: string;
  estado: EstadoCarga<T>;
  /** Contenido cuando hay dato. */
  children: (dato: T) => ReactNode;
}

/** Una sección del Panorama con sus estados: cargando, sin permiso, error con "Reintentar" y listo.
 *  El vacío lo resuelve cada sección dentro de `children` (sabe qué significa "sin datos" para ella). */
export default function BloquePanorama<T>({ titulo, queEstasViendo, estado, children }: Props<T>) {
  return (
    <Bloque titulo={titulo} queEstasViendo={queEstasViendo}>
      {estado.estado === 'cargando' && <SkeletonBloque alto="h-32" etiqueta={`Cargando ${titulo}`} />}
      {estado.estado === 'sinPermiso' && <Aviso>No tienes permiso para ver esta sección.</Aviso>}
      {estado.estado === 'error' && <ErrorConReintento titulo={`No se pudo cargar ${titulo.toLowerCase()}`} mensaje={estado.mensaje} onReintentar={estado.recargar} />}
      {estado.estado === 'listo' && children(estado.dato)}
    </Bloque>
  );
}
