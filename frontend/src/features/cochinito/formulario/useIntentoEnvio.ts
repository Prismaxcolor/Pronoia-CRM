import { useCallback, useRef, useState } from 'react';
import {
  almacenPersistente, borrarDuda, entradaDeFallo, estadoInicialIntento, guardarDuda, leerDudaReciente, puedeIniciar, textoDudaPrevia,
  transicionIntento, type CuerpoEnvio, type DudaGuardada, type EntradaIntento, type EstadoIntento, type FalloClasificable,
} from './intentos-logica';
import { nuevoIdIntento } from './movimiento-logica';

/**
 * Conecta la máquina de intentos (intentos-logica.ts) con React. El estado vive también en una referencia que se actualiza
 * de forma SÍNCRONA: dos pulsaciones seguidas de "Guardar" ven el mismo estado actual, no el del render anterior.
 * `clientRequestId`: UN solo UUID por apertura del modal; solo cambia con un rechazo de validación sin duda pendiente o al descartar.
 */
export function useIntentoEnvio(usuarioId: string | undefined) {
  const [estado, setEstado] = useState<EstadoIntento>(() => estadoInicialIntento(nuevoIdIntento()));
  const ref = useRef(estado);
  // Duda de una sesión anterior del modal (se cerró con un envío en duda): hay que revisar Registros antes de crear otro.
  const [dudaPrevia, setDudaPrevia] = useState<DudaGuardada | null>(() => leerDudaReciente(almacenPersistente(), usuarioId, Date.now()));
  const [ahora] = useState(() => Date.now());

  const aplicar = useCallback((entrada: EntradaIntento): EstadoIntento => {
    const siguiente = transicionIntento(ref.current, entrada, nuevoIdIntento);
    ref.current = siguiente;
    setEstado(siguiente);
    return siguiente;
  }, []);

  /**
   * Intenta empezar un envío: false si ya hay uno en curso (la segunda pulsación se ignora). Deja una marca "en vuelo"
   * en localStorage: si la página muere antes de saber el resultado, al reabrir se avisa (el movimiento pudo guardarse).
   */
  const iniciar = useCallback((resumen: string): boolean => {
    if (!puedeIniciar(ref.current)) return false;
    aplicar({ tipo: 'iniciar' });
    guardarDuda(almacenPersistente(), usuarioId, { en: Date.now(), fase: 'en-vuelo', id: ref.current.id, resumen });
    return true;
  }, [aplicar, usuarioId]);

  /** Resultado DEFINITIVO bueno: se borra la marca. */
  const exito = useCallback(() => { aplicar({ tipo: 'exito' }); borrarDuda(almacenPersistente(), usuarioId); }, [aplicar, usuarioId]);

  /**
   * Registra el fallo. Si queda en duda la marca pasa a "duda" (con el cuerpo congelado en el estado); si es un resultado
   * definitivo sin duda previa (rechazo, o fallo antes de enviar) se borra. Devuelve el estado resultante.
   */
  const fallo = useCallback((f: FalloClasificable, resumen: string, cuerpo: CuerpoEnvio): EstadoIntento => {
    const antes = ref.current;
    const siguiente = aplicar(entradaDeFallo({ ...f, cuerpo }));
    if (siguiente.enDuda) guardarDuda(almacenPersistente(), usuarioId, { en: Date.now(), fase: 'duda', id: siguiente.id, resumen });
    else if (!antes.enDuda) borrarDuda(almacenPersistente(), usuarioId);
    return siguiente;
  }, [aplicar, usuarioId]);

  /** Descarta el envío en duda (y su id): estado nuevo. La marca persistida SE CONSERVA (hay que revisar Registros). */
  const descartar = useCallback(() => { aplicar({ tipo: 'descartar' }); }, [aplicar]);

  /** "Ya revisé Registros: no se guardó": borra la duda, id nuevo y deja el formulario editable sin cerrar el modal. */
  const liberarDuda = useCallback(() => { aplicar({ tipo: 'descartar' }); borrarDuda(almacenPersistente(), usuarioId); }, [aplicar, usuarioId]);

  const confirmarRevisado = useCallback(() => { borrarDuda(almacenPersistente(), usuarioId); setDudaPrevia(null); }, [usuarioId]);

  return {
    intento: estado,
    estadoActual: () => ref.current,
    iniciar, exito, fallo, descartar, liberarDuda,
    dudaPrevia,
    textoDudaPrevia: dudaPrevia ? textoDudaPrevia(dudaPrevia, ahora) : null,
    confirmarRevisado,
  };
}
