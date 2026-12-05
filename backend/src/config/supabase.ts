import { createClient } from '@supabase/supabase-js';
import { ENV } from './env.js';
import { contextoGalponActual } from './contexto-galpon.js';

if (!ENV.SUPABASE_URL || !ENV.SUPABASE_SERVICE_KEY) {
  throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_KEY en .env');
}

const principal = createClient(ENV.SUPABASE_URL, ENV.SUPABASE_SERVICE_KEY);

export async function almacenamientoDeGalpon(id: string) {
  const bucket = 'galpon_' + id.toLowerCase().replaceAll('-', '');
  const { data, error } = await principal.storage.getBucket(bucket);
  if (error || data?.public !== false) return null;
  return principal.storage.from(bucket);
}

/** Conserva el cliente principal fuera de un galpón. Dentro, solo expone consultas de su esquema. */
export const supabaseAdmin = new Proxy(principal, {
  get(target, propiedad, receiver) {
    const ambito = contextoGalponActual();
    if (ambito) {
      if (propiedad === 'from') return ambito.cliente.from.bind(ambito.cliente);
      if (propiedad === 'rpc') return ambito.cliente.rpc.bind(ambito.cliente);
      throw new Error('Este acceso no está habilitado dentro de un galpón.');
    }
    return Reflect.get(target, propiedad, receiver);
  },
});
