import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { MS_PULSACION_LARGA, cancelaPorMovimiento } from './registros-seleccion-multiple';

/**
 * Pulsación larga (~900 ms) sobre una fila. Devuelve los manejadores de puntero y `consumirClic()`: tras una pulsación
 * larga el navegador dispara además un clic al soltar; quien lo recibe debe llamarlo y, si devuelve true, ignorarlo
 * (si no, la fila se abriría o se des-seleccionaría al instante). Un desplazamiento (scroll) cancela la pulsación.
 */
export function usePulsacionLarga(alActivar: () => void) {
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inicio = useRef<{ x: number; y: number } | null>(null);
  const disparada = useRef(false);
  const alActivarRef = useRef(alActivar);
  useEffect(() => { alActivarRef.current = alActivar; });

  const cancelar = useCallback(() => {
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = null;
    inicio.current = null;
  }, []);
  useEffect(() => cancelar, [cancelar]);

  const alPresionar = useCallback((e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    disparada.current = false;
    inicio.current = { x: e.clientX, y: e.clientY };
    temporizador.current = setTimeout(() => {
      temporizador.current = null;
      disparada.current = true;
      alActivarRef.current();
    }, MS_PULSACION_LARGA);
  }, []);

  const alMover = useCallback((e: ReactPointerEvent) => {
    const origen = inicio.current;
    if (origen && cancelaPorMovimiento(e.clientX - origen.x, e.clientY - origen.y)) cancelar();
  }, [cancelar]);

  const consumirClic = useCallback((): boolean => {
    const fue = disparada.current;
    disparada.current = false;
    return fue;
  }, []);

  return { manejadores: { onPointerDown: alPresionar, onPointerMove: alMover, onPointerUp: cancelar, onPointerCancel: cancelar, onPointerLeave: cancelar }, consumirClic };
}
