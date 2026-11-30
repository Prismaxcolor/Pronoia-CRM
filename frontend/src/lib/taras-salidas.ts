import type { SalidaTransformacion } from '@shared/types/index.js';
import { describirTarasDetalle, redondearKg } from '@shared/types/ticket-pesaje.js';

/** Tolerancia (kg) entre la suma del desglose y la tara guardada de la salida. */
const TOLERANCIA_KG = 0.005;

/** Texto del desglose de taras de una salida, o null si no tiene (completada con una sola tara)
 *  o si ya no cuadra con su tara (la salida se editó después de completarse). */
function descripcionSalida(s: SalidaTransformacion, fmtKg: (kg: number) => string): string | null {
  const detalle = s.tarasDetalle;
  if (!detalle || detalle.length === 0) return null;
  const suma = redondearKg(detalle.reduce((acc, t) => acc + t.kg, 0));
  if (Math.abs(suma - s.tara) > TOLERANCIA_KG) return null;
  return describirTarasDetalle(detalle, fmtKg);
}

/** Desglose de taras de un renglón del detalle (las pesadas con esos `ids`). Con más de una
 *  pesada con desglose las numera. Null si ninguna lo tiene. */
export function describirTarasRenglon(
  salidas: ReadonlyArray<SalidaTransformacion>,
  ids: ReadonlyArray<string>,
  fmtKg: (kg: number) => string,
): string | null {
  const textos = salidas
    .filter(s => ids.includes(s.id))
    .map(s => descripcionSalida(s, fmtKg))
    .filter((t): t is string => t !== null);
  if (textos.length === 0) return null;
  if (textos.length === 1) return textos[0];
  return textos.map((t, i) => `Pesada ${i + 1}: ${t}`).join(' | ');
}
