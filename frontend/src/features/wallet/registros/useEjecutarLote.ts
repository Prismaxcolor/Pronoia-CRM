import { useRef, useState } from 'react';
import type { Movimiento } from '@shared/types/index.js';
import type { OperacionMasiva, RespuestaMasiva } from '@shared/types/movimientos-masivo.js';
import { nuevoIdIntento } from '../../cochinito/formulario/movimiento-logica';
import { procesarLotes, type RespuestaEnvio } from './registros-lotes';
import { combinarInformes, crearGestorIdLote, dividirEnLotes, idsAplicados } from './registros-seleccion-multiple';

interface Opciones {
  operacion: OperacionMasiva;
  /** Los movimientos CONGELADOS al abrir el diálogo: lo que se resume en pantalla es lo que se envía. */
  movimientos: readonly Movimiento[];
  /** Lo demás que identifica el contenido del lote (motivo, nota, categoría). */
  dato: string;
  tamano: number;
  ejecutar: (ids: readonly string[], clientRequestId: string) => Promise<RespuestaEnvio>;
}

/**
 * Envío de una selección desde un diálogo, en llamadas pequeñas en serie con su propio `clientRequestId` cada una.
 * Mientras el contenido no cambie, un doble clic o un reintento reutiliza los mismos identificadores (el servidor no
 * repite lo ya hecho) y se conservan los informes de las llamadas terminadas. Un segundo clic en pleno envío se ignora.
 */
export function useEjecutarLote({ operacion, movimientos, dato, tamano, ejecutar }: Opciones) {
  const lotes = dividirEnLotes(movimientos.map(m => m.id), tamano);
  const firma = `${operacion}|${dato}|${lotes.map(l => l.join(',')).join(';')}`;
  const gestores = useRef(lotes.map(() => crearGestorIdLote(nuevoIdIntento)));
  const previos = useRef<Array<RespuestaMasiva | null>>([]);
  const firmaPrevios = useRef(firma);
  const enCurso = useRef(false);
  const [progreso, setProgreso] = useState<{ hechos: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [informe, setInforme] = useState<RespuestaMasiva | null>(null);
  // Lo ya terminado si el proceso se detuvo a medias: la pantalla está desactualizada y no se puede cambiar el contenido.
  const [hechos, setHechos] = useState<Array<RespuestaMasiva | null>>([]);

  const enviar = async () => {
    if (enCurso.current) return;
    enCurso.current = true;
    setError(null);
    // Si cambió el contenido (otro motivo, otra nota) lo hecho antes era de otro envío: no se reutiliza.
    if (firmaPrevios.current !== firma) { previos.current = []; firmaPrevios.current = firma; }
    setProgreso({ hechos: previos.current.filter(Boolean).length, total: lotes.length });
    const r = await procesarLotes({
      operacion, lotes, previos: previos.current, idDe: i => gestores.current[i].para(`${firma}#${i}`), enviar: ejecutar,
      alAvanzar: (hechos, total) => setProgreso({ hechos, total }),
    });
    previos.current = r.informes;
    setHechos(r.informes);
    enCurso.current = false;
    setProgreso(null);
    if (r.error) { setError(r.error); return; }
    setInforme(combinarInformes(operacion, r.informes as RespuestaMasiva[]));
  };

  return { guardando: progreso !== null, progreso, error, informe, enviar, parcial: hechos.some(Boolean), idsAplicados: idsAplicados(hechos) };
}
