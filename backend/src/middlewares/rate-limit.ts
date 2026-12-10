import type { Request } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { verificarToken } from '../services/auth-service.js';

/**
 * 5 intentos de login por IP por minuto. Usa la combinación IP + email del body
 * para que un atacante no pueda cubrir múltiples cuentas por debajo del límite.
 */
export const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados intentos de login. Espera un minuto y reintenta.' },
  keyGenerator: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : '';
    return `${ipKeyGenerator(req.ip ?? 'na')}::${email}`;
  },
});

/** 3 registros por IP por hora. Frena bots que crean cuentas en masa. */
export const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados registros desde esta IP. Reintenta más tarde.' },
});

/** 5 solicitudes de link de acceso al portal por IP+identificador por minuto. */
export const portalLoginLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera un minuto y reintenta.' },
  keyGenerator: (req) => {
    const identificador = typeof req.body?.identificador === 'string' ? req.body.identificador : '';
    return `${ipKeyGenerator(req.ip ?? 'na')}::${identificador}`;
  },
});

/** 1 envío de estado de cuenta por Telegram por minuto por usuario+entidad (evita spamear al proveedor/cliente). */
export const estadoCuentaTelegramLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 1,
  skipFailedRequests: true, // un 404/409 (sin vincular, etc.) no gasta el cupo
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Ya se envió el estado de cuenta hace instantes. Espera un minuto antes de reenviarlo.' },
  keyGenerator: (req) => `${req.user?.sub ?? ipKeyGenerator(req.ip ?? 'na')}::${String(req.params.id)}`,
});

/**
 * 1 reporte de tomas físicas por Telegram por minuto por usuario (evita inundar el grupo de operaciones).
 * Sin skipFailedRequests a propósito: un 502 parcial (parte del reporte ya salió) también gasta el cupo,
 * si no el reintento inmediato repetiría partes en el grupo. Los rechazos previos (403, UUID inválido)
 * ni llegan aquí porque este limitador va después de esas validaciones. El store es en memoria, por instancia.
 */
export const reporteTomaTelegramLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 1,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'El reporte ya se envió hace instantes. Espera un minuto antes de reenviarlo.' },
  keyGenerator: (req) => `${req.user?.sub ?? ipKeyGenerator(req.ip ?? 'na')}::reporte-toma`,
});

/** Tope de reportes de tomas por minuto entre TODOS los usuarios: el grupo de Telegram es uno solo. */
export const LIMITE_REPORTES_TOMA_GLOBAL_POR_MINUTO = 3;

/** Límite global por instancia (store en memoria): con varias instancias el tope real es el límite × instancias. */
export const reporteTomaTelegramGlobalLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: LIMITE_REPORTES_TOMA_GLOBAL_POR_MINUTO,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Se enviaron varios reportes al grupo hace instantes. Espera un minuto antes de reenviarlo.' },
  keyGenerator: () => 'reporte-toma-global',
});

/** Operaciones con clientRequestId por usuario y minuto (modo sin conexión). */
export const LIMITE_OPERACIONES_CLIENTE_POR_MINUTO = 120;

const METODOS_SIN_ESCRITURA = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Identifica al usuario por su JWT (el limitador corre antes de requireAuth de cada router); sin token válido, por IP. */
export function claveOperacionCliente(req: Request): string {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    try {
      return `u:${verificarToken(header.slice('Bearer '.length).trim()).sub}`;
    } catch {
      // token inválido: lo rechazará requireAuth; mientras tanto cuenta contra la IP
    }
  }
  return `ip:${ipKeyGenerator(req.ip ?? 'na')}`;
}

/** Solo cuenta las peticiones de escritura que traen clientRequestId: son las que escriben en operaciones_cliente. */
export function esOperacionConClientRequestId(req: Request): boolean {
  if (METODOS_SIN_ESCRITURA.has(req.method)) return false;
  const body = req.body as { clientRequestId?: unknown } | undefined;
  return typeof body?.clientRequestId === 'string';
}

/** Frena la generación masiva de filas en operaciones_cliente con UUID aleatorios: 120/min por usuario. */
export const operacionesClienteLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: LIMITE_OPERACIONES_CLIENTE_POR_MINUTO,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: (req) => !esOperacionConClientRequestId(req),
  message: { error: 'Demasiadas operaciones en poco tiempo. Reintenta en un minuto.', reintentar: true },
  keyGenerator: claveOperacionCliente,
});

/** Subidas de fotos de paletas del packing list: 30 por minuto por usuario (cada una escribe en un bucket privado). */
export const LIMITE_FOTOS_PACKING_POR_MINUTO = 30;

export const fotosPackingLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: LIMITE_FOTOS_PACKING_POR_MINUTO,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiadas fotos en poco tiempo. Espera un minuto y reintenta.', reintentar: true },
  keyGenerator: claveOperacionCliente,
});

/** Llamadas de cron/automatización (sin sesión): 10 por minuto por IP. */
export const cronLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Espera un minuto y reintenta.' },
});

/**
 * GET de tasas (/oficial, /euro, /binance, /historial): 60 por minuto por IP. Exigen sesión (requireAuth,
 * HAL-01); el límite acota el abuso incluso con sesión: con la caché vencida cada GET dispara un fetch externo + INSERT.
 */
export const LIMITE_TASAS_PUBLICAS_POR_MINUTO = 60;

export const tasasPublicasLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: LIMITE_TASAS_PUBLICAS_POR_MINUTO,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiadas consultas de tasas. Espera un minuto y reintenta.' },
});

/** 5 contrasenas incorrectas por usuario por minuto al reautenticar acciones de passkey (solo cuentan los fallos). */
export const passkeyReauthLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera un minuto y reintenta.' },
  keyGenerator: (req) => req.user?.sub ?? ipKeyGenerator(req.ip ?? 'na'),
});

/** 5 ajustes de saldo por usuario por minuto (corrección contable que mueve dinero: un humano no necesita más; frena un script o un clic en ráfaga). */
export const ajusteSaldoLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados ajustes de saldo seguidos. Espera un minuto y reintenta.' },
  keyGenerator: (req) => req.user?.sub ?? ipKeyGenerator(req.ip ?? 'na'),
});

/** 10 solicitudes de login con passkey por IP por minuto (cada login usa 2: opciones + verificación). */
export const passkeyLoginLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera un minuto y reintenta.' },
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? 'na'),
});
