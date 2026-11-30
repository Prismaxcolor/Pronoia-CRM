import { useEffect, useMemo, useState } from 'react';
import { hoyNegocio, inicioDiaNegocio } from '../../lib/fecha-negocio';

/** Margen para despertar un instante DESPUÉS de la medianoche (los temporizadores pueden adelantarse unos milisegundos). */
const MARGEN_MEDIANOCHE_MS = 1000;
const DIA_MS = 86400000;

/** Milisegundos hasta la próxima medianoche de la zona de negocio (Caracas), más un pequeño margen. Lógica pura. */
export function msHastaMedianoche(ahora: Date = new Date()): number {
  const manana = new Date(Date.parse(`${hoyNegocio(ahora)}T00:00:00Z`) + DIA_MS).toISOString().slice(0, 10);
  return Math.max(0, Date.parse(inicioDiaNegocio(manana)) - ahora.getTime()) + MARGEN_MEDIANOCHE_MS;
}

/** Día de negocio que debe mostrarse ahora: devuelve el mismo texto (misma referencia) si el día no cambió. */
export function diaVigente(actualIso: string, ahora: Date = new Date()): string {
  const hoy = hoyNegocio(ahora);
  return hoy === actualIso ? actualIso : hoy;
}

/**
 * "Hoy" de la zona de negocio que se mantiene al día: se recalcula al volver a la pestaña (`visibilitychange`) y con un
 * temporizador que despierta justo después de la medianoche de Caracas, para que una pantalla abierta toda la noche no
 * siga mostrando "ayer". Devuelve la fecha UTC a medianoche (igual que `hoyLocal`) y su texto AAAA-MM-DD; ambos conservan
 * su identidad mientras el día no cambie.
 */
export function useHoyNegocio(): { hoy: Date; hoyIso: string } {
  const [hoyIso, setHoyIso] = useState(() => hoyNegocio());

  useEffect(() => {
    const actualizar = (): void => setHoyIso(actual => diaVigente(actual));
    const temporizador = window.setTimeout(actualizar, msHastaMedianoche());
    const alVolver = (): void => { if (document.visibilityState === 'visible') actualizar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      window.clearTimeout(temporizador);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [hoyIso]);

  const hoy = useMemo(() => new Date(`${hoyIso}T00:00:00Z`), [hoyIso]);
  return { hoy, hoyIso };
}
