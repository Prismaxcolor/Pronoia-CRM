import { describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { ENV } from '../src/config/env.js';
import { enContextoGalpon } from '../src/config/contexto-galpon.js';
import { supabaseAdmin } from '../src/config/supabase.js';
import { comprobanteUrlSchema } from '../src/schemas/comprobantes.js';
import { verificarToken } from '../src/services/auth-service.js';
import { clienteCatalogoGalpon, firmarSesionGalpon, leerSesionGalpon, nombreGalpon } from '../src/services/sesion-galpon-compartido.js';

const ambito = { sub: 'fd70aa00-6666-4000-8000-000000000001', galpon: 'fd70aa00-8765-4000-8000-000000000002' };

describe('sesión de galpón en la base compartida', () => {
  it('vincula la cuenta y el galpón, y no abre las rutas del principal', () => {
    const token = firmarSesionGalpon(ambito);
    expect(leerSesionGalpon(token)).toEqual(ambito);
    expect(() => verificarToken(token)).toThrow();
    expect(nombreGalpon(ambito)).toBe('galpon_fd70aa00876540008000000000000002');
  });

  it('rechaza un token principal, un identificador inválido y una sesión expirada', () => {
    expect(leerSesionGalpon(jwt.sign({ sub: ambito.sub }, ENV.JWT_SECRET))).toBeNull();
    const claims = { issuer: 'pronoia:galpon-compartido', audience: 'pronoia:operacion' };
    expect(leerSesionGalpon(jwt.sign({ ...ambito, galpon: 'public' }, ENV.JWT_SECRET, claims))).toBeNull();
    expect(leerSesionGalpon(jwt.sign(ambito, ENV.JWT_SECRET, { ...claims, expiresIn: -1 }))).toBeNull();
  });

  it('mantiene separados los clientes y los comprobantes de dos peticiones concurrentes', async () => {
    const otro = { ...ambito, galpon: 'fd70aa00-8765-4000-8000-000000000001' };
    const ruta = `/api/galpones-compartidos/${ambito.galpon}/comprobantes/fd70aa00-8765-4000-8000-000000000003.png`;
    const consultar = (sesion: typeof ambito) =>
      enContextoGalpon(sesion.galpon, clienteCatalogoGalpon(sesion), async () => {
        await Promise.resolve();
        expect(() => supabaseAdmin.storage).toThrow();
        expect(() => supabaseAdmin.schema('public')).toThrow();
        expect(supabaseAdmin.from('productos').select()).toMatchObject({ schema: nombreGalpon(sesion) });
        return comprobanteUrlSchema.safeParse(ruta).success;
      });
    expect(await Promise.all([consultar(ambito), consultar(otro)])).toEqual([true, false]);
    expect(comprobanteUrlSchema.safeParse(ruta).success).toBe(false);
    expect(supabaseAdmin.storage).toBeDefined();
  });
});
