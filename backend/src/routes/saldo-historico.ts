import { Router } from 'express';
import { requireAuth, requirePermiso } from '../middlewares/require-auth.js';
import { filtroSaldoHistoricoSchema } from '../schemas/saldo-historico.js';
import { obtenerSaldoHistorico } from '../services/saldo-historico-service.js';
import { bancasPermitidas } from '../services/banca-acceso-service.js';

/**
 * Saldo histórico diario por cuenta y total en USD (solo lectura). Se monta bajo /api/cochinito y reutiliza el
 * permiso del módulo (cochinito:ver) más el acceso por cuenta. Contrato: shared/types/saldo-historico.ts.
 */
const router = Router();

router.use(requireAuth);

router.get('/saldo-historico', requirePermiso('cochinito', 'ver'), async (req, res) => {
  const filtro = filtroSaldoHistoricoSchema.safeParse(req.query);
  if (!filtro.success) {
    res.status(400).json({ error: filtro.error.issues[0]?.message ?? 'Filtro inválido.' });
    return;
  }
  // Sin await: la consulta de accesos corre a la vez que las lecturas del servicio.
  const r = await obtenerSaldoHistorico(filtro.data, bancasPermitidas(req.user!.sub, req.user!.rol), req.user!.sub);
  if ('error' in r) {
    res.status(r.codigo).json({ error: r.error });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json(r.saldoHistorico);
});

export default router;
