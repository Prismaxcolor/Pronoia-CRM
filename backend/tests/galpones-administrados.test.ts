import { describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

const id = '11af7c76-e9fe-43af-9742-3b0c0bca14cf';
const otroId = '14b2e669-e93c-4e73-bf6b-fa9c7611b8b1';
const web = 'https://valencia.example.test';
const clave = 'a'.repeat(43);
const destino = { id, web, api: web, clave };

describe('configuración de galpones administrados', () => {
  it('acepta un origen independiente que sirve su web y API', async () => {
    const { leerDestinosGalpones } = await import('../src/config/galpones.js');
    expect(leerDestinosGalpones(JSON.stringify([destino]), ['https://principal.example.test'])).toEqual([destino]);
  });

  it('rechaza configuraciones que comparten origen, identidad o clave', async () => {
    const { leerDestinosGalpones } = await import('../src/config/galpones.js');
    expect(() => leerDestinosGalpones(JSON.stringify([destino]), [web])).toThrow();
    expect(() => leerDestinosGalpones(JSON.stringify([{ ...destino, api: 'https://api.example.test' }]), [])).toThrow();
    const otraWeb = 'https://maracay.example.test';
    expect(() => leerDestinosGalpones(JSON.stringify([destino, { ...destino, web: otraWeb, api: otraWeb }]), [])).toThrow();
    expect(() => leerDestinosGalpones(JSON.stringify([destino, { id: otroId, web: otraWeb, api: otraWeb, clave }]), [])).toThrow();
  });

  it('exige HTTPS y rechaza rutas, redirecciones encubiertas y secretos cortos', async () => {
    const { leerDestinosGalpones } = await import('../src/config/galpones.js');
    for (const origen of ['http://valencia.example.test', `${web}/otra`, 'https://user:pass@valencia.example.test']) {
      expect(() => leerDestinosGalpones(JSON.stringify([{ ...destino, web: origen, api: origen }]), [])).toThrow();
    }
    expect(() => leerDestinosGalpones(JSON.stringify([{ ...destino, clave: 'corta' }]), [])).toThrow();
    expect(() => leerDestinosGalpones('credencial-que-no-debe-aparecer', [])).toThrow('no contiene JSON válido');
  });
});

describe('URLs privadas de galpones', () => {
  it('solo acepta el archivo del bucket esperado en el origen del galpón', async () => {
    vi.resetModules();
    vi.stubEnv('GALPON_INSTANCIA_ID', id);
    vi.stubEnv('GALPON_INSTANCIA_CLAVE', clave);
    vi.stubEnv('GALPON_WEB_ORIGEN', web);
    try {
      const { esUrlDeBucketValida } = await import('../src/utils/comprobante-url.js');
      const supabase = 'https://db.example.test';
      const adjunto = `/api/uploads/privado/comprobantes/${otroId}.jpg`;
      expect(esUrlDeBucketValida(web + adjunto, supabase, 'comprobantes')).toBe(true);
      expect(esUrlDeBucketValida('https://principal.example.test' + adjunto, supabase, 'comprobantes')).toBe(false);
      expect(esUrlDeBucketValida(web + adjunto, supabase, 'bancas')).toBe(false);
      expect(esUrlDeBucketValida(supabase + `/storage/v1/object/public/comprobantes/${otroId}.jpg`, supabase, 'comprobantes')).toBe(false);
      expect(esUrlDeBucketValida(web + adjunto + '?token=x', supabase, 'comprobantes')).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

describe('sesiones por operación', () => {
  it('rechaza tokens del principal y de otro galpón incluso con la misma clave de firma', async () => {
    vi.resetModules();
    const secreto = 'clave de sesion solo para este test';
    vi.stubEnv('JWT_SECRET', secreto);
    vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:1');
    vi.stubEnv('SUPABASE_SERVICE_KEY', 'solo-pruebas');
    vi.stubEnv('GALPON_INSTANCIA_ID', id);
    vi.stubEnv('GALPON_INSTANCIA_CLAVE', clave);
    vi.stubEnv('GALPON_WEB_ORIGEN', web);
    try {
      const { verificarToken } = await import('../src/services/auth-service.js');
      const cuenta = { sub: otroId, rol: 'superadmin', email: 'gerente@example.test' };
      const local = jwt.sign(cuenta, secreto, { issuer: `pronoia-galpon:${id}` });
      expect(verificarToken(local).sub).toBe(otroId);
      expect(() => verificarToken(jwt.sign(cuenta, secreto))).toThrow('otra operación');
      expect(() => verificarToken(jwt.sign(cuenta, secreto, { issuer: `pronoia-galpon:${otroId}` }))).toThrow('otra operación');
      vi.stubEnv('GALPON_INSTANCIA_ID', undefined);
      vi.stubEnv('GALPON_INSTANCIA_CLAVE', undefined);
      vi.resetModules();
      const principal = await import('../src/services/auth-service.js');
      expect(() => principal.verificarToken(local)).toThrow('otra operación');
      expect(principal.verificarToken(jwt.sign(cuenta, secreto)).sub).toBe(otroId);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it('protege la gestión, los adjuntos y el registro en el servidor del galpón', async () => {
    vi.resetModules();
    vi.stubEnv('JWT_SECRET', 'pronoia-pruebas-galpones-dummy-key-0000');
    vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:1');
    vi.stubEnv('SUPABASE_SERVICE_KEY', 'solo-pruebas');
    vi.stubEnv('GALPON_INSTANCIA_ID', id);
    vi.stubEnv('GALPON_INSTANCIA_CLAVE', clave);
    vi.stubEnv('GALPON_WEB_ORIGEN', web);
    const { default: app } = await import('../src/app.js');
    const servidor = app.listen(0, '127.0.0.1');
    try {
      await once(servidor, 'listening');
      const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
      expect((await fetch(base + '/health')).status).toBe(200);
      expect((await fetch(base + '/api/galpon-instancia/info')).status).toBe(401);
      expect((await fetch(base + `/api/uploads/privado/comprobantes/${otroId}.jpg`)).status).toBe(401);
      const post = (ruta: string, body: unknown) => fetch(base + ruta, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      expect((await post('/api/galpon-instancia/gestion', { id, operacion: { tipo: 'gerentes' } })).status).toBe(404);
      expect((await post('/api/galpon-instancia/entrada', { codigo: 'inválido' })).status).toBe(400);
      expect((await post('/api/auth/register', {
        nombre: 'Persona de prueba', email: 'gerente@example.test', password: 'solo-para-pruebas',
      })).status).toBe(403);
    } finally {
      const cerrado = once(servidor, 'close');
      servidor.close();
      servidor.closeAllConnections();
      await cerrado;
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  }, 15000);
});
