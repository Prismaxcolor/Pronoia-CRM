import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { createClient } from '@supabase/supabase-js';
import { ENV } from '../config/env.js';
import { supabaseAdmin } from '../config/supabase.js';
import { esObjetoInexistente } from '../utils/migracion-pendiente.js';

const EMISOR = 'pronoia:galpon-compartido';
const AUDIENCIA = 'pronoia:operacion';
const claimsSchema = z.object({ sub: z.string().uuid(), galpon: z.string().uuid() });
export type AmbitoGalpon = z.infer<typeof claimsSchema>;

export function firmarSesionGalpon(ambito: AmbitoGalpon): string {
  return jwt.sign(ambito, ENV.JWT_SECRET, { issuer: EMISOR, audience: AUDIENCIA, expiresIn: '8h' });
}

export function leerSesionGalpon(token: string): AmbitoGalpon | null {
  try {
    const payload = jwt.verify(token, ENV.JWT_SECRET, { algorithms: ['HS256'], issuer: EMISOR, audience: AUDIENCIA });
    const validacion = claimsSchema.safeParse(payload);
    return validacion.success ? validacion.data : null;
  } catch {
    return null;
  }
}

export async function comprobarAmbitoGalpon(ambito: AmbitoGalpon): Promise<'duenio' | 'gerente' | null> {
  const { data, error } = await supabaseAdmin.rpc('resolver_ambito_galpon', {
    p_usuario: ambito.sub, p_galpon: ambito.galpon,
  });
  if (error && !esObjetoInexistente(error)) throw new Error('No se pudo verificar el acceso al galpón.');
  return data === 'duenio' || data === 'gerente' ? data : null;
}

export async function prepararActorGalpon(ambito: AmbitoGalpon): Promise<boolean> {
  const { data, error } = await supabaseAdmin.rpc('preparar_actor_galpon', {
    p_usuario: ambito.sub, p_galpon: ambito.galpon,
  });
  return !error && data === true;
}

export function clienteCatalogoGalpon(ambito: AmbitoGalpon) {
  const esquema = nombreGalpon(ambito);
  const cliente = createClient(ENV.SUPABASE_URL, ENV.SUPABASE_SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { 'x-pronoia-actor': ambito.sub, 'x-pronoia-ambito': ambito.galpon } },
  });
  return cliente.schema(esquema);
}

export function nombreGalpon(ambito: AmbitoGalpon): string {
  return 'galpon_' + ambito.galpon.replaceAll('-', '').toLowerCase();
}
