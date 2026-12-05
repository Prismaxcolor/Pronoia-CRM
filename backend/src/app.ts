import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { ENV } from './config/env.js';
import healthRouter from './routes/health.js';
import tasasRouter from './routes/tasas.js';
import avisosRouter from './routes/avisos.js';
import authRouter from './routes/auth.js';
import usuariosRouter from './routes/usuarios.js';
import productosRouter from './routes/productos.js';
import clientesRouter from './routes/clientes.js';
import listasPreciosRouter from './routes/listas-precios.js';
import tiposMaterialRouter from './routes/tipos-material.js';
import proveedoresRouter from './routes/proveedores.js';
import ticketsPesajeRouter from './routes/tickets-pesaje.js';
import facturasCompraRouter from './routes/facturas-compra.js';
import facturasVentaRouter from './routes/facturas-venta.js';
import inventarioRouter from './routes/inventario.js';
import transformacionesRouter from './routes/transformaciones.js';
import lotesRouter from './routes/lotes.js';
import tarasRouter from './routes/tara.js';
import vehiculosRouter from './routes/vehiculo.js';
import pagosRouter from './routes/pagos.js';
import cobrosRouter from './routes/cobros.js';
import cochinitoRouter from './routes/cochinito.js';
import mesaCambioRouter from './routes/mesa-cambio.js';
import nominaRouter from './routes/nomina.js';
import panoramaRouter from './routes/panorama.js';
import transferenciaMesaRouter from './routes/transferencia-mesa.js';
import categoriasWalletRouter from './routes/categorias-wallet.js';
import entidadesWalletRouter from './routes/entidades-wallet.js';
import entidadesWalletAdminRouter from './routes/entidades-wallet-admin.js';
import movimientosMasivoRouter from './routes/movimientos-masivo.js';
import saldoHistoricoRouter from './routes/saldo-historico.js';
import uploadsRouter from './routes/uploads.js';
import portalRouter from './routes/portal.js';
import citasRouter from './routes/citas.js';
import almacenesRouter from './routes/almacenes.js';
import { gestionGalponesRouter, instanciaGalponRouter } from './routes/galpones.js';
import trasladosRouter from './routes/traslados.js';
import packingListsRouter from './routes/packing-lists.js';
import exportacionesRouter from './routes/exportaciones.js';
import metricasRouter from './routes/metricas.js';
import tomasFisicasRouter from './routes/toma-fisica.js';
import auditoriaRouter from './routes/auditoria.js';
import llavesEdicionRouter from './routes/llaves-edicion.js';
import llavesSolicitudesRouter from './routes/llaves-solicitudes.js';
import { jsonGlobalSaltando, RUTA_NOMINA } from './middlewares/json-por-ruta.js';
import { notificarGrupoMiddleware } from './middlewares/notificar-grupo.js';
import { invalidarSaldosMiddleware } from './middlewares/invalidar-saldos.js';
import { operacionesClienteLimiter } from './middlewares/rate-limit.js';
import asistenteRouter from './routes/asistente.js';
import galponesCompartidosRouter from './routes/galpones-compartidos.js';
import { sesionGalponCompartido } from './middlewares/sesion-galpon-compartido.js';

const app = express();

// trust proxy: necesario para que express-rate-limit y req.ip funcionen
// detrás de un reverse proxy (Render, Railway, Nginx). En dev no estorba.
app.set('trust proxy', 1);

app.use(helmet());

const corsOptions: cors.CorsOptions = {
  origin: (origin, cb) => {
    // requests sin Origin (curl, healthchecks server-to-server) se permiten
    if (!origin) return cb(null, true);

    // dev: permite cualquier localhost si no se configuró whitelist
    if (ENV.NODE_ENV !== 'production' && ENV.CORS_ORIGINS.length === 0) {
      const esLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
      if (esLocal) return cb(null, true);
    }

    if (ENV.CORS_ORIGINS.includes(origin)) return cb(null, true);

    cb(new Error(`Origen ${origin} no permitido por CORS.`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
};

app.use(cors(corsOptions));
// 100 kb para todo menos la nómina (que sube su propio límite en su router, tras autenticar): ver json-por-ruta.ts.
app.use(jsonGlobalSaltando([RUTA_NOMINA]));
// Solo para la cookie httpOnly de sesión del portal — el staff sigue usando
// Bearer token, no depende de esto.
app.use(cookieParser());
app.use(sesionGalponCompartido);
// Avisos al grupo interno de Telegram por cada acción importante (observa respuestas, no las altera).
app.use(notificarGrupoMiddleware);
// Vacía la caché de saldos tras cualquier escritura (pagos, cobros, notas, facturas, cruces).
app.use(invalidarSaldosMiddleware);

// Limitador por usuario de las escrituras idempotentes (clientRequestId): evita llenar operaciones_cliente.
app.use(
  [
    '/api/tickets-pesaje', '/api/traslados', '/api/tomas-fisicas', '/api/proveedores', '/api/clientes',
    '/api/productos', '/api/taras', '/api/almacenes', '/api/vehiculos', '/api/transformaciones', '/api/packing-lists',
    '/api/cochinito', '/api/pagos', '/api/cobros', '/api/facturas-compra', '/api/facturas-venta',
  ],
  operacionesClienteLimiter,
);

app.use(healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/usuarios', usuariosRouter);
app.use('/api/productos', productosRouter);
app.use('/api/clientes', clientesRouter);
app.use('/api/listas-precios', listasPreciosRouter);
app.use('/api/tipos-material', tiposMaterialRouter);
app.use('/api/proveedores', proveedoresRouter);
app.use('/api/tickets-pesaje', ticketsPesajeRouter);
app.use('/api/facturas-compra', facturasCompraRouter);
app.use('/api/facturas-venta', facturasVentaRouter);
app.use('/api/inventario', inventarioRouter);
app.use('/api/transformaciones', transformacionesRouter);
app.use('/api/lotes', lotesRouter);
app.use('/api/taras', tarasRouter);
app.use('/api/vehiculos', vehiculosRouter);
app.use('/api/pagos', pagosRouter);
app.use('/api/cobros', cobrosRouter);
app.use('/api/cochinito', transferenciaMesaRouter);
app.use('/api/cochinito', categoriasWalletRouter);
app.use('/api/cochinito', entidadesWalletRouter);
app.use('/api/cochinito', entidadesWalletAdminRouter);
app.use('/api/cochinito', movimientosMasivoRouter);
app.use('/api/cochinito', saldoHistoricoRouter);
app.use('/api/cochinito', cochinitoRouter);
app.use('/api/mesa-cambio', mesaCambioRouter);
app.use('/api/nomina', nominaRouter);
app.use('/api/panorama', panoramaRouter);
app.use('/api/uploads', uploadsRouter);
app.use('/api/tasas', tasasRouter);
app.use('/api/avisos', avisosRouter);
app.use('/api/portal', portalRouter);
app.use('/api/citas', citasRouter);
app.use('/api/almacenes', almacenesRouter);
app.use('/api/galpones-administrados', gestionGalponesRouter);
app.use('/api/galpon-instancia', instanciaGalponRouter);
app.use('/api/galpones-compartidos', galponesCompartidosRouter);
app.use('/api/traslados', trasladosRouter);
app.use('/api/packing-lists', packingListsRouter);
app.use('/api/exportaciones', exportacionesRouter);
app.use('/api/metricas', metricasRouter);
app.use('/api/tomas-fisicas', tomasFisicasRouter);
app.use('/api/auditoria', auditoriaRouter);
app.use('/api/llaves-edicion', llavesEdicionRouter);
app.use('/api/llaves-solicitudes', llavesSolicitudesRouter);
app.use('/api/asistente', asistenteRouter);

export default app;
