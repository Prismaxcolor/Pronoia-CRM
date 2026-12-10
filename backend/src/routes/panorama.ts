import { Router, type Request, type Response } from 'express';
import { requireAuth, requireAlgunPermiso, requireSuperadmin } from '../middlewares/require-auth.js';
import { validateBody } from '../middlewares/validate.js';
import { validarUuidParam } from '../middlewares/validate-uuid-param.js';
import { actualizarInversionSchema, crearInversionSchema } from '../schemas/panorama.js';
import {
  actualizarInversion, archivarInversion, crearInversion, historialInversion, listarInversiones, type FalloPanorama,
} from '../services/panorama-service.js';
import { PERMISO_INVERSIONES } from '../utils/panorama-permisos.js';
import { logger, clienteIp } from '../utils/logger.js';

const router = Router();

router.use(requireAuth, requireSuperadmin('Solo un superadmin puede acceder al Panorama.'));

function responderFallo(res: Response, f: FalloPanorama): void {
  res.status(f.codigo).json({ error: f.error });
}

function auditar(req: Request, evento: string, inversionId: string): void {
  logger.info({ evento, ip: clienteIp(req), userId: req.user!.sub, inversionId });
}

router.get('/inversiones', requireAlgunPermiso(PERMISO_INVERSIONES.ver), async (_req, res) => {
  const r = await listarInversiones();
  if ('error' in r) return responderFallo(res, r);
  res.json(r);
});

router.get('/inversiones/:id/historial', validarUuidParam('id'), requireAlgunPermiso(PERMISO_INVERSIONES.ver), async (req, res) => {
  const r = await historialInversion(String(req.params.id));
  if ('error' in r) return responderFallo(res, r);
  res.json(r);
});

router.post('/inversiones', requireAlgunPermiso(PERMISO_INVERSIONES.crear), validateBody(crearInversionSchema), async (req, res) => {
  const r = await crearInversion(req.body, req.user!.sub);
  if ('error' in r) return responderFallo(res, r);
  auditar(req, 'inversion_creada', r.inversion.id);
  res.status(201).json(r);
});

router.patch(
  '/inversiones/:id',
  validarUuidParam('id'),
  requireAlgunPermiso(PERMISO_INVERSIONES.editar),
  validateBody(actualizarInversionSchema),
  async (req, res) => {
    const r = await actualizarInversion(String(req.params.id), req.body, req.user!.sub);
    if ('error' in r) return responderFallo(res, r);
    auditar(req, 'inversion_actualizada', String(req.params.id));
    res.json(r);
  },
);

router.delete('/inversiones/:id', validarUuidParam('id'), requireAlgunPermiso(PERMISO_INVERSIONES.archivar), async (req, res) => {
  const r = await archivarInversion(String(req.params.id), req.user!.sub);
  if ('error' in r) return responderFallo(res, r);
  auditar(req, 'inversion_archivada', String(req.params.id));
  res.json(r);
});

export default router;
