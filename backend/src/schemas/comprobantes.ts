import { z } from 'zod';
import { ENV } from '../config/env.js';
import { contextoGalponActual } from '../config/contexto-galpon.js';
import { esUrlComprobanteValida } from '../utils/comprobante-url.js';
import { NOMBRE_ARCHIVO_GALPON } from '../utils/galpon-archivos.js';

/** URL de un comprobante subido al bucket de este sistema (validación compartida pagos/cobros/cochinito). */
export const comprobanteUrlSchema = z
  .string()
  .refine(u => {
    const galpon = contextoGalponActual();
    if (!galpon) return esUrlComprobanteValida(u, ENV.SUPABASE_URL);
    const prefijo = `/api/galpones-compartidos/${galpon.id}/comprobantes/`;
    return u.startsWith(prefijo) && NOMBRE_ARCHIVO_GALPON.test(u.slice(prefijo.length));
  }, 'Comprobante inválido.');
