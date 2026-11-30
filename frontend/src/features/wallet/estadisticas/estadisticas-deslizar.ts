/** Cambiar de pestaña deslizando horizontalmente sobre el contenido (EST-30, C§0.1). Lógica pura; se prueba en
 *  backend/tests/wallet-estadisticas-t4.test.ts. Un deslizamiento hacia la izquierda muestra la pestaña siguiente (como
 *  en la app); en los extremos no da la vuelta. */

/** Distancia horizontal mínima (px) para contar como deslizamiento. */
export const UMBRAL_DESLIZAR_PX = 60;
/** El gesto debe ser claramente horizontal: |dx| al menos esta vez |dy| (si no, la persona solo hace scroll vertical). */
const RELACION_HORIZONTAL = 1.5;

/** Selector de lo que NO debe cambiar de pestaña al empezar un gesto encima: gráficas (el arrastre mueve su cursor), campos y
 *  lo que se marque con `data-no-deslizar`. */
export const SELECTOR_SIN_DESLIZAR = 'svg, input, select, textarea, [role="slider"], [role="dialog"], [data-no-deslizar]';

/** Pestaña a la que lleva el gesto, o null si no corresponde cambiar. `dx` > 0 = hacia la derecha (pestaña anterior). */
export function pestanaPorDeslizamiento<T>(tabs: readonly T[], activa: T, dx: number, dy: number, umbral = UMBRAL_DESLIZAR_PX): T | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  if (Math.abs(dx) < umbral || Math.abs(dx) < RELACION_HORIZONTAL * Math.abs(dy)) return null;
  const i = tabs.indexOf(activa);
  if (i < 0) return null;
  const destino = dx < 0 ? i + 1 : i - 1;
  return destino >= 0 && destino < tabs.length ? tabs[destino] : null;
}
