import { getToken } from './api-client';
import { rastrearTrabajo } from '../lib/trabajo-en-vuelo';

import { API_URL } from '../lib/api-url';
import { baseApiGalpon } from '../lib/operacion-galpon';

async function subirArchivo(tipo: 'productos' | 'tickets' | 'taras' | 'comprobantes' | 'traslados' | 'clientes' | 'proveedores' | 'almacenes' | 'lotes' | 'bancas' | 'categorias', file: File): Promise<string | null> {
  const formData = new FormData();
  formData.append('file', file);

  const token = getToken();
  const privada = baseApiGalpon !== null;
  const ruta = privada ? `${baseApiGalpon}/comprobantes` : `/api/uploads/${tipo}`;
  const resp = await rastrearTrabajo('subida', () => fetch(API_URL + ruta, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: formData,
  }));

  if (!resp.ok) return null;
  const data = (await resp.json()) as { url?: string; ruta?: string };
  return (privada ? data.ruta : data.url) ?? null;
}

export function subirImagenProducto(file: File): Promise<string | null> {
  return subirArchivo('productos', file);
}

/** Sube una foto de evidencia del pesaje. */
export function subirFotoTicket(file: File): Promise<string | null> {
  return subirArchivo('tickets', file);
}

/** Sube la foto de una tara predefinida. */
export function subirFotoTara(file: File): Promise<string | null> {
  return subirArchivo('taras', file);
}

/** Sube la foto del comprobante de un pago (transferencia, USDT, etc.). */
export function subirComprobantePago(file: File): Promise<string | null> {
  return subirArchivo('comprobantes', file);
}

/** Sube una foto de evidencia de recepción de un traslado entre almacenes. */
export function subirFotoTraslado(file: File): Promise<string | null> {
  return subirArchivo('traslados', file);
}

/** Sube la foto de un cliente (para el selector visual en Nueva Factura). */
export function subirFotoCliente(file: File): Promise<string | null> {
  return subirArchivo('clientes', file);
}

/** Sube la foto de un proveedor (para el selector visual en Nueva Factura). */
export function subirFotoProveedor(file: File): Promise<string | null> {
  return subirArchivo('proveedores', file);
}

/** Sube la foto de un almacén. */
export function subirFotoAlmacen(file: File): Promise<string | null> {
  return subirArchivo('almacenes', file);
}

/** Sube la imagen (logo o foto) de una cuenta/caja de Wallet. */
export function subirImagenBanca(file: File): Promise<string | null> {
  return subirArchivo('bancas', file);
}

/** Sube la imagen (logo) de una categoría del Wallet. */
export function subirImagenCategoria(file: File): Promise<string | null> {
  return subirArchivo('categorias', file);
}

/** Sube la foto de un lote. */
export function subirFotoLote(file: File): Promise<string | null> {
  return subirArchivo('lotes', file);
}
