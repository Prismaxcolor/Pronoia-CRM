import { ApiError } from './api-client';

/**
 * ¿Un fallo al ENVIAR deja en duda si el servidor guardó la operación? Sí si no hubo respuesta (sin red, tiempo agotado,
 * respuesta cortada) o si respondió 5xx/408: pudo haber guardado y fallar al responder. Un 409 con `reintentar` ("esta operación se está
 * procesando") tampoco es un rechazo: la operación ORIGINAL sigue en curso y puede terminar guardándose. Un 4xx de
 * validación, saldo o permisos sí es un rechazo: no se guardó nada con ese intento.
 */
export function resultadoDesconocido(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  return err.status >= 500 || err.status === 408 || (err.status === 409 && err.reintentar);
}

/** Código HTTP del fallo, si el servidor llegó a responder. */
export function estadoDeError(err: unknown): number | undefined {
  return err instanceof ApiError ? err.status : undefined;
}
