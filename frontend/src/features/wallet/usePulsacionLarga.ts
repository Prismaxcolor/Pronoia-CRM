import { useCallback, useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

/** Tiempo de pulsación que cuenta como "mantener pulsado" (la app de Wallet usa ~900 ms). */
export const MS_PULSACION_LARGA = 900;
/** Si el dedo o el puntero se mueve más que esto, es un desplazamiento y no una pulsación larga. */
const PX_TOLERANCIA_MOVIMIENTO = 10;

interface Opciones {
  /** Toque normal (o Enter/Espacio con el teclado). */
  alTocar: () => void;
  /** Pulsación larga, o clic con Ctrl, Cmd o Mayús (atajo de escritorio para sumar cuentas). */
  alMantener: () => void;
}

/** Manejadores para un botón que distingue toque y pulsación larga. La pulsación larga no dispara además el toque. */
export function usePulsacionLarga({ alTocar, alMantener }: Opciones) {
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origen = useRef<{ x: number; y: number } | null>(null);
  const yaDisparada = useRef(false);

  const cancelar = useCallback(() => {
    if (temporizador.current !== null) clearTimeout(temporizador.current);
    temporizador.current = null;
    origen.current = null;
  }, []);

  useEffect(() => cancelar, [cancelar]);

  const alBajar = useCallback((e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    cancelar();
    yaDisparada.current = false;
    origen.current = { x: e.clientX, y: e.clientY };
    temporizador.current = setTimeout(() => {
      temporizador.current = null;
      yaDisparada.current = true;
      alMantener();
    }, MS_PULSACION_LARGA);
  }, [alMantener, cancelar]);

  const alMover = useCallback((e: PointerEvent) => {
    const o = origen.current;
    if (o && Math.hypot(e.clientX - o.x, e.clientY - o.y) > PX_TOLERANCIA_MOVIMIENTO) cancelar();
  }, [cancelar]);

  const alClic = useCallback((e: MouseEvent) => {
    if (yaDisparada.current) { yaDisparada.current = false; e.preventDefault(); return; }
    if (e.shiftKey || e.ctrlKey || e.metaKey) { alMantener(); return; }
    alTocar();
  }, [alTocar, alMantener]);

  return {
    onPointerDown: alBajar,
    onPointerMove: alMover,
    onPointerUp: cancelar,
    onPointerLeave: cancelar,
    onPointerCancel: cancelar,
    onClick: alClic,
    // En el móvil, mantener pulsado abre el menú contextual del navegador y estorba a la selección.
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
  };
}
