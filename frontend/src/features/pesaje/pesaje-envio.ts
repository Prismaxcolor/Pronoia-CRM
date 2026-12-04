/** Pesajes y traslados con guardado local previo al envío cuando el modo sin conexión está habilitado. */
import { subirFotosLocal, type FotoLocal } from '../../lib/foto-picker';
import { subirFotoTicket } from '../../services/storage-service';
import {
  crearGuardadorFotosLocal, encolarOperacion, nuevoIdOperacion,
  sePuedeEncolarTrasFallo, type GuardadorFotosLocal,
} from '../../lib/offline/cola-guardado';
import { colaDisponible, procesarCola, type OperacionCola } from '../../lib/offline/cola';
import { estaOnline } from '../../lib/offline/conexion';
import { offlineHabilitado } from '../../lib/offline/sesion';
import { getToken } from '../../services/api-client';
import { usuarioDeToken } from '../../lib/offline/cola-red';

export interface EnvioPesaje {
  id: string;
  modo: 'cola' | 'enlinea';
  guardador?: GuardadorFotosLocal;
  capturadoEn: string;
  usuarioId: string | null;
  /** Sube las fotos (en línea) o las guarda en el teléfono (sin red); devuelve URLs o referencias locales. */
  subirFotos(fotos: FotoLocal[]): Promise<string[] | null>;
}

/** `idPrevio`: el id de un intento anterior de este mismo formulario (se conserva hasta guardar con éxito). */
export function iniciarEnvio(idPrevio: string | null): EnvioPesaje {
  const id = idPrevio ?? nuevoIdOperacion();
  const modo = offlineHabilitado() && colaDisponible() ? 'cola' : 'enlinea';
  const guardador = modo === 'cola' ? crearGuardadorFotosLocal(id) : undefined;
  const subir = guardador ? guardador.subir : subirFotoTicket;
  return {
    id, modo, guardador,
    capturadoEn: new Date().toISOString(),
    usuarioId: usuarioDeToken(getToken()),
    subirFotos: fotos => subirFotosLocal(fotos, subir),
  };
}

export type ResultadoEnLinea<T> = ({ error?: undefined } & T) | { error: string; red?: boolean };

export type ResultadoEnvio<T> =
  | { tipo: 'enviado'; resultado: T }
  | { tipo: 'encolado'; op: OperacionCola }
  | { tipo: 'error'; mensaje: string };

export interface DatosEnvio<P extends object, T> {
  envio: EnvioPesaje;
  tipo: string;
  endpoint: string;
  metodo?: 'POST' | 'PATCH';
  payload: P;
  descripcion: string;
  enviarEnLinea(cuerpo: P & { clientRequestId: string; capturadoEn: string }): Promise<ResultadoEnLinea<T>>;
}

export async function enviarOEncolar<P extends object, T>(d: DatosEnvio<P, T>): Promise<ResultadoEnvio<T>> {
  const { envio } = d;
  if (!envio.usuarioId || envio.usuarioId !== usuarioDeToken(getToken())) {
    await envio.guardador?.descartar();
    return { tipo: 'error', mensaje: 'La sesión cambió durante el guardado. Vuelve a abrir el pesaje con tu cuenta.' };
  }
  const encolar = async (): Promise<ResultadoEnvio<T>> => {
    const r = await encolarOperacion({
      id: envio.id, tipo: d.tipo, endpoint: d.endpoint, metodo: d.metodo ?? 'POST',
      payload: d.payload, descripcion: d.descripcion, capturadoEn: envio.capturadoEn, guardador: envio.guardador,
    });
    if (!r.ok) return { tipo: 'error', mensaje: r.error };
    if (estaOnline()) void procesarCola().catch(() => undefined);
    return { tipo: 'encolado', op: r.op };
  };

  if (envio.modo === 'cola') return encolar();

  const cuerpo = { ...d.payload, clientRequestId: envio.id, capturadoEn: envio.capturadoEn };
  const resultado = await d.enviarEnLinea(cuerpo);
  if (resultado.error === undefined) return { tipo: 'enviado', resultado: resultado as T };
  if (resultado.red && sePuedeEncolarTrasFallo(true)) return encolar();
  return { tipo: 'error', mensaje: resultado.error };
}
