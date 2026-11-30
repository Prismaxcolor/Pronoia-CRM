/**
 * Envío del modal "+": sube los comprobantes y registra el movimiento (normal o transferencia con mesa de cambio).
 * Sin React. TOCA DINERO: arma exactamente los mismos cuerpos que armaba el modal anterior; el `clientRequestId`
 * (uno por apertura del modal) viaja en AMBAS rutas para que el servidor deduplique los reintentos.
 * Se prueba en backend/tests/wallet-formulario-envio.test.ts.
 */
import { registrarMovimiento } from '../../../services/comision-bancaria-service';
import { crearTransferenciaMesa } from '../../../services/transferencia-mesa-service';
import { subirComprobantePago } from '../../../services/storage-service';
import { subirFotosLocal, type FotoLocal } from '../../../lib/foto-picker';
import { cuerpoTransferenciaMesa, type FormularioMesa } from '../transferencia-mesa';
import { payloadMovimiento, type DatosEnvio } from './movimiento-logica';

export const MENSAJE_COMPROBANTE_FALLIDO = 'No se pudo subir el comprobante. Prueba de nuevo o registra el movimiento sin él.';

export interface EntradaEnvio {
  /** Todo lo del movimiento; los comprobantes se suben aquí (por eso no viajan en `datos`). */
  datos: Omit<DatosEnvio, 'comprobantes'>;
  comprobantes: FotoLocal[];
  mesa: { activa: boolean; form: FormularioMesa };
  /** Moneda de la cuenta destino (en una transferencia); la de origen si no hay destino. */
  monedaDestino: string;
  /** URLs de comprobantes ya subidas en un intento anterior en duda: se reutilizan (no se sube otra vez ni se mandan URLs distintas con el mismo id). */
  urlsPrevias?: string[] | null;
}

/** `desconocido`: no se sabe si el servidor guardó (sin red, 5xx). false = definitivamente NO se creó (rechazo 4xx o falló antes de enviar). */
export type ResultadoEnvio =
  | { ok: true; advertencia?: string; /** Id del movimiento creado: solo para la etiqueta de persona, que se asigna DESPUÉS. */ movimientoId?: string }
  | {
    ok: false;
    error: string;
    desconocido: boolean;
    /** Código HTTP si el servidor llegó a responder. */
    status?: number;
    /** Falló la subida de comprobantes: no se envió nada. */
    subida?: boolean;
    /** Comprobantes ya subidos (para reutilizarlos en un reintento). */
    urls?: string[];
  };

export const MENSAJE_ERROR_INESPERADO = 'Ocurrió un error inesperado al enviar. Verifica en Registros si el movimiento quedó guardado antes de reintentar.';

/** Agrega el id del movimiento creado (solo si el servidor lo devolvió) sin alterar nada más del resultado. */
function conId<T extends { ok: true }>(r: T, movimientoId: string | undefined): T & { movimientoId?: string } {
  return movimientoId ? { ...r, movimientoId } : r;
}

async function enviarConMesa(e: EntradaEnvio, urls: string[]): Promise<ResultadoEnvio> {
  const { datos } = e;
  const r = await crearTransferenciaMesa(cuerpoTransferenciaMesa(e.mesa.form, {
    bancaId: datos.bancaId, bancaDestinoId: datos.bancaDestinoId, monto: datos.monto, montoDestino: datos.montoDestino,
    descripcion: datos.descripcion, referencia: datos.referencia, fecha: datos.fecha, comprobantes: urls,
    monedaOrigen: datos.moneda, monedaDestino: e.monedaDestino, clientRequestId: datos.clientRequestId,
  }));
  if ('error' in r) return { ok: false, error: r.error, desconocido: r.desconocido, status: r.status, urls };
  return conId({ ok: true }, r.transferencia.movimiento?.id);
}

async function subirComprobantes(fotos: FotoLocal[]): Promise<string[] | null> {
  try {
    return await subirFotosLocal(fotos, subirComprobantePago);
  } catch {
    return null;
  }
}

/**
 * Sube los comprobantes y registra. NUNCA lanza. Si falla la subida no se envía nada (definitivo, no se creó). Una excepción
 * durante el envío se trata como resultado DESCONOCIDO: pudo haber llegado al servidor.
 */
export async function enviarMovimiento(e: EntradaEnvio): Promise<ResultadoEnvio> {
  const urls = e.urlsPrevias ?? await subirComprobantes(e.comprobantes);
  if (!urls) return { ok: false, error: MENSAJE_COMPROBANTE_FALLIDO, desconocido: false, subida: true };
  try {
    if (e.datos.tipo === 'transferencia' && e.mesa.activa) return await enviarConMesa(e, urls);
    const r = await registrarMovimiento(payloadMovimiento({ ...e.datos, comprobantes: urls }));
    if ('error' in r) return { ok: false, error: r.error, desconocido: r.desconocido, status: r.status, urls };
    return conId(r.advertencia ? { ok: true as const, advertencia: r.advertencia } : { ok: true as const }, r.movimiento.id);
  } catch {
    return { ok: false, error: MENSAJE_ERROR_INESPERADO, desconocido: true, urls };
  }
}
