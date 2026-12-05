import { useCallback, useState } from 'react';
import {
  SIN_ELECCION, elegirNoAplica, elegirPrincipal, elegirSecundaria, quitarSecundaria,
  type EleccionPersona, type PersonaElegida,
} from './persona-logica';

/**
 * Persona elegida en el formulario "+". Vive en el formulario (no en la vista de detalles) para no perderse al ir y venir
 * entre pantallas. NO forma parte del movimiento: se asigna después de guardar (ver persona-logica.ts).
 */
export function usePersonaMovimiento() {
  const [eleccion, setEleccion] = useState<EleccionPersona>(SIN_ELECCION);
  const elegir = useCallback((p: PersonaElegida) => setEleccion(e => elegirPrincipal(e, p)), []);
  const elegirSegunda = useCallback((p: PersonaElegida) => setEleccion(e => elegirSecundaria(e, p)), []);
  const noAplica = useCallback(() => setEleccion(elegirNoAplica()), []);
  const sinSegunda = useCallback(() => setEleccion(e => quitarSecundaria(e)), []);
  const dejarSinIdentificar = useCallback(() => setEleccion(SIN_ELECCION), []);
  return { eleccion, elegir, elegirSegunda, noAplica, sinSegunda, dejarSinIdentificar };
}

export type PersonaMovimiento = ReturnType<typeof usePersonaMovimiento>;
