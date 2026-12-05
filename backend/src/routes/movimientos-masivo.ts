import { Router, type NextFunction, type Request, type Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { requireAuth, requirePermiso, reqTienePermiso } from '../middlewares/require-auth.js';
import { cargarPermisosSiFaltan } from '../middlewares/cargar-permisos.js';
import { validateBody } from '../middlewares/validate.js';
import { anularMasivoSchema, categoriaMasivaSchema, notaMasivaSchema } from '../schemas/movimientos-masivo.js';
import {
  anularMasivo, cambiarCategoriaMasivo, cambiarNotaMasivo, ejecutarLoteIdempotente, type ActorMasivo, type FalloMasivo,
} from '../services/movimientos-masivo-service.js';
import type { OperacionMasiva, RespuestaMasiva } from '../utils/movimientos-masivo.js';
import { logger, clienteIp } from '../utils/logger.js';

/**
 * Acciones masivas de Registros (T9, fase 1), bajo /api/cochinito/masivo/movimientos/*. Ninguna acepta llave de
 * edición, montos, cuentas ni fechas. Anular y nota: solo superadmin (el servicio lo vuelve a comprobar con el rol
 * releído de la base). Categoría: permiso `cochinito:editar` y acceso de edición a la cuenta de CADA movimiento.
 */
const router = Router();

router.use(requireAuth);
router.use(limitarCuerpoMasivo);

/** Llamadas por minuto y usuario: el cliente divide una selección de hasta 100 registros en llamadas de 10. */
export const LIMITE_LOTES_MASIVOS_POR_MINUTO = 30;

/** Los cuerpos de estas rutas son pequeños (≤ 50 ids): se rechaza antes de procesar lo que declare más (el límite global es 100 kb). */
export const MAX_BYTES_CUERPO_MASIVO = 16 * 1024;

export function limitarCuerpoMasivo(req: Request, res: Response, next: NextFunction): void {
  const declarado = Number(req.headers['content-length'] ?? 0);
  if (Number.isFinite(declarado) && declarado > MAX_BYTES_CUERPO_MASIVO) {
    res.status(413).json({ error: 'La solicitud es demasiado grande.' });
    return;
  }
  next();
}

export const limitadorMasivo = rateLimit({
  windowMs: 60 * 1000,
  limit: LIMITE_LOTES_MASIVOS_POR_MINUTO,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiadas acciones masivas en poco tiempo. Espera un minuto y reintenta.' },
  keyGenerator: (req) => req.user?.sub ?? ipKeyGenerator(req.ip ?? 'na'),
});

const actorDe = (req: Request): ActorMasivo => ({ userId: req.user!.sub, email: req.user!.email, rol: req.user!.rol });

/** Responde el informe del lote: 200 si se aplicó algo; 409 (con los motivos) si no se aplicó nada, 4xx/5xx si el lote entero falló. */
function responderLote(res: Response, operacion: OperacionMasiva, resultado: RespuestaMasiva | FalloMasivo, repetida: boolean): void {
  if ('error' in resultado) {
    // Un lote sin ningún aplicado llega aquí con su informe por ítem (409): no es éxito ni se guarda como tal.
    res.status(resultado.codigo).json({ error: resultado.error, ...(resultado.informe ?? {}) });
    return;
  }
  // `repetida: true` no genera un segundo aviso al grupo (notificar-grupo lo omite).
  res.json(repetida ? { ...resultado, repetida: true } : resultado);
}

async function ejecutar(
  req: Request, res: Response, operacion: OperacionMasiva, fn: (retomada: () => boolean) => Promise<RespuestaMasiva | FalloMasivo>,
): Promise<void> {
  const envio = await ejecutarLoteIdempotente(res, operacion, req.body.clientRequestId, req.user!.sub, fn);
  if (!envio) return;
  const { resultado, repetida } = envio;
  logger.info({
    evento: `movimientos_masivo_${operacion}`, ip: clienteIp(req), userId: req.user!.sub, repetida,
    solicitados: 'error' in resultado ? null : resultado.solicitados,
    aplicados: 'error' in resultado ? 0 : resultado.aplicados,
  });
  responderLote(res, operacion, resultado, repetida);
}

router.post(
  '/masivo/movimientos/anular',
  requirePermiso('cochinito', 'editar'),
  limitadorMasivo,
  cargarPermisosSiFaltan,
  validateBody(anularMasivoSchema),
  (req, res) => ejecutar(req, res, 'anular', retomada =>
    anularMasivo(req.body, actorDe(req), { puedeMesaCambio: reqTienePermiso(req, 'mesa_cambio', 'ver'), retomada })),
);

router.post(
  '/masivo/movimientos/categoria',
  requirePermiso('cochinito', 'editar'),
  limitadorMasivo,
  validateBody(categoriaMasivaSchema),
  (req, res) => ejecutar(req, res, 'categoria', () => cambiarCategoriaMasivo(req.body, actorDe(req))),
);

router.post(
  '/masivo/movimientos/nota',
  requirePermiso('cochinito', 'editar'),
  limitadorMasivo,
  validateBody(notaMasivaSchema),
  (req, res) => ejecutar(req, res, 'nota', () => cambiarNotaMasivo(req.body, actorDe(req))),
);

export default router;
