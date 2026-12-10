import { almacenamientoDeGalpon, supabaseAdmin } from '../config/supabase.js';
import { ENV } from '../config/env.js';
import { contextoGalponActual } from '../config/contexto-galpon.js';
import { gruposTelegramDeGalpon } from '../config/telegram-alcoven.js';
import { perteneceAlGalpon } from '../utils/comprobante-url.js';
import { enviarAvisoN8n } from './n8n-aviso.js';
import { logger } from '../utils/logger.js';
import { formatCodigoNotaCredito, formatCodigoNotaDebito, formatCodigoNotaCreditoCliente, formatCodigoNotaDebitoCliente, formatCodigoTransformacion } from '../utils/codigos.js';
import { validarBotones, type BotonAviso } from '../utils/botones-aviso.js';
import { formatearMensaje, type ActorEvento } from '../utils/grupo-formato.js';
import type { CambiosAuditoria } from '../utils/auditoria.js';
import { obtenerTicket } from './ticket-pesaje-service.js';
import { obtenerTransformacion } from './transformacion-service.js';
import { generarFacturaPdf, generarTicketPdf, nombreArchivoFactura, nombreArchivoTicket } from './document-generator.js';
import { comprobantesReenviables } from './grupo-dinero.js';
import { enviarACajas, lineaDeCategoria, lineasDeCuentas, chatIdParaBody, puedeEnviarACajas } from './grupo-cajas-service.js';
import { avisoCajasSilenciado, eventoTocaProveedorOculto } from './grupo-silencio-service.js';
import type { FacturaPublica } from './factura-service.js';
import { columnasDiff, detallesDeCambios, esTablaDiff, type TablaDiff } from './grupo-diff.js';
import {
  destinoEvento, resolverVariante, esTransformacionConMaterial, rec, txt, num,
  type DestinoGrupo, type EventoCatalogo, type ContextoEvento, type EventoEncontrado, type ExtraEvento, type TablaLookup, type ContextoRef,
} from './grupo-eventos.js';

/** Lo que recibe el webhook de n8n "Notificar Grupo Pronoia". */
export interface PayloadGrupo {
  texto: string;
  parseMode: 'HTML';
  /** Clave del evento del catálogo (informativo, n8n no la necesita). */
  evento?: string;
  /** Grupo al que va el aviso (por defecto operaciones). El dinero va a cajas, nunca a operaciones. */
  destino?: DestinoGrupo;
  /** Solo cajas: chat de Telegram de destino (el de la banca o el general). Sin él, el general. */
  chatId?: string;
  documentoUrl?: string;
  nombreArchivo?: string;
  fotos?: string[];
  /** Botones de URL (solo https) que n8n pinta bajo el mensaje; sin ellos el aviso sale como texto. */
  botones?: BotonAviso[];
}

const WEBHOOK_TIMEOUT_MS = 5_000;
const MAX_TEXTO = 3_900; // Telegram admite 4096; margen para el HTML
const MAX_FOTOS = 10; // límite de un álbum (sendMediaGroup)
const BUCKET = 'documentos-telegram';
const URL_FIRMADA_TTL_S = 60 * 60 * 24;
const ACTOR_TTL_MS = 2 * 60 * 1000;
const VENTANA_AUDITORIA_MS = 2 * 60 * 1000;

// ---------------------------------------------------------------------------
// Envío (fire-and-forget)
// ---------------------------------------------------------------------------

/**
 * Manda el aviso al webhook de n8n. NUNCA lanza ni bloquea la operación de negocio:
 * timeout corto y cualquier error solo se loguea. Quien la llame debe hacerlo con `void`.
 */
export async function notificarGrupo(payload: PayloadGrupo): Promise<void> {
  try {
    const galpon = contextoGalponActual();
    if (galpon) {
      const grupos = gruposTelegramDeGalpon(galpon.id);
      if (grupos) {
        const chat = payload.destino === 'cajas' ? grupos.cajas : grupos.operaciones;
        await enviarACajas(payload, chat);
      }
      return;
    }
    // El dinero tiene su propio grupo: jamás cae al webhook del grupo de operaciones.
    if (payload.destino === 'cajas') return await enviarACajas(payload);
    if (!ENV.GRUPO_NOTIFICACIONES_ACTIVAS || !ENV.N8N_WEBHOOK_GRUPO) return;
    const { botones: botonesCrudos, ...base } = payload;
    const botones = validarBotones(botonesCrudos);
    const cuerpo: PayloadGrupo = {
      ...base,
      ...(botones.length > 0 ? { botones } : {}),
      texto: payload.texto.length > MAX_TEXTO ? `${payload.texto.slice(0, MAX_TEXTO)}…` : payload.texto,
    };
    await enviarAvisoN8n({
      destino: 'grupo',
      evento: 'grupo_notify',
      contexto: { clave: payload.evento },
      cuerpo: { ...cuerpo },
      opciones: { timeoutMs: WEBHOOK_TIMEOUT_MS },
    });
  } catch (err) {
    logger.error({
      evento: 'grupo_notify_error_inesperado',
      clave: payload.evento,
      mensaje: err instanceof Error ? err.message : String(err),
    });
  }
}

// ---------------------------------------------------------------------------
// Quién lo hizo
// ---------------------------------------------------------------------------

export interface UsuarioPeticion {
  sub: string;
  email?: string;
  rol?: string;
}

/** Se cachea la PROMESA: eventos simultáneos del mismo usuario comparten una sola consulta. */
const cacheActores = new Map<string, { actor: Promise<ActorEvento>; expira: number }>();

/** Para tests. */
export function limpiarCacheActores(): void {
  cacheActores.clear();
}

async function leerActor(user: UsuarioPeticion): Promise<ActorEvento> {
  const respaldo: ActorEvento = { nombre: user.email ?? user.sub, rol: user.rol ?? null };
  const { data } = await supabaseAdmin.from('users').select('nombre, rol').eq('id', user.sub).maybeSingle();
  const fila = data as { nombre?: string | null; rol?: string | null } | null;
  return { nombre: fila?.nombre?.trim() || respaldo.nombre, rol: fila?.rol ?? respaldo.rol };
}

export async function resolverActor(user: UsuarioPeticion, ahora = Date.now()): Promise<ActorEvento> {
  const clave = JSON.stringify([contextoGalponActual()?.id, user.sub]);
  const enCache = cacheActores.get(clave);
  if (enCache && enCache.expira > ahora) return enCache.actor;

  const actor = leerActor(user).catch((): ActorEvento => {
    cacheActores.delete(clave); // un fallo no se cachea
    return { nombre: user.email ?? user.sub, rol: user.rol ?? null };
  });
  cacheActores.set(clave, { actor, expira: ahora + ACTOR_TTL_MS });
  return actor;
}

// ---------------------------------------------------------------------------
// Etiquetas legibles ("Ticket Compra-0024")
// ---------------------------------------------------------------------------

type Fila = Record<string, unknown>;
const pad4 = (n: unknown): string => String(Number(n)).padStart(4, '0');
const nombre = (r: Fila): string | null => txt(r.nombre);

const LOOKUPS: Record<TablaLookup, { select: string; valor: (r: Fila) => string | null }> = {
  tickets_pesaje: { select: 'numero, tipo', valor: r => `${r.tipo === 'venta' ? 'Venta' : 'Compra'}-${pad4(r.numero)}` },
  transformaciones: { select: 'numero', valor: r => (num(r.numero) !== null ? formatCodigoTransformacion(Number(r.numero)) : null) },
  tickets_traslado: { select: 'numero', valor: r => `Traslado-${pad4(r.numero)}` },
  tomas_fisicas_inventario: { select: 'numero', valor: r => `INV-${pad4(r.numero)}` },
  clientes: { select: 'nombre', valor: nombre },
  proveedores: { select: 'nombre', valor: nombre },
  productos: { select: 'nombre', valor: nombre },
  tipos_material: { select: 'nombre', valor: nombre },
  almacenes: { select: 'nombre', valor: nombre },
  listas_precios: { select: 'nombre', valor: nombre },
  bancas: { select: 'nombre', valor: nombre },
  taras: { select: 'nombre', valor: nombre },
  lotes: { select: 'nombre', valor: nombre },
  users: { select: 'nombre, email', valor: r => nombre(r) ?? txt(r.email) },
  vehiculos: { select: 'placa, nombre', valor: r => txt(r.placa) ?? nombre(r) },
  notas_ajuste_proveedor: {
    select: 'numero, tipo',
    valor: r => (num(r.numero) === null ? null : r.tipo === 'credito' ? formatCodigoNotaCredito(Number(r.numero)) : formatCodigoNotaDebito(Number(r.numero))),
  },
  notas_ajuste_cliente: {
    select: 'numero, tipo',
    valor: r => (num(r.numero) === null ? null : r.tipo === 'credito' ? formatCodigoNotaCreditoCliente(Number(r.numero)) : formatCodigoNotaDebitoCliente(Number(r.numero))),
  },
};

/** Consulta el nombre/código legible de una fila. null si no existe o falla (nunca lanza). */
export async function buscarEtiquetaEnTabla(tabla: TablaLookup, id: string): Promise<string | null> {
  if (!id) return null;
  try {
    const spec = LOOKUPS[tabla];
    const { data } = await supabaseAdmin.from(tabla).select(spec.select).eq('id', id).maybeSingle();
    return data ? spec.valor(data as unknown as Fila) : null;
  } catch {
    return null;
  }
}

/** codigo / nombre / placa de un objeto de la respuesta. */
function etiquetaDeObjeto(o: Fila): string | null {
  return txt(o.codigo) ?? txt(o.nombre) ?? txt(o.placa);
}

/** Etiqueta desde la respuesta: la clave indicada o, si no está, el primer objeto que traiga código/nombre. */
function etiquetaDeRespuesta(res: Readonly<Record<string, unknown>>, clave?: string): string | null {
  if (clave && res[clave]) {
    const e = etiquetaDeObjeto(rec(res[clave]));
    if (e) return e;
  }
  for (const v of Object.values(res)) {
    const e = etiquetaDeObjeto(rec(v));
    if (e) return e;
  }
  return null;
}

export async function resolverEtiqueta(
  encontrado: EventoEncontrado, ctx: ContextoEvento, previa: string | null
): Promise<string | null> {
  const { evento, params } = encontrado;
  const propia = evento.etiqueta?.(ctx);
  if (propia) return propia;
  const spec = evento.entidad;
  if (!spec) return null;

  const id = params[spec.param ?? 'id'] ?? '';
  const valor =
    previa ??
    etiquetaDeRespuesta(ctx.resBody, spec.resp) ??
    (spec.tabla ? await buscarEtiquetaEnTabla(spec.tabla, id) : null);
  if (valor) return `${spec.rotulo} ${valor}`;
  return id ? `${spec.rotulo} ${id.slice(0, 8)}` : spec.rotulo;
}

/** Valor de etiqueta para borrados: se pide ANTES de que el handler borre la fila. */
export function etiquetaPreviaParaBorrado(encontrado: EventoEncontrado): Promise<string | null> | null {
  const spec = encontrado.evento.entidad;
  if (encontrado.evento.metodo !== 'DELETE' || !spec?.tabla) return null;
  const id = encontrado.params[spec.param ?? 'id'];
  return id ? buscarEtiquetaEnTabla(spec.tabla, id) : null;
}

// ---------------------------------------------------------------------------
// Diff de ediciones de maestros (foto ANTES / lectura DESPUÉS)
// ---------------------------------------------------------------------------

/** Tabla del maestro cuyo PATCH de edición se compara antes/después; null si el evento no aplica. */
export function tablaParaDiff(encontrado: EventoEncontrado): TablaDiff | null {
  const { evento } = encontrado;
  const tabla = evento.entidad?.tabla;
  if (evento.metodo !== 'PATCH' || !/\.(editado|editada)$/.test(evento.clave) || !esTablaDiff(tabla)) return null;
  return tabla;
}

/** Una sola consulta por id con las columnas comparables. null si falla o no existe (nunca lanza). */
async function leerFilaParaDiff(tabla: TablaDiff, id: string): Promise<Fila | null> {
  if (!id) return null;
  try {
    const { data, error } = await supabaseAdmin.from(tabla).select(columnasDiff(tabla)).eq('id', id).maybeSingle();
    return error || !data ? null : (data as unknown as Fila);
  } catch {
    return null;
  }
}

/** Foto del registro ANTES de que corra el handler (se llama desde el middleware, sin await). */
export function fotoPreviaParaEdicion(encontrado: EventoEncontrado): Promise<Fila | null> | null {
  // Una transformación borrada ya no se puede leer: se pide su detalle completo ANTES del handler.
  if (encontrado.evento.clave === 'transformacion.eliminada') {
    const idTr = encontrado.params.id;
    return idTr ? leerTransformacion(idTr) : null;
  }
  const tabla = tablaParaDiff(encontrado);
  const id = encontrado.params.id;
  return tabla && id ? leerFilaParaDiff(tabla, id) : null;
}

/**
 * Detalles del aviso con solo lo que cambió. undefined = no hay foto previa (se cae al
 * comportamiento anterior); [] = no cambió nada real (no se avisa).
 */
async function detallesPorDiff(
  encontrado: EventoEncontrado, pet: PeticionEvento, reqBody: Readonly<Record<string, unknown>>
): Promise<string[] | undefined> {
  const tabla = tablaParaDiff(encontrado);
  if (!tabla || !pet.fotoPrevia) return undefined;
  const antes = await pet.fotoPrevia.catch(() => null);
  if (!antes) return undefined;
  const despues = await leerFilaParaDiff(tabla, encontrado.params.id ?? '');
  if (!despues) return undefined;
  const contrasena = tabla === 'users' && typeof reqBody.password === 'string' && reqBody.password !== '';
  return detallesDeCambios(tabla, antes, despues, contrasena ? ['• contraseña restablecida'] : []);
}

/** Transformación con nombres de producto, lote y salidas. null si falla (nunca lanza). */
async function leerTransformacion(id: string): Promise<Fila | null> {
  try {
    return ((await obtenerTransformacion(id)) as unknown as Fila | null) ?? null;
  } catch {
    return null;
  }
}

/**
 * Qué material se transforma: la transformación completa (nombres de entrada, lote, salidas) y el
 * nombre del almacén. Prefiere la respuesta; si no trae datos, la lee por id; en un borrado usa la
 * foto previa. Si algo falla devuelve {} y el aviso sale como antes (nunca lanza).
 */
async function leerExtraTransformacion(
  clave: string, ctx: ContextoEvento, pet: PeticionEvento, id: string
): Promise<ExtraEvento> {
  if (!esTransformacionConMaterial(clave)) return {};
  try {
    const deRespuesta = rec(ctx.resBody.transformacion);
    const previa = clave === 'transformacion.eliminada' && pet.fotoPrevia ? await pet.fotoPrevia.catch(() => null) : null;
    const base = previa ?? (txt(deRespuesta.categoria) ? deRespuesta : null);
    const tr = base ?? (await leerTransformacion(txt(deRespuesta.id) ?? id));
    if (!tr) return {};
    const almacenId = txt(tr.almacenId);
    const almacenEntrada = txt(tr.nombreAlmacen) ?? (almacenId ? await buscarEtiquetaEnTabla('almacenes', almacenId) : null);
    return { transformacion: tr, almacenEntrada };
  } catch {
    return {};
  }
}

async function resolverContexto(ref: ContextoRef | null): Promise<string | null> {
  if (!ref) return null;
  const n = await buscarEtiquetaEnTabla(ref.tabla, ref.id);
  return n ? `${ref.rotulo} ${n}` : null;
}

// ---------------------------------------------------------------------------
// Enriquecimientos
// ---------------------------------------------------------------------------

const ENTIDAD_AUDITORIA: Record<string, string> = {
  'ticket.editado': 'ticket_pesaje',
  'transformacion.editada': 'transformacion',
  'traslado.editado': 'traslado',
  'pago.editado': 'pago',
  'pago.anulado': 'pago',
  'cobro.editado': 'cobro',
  'cobro.anulado': 'cobro',
  'movimiento.editado': 'movimiento_banca',
  'movimiento.anulado': 'movimiento_banca',
};

interface FilaAuditoria {
  cambios: CambiosAuditoria | null;
  autorizado_por_nombre: string | null;
  created_at: string;
}

/** Última edición registrada en auditoria_ediciones para el documento (ventana corta). */
async function leerAuditoriaReciente(clave: string, id: string, ahora: Date): Promise<ExtraEvento> {
  const entidadTipo = ENTIDAD_AUDITORIA[clave];
  if (!entidadTipo || !id) return {};
  try {
    const { data } = await supabaseAdmin
      .from('auditoria_ediciones')
      .select('cambios, autorizado_por_nombre, created_at')
      .eq('entidad_tipo', entidadTipo)
      .eq('entidad_id', id)
      .order('created_at', { ascending: false })
      .limit(1);
    const fila = ((data ?? []) as FilaAuditoria[])[0];
    if (!fila || ahora.getTime() - new Date(fila.created_at).getTime() > VENTANA_AUDITORIA_MS) return {};
    return { cambios: fila.cambios, autorizadoPor: fila.autorizado_por_nombre };
  } catch {
    return {};
  }
}

const esUrlHttp = (u: unknown): u is string => typeof u === 'string' && /^https?:\/\//i.test(u);

/** Fotos del ticket (cabecera, materiales, pesadas globales y devolución), sin repetir, máx. 10. */
export function recolectarFotosTicket(t: {
  fotos?: unknown; fotosDevolucion?: unknown; materiales?: unknown; pesajesGlobales?: unknown; pesajesGlobalesUnidos?: unknown;
}, esFoto: (url: unknown) => boolean = esUrlHttp): string[] {
  const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const todas = [
    ...lista(t.fotos),
    ...lista(t.materiales).flatMap(m => lista(rec(m).fotos)),
    ...lista(t.pesajesGlobales).flatMap(p => lista(rec(p).fotos)),
    // Pesajes globales de los tickets que se unieron a este: también son evidencia del ticket terminado.
    ...lista(t.pesajesGlobalesUnidos).flatMap(u => lista(rec(u).pesajes).flatMap(p => lista(rec(p).fotos))),
    ...lista(t.fotosDevolucion),
  ].filter((u): u is string => typeof u === 'string' && esFoto(u));
  return [...new Set(todas)].slice(0, MAX_FOTOS);
}

function archivoPrivadoDeGalpon(url: unknown, galponId: string): string | null {
  return typeof url === 'string' && perteneceAlGalpon(url, galponId)
    ? url.slice(url.lastIndexOf('/') + 1)
    : null;
}

async function firmarFotosDeGalpon(galponId: string, urls: readonly string[]): Promise<string[]> {
  if (urls.length === 0) return [];
  try {
    const bucket = await almacenamientoDeGalpon(galponId);
    if (!bucket) return [];
    const nombres = urls.map(url => archivoPrivadoDeGalpon(url, galponId)).filter(nombre => nombre !== null);
    const { data, error } = await bucket.createSignedUrls(nombres, URL_FIRMADA_TTL_S);
    if (error) throw error;
    return (data ?? []).flatMap(foto => foto.signedUrl ? [foto.signedUrl] : []);
  } catch {
    logger.warn({ evento: 'alcoven_notify_fotos_no_disponibles', galponId });
    return [];
  }
}

/** Sube un PDF al bucket privado y devuelve su URL firmada (24 h) para que n8n lo baje. */
async function subirPdfGrupo(carpeta: string, id: string, nombreArchivo: string, pdf: Buffer): Promise<string> {
  const ruta = `grupo/${carpeta}/${id}/${Date.now()}-${nombreArchivo}`;
  const galpon = contextoGalponActual();
  const bucket = galpon ? await almacenamientoDeGalpon(galpon.id) : supabaseAdmin.storage.from(BUCKET);
  if (!bucket) throw new Error('Almacenamiento del galpón no disponible');
  const { error: errSubida } = await bucket.upload(ruta, pdf, { contentType: 'application/pdf' });
  if (errSubida) throw new Error(errSubida.message);
  const { data: firmada, error: errFirma } = await bucket.createSignedUrl(ruta, URL_FIRMADA_TTL_S);
  if (errFirma || !firmada) throw new Error(errFirma?.message ?? 'sin URL firmada');
  return firmada.signedUrl;
}

/** PDF del ticket terminado subido a Storage + URL firmada, y su álbum de fotos. */
async function adjuntosDeTicket(ticketId: string, nombreEntidad: string | null): Promise<Partial<PayloadGrupo>> {
  const ticket = await obtenerTicket(ticketId);
  if (!ticket || ticket.estado !== 'completo') return {};
  const adjuntos: Partial<PayloadGrupo> = {};
  const galpon = contextoGalponActual();
  const fotos = galpon
    ? await firmarFotosDeGalpon(galpon.id, recolectarFotosTicket(ticket, u => Boolean(archivoPrivadoDeGalpon(u, galpon.id))))
    : recolectarFotosTicket(ticket);
  if (fotos.length > 0) adjuntos.fotos = fotos;

  try {
    const nombreArchivo = nombreArchivoTicket(ticket, nombreEntidad);
    const pdf = generarTicketPdf(ticket, nombreEntidad ?? '—');
    adjuntos.documentoUrl = await subirPdfGrupo('ticket', ticketId, nombreArchivo, pdf);
    adjuntos.nombreArchivo = nombreArchivo;
  } catch (err) {
    // El aviso de texto sale igual, solo sin el PDF.
    logger.error({ evento: 'grupo_notify_error_pdf_ticket', ticketId, mensaje: err instanceof Error ? err.message : String(err) });
  }
  return adjuntos;
}

/**
 * PDF de la factura recién emitida (el mismo que ve el proveedor/cliente) para el grupo de
 * cajas. Se genera aquí, en el backend, a partir de la respuesta de la ruta: no hace
 * falta que el frontend suba ningún archivo. Una factura en borrador no se adjunta.
 */
async function adjuntosDeFactura(res: Readonly<Record<string, unknown>>): Promise<Partial<PayloadGrupo>> {
  const f = rec(res.factura);
  const id = txt(f.id);
  if (f.estado !== 'emitida' || !id) return {};
  try {
    const factura = f as unknown as FacturaPublica;
    const nombreArchivo = nombreArchivoFactura(factura);
    const url = await subirPdfGrupo('factura', id, nombreArchivo, generarFacturaPdf(factura));
    return { documentoUrl: url, nombreArchivo };
  } catch (err) {
    logger.error({ evento: 'grupo_notify_error_pdf_factura', facturaId: id, mensaje: err instanceof Error ? err.message : String(err) });
    return {};
  }
}

// ---------------------------------------------------------------------------
// Armado del aviso
// ---------------------------------------------------------------------------

export interface PeticionEvento {
  metodo: ContextoEvento['metodo'];
  ruta: string;
  status: number;
  reqBody: unknown;
  resBody: unknown;
  user?: UsuarioPeticion;
  portalUser?: { entidadTipo?: string; entidadId?: string };
  /** Etiqueta pedida antes de ejecutar un borrado (la fila ya no existe después). */
  etiquetaPrevia?: Promise<string | null> | null;
  /** Fila del maestro pedida antes de ejecutar su edición, para mostrar solo lo que cambió. */
  fotoPrevia?: Promise<Record<string, unknown> | null> | null;
}

async function actorDePeticion(pet: PeticionEvento): Promise<ActorEvento> {
  if (pet.user) return resolverActor(pet.user);
  const p = pet.portalUser;
  if (p?.entidadId && (p.entidadTipo === 'proveedor' || p.entidadTipo === 'cliente')) {
    const tabla = p.entidadTipo === 'proveedor' ? 'proveedores' : 'clientes';
    const n = await buscarEtiquetaEnTabla(tabla, p.entidadId);
    return { nombre: `${n ?? p.entidadTipo} (portal)`, rol: null };
  }
  return { nombre: 'Usuario desconocido', rol: null };
}

/**
 * Construye el aviso de un evento ya catalogado y con respuesta 2xx. Devuelve null si
 * el evento está silenciado. Puede lanzar: el llamador (middleware) lo captura.
 */
export async function construirPayloadGrupo(
  encontrado: EventoEncontrado, pet: PeticionEvento, ahora: Date = new Date()
): Promise<PayloadGrupo | null> {
  const filtro = { silenciados: ENV.GRUPO_EVENTOS_SILENCIADOS, incluirRuidosos: ENV.GRUPO_INCLUIR_RUIDOSOS };
  const ctxBase: ContextoEvento = {
    metodo: pet.metodo, ruta: pet.ruta, params: encontrado.params,
    reqBody: rec(pet.reqBody), resBody: rec(pet.resBody), extra: {},
  };
  const evento = resolverVariante(encontrado.evento, ctxBase);
  const destino = destinoEvento(evento, filtro);
  const galpon = contextoGalponActual();
  // Dinero sin grupo de cajas configurado: no se envía (ni se gastan consultas armándolo).
  if (!destino) return null;
  if (galpon && destino === 'operaciones' && !['pesaje', 'inventario', 'traslado', 'transformacion', 'toma_fisica'].includes(evento.categoria)) return null;
  // Proveedor oculto por el superadmin: ni su nombre ni sus montos salen al grupo.
  if (await eventoTocaProveedorOculto(evento, ctxBase)) return null;
  // Cajas apagadas por el superadmin (cuenta, proveedor o cliente): sin aviso ni más consultas.
  if (destino === 'cajas' && await avisoCajasSilenciado(evento, ctxBase)) return null;
  // Cajas: el chat es el de la banca que interviene o el general; sin ninguno no se arma el aviso.
  const chatCajas = destino !== 'cajas' ? '' : galpon
    ? gruposTelegramDeGalpon(galpon.id)?.cajas ?? ''
    : await chatIdParaBody(ctxBase.reqBody);
  if (destino === 'cajas' && !puedeEnviarACajas(chatCajas)) return null;
  const hallado: EventoEncontrado = { evento, params: encontrado.params };

  const previa = pet.etiquetaPrevia ? await pet.etiquetaPrevia.catch(() => null) : null;
  const [actor, etiqueta, contexto, auditoria, detallesDiff, cuentas, material, categoria] = await Promise.all([
    evento.omitirActor ? null : actorDePeticion(pet),
    resolverEtiqueta(hallado, ctxBase, previa),
    resolverContexto(evento.contexto?.(ctxBase) ?? null),
    evento.enriquecer === 'auditoria'
      ? leerAuditoriaReciente(evento.clave, encontrado.params.id ?? encontrado.params.grupoId ?? '', ahora)
      : Promise.resolve<ExtraEvento>({}),
    detallesPorDiff(hallado, pet, ctxBase.reqBody).catch((): undefined => undefined),
    destino === 'cajas' && !evento.omitirLineasCuenta ? lineasDeCuentas(evento.cuerpoCuentas?.(ctxBase) ?? ctxBase.reqBody) : Promise.resolve<string[]>([]),
    leerExtraTransformacion(evento.clave, ctxBase, pet, encontrado.params.id ?? ''),
    destino === 'cajas' ? lineaDeCategoria(ctxBase.reqBody) : Promise.resolve<string[]>([]),
  ]);
  // Edición que no cambió nada real: sin aviso (silencioso).
  if (detallesDiff && detallesDiff.length === 0) return null;

  const ctx: ContextoEvento = { ...ctxBase, extra: { ...auditoria, ...material, contexto } };
  const entidad = [etiqueta, contexto].filter(Boolean).join(' · ') || null;
  const texto = formatearMensaje({
    icono: evento.icono,
    accion: evento.accion,
    entidad,
    detalles: [...(detallesDiff ?? evento.detalles?.(ctx) ?? []), ...categoria, ...cuentas],
    actor,
    fecha: ahora,
    zona: ENV.GRUPO_ZONA_HORARIA,
  });

  const adjuntos = await adjuntosDeEvento(destino, evento, ctxBase, contexto);
  return { texto, parseMode: 'HTML', evento: evento.clave, ...adjuntos, ...(chatCajas ? { chatId: chatCajas } : {}) };
}

/** Lo que acompaña al texto: comprobantes y PDF de la factura (cajas) o PDF + fotos del ticket (operaciones). */
async function adjuntosDeEvento(
  destino: DestinoGrupo, evento: EventoCatalogo, ctx: ContextoEvento, contexto: string | null
): Promise<Partial<PayloadGrupo>> {
  if (destino === 'cajas') {
    const adicionales = evento.comprobantes?.(ctx) ?? [];
    const galpon = contextoGalponActual();
    const fotos = galpon
      ? await firmarFotosDeGalpon(galpon.id, comprobantesReenviables(ctx.reqBody, ENV.SUPABASE_URL, adicionales,
        u => Boolean(archivoPrivadoDeGalpon(u, galpon.id))))
      : comprobantesReenviables(ctx.reqBody, ENV.SUPABASE_URL, adicionales);
    const pdf = evento.enriquecer === 'factura' ? await adjuntosDeFactura(ctx.resBody) : {};
    return { destino, ...pdf, ...(fotos.length > 0 ? { fotos } : {}) };
  }
  if (evento.enriquecer === 'factura') return adjuntosDeFactura(ctx.resBody);
  if (evento.enriquecer !== 'ticket') return {};
  const t = rec(ctx.resBody.ticket);
  const id = txt(t.id);
  if (t.estado !== 'completo' || !id) return {};
  return adjuntosDeTicket(id, contexto ? contexto.replace(/^\S+ /, '') : null);
}

