import { z } from 'zod';
import { ENV } from '../config/env.js';
import { contextoGalponActual } from '../config/contexto-galpon.js';
import { esUrlComprobanteValida, perteneceAlGalpon } from '../utils/comprobante-url.js';

/** URL de un comprobante subido al bucket de este sistema (validación compartida pagos/cobros/cochinito). */
export const comprobanteUrlSchema = z.string().refine(ruta => esUrlComprobanteValida(ruta, ENV.SUPABASE_URL), 'Comprobante inválido.');

export const fotoPesajeSchema = z.string().refine(ruta => {
  const galpon = contextoGalponActual();
  return !galpon || perteneceAlGalpon(ruta, galpon.id);
}, 'La foto debe pertenecer a esta operación.');

export function fotoUrlSchema(mensaje = 'URL de imagen inválida.') {
  const url = z.string().url();
  return z.string().refine(ruta => {
    const galpon = contextoGalponActual();
    return galpon ? perteneceAlGalpon(ruta, galpon.id) : url.safeParse(ruta).success;
  }, mensaje);
}
