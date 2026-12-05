import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth, requirePermiso, requireRol, reqTienePermiso } from '../middlewares/require-auth.js';
import { validarUuidParam } from '../middlewares/validate-uuid-param.js';
import { claveOperacionCliente } from '../middlewares/rate-limit.js';
import { filtroReglasSchema } from '../schemas/entidades-reglas.js';
import { cambiarRegla, listarReglas, sincronizarCatalogo } from '../services/entidades-reglas-service.js';
import { esFallo, type FalloEntidades } from '../services/entidades-wallet-datos.js';
import type { Actor } from '../utils/entidades-acceso.js';
import { logger, clienteIp } from '../utils/logger.js';

/**
 * Administración de las etiquetas por persona: lo que el sistema aprendió (listar, desactivar, reactivar, aprobar) y la
 * sincronización del catálogo. Solo superadmin y administración. Se monta bajo /api/cochinito. Sin borrados físicos.
 */
const router = Router();

router.use(requireAuth);

export const LIMITE_ADMIN_ENTIDADES_POR_MINUTO = 30;
const limitarAdmin = rateLimit({
  windowMs: 60 * 1000, limit: LIMITE_ADMIN_ENTIDADES_POR_MINUTO, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Demasiadas operaciones en poco tiempo. Reintenta en un minuto.' }, keyGenerator: claveOperacionCliente,
});
const soloAdministracion = requireRol('superadmin', 'administracion');

function actorDe(req: Request): Actor {
  return { userId: req.user!.sub, rol: req.user!.rol, puede: (recurso, accion) => reqTienePermiso(req, recurso, accion) };
}
function responderFallo(res: Response, f: FalloEntidades): void {
  res.status(f.codigo).json({ error: f.error });
}

router.get('/entidades/reglas', requirePermiso('cochinito', 'ver'), soloAdministracion, async (req, res) => {
  const filtro = filtroReglasSchema.safeParse(req.query);
  if (!filtro.success) { res.status(400).json({ error: filtro.error.issues[0]?.message ?? 'Filtro inválido.' }); return; }
  const r = await listarReglas(actorDe(req), filtro.data);
  if (esFallo(r)) return responderFallo(res, r);
  res.json(r);
});

function cambioDeRegla(accion: 'desactivar' | 'reactivar' | 'aprobar') {
  return async (req: Request, res: Response): Promise<void> => {
    const id = String(req.params.id);
    const r = await cambiarRegla(actorDe(req), id, accion);
    if (esFallo(r)) return responderFallo(res, r);
    logger.info({ evento: `entidad_regla_${accion}`, ip: clienteIp(req), userId: req.user!.sub, reglaId: id, cambio: r.cambio });
    res.json(r);
  };
}

const previo = [validarUuidParam('id'), requirePermiso('cochinito', 'ver'), soloAdministracion, limitarAdmin];
router.post('/entidades/reglas/:id/desactivar', ...previo, cambioDeRegla('desactivar'));
router.post('/entidades/reglas/:id/reactivar', ...previo, cambioDeRegla('reactivar'));
router.post('/entidades/reglas/:id/aprobar', ...previo, cambioDeRegla('aprobar'));

// Crea las personas que falten desde las fichas activas y actualiza nombre/estado de las vinculadas. Idempotente.
router.post('/entidades/sincronizar', requirePermiso('cochinito', 'ver'), soloAdministracion, limitarAdmin, async (req, res) => {
  const r = await sincronizarCatalogo(actorDe(req));
  if (esFallo(r)) return responderFallo(res, r);
  logger.info({ evento: 'entidades_sincronizacion_pedida', ip: clienteIp(req), userId: req.user!.sub, ...r });
  res.json(r);
});

export default router;
