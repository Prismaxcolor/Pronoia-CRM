import { useEffect, useRef, useState } from 'react';

const MARGEN_ANTICIPO = '600px';

/** El scroll de la app vive en el <main> del Layout (overflow-y-auto), no en la ventana: sin esta raíz el margen de anticipo no se aplica. */
function contenedorDeScroll(el: HTMLElement): HTMLElement | null {
  return el.closest('main');
}

interface Props {
  /** Se llama cuando el final de la lista está cerca de la pantalla. */
  onLlegarAlFinal: () => void;
  /** Cambia cada vez que se pintan más filas: obliga a volver a mirar si el final sigue a la vista. */
  filasPintadas: number;
}

/**
 * Final de la lista con carga continua: al acercarse al final pide más filas (como la app, sin "cargar más").
 * Sin IntersectionObserver (navegador viejo) deja un botón para no perder acceso al resto de la lista.
 */
function CargaContinua({ onLlegarAlFinal, filasPintadas }: Props) {
  const marca = useRef<HTMLDivElement>(null);
  const [sinObservador] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    const el = marca.current;
    if (!el || sinObservador) return undefined;
    // Un observador nuevo por tanda: avisa de inmediato si el final sigue a la vista (lista corta o pantalla alta).
    const observador = new IntersectionObserver(entradas => {
      if (entradas.some(e => e.isIntersecting)) onLlegarAlFinal();
    }, { root: contenedorDeScroll(el), rootMargin: `0px 0px ${MARGEN_ANTICIPO} 0px` });
    observador.observe(el);
    return () => observador.disconnect();
  }, [onLlegarAlFinal, filasPintadas, sinObservador]);

  return (
    <div ref={marca} className="py-4 text-center" aria-live="polite">
      {sinObservador
        ? <button type="button" onClick={onLlegarAlFinal} className="rounded-lg border border-w-borde bg-w-tarjeta px-4 py-2 text-sm font-medium text-w-acento focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">Mostrar más</button>
        : <span className="text-xs text-w-texto2">Cargando más registros…</span>}
    </div>
  );
}

export default CargaContinua;
