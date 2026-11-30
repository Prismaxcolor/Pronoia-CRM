import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { gestionGalpones, instanciaGalpon, type DestinoGalpon } from '../config/galpones.js';
import { supabaseAdmin } from '../config/supabase.js';
import { requireAuth, requireSuperadmin } from '../middlewares/require-auth.js';
import { loginLimiter } from '../middlewares/rate-limit.js';
import { obtenerUsuarioPorId, sesionPorUserId } from '../services/auth-service.js';
import { invalidarUsuarioActivo } from '../utils/usuario-activo.js';
import { darAccesoArchivosGalpon } from '../utils/galpon-archivos.js';

export const gestionGalponesRouter = Router();
export const instanciaGalponRouter = Router();
const nombre = z.string().trim().min(1).max(80);
const correo = z.string().trim().email().max(254).transform(value => value.toLowerCase());
const codigo = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const galponSchema = z.object({ id: z.string().uuid(), nombre, listo: z.boolean() });
const operacionSchema = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('activar'), nombre, duenioId: z.string().uuid(), nombreDuenio: nombre, email: correo }),
  z.object({ tipo: z.literal('gerentes') }),
  z.object({ tipo: z.literal('alta'), nombre, email: correo, password: z.string().min(12).refine(p => Buffer.byteLength(p) <= 72) }),
  z.object({ tipo: z.literal('baja'), usuarioId: z.string().uuid() }),
  z.object({ tipo: z.literal('entrada') }),
]);

if (gestionGalpones) {
  const config = gestionGalpones;
  gestionGalponesRouter.use(requireAuth, requireSuperadmin(), async (req, res, next) => {
    if (req.user?.sub !== config.duenioId) { res.sendStatus(404); return; }
    const duenio = await obtenerUsuarioPorId(config.duenioId);
    if (!duenio?.activo || duenio.rol !== 'superadmin') { res.sendStatus(403); return; }
    res.set('Cache-Control', 'no-store');
    next();
  });

  gestionGalponesRouter.get('/', async (_req, res) => {
    const { data, error } = await supabaseAdmin.from('galpones_administrados').select('id,nombre,listo').order('nombre');
    if (error) { res.status(503).json({ error: 'No se pudo cargar el registro de galpones.' }); return; }
    const galpones = z.array(galponSchema).parse(data);
    res.json({
      galpones: galpones.map(g => ({ ...g, web: config.destinos.find(d => d.id === g.id)?.web ?? null })),
    });
  });

  gestionGalponesRouter.post('/', async (req, res) => {
    const entrada = nombre.safeParse(req.body?.nombre);
    if (!entrada.success) { res.status(400).json({ error: 'Introduce el nombre del galpón.' }); return; }
    const { data, error } = await supabaseAdmin.rpc('reservar_galpon_administrado', {
      p_nombre: entrada.data, p_destinos: config.destinos.map(d => d.id),
    });
    if (error) { res.status(503).json({ error: 'No se pudo reservar el galpón.' }); return; }
    if (!data) { res.status(409).json({ error: 'No hay destinos preparados disponibles.' }); return; }
    const guardado = galponSchema.parse(data);
    const destino = config.destinos.find(d => d.id === guardado.id);
    if (!destino) { res.status(503).json({ error: 'El destino reservado no está configurado.' }); return; }
    if (!guardado.listo) {
      const duenio = await obtenerUsuarioPorId(config.duenioId);
      if (!duenio?.activo || duenio.rol !== 'superadmin') { res.sendStatus(403); return; }
      const r = await llamarDestino(destino, {
        tipo: 'activar', nombre: guardado.nombre, duenioId: duenio.id, nombreDuenio: duenio.nombre, email: duenio.email,
      });
      if (!r.ok) { res.status(r.status).json(r.datos); return; }
      const { error: fallo } = await supabaseAdmin.from('galpones_administrados').update({ listo: true }).eq('id', guardado.id);
      if (fallo) { res.status(503).json({ error: 'No se pudo finalizar la activación. Reintenta con el mismo nombre.' }); return; }
    }
    res.json({ galpon: { ...guardado, listo: true, web: destino.web } });
  });

  gestionGalponesRouter.post('/:id/operacion', async (req, res) => {
    const operacion = operacionSchema.safeParse(req.body);
    const destino = config.destinos.find(d => d.id === req.params.id);
    if (!destino) { res.sendStatus(404); return; }
    if (!operacion.success || operacion.data.tipo === 'activar') { res.sendStatus(400); return; }
    const { data, error } = await supabaseAdmin.from('galpones_administrados').select('listo').eq('id', destino.id).maybeSingle();
    if (error) { res.sendStatus(503); return; }
    if (!data?.listo) { res.sendStatus(404); return; }
    const r = await llamarDestino(destino, operacion.data);
    if (r.ok && operacion.data.tipo === 'entrada') {
      const entrada = codigo.safeParse(r.datos.codigo);
      if (!entrada.success) { res.sendStatus(503); return; }
      res.json({ url: `${destino.web}/#galpon-entrada=${entrada.data}` });
      return;
    }
    res.status(r.status).json(r.datos);
  });
}

async function llamarDestino(destino: DestinoGalpon, operacion: z.infer<typeof operacionSchema>) {
  try {
    const respuesta = await fetch(`${destino.api}/api/galpon-instancia/gestion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${destino.clave}` },
      body: JSON.stringify({ id: destino.id, operacion }),
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
    if (respuesta.ok || respuesta.status === 409) {
      const datos = z.record(z.string(), z.unknown()).parse(await respuesta.json());
      return { ok: respuesta.ok, status: respuesta.status, datos };
    }
  } catch {
    // Los detalles de red y el material de autenticación se quedan en el servidor.
  }
  return { ok: false, status: 503, datos: { error: 'El galpón no respondió. Puedes reintentar.' } };
}

if (instanciaGalpon) {
  const config = instanciaGalpon;
  instanciaGalponRouter.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  instanciaGalponRouter.get('/info', requireAuth, async (_req, res) => {
    const { data, error } = await supabaseAdmin.from('galpon_instancia').select('nombre').eq('id', config.id).maybeSingle();
    if (error || !data) { res.sendStatus(503); return; }
    res.json(data);
  });

  instanciaGalponRouter.post('/gestion', async (req, res) => {
    const cabecera = req.get('authorization') ?? '';
    if (!timingSafeEqual(Buffer.from(hash(cabecera)), Buffer.from(hash(`Bearer ${config.clave}`))) || req.body?.id !== config.id) {
      res.sendStatus(404);
      return;
    }
    const entrada = operacionSchema.safeParse(req.body?.operacion);
    if (!entrada.success) { res.sendStatus(400); return; }
    const op = entrada.data;
    const ticket = op.tipo === 'entrada' ? randomBytes(32).toString('base64url') : null;
    const parametros = op.tipo === 'alta'
      ? { tipo: op.tipo, nombre: op.nombre, email: op.email, passwordHash: await bcrypt.hash(op.password, 10) }
      : op.tipo === 'activar'
        ? { ...op, passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 10) }
        : ticket ? { tipo: op.tipo, hash: hash(ticket) } : op;
    const { data, error } = await supabaseAdmin.rpc('gestionar_instancia_galpon', { p_id: config.id, p_operacion: parametros });
    if (error) { res.status(503).json({ error: 'No se pudo completar la operación.' }); return; }
    if (data?.error) { res.status(409).json({ error: data.error }); return; }
    if (op.tipo === 'baja') invalidarUsuarioActivo(op.usuarioId);
    res.json(ticket ? { codigo: ticket } : data);
  });

  instanciaGalponRouter.post('/entrada', loginLimiter, async (req, res) => {
    const entrada = codigo.safeParse(req.body?.codigo);
    if (!entrada.success) { res.sendStatus(400); return; }
    const { data, error } = await supabaseAdmin.rpc('canjear_entrada_galpon', { p_id: config.id, p_hash: hash(entrada.data) });
    if (error) { res.sendStatus(503); return; }
    const sesion = data ? await sesionPorUserId(data) : null;
    if (!sesion) { res.status(401).json({ error: 'Este enlace venció o ya fue usado.' }); return; }
    darAccesoArchivosGalpon(res, sesion.token);
    res.json(sesion);
  });
}
