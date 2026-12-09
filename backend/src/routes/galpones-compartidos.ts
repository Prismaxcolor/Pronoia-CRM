import { comprobanteUrlSchema } from '../schemas/comprobantes.js';
import { Router, type Response } from 'express';
import { randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { almacenamientoDeGalpon, supabaseAdmin } from '../config/supabase.js';
import { requireAuth, requirePermiso, requireSuperadmin } from '../middlewares/require-auth.js';
import { validarUuidParam } from '../middlewares/validate-uuid-param.js';
import { loginLimiter } from '../middlewares/rate-limit.js';
import { validateBody } from '../middlewares/validate.js';
import { loginSchema } from '../schemas/auth.js';
import { anularTransaccionSchema } from '../schemas/transacciones-editar.js';
import { contextoGalponActual } from '../config/contexto-galpon.js';
import { exigirAccesoBancas } from '../middlewares/exigir-acceso-bancas.js';
import { idsBancasDeMovimiento } from '../services/banca-acceso-service.js';
import { listarCatalogoGalpon } from '../services/producto-service.js';
import {
  clienteCatalogoGalpon, comprobarAmbitoGalpon, firmarSesionGalpon, leerSesionGalpon, prepararActorGalpon, type AmbitoGalpon,
} from '../services/sesion-galpon-compartido.js';
import { subirArchivoMiddleware } from './uploads.js';
import { NOMBRE_ARCHIVO_GALPON } from '../utils/galpon-archivos.js';
import { detectarFormatoImagen, infoFormatoImagen, mimeCoincideConFirma } from '../utils/firma-imagen.js';
import { esObjetoInexistente } from '../utils/migracion-pendiente.js';
import { esRutaFotoPacking } from '../utils/packing-list-fotos.js';
import { logger } from '../utils/logger.js';
import { ENV } from '../config/env.js';
import { gruposTelegramDeGalpon } from '../config/telegram-alcoven.js';
import { enviarACajas } from '../services/grupo-cajas-service.js';
import { ejecutarEnSegundoPlano } from '../utils/segundo-plano.js';

const router = Router();
const claveGerente = z.string().min(12).refine(p => Buffer.byteLength(p) <= 72, 'La contraseña ocupa más de 72 bytes.');
const loginGerente = loginSchema.extend({ password: claveGerente });
const altaGerente = loginGerente.extend({
  nombre: z.string().trim().min(1).max(80),
});
const credencial = z.object({ usuario: z.string().uuid(), hash: z.string() });
const HASH_FICTICIO = '$2b$10$woLwBG6Ly5Jk7G3TbgvQ9eKvGmtD3Vf.8hU.PXVoeQgYPTVOMTLXS';
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/', requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin.rpc('listar_galpones_del_duenio', { p_usuario: req.user!.sub });
  if (error && !esObjetoInexistente(error)) {
    res.status(503).json({ error: 'No se pudo consultar la lista de galpones.' });
    return;
  }
  if (error || !Array.isArray(data)) { res.sendStatus(404); return; }
  res.json({ galpones: data });
});

const envioAlcoven = z.object({
  intento: z.string().uuid(),
  origen: z.string().uuid(),
  destino: z.string().uuid(),
  monto: z.number().finite().positive().max(1_000_000_000_000),
  descripcion: z.string().trim().max(500).optional(),
  comprobantes: z.array(comprobanteUrlSchema).max(10).optional(),
});

function avisarEnvioAlcoven(id: string, anulado: boolean) {
  if (!ENV.GRUPO_NOTIFICACIONES_ACTIVAS) return;
  const grupos = gruposTelegramDeGalpon(ENV.TELEGRAM_ALCOVEN_GALPON_ID);
  if (!grupos) return;
  const asunto = anulado ? 'Se anuló un envío de fondos' : 'Se registró un envío de fondos';
  const payload = {
    parseMode: 'HTML' as const, destino: 'cajas' as const,
    evento: anulado ? 'wallet.alcoven.anulacion' : 'wallet.alcoven.envio',
  };
  ejecutarEnSegundoPlano(() => Promise.all([
    enviarACajas({ ...payload, texto: `${asunto} de Pronoia a ALCOVEN. Referencia ${id}.` }),
    enviarACajas({ ...payload, texto: `${asunto} hacia ALCOVEN. Referencia ${id}.` }, grupos.cajas),
  ]), payload.evento);
}

router.get('/envio-alcoven', requireAuth, requirePermiso('cochinito', 'crear'), async (req, res) => {
  const { data, error } = await supabaseAdmin.rpc('listar_cajas_envio_alcoven', { p_usuario: req.user!.sub });
  if (error) { res.status(503).json({ error: 'Los envíos a ALCOVEN aún no están disponibles.' }); return; }
  if (!Array.isArray(data)) { res.sendStatus(404); return; }
  res.json({ cajas: data });
});

router.post('/envio-alcoven', requireAuth, requirePermiso('cochinito', 'crear'), validateBody(envioAlcoven), exigirAccesoBancas(async req => [req.body.origen]), async (req, res) => {
  const { intento, origen, destino, monto, descripcion, comprobantes } = req.body as z.infer<typeof envioAlcoven>;
  const { data, error } = await supabaseAdmin.rpc('enviar_fondos_alcoven', {
    p_usuario: req.user!.sub, p_intento: intento, p_origen: origen, p_destino: destino, p_monto: monto,
    ...(descripcion || comprobantes?.length ? { p_descripcion: descripcion || null, p_comprobantes: comprobantes ?? [] } : {}),
  });
  switch (data) {
    case 'enviado': case 'repetido':
      res.status(data === 'enviado' ? 201 : 200).json({ id: intento });
      if (data === 'enviado') avisarEnvioAlcoven(intento, false);
      return;
    case 'monto_invalido': res.status(400).json({ error: 'Indica un monto positivo con hasta dos decimales.' }); return;
    case 'sin_acceso': res.status(403).json({ error: 'No tienes autorización para enviar fondos a ALCOVEN.' }); return;
    case 'origen_invalido': case 'destino_invalido':
      res.status(409).json({ error: 'Selecciona dos cuentas activas.' }); return;
    case 'monedas_distintas': res.status(409).json({ error: 'Las dos cuentas deben tener la misma moneda.' }); return;
    case 'saldo_insuficiente': res.status(409).json({ error: 'La cuenta de origen no tiene saldo suficiente.' }); return;
    case 'intento_reusado': res.status(409).json({ error: 'Esta referencia ya corresponde a otro envío.' }); return;
    default: {
      if (error) logger.error({ evento: 'envio_alcoven_fallido', code: error.code, mensaje: error.message });
      res.status(503).json({ error: 'No se pudo confirmar el envío. Reintenta con la misma referencia.' });
    }
  }
});

router.post(
  '/envio-alcoven/:id/anular',
  validarUuidParam('id'),
  requireAuth,
  requireSuperadmin(),
  validateBody(anularTransaccionSchema),
  exigirAccesoBancas(req => idsBancasDeMovimiento(String(req.params.id))),
  async (req, res) => {
    if (contextoGalponActual()) { res.sendStatus(403); return; }
    const id = String(req.params.id);
    const { data, error } = await supabaseAdmin.rpc('anular_envio_alcoven', {
      p_usuario: req.user!.sub, p_envio: id, p_motivo: req.body.motivo,
    });
    switch (data) {
      case 'anulado': case 'repetido':
        logger.info({ evento: 'envio_alcoven_anulado', resultado: data, userId: req.user!.sub, movimientoId: id });
        res.json({ id });
        if (data === 'anulado') avisarEnvioAlcoven(id, true);
        return;
      case 'sin_acceso':
        res.status(403).json({ error: 'No tienes autorización para anular este envío.' }); return;
      case 'no_encontrado':
        res.status(404).json({ error: 'No se encontró el envío a ALCOVEN.' }); return;
      case 'motivo_invalido':
        res.status(400).json({ error: 'Indica el motivo de la anulación.' }); return;
      case 'saldo_insuficiente':
        res.status(409).json({ error: 'La cuenta receptora de ALCOVEN no tiene saldo suficiente para anular el envío.' }); return;
      case 'asientos_incoherentes':
        res.status(409).json({ error: 'Los asientos del envío requieren revisión antes de anularse.' }); return;
      default:
        if (error) logger.error({ evento: 'envio_alcoven_anulacion_fallida', code: error.code, mensaje: error.message });
        res.status(503).json({ error: 'No se pudo confirmar la anulación. Puedes reintentar desde este envío.' });
    }
  }
);

router.post('/:id/sesion', validarUuidParam('id'), requireAuth, async (req, res) => {
  const ambito = { sub: req.user!.sub, galpon: String(req.params.id).toLowerCase() };
  try {
    if (await comprobarAmbitoGalpon(ambito) !== 'duenio') {
      res.status(404).json({ error: 'Galpón no disponible.' });
      return;
    }
    if (!(await prepararActorGalpon(ambito))) { res.status(503).json({ error: 'La operación del galpón aún no está preparada.' }); return; }
    res.json({ token: firmarSesionGalpon(ambito) });
  } catch {
    res.status(503).json({ error: 'No se pudo verificar el acceso al galpón.' });
  }
});

router.post('/:id/gerentes', validarUuidParam('id'), requireAuth, validateBody(altaGerente), async (req, res) => {
  const galpon = String(req.params.id).toLowerCase();
  const ambito = { sub: req.user!.sub, galpon };
  if (await comprobarAmbitoGalpon(ambito).catch(() => null) !== 'duenio') {
    res.status(404).json({ error: 'Galpón no disponible.' });
    return;
  }
  const [hashGalpon, hashPrincipal] = await Promise.all([
    bcrypt.hash(req.body.password, 10),
    bcrypt.hash(randomBytes(32).toString('hex'), 10),
  ]);
  const { data, error } = await supabaseAdmin.rpc('asignar_gerente_galpon', {
    p_duenio: ambito.sub, p_galpon: galpon, p_nombre: req.body.nombre, p_email: req.body.email,
    p_hash_galpon: hashGalpon, p_hash_principal: hashPrincipal,
  });
  if (error) { res.status(503).json({ error: 'No se pudo asignar el gerente.' }); return; }
  if (data?.estado === 'asignado') { res.status(201).json({ id: data.id }); return; }
  if (data?.estado === 'limite') { res.status(409).json({ error: 'Este galpón ya tiene dos gerentes.' }); return; }
  if (data?.estado === 'duplicado') { res.status(409).json({ error: 'El correo ya está registrado.' }); return; }
  res.status(404).json({ error: 'Galpón no disponible.' });
});

router.post('/:id/gerentes/:gerente/retirar', validarUuidParam('id'), validarUuidParam('gerente'), requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin.rpc('retirar_gerente_galpon', {
    p_duenio: req.user!.sub, p_galpon: String(req.params.id).toLowerCase(), p_gerente: String(req.params.gerente),
  });
  if (error && !esObjetoInexistente(error)) { res.status(503).json({ error: 'No se pudo retirar el acceso.' }); return; }
  res.sendStatus(data ? 204 : 404);
});

router.post('/:id/login', validarUuidParam('id'), loginLimiter, validateBody(loginGerente), async (req, res) => {
  const galpon = String(req.params.id).toLowerCase();
  const { data, error } = await supabaseAdmin.rpc('credencial_gerente_galpon', {
    p_galpon: galpon, p_email: req.body.email,
  });
  if (error && !esObjetoInexistente(error)) { res.status(503).json({ error: 'No se pudo verificar la sesión.' }); return; }
  const acceso = credencial.safeParse(data);
  const coincide = await bcrypt.compare(req.body.password, acceso.success ? acceso.data.hash : HASH_FICTICIO);
  if (!acceso.success || !coincide) { res.status(401).json({ error: 'Credenciales inválidas.' }); return; }
  const ambito = { sub: acceso.data.usuario, galpon };
  if (!(await prepararActorGalpon(ambito))) { res.status(503).json({ error: 'La operación del galpón aún no está preparada.' }); return; }
  res.json({ token: firmarSesionGalpon(ambito) });
});

router.use('/:id', validarUuidParam('id'), async (req, res, next) => {
  const autorizacion = req.get('authorization');
  const ambito = autorizacion?.startsWith('Bearer ') ? leerSesionGalpon(autorizacion.slice(7)) : null;
  if (!ambito || ambito.galpon !== String(req.params.id).toLowerCase()) {
    res.status(401).json({ error: 'Sesión de galpón inválida.' });
    return;
  }
  try {
    if (!(await comprobarAmbitoGalpon(ambito))) {
      res.status(403).json({ error: 'No tienes acceso a este galpón.' });
      return;
    }
    res.locals.ambitoGalpon = ambito;
    next();
  } catch {
    res.status(503).json({ error: 'No se pudo verificar el acceso al galpón.' });
  }
});

router.get('/:id/productos', async (_req, res) => {
  try {
    const productos = await listarCatalogoGalpon(clienteCatalogoGalpon(res.locals.ambitoGalpon as AmbitoGalpon));
    res.json({ productos });
  } catch {
    res.status(503).json({ error: 'No se pudo consultar el catálogo del galpón.' });
  }
});

router.post('/:id/comprobantes', subirArchivoMiddleware, async (req, res) => {
  if (!req.file || !mimeCoincideConFirma(req.file.mimetype, req.file.buffer)) {
    res.status(400).json({ error: 'Sube una imagen válida en formato JPG, PNG o WEBP.' });
    return;
  }
  const formato = detectarFormatoImagen(req.file.buffer);
  if (!formato) { res.sendStatus(400); return; }
  const info = infoFormatoImagen(formato);
  const ambito = res.locals.ambitoGalpon as AmbitoGalpon;
  const storage = await almacenamientoDeGalpon(ambito.galpon);
  const nombre = `${randomUUID()}.${info.extension}`;
  if (!storage || (await storage.upload(nombre, req.file.buffer, { contentType: info.mime, upsert: false })).error) {
    res.status(503).json({ error: 'No se pudo guardar el comprobante privado.' });
    return;
  }
  res.status(201).json({ ruta: `/api/galpones-compartidos/${ambito.galpon}/comprobantes/${nombre}` });
});

async function descargarImagen(res: Response, nombre: string) {
  const storage = await almacenamientoDeGalpon((res.locals.ambitoGalpon as AmbitoGalpon).galpon);
  if (!storage) { res.sendStatus(404); return; }
  const { data, error } = await storage.download(nombre);
  if (error || !data) { res.sendStatus(404); return; }
  const contenido = Buffer.from(await data.arrayBuffer());
  const formato = detectarFormatoImagen(contenido);
  if (!formato) { res.sendStatus(404); return; }
  res.set('Cache-Control', 'private, no-store').type(infoFormatoImagen(formato).mime).send(contenido);
}

router.get('/:id/comprobantes/:nombre', async (req, res) => {
  const nombre = String(req.params.nombre);
  if (!NOMBRE_ARCHIVO_GALPON.test(nombre)) { res.sendStatus(404); return; }
  await descargarImagen(res, nombre);
});

router.get('/:id/packing-fotos/:nombre', async (req, res) => {
  const nombre = `pl/${String(req.params.nombre)}`;
  if (!esRutaFotoPacking(nombre)) { res.sendStatus(404); return; }
  await descargarImagen(res, nombre);
});

export default router;
