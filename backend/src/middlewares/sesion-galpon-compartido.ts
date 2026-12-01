import type { Request, Response, NextFunction } from 'express';
import { enContextoGalpon } from '../config/contexto-galpon.js';
import { obtenerUsuarioPorId } from '../services/auth-service.js';
import { clienteCatalogoGalpon, comprobarAmbitoGalpon, leerSesionGalpon } from '../services/sesion-galpon-compartido.js';

declare global {
  namespace Express {
    interface Request {
      galponAutenticado?: string;
    }
  }
}

const colecciones = new Set([
  '/api/productos', '/api/tipos-material', '/api/almacenes', '/api/proveedores',
  '/api/tickets-pesaje', '/api/facturas-compra', '/api/cochinito/bancas',
  '/api/cochinito/categorias', '/api/cochinito/movimientos',
]);
const detalle = /^\/api\/(?:cochinito\/movimientos|tickets-pesaje|facturas-compra)\/[0-9a-f-]{36}$/i;

export async function sesionGalponCompartido(req: Request, res: Response, next: NextFunction) {
  const autorizacion = req.get('authorization');
  if (!autorizacion?.startsWith('Bearer ') || req.path === '/api/galpones-compartidos'
    || req.path.startsWith('/api/galpones-compartidos/')) {
    next();
    return;
  }
  const ambito = leerSesionGalpon(autorizacion.slice(7));
  if (!ambito) { next(); return; }
  const ruta = req.path.replace(/\/$/, '');
  const perfil = req.method === 'GET' && (ruta === '/api/auth/me' || ruta === '/api/auth/offline-config');
  if (!perfil && !((req.method === 'GET' || req.method === 'POST') && colecciones.has(ruta))
    && !(req.method === 'GET' && detalle.test(ruta))) {
    res.status(403).json({ error: 'Esta opción aún no está habilitada para el galpón.' });
    return;
  }
  res.set('Cache-Control', 'no-store');
  try {
    const rol = await comprobarAmbitoGalpon(ambito);
    const usuario = rol ? await obtenerUsuarioPorId(ambito.sub) : null;
    if (!usuario) { res.status(403).json({ error: 'No tienes acceso a este galpón.' }); return; }
    if (ruta === '/api/auth/me') {
      res.json({ usuario: { ...usuario, rol: 'superadmin', telegramChatId: null, telegramLinkedAt: null, telegramVinculado: false } });
      return;
    }
    if (ruta === '/api/auth/offline-config') { res.json({ activo: false, ahoraServidor: Date.now() }); return; }
    req.galponAutenticado = ambito.galpon;
    req.user = { sub: ambito.sub, email: usuario.email, rol: 'superadmin' };
    enContextoGalpon(ambito.galpon, clienteCatalogoGalpon(ambito), next);
  } catch {
    res.status(503).json({ error: 'No se pudo verificar la sesión del galpón.' });
  }
}
