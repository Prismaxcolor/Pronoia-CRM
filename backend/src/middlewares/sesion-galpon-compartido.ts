import type { Request, Response, NextFunction } from 'express';
import { enContextoGalpon } from '../config/contexto-galpon.js';
import { obtenerUsuarioPorId } from '../services/auth-service.js';
import { clienteCatalogoGalpon, comprobarAmbitoGalpon, leerSesionGalpon } from '../services/sesion-galpon-compartido.js';
import { obtenerOfflineConfig } from '../services/offline-config-service.js';

declare global {
  namespace Express {
    interface Request {
      galponAutenticado?: string;
    }
  }
}

const recursosOperativos = new Set([
  'productos', 'clientes', 'listas-precios', 'tipos-material', 'proveedores', 'tickets-pesaje',
  'facturas-compra', 'facturas-venta', 'inventario', 'transformaciones', 'lotes', 'taras',
  'vehiculos', 'pagos', 'cobros', 'cochinito', 'mesa-cambio', 'nomina', 'panorama', 'citas',
  'almacenes', 'traslados', 'packing-lists', 'exportaciones', 'metricas', 'tomas-fisicas', 'auditoria',
]);
const rutasIntegraciones = /\/(?:telegram|webhook|cron|vincular)(?:\/|$)/i;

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
  const recurso = /^\/api\/([a-z-]+)(?:\/|$)/.exec(ruta)?.[1];
  const operativa = recurso && !rutasIntegraciones.test(ruta)
    && (recursosOperativos.has(recurso) || (recurso === 'tasas' && req.method === 'GET'));
  if (!perfil && !operativa) {
    res.status(403).json({ error: 'Esta opción aún no está habilitada para el galpón.' });
    return;
  }
  res.set('Cache-Control', 'no-store');
  try {
    const rol = await comprobarAmbitoGalpon(ambito);
    const usuario = rol ? await obtenerUsuarioPorId(ambito.sub) : null;
    if (!usuario) { res.status(403).json({ error: 'No tienes acceso a este galpón.' }); return; }
    if (ruta === '/api/auth/me') {
      res.json({ usuario: {
        ...usuario,
        rol: 'superadmin',
        puedeVolverAlPanelGeneral: rol === 'duenio',
        telegramChatId: null,
        telegramLinkedAt: null,
        telegramVinculado: false,
      } });
      return;
    }
    const cliente = clienteCatalogoGalpon(ambito);
    if (ruta === '/api/auth/offline-config') {
      const config = await obtenerOfflineConfig(ambito.sub, async clave => {
        const { data, error } = await cliente.from('configuracion_secreta').select('valor').eq('clave', clave).maybeSingle();
        if (error) throw new Error('No se pudo leer la configuración del galpón.');
        return data?.valor;
      });
      res.json(config);
      return;
    }
    req.galponAutenticado = ambito.galpon;
    req.user = { sub: ambito.sub, email: usuario.email, rol: 'superadmin' };
    enContextoGalpon(ambito.galpon, cliente, next);
  } catch {
    res.status(503).json({ error: 'No se pudo verificar la sesión del galpón.' });
  }
}
