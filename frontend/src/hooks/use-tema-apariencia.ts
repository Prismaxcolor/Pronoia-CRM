import { useSyncExternalStore } from 'react';
import { establecerPreferencia, obtenerPreferencia, suscribirPreferencia, type PreferenciaTema } from '../lib/tema-apariencia';

/** Preferencia de apariencia (claro / oscuro / automático) y su setter; compartida por todos los controles. */
export function useTemaApariencia(): [PreferenciaTema, (p: PreferenciaTema) => void] {
  const preferencia = useSyncExternalStore(suscribirPreferencia, obtenerPreferencia, () => 'claro' as PreferenciaTema);
  return [preferencia, establecerPreferencia];
}
