import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import type { ZodType } from 'zod';
import { requireAuth, requirePermiso, requireRol, reqTienePermiso } from '../middlewares/require-auth.js';
import { validateBody } from '../middlewares/validate.js';
import { validarUuidParam } from '../middlewares/validate-uuid-param.js';
import { exigirAccesoBancas } from '../middlewares/exigir-acceso-bancas.js';
import { claveOperacionCliente } from '../middlewares/rate-limit.js';
import { idsBancasDeMovimiento } from '../services/banca-acceso-service.js';
import {
  actualizarEntidadSchema, asignarEntidadesSchema, borradorSugerenciaSchema, crearEntidadSchema, filtroAsignacionesSchema,
  filtroCatalogoSchema, filtroColaSchema, reevaluarSchema,
} from '../schemas/entidades-wallet.js';
import {
  actualizarEntidad, crearEntidad, leerAsignaciones, leerAsignacionesPorRango, listarEntidades,
} from '../services/entidades-wallet-service.js';
import {
  asignarEntidades, listarCola, posponerCola, quitarEntidades, reevaluarMovimientos, sugerirParaBorrador,
} from '../services/entidades-etiquetado-service.js';
import { esFallo, type FalloEntidades } from '../services/entidades-wallet-datos.js';
import { idsBancasDeMovimientos } from '../services/entidades-etiquetado-contexto.js';
import type { Actor } from '../utils/entidades-acceso.js';
import { logger, clienteIp } from '../utils/logger.js';

/**
 * Etiquetas por persona/entidad del Wallet: catálogo cerrado, asignación a movimientos, bandeja "Sin identificar",
 * sugerencias y reevaluación. Se monta bajo /api/cochinito. Solo CLASIFICA: no mueve dinero.
 * Si la migración no está aplicada, todo responde 503 con el nombre del archivo (docs/migration_entidades_wallet.sql).
 */
const router = Router();

router.use(requireAuth);

/** Escrituras por usuario y minuto: sobradas para uso humano, frenan un cliente descontrolado. */
export const LIMITE_ESCRITURAS_ENTIDADES_POR_MINUTO = 60;
/** La reevaluación recorre hasta 100 movimientos por llamada: 6 por minuto bastan para un barrido completo. */
export const LIMITE_REEVALUACIONES_POR_MINUTO = 6;

const limitador = (limite: number, mensaje: string) => rateLimit({
  windowMs: 60 * 1000, limit: limite, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: mensaje }, keyGenerator: claveOperacionCliente,
});
const limitarEscrituras = limitador(LIMITE_ESCRITURAS_ENTIDADES_POR_MINUTO, 'Demasiadas operaciones en poco tiempo. Reintenta en un minuto.');
const limitarReevaluaciones = limitador(LIMITE_REEVALUACIONES_POR_MINUTO, 'Demasiadas reevaluaciones seguidas. Reintenta en un minuto.');
/** La bandeja y las sugerencias corren el motor / recorren la bandeja entera: se limitan aunque solo lean. */
export const LIMITE_LECTURAS_PESADAS_POR_MINUTO = 120;
/** Registros lee hasta 10 páginas por carga (y recarga tras cada acción): cupo propio, holgado para el uso normal. */
export const LIMITE_LECTURAS_ASIGNACIONES_POR_MINUTO = 240;
const limitarAsignaciones = limitador(LIMITE_LECTURAS_ASIGNACIONES_POR_MINUTO, 'Demasiadas consultas en poco tiempo. Reintenta en un minuto.');
const limitarLecturas = limitador(LIMITE_LECTURAS_PESADAS_POR_MINUTO, 'Demasiadas consultas en poco tiempo. Reintenta en un minuto.');

const soloAdministracion = requireRol('superadmin', 'administracion');

function actorDe(req: Request): Actor {
  return { userId: req.user!.sub, rol: req.user!.rol, puede: (recurso, accion) => reqTienePermiso(req, recurso, accion) };
}

function responderFallo(res: Response, f: FalloEntidades): void {
  res.status(f.codigo).json({ error: f.error });
}

function leerFiltro<T>(schema: ZodType<T>, req: Request, res: Response): T | null {
  const r = schema.safeParse(req.query);
  if (!r.success) {
    res.status(400).json({ error: r.error.issues[0]?.message ?? 'Filtro inválido.' });
    return null;
  }
  return r.data;
}

// --- Catálogo ---------------------------------------------------------------

router.get('/entidades', requirePermiso('cochinito', 'ver'), async (req, res) => {
  const filtro = leerFiltro(filtroCatalogoSchema, req, res);
  if (!filtro) return;
  const r = await listarEntidades(actorDe(req), filtro);
  if (esFallo(r)) return responderFallo(res, r);
  res.json(r);
});

router.post('/entidades', requirePermiso('cochinito', 'ver'), soloAdministracion, limitarEscrituras, validateBody(crearEntidadSchema), async (req, res) => {
  const r = await crearEntidad(actorDe(req), req.body);
  if (esFallo(r)) return responderFallo(res, r);
  if (!r.repetida) logger.info({ evento: 'entidad_wallet_creada', ip: clienteIp(req), userId: req.user!.sub, entidadId: r.entidad.id });
  res.status(r.repetida ? 200 : 201).json({ entidad: r.entidad, repetida: r.repetida });
});

// Editar y también archivar / restaurar (activo: false / true): las entidades nunca se borran.
router.patch(
  '/entidades/:id',
  validarUuidParam('id'),
  requirePermiso('cochinito', 'ver'),
  soloAdministracion,
  limitarEscrituras,
  validateBody(actualizarEntidadSchema),
  async (req, res) => {
    const r = await actualizarEntidad(actorDe(req), String(req.params.id), req.body);
    if (esFallo(r)) return responderFallo(res, r);
    res.json(r);
  },
);

// --- Lecturas de clasificación ------------------------------------------------

router.get('/entidades/sugerencias', requirePermiso('cochinito', 'ver'), limitarLecturas, async (req, res) => {
  const borrador = leerFiltro(borradorSugerenciaSchema, req, res);
  if (!borrador) return;
  const r = await sugerirParaBorrador(actorDe(req), borrador);
  if (esFallo(r)) return responderFallo(res, r);
  res.json(r);
});

router.get('/entidades/cola', requirePermiso('cochinito', 'ver'), limitarLecturas, async (req, res) => {
  const filtro = leerFiltro(filtroColaSchema, req, res);
  if (!filtro) return;
  const r = await listarCola(actorDe(req), filtro);
  if (esFallo(r)) return responderFallo(res, r);
  res.json(r);
});

router.get('/entidades/asignaciones', requirePermiso('cochinito', 'ver'), limitarAsignaciones, async (req, res) => {
  const filtro = leerFiltro(filtroAsignacionesSchema, req, res);
  if (!filtro) return;
  const actor = actorDe(req);
  const r = filtro.ids
    ? await leerAsignaciones(actor, filtro.ids)
    : await leerAsignacionesPorRango(actor, { desde: filtro.desde!, hasta: filtro.hasta!, bancaIds: filtro.bancaIds, limite: filtro.limite, desplazamiento: filtro.desplazamiento });
  if (esFallo(r)) return responderFallo(res, r);
  res.json(r);
});

// --- Decisiones sobre un movimiento --------------------------------------------

// Elegir, confirmar, corregir o marcar "No aplica". Idempotente: repetir lo mismo no audita ni aprende otra vez.
// Solo clasifica: no toca montos ni saldos, así que no pide llave de edición (igual que cambiar la categoría).
router.put(
  '/movimientos/:id/entidades',
  validarUuidParam('id'),
  requirePermiso('cochinito', 'editar'),
  limitarEscrituras,
  validateBody(asignarEntidadesSchema),
  exigirAccesoBancas(req => idsBancasDeMovimiento(String(req.params.id))),
  async (req, res) => {
    const id = String(req.params.id);
    const r = await asignarEntidades(actorDe(req), id, req.body);
    if (esFallo(r)) return responderFallo(res, r);
    logger.info({ evento: 'movimiento_entidad_asignada', ip: clienteIp(req), userId: req.user!.sub, movimientoId: id, cambio: r.cambio });
    res.json(r);
  },
);

// Dejar el movimiento sin persona (vuelve a "Sin identificar").
router.post(
  '/movimientos/:id/entidades/quitar',
  validarUuidParam('id'),
  requirePermiso('cochinito', 'editar'),
  limitarEscrituras,
  exigirAccesoBancas(req => idsBancasDeMovimiento(String(req.params.id))),
  async (req, res) => {
    const id = String(req.params.id);
    const r = await quitarEntidades(actorDe(req), id);
    if (esFallo(r)) return responderFallo(res, r);
    logger.info({ evento: 'movimiento_entidad_quitada', ip: clienteIp(req), userId: req.user!.sub, movimientoId: id, cambio: r.cambio });
    res.json(r);
  },
);

router.post(
  '/entidades/cola/:movimientoId/posponer',
  validarUuidParam('movimientoId'),
  requirePermiso('cochinito', 'editar'),
  limitarEscrituras,
  exigirAccesoBancas(req => idsBancasDeMovimiento(String(req.params.movimientoId))),
  async (req, res) => {
    const r = await posponerCola(actorDe(req), String(req.params.movimientoId));
    if (esFallo(r)) return responderFallo(res, r);
    res.json(r);
  },
);

// Corre el motor sobre un lote (máx. 100): asigna solo lo de alta confianza y manda el resto a la bandeja.
router.post(
  '/entidades/reevaluar',
  requirePermiso('cochinito', 'ver'),
  soloAdministracion,
  limitarReevaluaciones,
  validateBody(reevaluarSchema),
  // Reevaluar escribe asignaciones: exige acceso de EDICIÓN a las cuentas de todos los movimientos del lote (como asignar).
  exigirAccesoBancas(req => idsBancasDeMovimientos(req.body.movimientoIds)),
  async (req, res) => {
    const r = await reevaluarMovimientos(actorDe(req), req.body.movimientoIds);
    if (esFallo(r)) return responderFallo(res, r);
    logger.info({ evento: 'entidades_reevaluadas', ip: clienteIp(req), userId: req.user!.sub, ...r });
    res.json(r);
  },
);

export default router;
