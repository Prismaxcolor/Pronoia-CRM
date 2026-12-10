import { formatearCambios, kg, usd, sanitizarValor } from '../utils/grupo-formato.js';
import type { CambiosAuditoria } from '../utils/auditoria.js';
import { detallesExtraDinero } from './grupo-dinero.js';

/**
 * Catálogo de acciones del sistema que se avisan al grupo interno de Telegram.
 *
 * Cada fila es una ruta mutante del backend (método + patrón de ruta, TAL COMO se monta
 * en app.ts) con su significado de negocio, importancia y plantilla del mensaje. El
 * middleware (middlewares/notificar-grupo.ts) busca aquí la petición, y el servicio
 * (grupo-notificar-service.ts) resuelve entidad, usuario y enriquecimientos.
 *
 * Importancia:
 *  - critica:   borrados, anulaciones, ediciones con llave, pagos/cobros/cruces, usuarios,
 *               llaves, cierres/cancelaciones de toma física.
 *  - normal:    creaciones y ediciones de rutina.
 *  - ruidosa:   se avisan solo con GRUPO_INCLUIR_RUIDOSOS=true (cada pesada de una toma
 *               física, cada línea de una lista de precios).
 *  - ignorable: login, registro, portal sin acción de negocio, subida de archivos, orden
 *               visual, links de vinculación. Nunca se avisan.
 *
 * SEGURIDAD: las plantillas SOLO leen campos de una lista segura (códigos, nombres,
 * montos, estados). Nunca se vuelca un body completo ni se leen contraseñas, tokens,
 * llaves de edición ni hashes (test: tests/grupo-eventos.test.ts).
 */

export type Metodo = 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type Importancia = 'critica' | 'normal' | 'ruidosa' | 'ignorable';
export type CategoriaEvento =
  | 'pesaje' | 'facturacion' | 'tesoreria' | 'transformacion' | 'traslado' | 'toma_fisica'
  | 'inventario' | 'maestros' | 'precios' | 'usuarios' | 'seguridad' | 'citas' | 'acceso';

/** Tablas que el servicio sabe consultar para obtener un nombre/código legible. */
export type TablaLookup =
  | 'tickets_pesaje' | 'transformaciones' | 'tickets_traslado' | 'tomas_fisicas_inventario'
  | 'clientes' | 'proveedores' | 'productos' | 'tipos_material' | 'almacenes' | 'listas_precios'
  | 'bancas' | 'users' | 'vehiculos' | 'taras' | 'lotes'
  | 'notas_ajuste_proveedor' | 'notas_ajuste_cliente';

export interface ExtraEvento {
  /** Cambios leídos de auditoria_ediciones (ediciones con llave). */
  cambios?: CambiosAuditoria | null;
  /** Nombre de quien entregó la llave, si la edición se hizo con llave. */
  autorizadoPor?: string | null;
  /** Nombre de la contraparte ("Proveedor X"), resuelto por el servicio. */
  contexto?: string | null;
  /** Transformación completa (nombres de producto/lote/almacén) leída por el servicio; gana sobre la respuesta. */
  transformacion?: Readonly<Record<string, unknown>> | null;
  /** Nombre del almacén de donde sale el material de una transformación. */
  almacenEntrada?: string | null;
}

export interface ContextoEvento {
  metodo: Metodo;
  /** Ruta concreta, sin query. */
  ruta: string;
  params: Readonly<Record<string, string>>;
  reqBody: Readonly<Record<string, unknown>>;
  resBody: Readonly<Record<string, unknown>>;
  extra: ExtraEvento;
}

/** Cómo hallar la entidad afectada: del objeto de la respuesta o consultando la tabla. */
export interface EntidadSpec {
  /** "Ticket", "Factura", "Proveedor"... */
  rotulo: string;
  /** Clave del objeto en la respuesta ({ ticket: {...} }) con codigo/nombre. */
  resp?: string;
  /** Tabla a consultar con el id de la ruta (única opción para borrados y toggles). */
  tabla?: TablaLookup;
  /** Parámetro de ruta con el id (por defecto "id"). */
  param?: string;
}

export interface ContextoRef {
  rotulo: string;
  tabla: 'proveedores' | 'clientes';
  id: string;
}

export type Enriquecimiento = 'ticket' | 'auditoria' | 'factura';

export interface EventoCatalogo {
  clave: string;
  metodo: Metodo;
  /** Patrón completo con ":param", como se monta en app.ts. */
  ruta: string;
  categoria: CategoriaEvento;
  importancia: Importancia;
  icono: string;
  /** Plantilla del encabezado, en español. */
  accion: string;
  entidad?: EntidadSpec;
  /** Entidad cuyo código se arma desde la respuesta (pagos, cobros...); gana sobre `entidad`. */
  etiqueta?: (ctx: ContextoEvento) => string | null;
  /** Contraparte a nombrar ("Proveedor X"). */
  contexto?: (ctx: ContextoEvento) => ContextoRef | null;
  /** Líneas de detalle: solo campos seguros. */
  detalles?: (ctx: ContextoEvento) => string[];
  /** El aviso es público dentro del grupo y no identifica al usuario que lo originó. */
  omitirActor?: boolean;
  /**
   * Cuerpo con el que se arman las líneas "Cuenta origen/destino" cuando el body de la petición no trae las
   * cuentas (p. ej. el cobro de una transferencia con mesa: sus cuentas salen de la respuesta). Solo afecta a
   * esas líneas; el chat de destino del aviso sigue saliendo del body de la petición.
   */
  cuerpoCuentas?: (ctx: ContextoEvento) => Record<string, unknown>;
  /** true: el detalle ya nombra cada cuenta con su monto, así que no se agregan las líneas "Cuenta: ..." leídas del body. */
  omitirLineasCuenta?: boolean;
  /** URLs de comprobantes que trae la RESPUESTA del servidor (se suman a las del body; se validan igual al enviarlas). */
  comprobantes?: (ctx: ContextoEvento) => unknown[];
  /** Cambia icono/acción/clave según el resultado (ej. pesaje global por recepcionar vs completo). */
  variante?: (ctx: ContextoEvento) => Partial<Pick<EventoCatalogo, 'clave' | 'icono' | 'accion'>> | null;
  enriquecer?: Enriquecimiento;
  /** true: una respuesta `repetida: true` (reintento idempotente) no vuelve a avisar. Solo las acciones masivas (T9): en el
   *  resto, si la función murió antes de avisar, el reintento es la única oportunidad de que el aviso salga. */
  omitirSiRepetida?: boolean;
}

// ---------------------------------------------------------------------------
// Lectores seguros de bodies (todo es `unknown`: nunca se asume forma)
// ---------------------------------------------------------------------------

export function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
export function txt(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}
export function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const linea = (rotulo: string, valor: string | null | undefined): string[] =>
  valor ? [`${rotulo}: ${sanitizarValor(valor)}`] : [];

const pad4 = (n: number): string => String(n).padStart(4, '0');

/** Códigos de documentos que salen en la respuesta de pagos/cobros (mismos prefijos que utils/codigos.ts). */
function codigosDeDocumento(res: Readonly<Record<string, unknown>>, mapa: Array<[string, string]>): string[] {
  return mapa.flatMap(([campo, prefijo]) => {
    const n = num(res[campo]);
    return n === null ? [] : [`${prefijo}-${pad4(n)}`];
  });
}

/** "Pago PG-0007": el primer correlativo presente en la respuesta. */
function etiquetaDoc(res: Readonly<Record<string, unknown>>, mapa: Array<[string, string, string]>): string | null {
  for (const [campo, prefijo, rotulo] of mapa) {
    const n = num(res[campo]);
    if (n !== null) return `${rotulo} ${prefijo}-${pad4(n)}`;
  }
  return null;
}

function detallesPagoCobro(ctx: ContextoEvento, mapa: Array<[string, string]>): string[] {
  const monto = num(ctx.reqBody.montoUsd);
  const items = arr(ctx.reqBody.items).length;
  const codigos = codigosDeDocumento(ctx.resBody, mapa);
  return [
    ...(monto !== null ? [`Monto: ${usd(monto)}`] : []),
    ...(items > 0 ? [`Aplicado a ${items} documento(s)`] : []),
    ...(codigos.length > 0 ? [`Registrado como ${codigos.join(', ')}`] : []),
  ];
}

const ROTULO_ENTIDAD: Record<string, string> = { proveedor: 'Proveedor', cliente: 'Cliente' };

function contextoDeEntidadTipo(tipo: unknown, id: unknown): ContextoRef | null {
  const t = txt(tipo);
  const i = txt(id);
  if (!i || (t !== 'proveedor' && t !== 'cliente')) return null;
  return { rotulo: ROTULO_ENTIDAD[t], tabla: t === 'proveedor' ? 'proveedores' : 'clientes', id: i };
}

const contextoPor = (rotulo: string, tabla: 'proveedores' | 'clientes', campo: string) =>
  (ctx: ContextoEvento): ContextoRef | null => {
    const id = txt(ctx.reqBody[campo]);
    return id ? { rotulo, tabla, id } : null;
  };

const contextoDeTicket = (ctx: ContextoEvento): ContextoRef | null => {
  const t = rec(ctx.resBody.ticket);
  const id = txt(t.entidadId);
  if (!id) return null;
  return t.tipo === 'venta'
    ? { rotulo: 'Cliente', tabla: 'clientes', id }
    : { rotulo: 'Proveedor', tabla: 'proveedores', id };
};

function detallesCambios(ctx: ContextoEvento): string[] {
  const cambios = formatearCambios(ctx.extra.cambios);
  return [
    ...(ctx.extra.autorizadoPor ? [`🔑 Con llave de edición de ${sanitizarValor(ctx.extra.autorizadoPor)}`] : []),
    ...(cambios.length > 0 ? ['Cambios:', ...cambios] : []),
  ];
}

const MAX_MATERIALES = 6;

function detallesTicket(ctx: ContextoEvento): string[] {
  const t = rec(ctx.resBody.ticket);
  const materiales = arr(t.materiales).map(rec);
  const lineasMateriales = materiales.slice(0, MAX_MATERIALES).flatMap(m => {
    const nombre = txt(m.nombreProducto);
    const neto = num(m.pesoNeto);
    return nombre && neto !== null ? [`• ${sanitizarValor(nombre)}: ${kg(neto)}`] : [];
  });
  const neto = num(t.pesoNetoTotal);
  const global = num(t.pesoGlobal);
  const fecha = txt(t.fecha);
  const tipo = t.tipo === 'venta' ? 'Venta' : t.tipo === 'compra' ? 'Compra' : null;
  return [
    ...linea('Tipo', tipo),
    ...linea('Fecha del ticket', fecha ? fecha.slice(0, 10).split('-').reverse().join('/') : null),
    ...linea('Vehículo', txt(t.vehiculo)),
    ...(global !== null && global > 0 ? [`Peso global: ${kg(global)}`] : []),
    ...(neto !== null && neto > 0 ? [`Neto total: ${kg(neto)}`] : []),
    ...lineasMateriales,
    ...(materiales.length > MAX_MATERIALES ? [`• … y ${materiales.length - MAX_MATERIALES} material(es) más`] : []),
  ];
}

function detallesNota(ctx: ContextoEvento): string[] {
  const tipo = ctx.reqBody.tipo === 'debito' ? 'Débito' : ctx.reqBody.tipo === 'credito' ? 'Crédito' : null;
  const monto = num(ctx.reqBody.monto);
  return [
    ...(tipo ? [`Tipo: ${tipo}`] : []),
    ...(monto !== null ? [`Monto: ${usd(monto)}`] : []),
    ...linea('Motivo', txt(ctx.reqBody.motivo)),
  ];
}

/** Campos de un usuario que se editaron. Solo nombres de campo y el rol; jamás valores de contraseña. */
function detallesUsuarioEditado(ctx: ContextoEvento): string[] {
  const b = ctx.reqBody;
  const cambios: string[] = [];
  if ('nombre' in b) cambios.push('nombre');
  if ('email' in b) cambios.push('correo');
  if ('password' in b) cambios.push('contraseña restablecida');
  if ('rol' in b) cambios.push(`rol → ${sanitizarValor(txt(b.rol))}`);
  if ('permisos' in b) cambios.push('permisos');
  if ('activo' in b) cambios.push(b.activo === false ? 'desactivado' : 'activo');
  return cambios.length > 0 ? [`Cambió: ${cambios.join(', ')}`] : [];
}

/**
 * Campos editados de un proveedor/cliente. Solo NOMBRES de campo: el documento (cédula/RIF),
 * teléfono y correo son datos personales y no se muestran.
 */
const CAMPOS_ENTIDAD_COMERCIAL: ReadonlyArray<readonly [string, string]> = [
  ['nombre', 'nombre'], ['rfc', 'documento (cédula/RIF)'], ['telefono', 'teléfono'], ['email', 'correo'],
  ['direccion', 'dirección'], ['fotos', 'fotos'],
];

function detallesEntidadComercialEditada(ctx: ContextoEvento): string[] {
  const b = ctx.reqBody;
  const cambios = CAMPOS_ENTIDAD_COMERCIAL.filter(([clave]) => clave in b).map(([, rotulo]) => rotulo);
  if ('activo' in b) cambios.push(b.activo === false ? 'desactivado' : 'activo');
  return cambios.length > 0 ? [`Cambió: ${cambios.join(', ')}`] : [];
}

// ---------------------------------------------------------------------------
// Avisos de nómina (pagos y anulaciones): se leen de la nómina que devuelve la respuesta
// ---------------------------------------------------------------------------

const TIPO_PERSONAL_NOMINA: Readonly<Record<string, string>> = {
  ADMINISTRATIVO: 'Personal administrativo',
  OPERATIVO: 'Personal operativo',
  DESTAJO: 'Personal a destajo / tiempo determinado',
};

/** "2026-10-12" -> "12/10/2026"; null si no es una fecha AAAA-MM-DD. */
function fechaCorta(iso: string | null): string | null {
  return iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split('-').reverse().join('/') : null;
}

/** "Nómina NOM-0007" desde la nómina de la respuesta; null si la respuesta no la trae (el aviso sale sin identificarla). */
export function etiquetaNomina(ctx: ContextoEvento): string | null {
  const numero = num(rec(ctx.resBody.nomina).numero);
  return numero === null ? null : `Nómina NOM-${pad4(numero)}`;
}

function montoDePago(moneda: string | null, monto: number): string {
  const importe = monto.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${moneda === 'BS' ? 'Bs' : 'USD'} ${importe}`;
}

/** "USD 100 desde CAJA CHICA PS · Ref. 8841 · MV-0012": un pago de la nómina con su cuenta, su referencia y su movimiento. */
function lineaPagoNomina(p: Record<string, unknown>): string | null {
  const monto = num(p.monto);
  if (monto === null) return null;
  const cuenta = txt(p.bancaNombre);
  const ref = txt(p.referencia);
  const mv = num(p.movimientoNumero);
  const partes = [
    `${montoDePago(txt(p.monedaPago), monto)}${cuenta ? ` desde ${sanitizarValor(cuenta)}` : ''}`,
    ...(ref ? [`Ref. ${sanitizarValor(ref)}`] : []),
    ...(mv !== null ? [`MV-${pad4(mv)}`] : []),
  ];
  return `Pago: ${partes.join(' · ')}`;
}

/**
 * Detalle del aviso de un pago de nómina: tipo de personal, semana, el trabajador (si es un pago individual) y UNA línea por
 * cuenta con su monto y su referencia (cada banca lleva la suya). Solo nombres de cuenta, montos y referencias: nada de la ficha
 * del trabajador. Los pagos salen de la nómina que devuelve el servidor, no de lo que mandó el navegador.
 */
export function detallesPagoNomina(ctx: ContextoEvento): string[] {
  const n = rec(ctx.resBody.nomina);
  const trabajadorId = ctx.params.trabajadorId ?? null;
  const lineaTrabajador = trabajadorId
    ? arr(n.lineas).map(rec).find(l => l.trabajadorId === trabajadorId)
    : undefined;
  const pagos = arr(n.pagos).map(rec)
    .filter(p => p.anulado !== true && (trabajadorId ? p.trabajadorId === trabajadorId : p.trabajadorId == null))
    .flatMap(p => lineaPagoNomina(p) ?? []);
  return [
    ...linea('Personal', TIPO_PERSONAL_NOMINA[txt(n.tipo) ?? ''] ?? null),
    ...linea('Semana del', fechaCorta(txt(n.semanaInicio))),
    ...linea('Trabajador', lineaTrabajador ? txt(lineaTrabajador.trabajadorNombre) : null),
    ...(ctx.resBody.yaPagada === true || ctx.resBody.yaPagado === true ? ['Ya estaba pagado: no se registró ningún egreso nuevo'] : pagos),
    ...linea('Fecha del pago', fechaCorta(txt(ctx.reqBody.fecha))),
  ];
}

/** Comprobantes de los pagos vigentes de la nómina que devuelve la respuesta (los mismos que se guardaron en el egreso). */
export function comprobantesPagoNomina(ctx: ContextoEvento): unknown[] {
  const trabajadorId = ctx.params.trabajadorId ?? null;
  return arr(rec(ctx.resBody.nomina).pagos).map(rec)
    .filter(p => p.anulado !== true && (trabajadorId ? p.trabajadorId === trabajadorId : p.trabajadorId == null))
    .flatMap(p => arr(p.comprobantes));
}

/** Cantidad de cuotas semanales de un préstamo: monto / cuota, redondeado hacia arriba; null si no hay cuota. */
export function cantidadCuotas(montoUsd: number, cuotaUsd: number | null): number | null {
  return cuotaUsd !== null && cuotaUsd > 0 ? Math.ceil(Math.round((montoUsd / cuotaUsd) * 100) / 100) : null;
}

/**
 * Detalle completo de un préstamo o adelanto: quién, de qué tipo, cuánto, en cuántas cuotas de cuánto y, si ya se pagó desde el
 * Wallet, la cuenta, la referencia y el movimiento. Sale del préstamo que devuelve el servidor; nada de la ficha del trabajador.
 */
export function detallesPrestamo(ctx: ContextoEvento): string[] {
  const p = rec(ctx.resBody.prestamo);
  const monto = num(p.montoUsd);
  const cuota = num(p.cuotaSemanalUsd);
  const cuotas = monto !== null ? cantidadCuotas(monto, cuota) : null;
  const d = rec(p.desembolso);
  const numero = num(p.numero);
  const mv = num(d.movimientoNumero);
  const cuenta = txt(d.bancaNombre);
  const montoCuenta = num(d.monto);
  return [
    ...linea('Personal', txt(p.trabajadorNombre)),
    ...linea('Tipo', p.tipo === 'ADELANTO' ? 'Adelanto' : p.tipo === 'PRESTAMO' ? 'Préstamo' : null),
    ...(numero !== null ? [`Código: PRE-${pad4(numero)}`] : []),
    ...(monto !== null ? [`Monto del ${p.tipo === 'ADELANTO' ? 'adelanto' : 'préstamo'}: ${usd(monto)}`] : []),
    ...(cuota !== null ? [`Monto de cada cuota: ${usd(cuota)}`] : []),
    ...(cuotas !== null ? [`Cantidad de cuotas: ${cuotas}`] : ['Cuotas: sin cuota semanal definida']),
    ...(cuenta ? [`Pagado desde: ${sanitizarValor(cuenta)}${montoCuenta !== null ? ` · ${montoDePago(txt(d.moneda), montoCuenta)}` : ''}`] : ['Pago: aún no registrado desde el Wallet']),
    ...linea('Referencia', txt(d.referencia)),
    ...(mv !== null ? [`Movimiento: MV-${pad4(mv)}`] : []),
    ...linea('Fecha del préstamo', fechaCorta(txt(p.fecha))),
    ...linea('Fecha del pago', fechaCorta(txt(d.fecha))),
    ...linea('Nota', txt(p.nota)),
  ];
}

/** Comprobante del pago (desembolso) del préstamo que devuelve la respuesta. */
export function comprobantesPrestamo(ctx: ContextoEvento): unknown[] {
  return arr(rec(rec(ctx.resBody.prestamo).desembolso).comprobantes);
}

/** Anulación de una nómina: cuál y por qué (el motivo es obligatorio); si estaba pagada, el dinero volvió a las cuentas. */
function detallesAnulacionNomina(ctx: ContextoEvento): string[] {
  const n = rec(ctx.resBody.nomina);
  const pagada = arr(n.pagos).length > 0;
  return [
    ...linea('Personal', TIPO_PERSONAL_NOMINA[txt(n.tipo) ?? ''] ?? null),
    ...linea('Semana del', fechaCorta(txt(n.semanaInicio))),
    ...linea('Motivo', txt(ctx.reqBody.motivo)),
    ...(pagada ? ['Estaba pagada: los egresos del Wallet se anularon y el dinero volvió a las cuentas'] : []),
  ];
}

/** Categoría o subcategoría del Wallet según la respuesta (una subcategoría tiene categoría padre). */
/** "Registros: 5 de 6" de una acción masiva (T9). Solo cantidades de la respuesta. */
function detallesConteoMasivo(ctx: ContextoEvento): string[] {
  const aplicados = num(ctx.resBody.aplicados);
  const solicitados = num(ctx.resBody.solicitados);
  return aplicados !== null && solicitados !== null ? [`Registros: ${aplicados} de ${solicitados}`] : [];
}

function esSubcategoriaWallet(ctx: ContextoEvento): boolean {
  return txt(rec(ctx.resBody.categoria).padreId) !== null;
}

const claseCategoriaWallet = (ctx: ContextoEvento): string => (esSubcategoriaWallet(ctx) ? 'SUBCATEGORÍA' : 'CATEGORÍA');

const MAX_SALIDAS = 8;
const TOLERANCIA_KG = 0.005;

const CATEGORIAS_TRANSFORMACION: Record<string, string> = {
  pcb: 'Transformaciones de lote',
  ferroso_no_ferroso: 'Transformaciones de productos',
  mixta: 'Mixta',
};

function lineaSalidaTransformacion(s: Record<string, unknown>): string[] {
  const neto = num(s.pesoNeto);
  const material = txt(s.nombreProducto);
  const lote = txt(s.nombreLoteDestino);
  const almacen = txt(s.nombreAlmacen);
  if (neto === null || (!material && !lote)) return [];
  const nombre = [material, lote ? `Lote ${lote}` : null].filter(Boolean).join(' → ');
  return [`• ${sanitizarValor(nombre)}${almacen ? ` (almacén ${sanitizarValor(almacen)})` : ''}: ${kg(neto)}`];
}

/**
 * Qué material se transforma y qué se obtiene: tipo, material/lote de entrada, almacén, kilos
 * de entrada y, si ya hay salidas, cada salida con sus kilos netos y la merma. SIN precios ni
 * valores monetarios (el dinero va a otro grupo): solo se leen los campos nombrados aquí.
 */
function detallesTransformacion(ctx: ContextoEvento): string[] {
  const t = rec(ctx.extra.transformacion ?? ctx.resBody.transformacion);
  if (Object.keys(t).length === 0) return [];
  const categoria = txt(t.categoria);
  const entradas = arr(t.entradaDetalle).map(rec);
  const entrada = txt(t.nombreProductoEntrada) ?? (entradas.length === 1 ? txt(entradas[0].nombreProducto) : null);
  const lote = txt(t.nombreLoteOrigen);
  const netoEntrada = num(t.pesoNeto);
  const salidas = arr(t.salidas).map(rec);
  const esMixta = ctx.metodo === 'PATCH' && ctx.ruta.endsWith('/completar-mixta');
  const lineasSalidas = salidas.slice(0, MAX_SALIDAS).flatMap(lineaSalidaTransformacion);
  const netoSalidas = salidas.reduce((a, s) => a + (num(s.pesoNeto) ?? 0), 0);
  const merma = netoEntrada !== null && salidas.length > 0 ? netoEntrada - netoSalidas : null;
  return [
    ...linea('Tipo', categoria ? (CATEGORIAS_TRANSFORMACION[categoria] ?? categoria) : null),
    ...(esMixta ? ['Salida mixta (material y lote)'] : []),
    ...linea('Material de entrada', entrada),
    ...linea('Lote de origen', lote),
    ...linea('Almacén', ctx.extra.almacenEntrada),
    ...(netoEntrada !== null ? [`Kilos de entrada: ${kg(netoEntrada)}`] : []),
    ...(lineasSalidas.length > 0 ? ['Salidas obtenidas:', ...lineasSalidas] : []),
    ...(salidas.length > MAX_SALIDAS ? [`• … y ${salidas.length - MAX_SALIDAS} salida(s) más`] : []),
    ...(lineasSalidas.length > 0 ? [`Total salidas: ${kg(netoSalidas)}`] : []),
    ...(merma !== null && merma > TOLERANCIA_KG ? [`Merma: ${kg(merma)}`] : []),
  ];
}

/** Eventos de transformación cuyo aviso nombra el material (el servicio completa nombres y almacén). */
export const esTransformacionConMaterial = (clave: string): boolean =>
  clave.startsWith('transformacion.') && !['transformacion.salidas_comunes', 'transformacion.valoracion'].includes(clave);

/** Edición de una transformación: primero qué cambió y luego el material/salidas actuales. */
const detallesTransformacionEditada = (ctx: ContextoEvento): string[] => [
  ...detallesCambios(ctx),
  ...detallesTransformacion(ctx),
];

const ENTIDAD_LLAVE: Record<string, string> = {
  ticket_pesaje: 'ticket de pesaje',
  transformacion: 'transformación',
  traslado: 'traslado',
};

// ---------------------------------------------------------------------------
// Constructores compactos de filas
// ---------------------------------------------------------------------------

type Extras = Partial<Omit<EventoCatalogo, 'clave' | 'metodo' | 'ruta' | 'categoria' | 'importancia' | 'icono' | 'accion'>>;

function ev(
  clave: string, metodo: Metodo, ruta: string, categoria: CategoriaEvento,
  importancia: Importancia, icono: string, accion: string, extras: Extras = {}
): EventoCatalogo {
  return { clave, metodo, ruta, categoria, importancia, icono, accion, ...extras };
}

/** Los 4 movimientos de un maestro (crear / editar / desactivar / reactivar / eliminar). */
function maestro(
  base: string, prefijo: string, categoria: CategoriaEvento, rotulo: string, tabla: TablaLookup,
  articulo: 'el' | 'la', nombre: string, eliminable = true, resp?: string
): EventoCatalogo[] {
  const e = (conTabla: boolean): EntidadSpec => ({ rotulo, ...(conTabla ? { tabla } : { resp }) });
  const filas: EventoCatalogo[] = [
    ev(`${prefijo}.creado`, 'POST', base, categoria, 'normal', '🆕', `Se creó ${articulo === 'el' ? 'un' : 'una'} ${nombre}`, { entidad: e(false) }),
    ev(`${prefijo}.editado`, 'PATCH', `${base}/:id`, categoria, 'normal', '✏️', `Se editó ${articulo} ${nombre}`, { entidad: e(true) }),
    ev(`${prefijo}.desactivado`, 'POST', `${base}/:id/desactivar`, categoria, 'normal', '⏸️', `Se desactivó ${articulo} ${nombre}`, { entidad: e(true) }),
    ev(`${prefijo}.reactivado`, 'POST', `${base}/:id/reactivar`, categoria, 'normal', '▶️', `Se reactivó ${articulo} ${nombre}`, { entidad: e(true) }),
  ];
  if (eliminable) {
    filas.push(ev(`${prefijo}.eliminado`, 'DELETE', `${base}/:id`, categoria, 'critica', '🗑️', `Se ELIMINÓ ${articulo} ${nombre}`, { entidad: e(true) }));
  }
  return filas;
}

/** Proveedores y clientes comparten rutas de notas de ajuste, vínculo de Telegram y borrado. */
function entidadComercial(
  base: string, prefijo: string, rotulo: string, tabla: 'proveedores' | 'clientes',
  tablaNota: 'notas_ajuste_proveedor' | 'notas_ajuste_cliente', articulo: 'el' | 'la', nombre: string
): EventoCatalogo[] {
  return [
    ...maestro(base, prefijo, 'maestros', rotulo, tabla, articulo, nombre).map(fila =>
      fila.clave === `${prefijo}.editado` ? { ...fila, detalles: detallesEntidadComercialEditada } : fila),
    ev(`${prefijo}.nota_creada`, 'POST', `${base}/:id/notas-ajuste`, 'facturacion', 'normal', '🧾', 'Se creó una nota de ajuste (crédito/débito)', {
      contexto: ctx => ({ rotulo, tabla, id: ctx.params.id ?? '' }),
      etiqueta: ctx => (txt(ctx.resBody.codigo) ? `Nota ${txt(ctx.resBody.codigo)}` : 'Nota de ajuste'), detalles: detallesNota,
    }),
    ev(`nota.anulada_${prefijo}`, 'POST', `${base}/:id/notas-ajuste/:notaId/anular`, 'facturacion', 'critica', '🚫', 'Se ANULÓ una nota de ajuste', {
      entidad: { rotulo: 'Nota', tabla: tablaNota, param: 'notaId' }, contexto: ctx => ({ rotulo, tabla, id: ctx.params.id ?? '' }),
      detalles: ctx => linea('Motivo', txt(ctx.reqBody.motivo)),
    }),
    ev(`nota.categoria_cambiada_${prefijo}`, 'PATCH', `${base}/:id/notas-ajuste/:notaId/categoria`, 'facturacion', 'ignorable', '🏷️', 'Se cambió la categoría de una nota de ajuste', {
      entidad: { rotulo: 'Nota', tabla: tablaNota, param: 'notaId' }, contexto: ctx => ({ rotulo, tabla, id: ctx.params.id ?? '' }),
    }),
    ev(`${prefijo}.estado_cuenta_enviado`, 'POST', `${base}/:id/estado-cuenta/enviar-telegram`, 'facturacion', 'normal', '📤', 'Se envió un estado de cuenta por Telegram', {
      entidad: { rotulo, tabla },
    }),
    ev(`${prefijo}.link_telegram`, 'POST', `${base}/:id/telegram/generar-link`, 'maestros', 'ignorable', '🔗', 'Se generó un link de vinculación de Telegram'),
  ];
}

// ---------------------------------------------------------------------------
// El catálogo (rutas mutantes; el test tests/grupo-eventos.test.ts verifica que no falte ninguna)
// ---------------------------------------------------------------------------

export const CATALOGO_EVENTOS: ReadonlyArray<EventoCatalogo> = [
  // --- Acceso (ignorables) --------------------------------------------------
  ev('auth.login', 'POST', '/api/auth/login', 'acceso', 'ignorable', '🔐', 'Inicio de sesión'),
  ev('auth.salir_galpon', 'POST', '/api/auth/salir-galpon', 'acceso', 'ignorable', '🔐', 'Cierre de sesión del galpón'),
  ev('galpon.reservar', 'POST', '/api/galpones-administrados', 'acceso', 'ignorable', '🔐', 'Reserva de galpón'),
  ev('galpon.operacion', 'POST', '/api/galpones-administrados/:id/operacion', 'acceso', 'ignorable', '🔐', 'Administración del galpón'),
  ev('galpon.gestion_instancia', 'POST', '/api/galpon-instancia/gestion', 'acceso', 'ignorable', '🔐', 'Gestión privada del galpón'),
  ev('galpon.entrada', 'POST', '/api/galpon-instancia/entrada', 'acceso', 'ignorable', '🔐', 'Entrada del dueño al galpón'),
  ev('galpon_compartido.sesion', 'POST', '/api/galpones-compartidos/:id/sesion', 'acceso', 'ignorable', '🔐', 'Sesión de galpón'),
  ev('galpon_compartido.login', 'POST', '/api/galpones-compartidos/:id/login', 'acceso', 'ignorable', '🔐', 'Inicio de sesión de un gerente'),
  ev('galpon_compartido.alta_gerente', 'POST', '/api/galpones-compartidos/:id/gerentes', 'acceso', 'ignorable', '🔐', 'Alta de gerente'),
  ev('galpon_compartido.retiro_gerente', 'POST', '/api/galpones-compartidos/:id/gerentes/:gerente/retirar', 'acceso', 'ignorable', '🔐', 'Retiro de gerente'),
  ev('galpon_compartido.comprobante', 'POST', '/api/galpones-compartidos/:id/comprobantes', 'acceso', 'ignorable', '🔐', 'Comprobante privado del galpón'),
  ev('galpon_compartido.envio_alcoven', 'POST', '/api/galpones-compartidos/envio-alcoven', 'tesoreria', 'ignorable', '💸', 'Envío a ALCOVEN'),
  ev('galpon_compartido.anulacion_envio_alcoven', 'POST', '/api/galpones-compartidos/envio-alcoven/:id/anular', 'tesoreria', 'ignorable', '💸', 'Anulación de envío a ALCOVEN'),
  ev('auth.registro', 'POST', '/api/auth/register', 'acceso', 'ignorable', '🔐', 'Registro público'),
  ev('auth.passkey_registro_opciones', 'POST', '/api/auth/passkey/register/options', 'acceso', 'ignorable', '🔑', 'Inicio de registro de passkey'),
  ev('auth.passkey_registro', 'POST', '/api/auth/passkey/register/verify', 'acceso', 'normal', '🔑', 'Se registró una passkey'),
  ev('auth.passkey_eliminada', 'DELETE', '/api/auth/passkeys/:id', 'acceso', 'critica', '🔑', 'Se eliminó una passkey'),
  ev('auth.passkey_login_opciones', 'POST', '/api/auth/passkey/login/options', 'acceso', 'ignorable', '🔐', 'Inicio de sesión con passkey (opciones)'),
  ev('auth.passkey_login', 'POST', '/api/auth/passkey/login/verify', 'acceso', 'ignorable', '🔐', 'Inicio de sesión con passkey'),
  ev('portal.login', 'POST', '/api/portal/login', 'acceso', 'ignorable', '🔐', 'Solicitud de acceso al portal'),
  ev('portal.verificar', 'POST', '/api/portal/verificar', 'acceso', 'ignorable', '🔐', 'Verificación de acceso al portal'),
  ev('portal.logout', 'POST', '/api/portal/logout', 'acceso', 'ignorable', '🔐', 'Cierre de sesión del portal'),
  ev('uploads.subida', 'POST', '/api/uploads/:tipo', 'acceso', 'ignorable', '📎', 'Subida de imagen'),
  ev('asistente.chat', 'POST', '/api/asistente/chat', 'acceso', 'ignorable', '🤖', 'Mensaje al asistente IA (consulta, no modifica datos)'),

  // --- Pesaje ---------------------------------------------------------------
  ev('ticket.iniciado', 'POST', '/api/tickets-pesaje', 'pesaje', 'normal', '⚖️', 'Se guardó un pesaje global (por recepcionar)', {
    entidad: { rotulo: 'Ticket', resp: 'ticket' }, contexto: contextoDeTicket, detalles: detallesTicket, enriquecer: 'ticket',
    variante: ctx => rec(ctx.resBody.ticket).estado === 'completo'
      ? { clave: 'ticket.creado_completo', icono: '✅', accion: 'Se terminó el pesaje (ticket completo)' }
      : null,
  }),
  ev('ticket.completado', 'PATCH', '/api/tickets-pesaje/:id/completar', 'pesaje', 'normal', '✅', 'Se terminó el pesaje (se recepcionó el pesaje global)', {
    entidad: { rotulo: 'Ticket', resp: 'ticket' }, contexto: contextoDeTicket, detalles: detallesTicket, enriquecer: 'ticket',
  }),
  ev('ticket.editado', 'PATCH', '/api/tickets-pesaje/:id', 'pesaje', 'critica', '✏️', 'Se EDITÓ un ticket de pesaje', {
    entidad: { rotulo: 'Ticket', resp: 'ticket' }, contexto: contextoDeTicket, detalles: detallesCambios, enriquecer: 'auditoria',
  }),
  ev('ticket.eliminado', 'DELETE', '/api/tickets-pesaje/:id', 'pesaje', 'critica', '🗑️', 'Se ELIMINÓ un ticket de pesaje', {
    entidad: { rotulo: 'Ticket', tabla: 'tickets_pesaje' },
  }),

  // --- Facturación ----------------------------------------------------------
  ev('factura_compra.emitida', 'POST', '/api/facturas-compra', 'facturacion', 'normal', '🧾', 'Se emitió una factura de compra', {
    entidad: { rotulo: 'Factura', resp: 'factura' }, detalles: detallesFactura, enriquecer: 'factura',
  }),
  ev('factura_venta.emitida', 'POST', '/api/facturas-venta', 'facturacion', 'normal', '🧾', 'Se emitió una factura de venta', {
    entidad: { rotulo: 'Factura', resp: 'factura' }, detalles: detallesFactura, enriquecer: 'factura',
  }),
  ...entidadComercial('/api/proveedores', 'proveedor', 'Proveedor', 'proveedores', 'notas_ajuste_proveedor', 'el', 'proveedor'),
  // Ocultar un proveedor es justamente que el resto del equipo no lo vea: nunca se avisa al grupo.
  ev('proveedor.oculto_cambiado', 'POST', '/api/proveedores/:id/ocultar', 'maestros', 'ignorable', '🙈', 'Se cambió la visibilidad de un proveedor'),
  ...entidadComercial('/api/clientes', 'cliente', 'Cliente', 'clientes', 'notas_ajuste_cliente', 'el', 'cliente'),

  // --- Tesorería (pagos, cobros, cruces, bancas) ---------------------------
  ev('pago.registrado', 'POST', '/api/pagos', 'tesoreria', 'critica', '💸', 'Se registró un pago a proveedor', {
    contexto: contextoPor('Proveedor', 'proveedores', 'proveedorId'),
    etiqueta: ctx => (txt(ctx.resBody.movimientoId) ? 'Pago individual' : null),
    detalles: ctx => {
      const monto = num(ctx.reqBody.montoUsd);
      return [...(monto !== null ? [`Monto: ${usd(monto)}`] : []), ...detallesExtraDinero(ctx.reqBody)];
    },
  }),
  ev('pago.multiple', 'POST', '/api/pagos/multiple', 'tesoreria', 'critica', '💸', 'Se registró un pago / cruce a proveedor', {
    contexto: contextoPor('Proveedor', 'proveedores', 'proveedorId'),
    etiqueta: ctx => etiquetaDoc(ctx.resBody, [['numeroPago', 'PG', 'Pago'], ['numeroCruce', 'CR', 'Cruce']]),
    detalles: ctx => [
      ...detallesPagoCobro(ctx, [['numeroPago', 'PG'], ['numeroAdelanto', 'AD'], ['numeroCruce', 'CR']]),
      ...detallesExtraDinero(ctx.reqBody),
    ],
  }),
  ev('cobro.multiple', 'POST', '/api/cobros/multiple', 'tesoreria', 'critica', '💰', 'Se registró un cobro / cruce a cliente', {
    contexto: contextoPor('Cliente', 'clientes', 'clienteId'),
    etiqueta: ctx => etiquetaDoc(ctx.resBody, [['numeroCobro', 'CB', 'Cobro'], ['numeroCruce', 'CRV', 'Cruce']]),
    detalles: ctx => [
      ...detallesPagoCobro(ctx, [['numeroCobro', 'CB'], ['numeroAnticipo', 'AC'], ['numeroCruce', 'CRV']]),
      ...detallesExtraDinero(ctx.reqBody),
    ],
  }),
  ev('banca.creada', 'POST', '/api/cochinito/bancas', 'tesoreria', 'normal', '🏦', 'Se creó una banca', { entidad: { rotulo: 'Banca', resp: 'banca' } }),
  ev('banca.editada', 'PATCH', '/api/cochinito/bancas/:id', 'tesoreria', 'normal', '✏️', 'Se editó una banca', { entidad: { rotulo: 'Banca', tabla: 'bancas' } }),
  ev('banca.comision_automatica', 'PUT', '/api/cochinito/bancas/:id/comision-automatica', 'tesoreria', 'normal', '💱', 'Se cambió la comisión automática de una banca', { entidad: { rotulo: 'Banca', tabla: 'bancas' } }),
  // Orden global de las cuentas: solo presentación (no mueve dinero), no se avisa.
  ev('banca.orden', 'PUT', '/api/cochinito/bancas/orden', 'tesoreria', 'ignorable', '↕️', 'Se cambió el orden de las cuentas'),
  // Ajuste de saldo: corrección contable que mueve dinero. Solo Cuenta (entidad), Tipo, Monto y Motivo; nunca saldos antes/después.
  ev('banca.ajuste_saldo', 'POST', '/api/cochinito/bancas/:id/ajustar-saldo', 'tesoreria', 'critica', '⚖️', 'Se AJUSTÓ el saldo de una cuenta', {
    entidad: { rotulo: 'Cuenta', tabla: 'bancas' },
    detalles: ctx => {
      const movimiento = rec(ctx.resBody.movimiento);
      const monto = num(movimiento.monto);
      return [
        ...linea('Tipo', txt(movimiento.tipo)),
        ...(monto !== null ? [`Monto: ${formatMontoBanca(monto, txt(movimiento.moneda))}`] : []),
        ...linea('Motivo', txt(ctx.reqBody.motivo)),
      ];
    },
  }),
  ev('banca.archivada','POST', '/api/cochinito/bancas/:id/archivar', 'tesoreria', 'critica', '📦', 'Se ARCHIVÓ una banca', { entidad: { rotulo: 'Banca', tabla: 'bancas' } }),
  ev('banca.desarchivada', 'POST', '/api/cochinito/bancas/:id/desarchivar', 'tesoreria', 'normal', '📤', 'Se desarchivó una banca', { entidad: { rotulo: 'Banca', tabla: 'bancas' } }),
  // El aviso dice si es una CATEGORÍA o una SUBCATEGORÍA (la respuesta trae padreId solo en las subcategorías).
  ev('categoria_wallet.creada', 'POST', '/api/cochinito/categorias', 'tesoreria', 'normal', '🏷️', 'Se creó una categoría del Wallet', {
    entidad: { rotulo: 'Categoría', resp: 'categoria' },
    variante: ctx => ({ accion: `Se creó una ${claseCategoriaWallet(ctx)} del Wallet` }),
    etiqueta: ctx => {
      const nombre = txt(rec(ctx.resBody.categoria).nombre);
      return nombre ? `${esSubcategoriaWallet(ctx) ? 'Subcategoría' : 'Categoría'} ${nombre}` : null;
    },
    detalles: ctx => linea('Clase', claseCategoriaWallet(ctx)),
  }),
  ev('categoria_wallet.editada', 'PATCH', '/api/cochinito/categorias/:id', 'tesoreria', 'normal', '✏️', 'Se editó o archivó una categoría del Wallet', {
    entidad: { rotulo: 'Categoría', resp: 'categoria' },
    variante: ctx => {
      const verbo = ctx.reqBody.activo === false ? 'archivó' : ctx.reqBody.activo === true ? 'restauró' : 'editó';
      return { accion: `Se ${verbo} una ${claseCategoriaWallet(ctx)} del Wallet` };
    },
    etiqueta: ctx => {
      const nombre = txt(rec(ctx.resBody.categoria).nombre);
      return nombre ? `${esSubcategoriaWallet(ctx) ? 'Subcategoría' : 'Categoría'} ${nombre}` : null;
    },
    detalles: ctx => linea('Clase', claseCategoriaWallet(ctx)),
  }),
  ev('banca.movimiento_categoria', 'PATCH', '/api/cochinito/movimientos/:id/categoria', 'tesoreria', 'ruidosa', '🏷️', 'Se cambió la categoría de un movimiento de banca'),
  // Etiquetas por persona (T6a): solo clasifican, no mueven dinero. Sin DELETE: las personas se archivan, no se borran.
  // Asignar, quitar, posponer y reevaluar son ignorables (no avisan al grupo: pueden nombrar a personas de nómina u ocultas);
  // el alta y la edición del catálogo son ruidosas (solo con GRUPO_INCLUIR_RUIDOSOS) y sin detalle de nombres.
  ev('entidad_wallet.creada', 'POST', '/api/cochinito/entidades', 'tesoreria', 'ruidosa', '🏷️', 'Se agregó una persona o entidad al catálogo del Wallet'),
  ev('entidad_wallet.editada', 'PATCH', '/api/cochinito/entidades/:id', 'tesoreria', 'ruidosa', '✏️', 'Se editó o archivó una persona o entidad del catálogo del Wallet'),
  ev('entidad_wallet.movimiento_asignada', 'PUT', '/api/cochinito/movimientos/:id/entidades', 'tesoreria', 'ignorable', '🏷️', 'Se asignó una persona a un movimiento de banca'),
  ev('entidad_wallet.movimiento_quitada', 'POST', '/api/cochinito/movimientos/:id/entidades/quitar', 'tesoreria', 'ignorable', '🏷️', 'Se quitó la persona de un movimiento de banca'),
  ev('entidad_wallet.cola_pospuesta', 'POST', '/api/cochinito/entidades/cola/:movimientoId/posponer', 'tesoreria', 'ignorable', '⏭️', 'Se pospuso un movimiento de la bandeja "Sin identificar"'),
  ev('entidad_wallet.reevaluada', 'POST', '/api/cochinito/entidades/reevaluar', 'tesoreria', 'ignorable', '🔄', 'Se reevaluaron las personas de varios movimientos'),
  // Reglas aprendidas y sincronización (solo administración): nunca avisan al grupo (pueden implicar nombres de nómina u ocultos).
  ev('entidad_wallet.regla_desactivada', 'POST', '/api/cochinito/entidades/reglas/:id/desactivar', 'tesoreria', 'ignorable', '⏸️', 'Se desactivó una regla aprendida de personas'),
  ev('entidad_wallet.regla_reactivada', 'POST', '/api/cochinito/entidades/reglas/:id/reactivar', 'tesoreria', 'ignorable', '▶️', 'Se reactivó una regla aprendida de personas'),
  ev('entidad_wallet.regla_aprobada', 'POST', '/api/cochinito/entidades/reglas/:id/aprobar', 'tesoreria', 'ignorable', '✅', 'Se aprobó una regla aprendida de personas'),
  ev('entidad_wallet.sincronizada', 'POST', '/api/cochinito/entidades/sincronizar', 'tesoreria', 'ignorable', '🔄', 'Se sincronizó el catálogo de personas con las fichas'),
  // Acciones masivas de Registros (T9): solo cantidades y el motivo; nunca montos ni la lista de ids.
  ev('banca.movimientos_anulados_masivo', 'POST', '/api/cochinito/masivo/movimientos/anular', 'tesoreria', 'critica', '🗑️', 'Se ANULARON varios movimientos de banca a la vez', {
    detalles: ctx => [...detallesConteoMasivo(ctx), ...linea('Motivo', txt(ctx.reqBody.motivo))], omitirSiRepetida: true,
  }),
  ev('banca.movimientos_categoria_masivo', 'POST', '/api/cochinito/masivo/movimientos/categoria', 'tesoreria', 'normal', '🏷️', 'Se cambió la categoría de varios movimientos de banca a la vez', {
    detalles: detallesConteoMasivo, omitirSiRepetida: true,
  }),
  ev('banca.movimientos_nota_masivo', 'POST', '/api/cochinito/masivo/movimientos/nota', 'tesoreria', 'normal', '📝', 'Se cambió la nota de varios movimientos de banca a la vez', {
    detalles: detallesConteoMasivo, omitirSiRepetida: true,
  }),
  ev('banca.movimiento', 'POST', '/api/cochinito/movimientos', 'tesoreria', 'critica', '🔁', 'Se registró un movimiento de banca', {
    contexto: ctx => contextoDeEntidadTipo(ctx.reqBody.proveedorId ? 'proveedor' : 'cliente', ctx.reqBody.proveedorId ?? ctx.reqBody.clienteId),
    detalles: ctx => {
      const monto = num(ctx.reqBody.monto);
      const tipo = txt(ctx.reqBody.tipo);
      return [
        ...linea('Tipo', tipo),
        ...(monto !== null ? [`Monto: ${formatMontoBanca(monto, txt(ctx.reqBody.moneda))}`] : []),
        ...detallesExtraDinero(ctx.reqBody),
      ];
    },
  }),

  ev('banca.transferencia_mesa', 'POST', '/api/cochinito/movimientos/mesa-cambio', 'tesoreria', 'critica', '💱', 'Se registró una transferencia con mesa de cambio (en proceso)', {
    detalles: ctx => {
      const movimiento = rec(rec(ctx.resBody.transferencia).movimiento);
      const monto = num(movimiento.monto);
      return monto !== null ? [`Monto: ${formatMontoBanca(monto, txt(movimiento.moneda))}`] : [];
    },
  }),
  ev('banca.transferencia_mesa_completada', 'POST', '/api/cochinito/movimientos/:id/completar', 'tesoreria', 'critica', '✅', 'Se COMPLETÓ una transferencia con mesa de cambio', {
    etiqueta: etiquetaTransferenciaMesa,
    cuerpoCuentas: cuerpoCuentasTransferenciaMesa,
    detalles: detallesTransferenciaMesaCompletada,
  }),

  ...eventosModificacionDinero('pago', '/api/pagos', 'grupoId', 'Pago', 'pago', 'el'),
  ...eventosModificacionDinero('cobro', '/api/cobros', 'grupoId', 'Cobro', 'cobro', 'el'),
  ...eventosModificacionDinero('movimiento', '/api/cochinito/movimientos', 'id', 'Movimiento de banca', 'movimiento', 'el'),
  // Mesa de cambio: anotaciones de deuda con cambistas (no mueven bancas).
  ev('cambista.creado', 'POST', '/api/mesa-cambio/cambistas', 'tesoreria', 'normal', '💱', 'Se registró un cambista', { entidad: { rotulo: 'Cambista', resp: 'cambista' } }),
  ev('cambista.editado', 'PATCH', '/api/mesa-cambio/cambistas/:id', 'tesoreria', 'normal', '✏️', 'Se editó un cambista', { entidad: { rotulo: 'Cambista', resp: 'cambista' } }),
  ev('mesa_cambio.asiento', 'POST', '/api/mesa-cambio/asientos', 'tesoreria', 'critica', '💱', 'Se registró un asiento de mesa de cambio', {
    detalles: ctx => {
      const monto = num(ctx.reqBody.montoUsd);
      return [...linea('Tipo', txt(ctx.reqBody.tipo)), ...(monto !== null ? [`Monto: ${usd(monto)}`] : [])];
    },
  }),
  ev('mesa_cambio.asiento_anulado', 'POST', '/api/mesa-cambio/asientos/:id/anular', 'tesoreria', 'critica', '🗑️', 'Se ANULÓ un asiento de mesa de cambio', {
    detalles: ctx => linea('Motivo', txt(ctx.reqBody.motivo)),
  }),

  // Nómina: datos personales sensibles. Quedan catalogadas pero ignorables: NUNCA se avisan al grupo.
  ev('nomina.trabajador_creado', 'POST', '/api/nomina/trabajadores', 'maestros', 'ignorable', '👤', 'Se registró un trabajador de nómina'),
  ev('nomina.trabajador_editado', 'PATCH', '/api/nomina/trabajadores/:id', 'maestros', 'ignorable', '✏️', 'Se editó un trabajador de nómina'),
  ev('nomina.trabajador_desactivado', 'POST', '/api/nomina/trabajadores/:id/desactivar', 'maestros', 'ignorable', '🗑️', 'Se desactivó un trabajador de nómina'),
  ev('nomina.prestamo_creado', 'POST', '/api/nomina/prestamos', 'tesoreria', 'critica', '💵', 'Se registró un préstamo de nómina', {
    detalles: ctx => [...detallesPrestamo(ctx), ...detallesExtraDinero(ctx.reqBody)], comprobantes: comprobantesPrestamo, omitirLineasCuenta: true,
  }),
  ev('nomina.prestamo_editado', 'PATCH', '/api/nomina/prestamos/:id', 'tesoreria', 'ignorable', '✏️', 'Se editó un préstamo de nómina'),
  ev('nomina.prestamo_anulado', 'POST', '/api/nomina/prestamos/:id/anular', 'tesoreria', 'critica', '🗑️', 'Se anuló un préstamo de nómina'),
  ev('nomina.guardada', 'POST', '/api/nomina/nominas', 'tesoreria', 'ignorable', '🧾', 'Se guardó una nómina'),
  ev('nomina.cerrada', 'POST', '/api/nomina/nominas/:id/cerrar', 'tesoreria', 'ignorable', '🔒', 'Se cerró una nómina'),
  ev('nomina.pagada', 'POST', '/api/nomina/nominas/:id/pagar', 'tesoreria', 'critica', '💸', 'Se pagó una nómina desde el Wallet', {
    etiqueta: etiquetaNomina, detalles: detallesPagoNomina, omitirLineasCuenta: true, comprobantes: comprobantesPagoNomina,
  }),
  ev('nomina.trabajador_pagado', 'POST', '/api/nomina/nominas/:id/trabajadores/:trabajadorId/pagar', 'tesoreria', 'critica', '💸', 'Se pagó a un trabajador de una nómina desde el Wallet', {
    etiqueta: etiquetaNomina, detalles: detallesPagoNomina, omitirLineasCuenta: true, comprobantes: comprobantesPagoNomina,
  }),
  ev('nomina.prestamo_pagado', 'POST', '/api/nomina/prestamos/:id/pagar', 'tesoreria', 'critica', '💸', 'Se registró el pago de un préstamo de nómina desde el Wallet', {
    detalles: ctx => [...detallesPrestamo(ctx), ...detallesExtraDinero(ctx.reqBody)], comprobantes: comprobantesPrestamo, omitirLineasCuenta: true,
  }),
  ev('nomina.anulada', 'POST', '/api/nomina/nominas/:id/anular', 'tesoreria', 'critica', '🗑️', 'Se anuló una nómina', { etiqueta: etiquetaNomina, detalles: detallesAnulacionNomina }),

  // --- Inventario: maestros y precios --------------------------------------
  ...maestro('/api/productos', 'producto', 'inventario', 'Producto', 'productos', 'el', 'producto', true, 'producto'),
  ev('producto.oculto_cambiado', 'POST', '/api/productos/:id/ocultar', 'inventario', 'ignorable', '🙈', 'Se cambió la visibilidad de un producto'),
  ev('producto.reordenado', 'PATCH', '/api/productos/reordenar', 'inventario', 'ignorable', '↕️', 'Se reordenaron los productos'),
  ...maestro('/api/tipos-material', 'tipo_material', 'inventario', 'Categoría', 'tipos_material', 'la', 'categoría de material', true, 'tipo'),
  ...maestro('/api/almacenes', 'almacen', 'inventario', 'Almacén', 'almacenes', 'el', 'almacén', false, 'almacen'),
  ev('almacen.predeterminado', 'POST', '/api/almacenes/:id/marcar-predeterminado', 'inventario', 'normal', '⭐', 'Se cambió el almacén predeterminado', { entidad: { rotulo: 'Almacén', tabla: 'almacenes' } }),
  ev('lote.creado', 'POST', '/api/lotes', 'inventario', 'normal', '📦', 'Se creó un lote', { entidad: { rotulo: 'Lote', resp: 'lote' } }),
  ev('lote.editado', 'PATCH', '/api/lotes/:id', 'inventario', 'normal', '✏️', 'Se editó un lote', { entidad: { rotulo: 'Lote', tabla: 'lotes' } }),
  ev('lote.embalado', 'POST', '/api/lotes/:id/embalajes', 'inventario', 'normal', '📦', 'Se marcaron kilos de un lote como embalados', { entidad: { rotulo: 'Lote', tabla: 'lotes' } }),
  ev('lote.embalaje_anulado', 'POST', '/api/lotes/:id/embalajes/:embalajeId/anular', 'inventario', 'critica', '🚫', 'Se anuló un embalaje de un lote', { entidad: { rotulo: 'Lote', tabla: 'lotes' } }),
  ev('inventario.configuracion_editada', 'PUT', '/api/inventario/configuracion', 'inventario', 'normal', '⚙️', 'Se cambió la configuración del inventario'),
  ev('inventario.costos_referencia_editados', 'PUT', '/api/inventario/costos', 'inventario', 'normal', '💲', 'Se cambiaron costos de referencia del inventario'),
  ...maestro('/api/taras', 'tara', 'inventario', 'Tara', 'taras', 'la', 'tara', false, 'tara'),
  ...maestro('/api/vehiculos', 'vehiculo', 'inventario', 'Vehículo', 'vehiculos', 'el', 'vehículo', true, 'vehiculo'),
  ev('lista_precios.creada', 'POST', '/api/listas-precios', 'precios', 'normal', '🏷️', 'Se creó una lista de precios', { entidad: { rotulo: 'Lista', resp: 'lista' } }),
  ev('lista_precios.editada', 'PATCH', '/api/listas-precios/:id', 'precios', 'normal', '✏️', 'Se editó una lista de precios', { entidad: { rotulo: 'Lista', tabla: 'listas_precios' } }),
  ev('lista_precios.eliminada', 'DELETE', '/api/listas-precios/:id', 'precios', 'critica', '🗑️', 'Se ELIMINÓ una lista de precios', { entidad: { rotulo: 'Lista', tabla: 'listas_precios' } }),
  ev('lista_precios.precio_guardado', 'PUT', '/api/listas-precios/:id/precios', 'precios', 'ruidosa', '💲', 'Se guardó un precio en una lista', {
    entidad: { rotulo: 'Lista', tabla: 'listas_precios' },
    detalles: ctx => {
      const precio = num(ctx.reqBody.precio);
      return precio !== null ? [`Precio: ${usd(precio)}`] : [];
    },
  }),
  ev('lista_precios.reordenada', 'PATCH', '/api/listas-precios/:id/precios/reordenar', 'precios', 'ignorable', '↕️', 'Se reordenaron los materiales de una lista de precios', { entidad: { rotulo: 'Lista', tabla: 'listas_precios' } }),
  ev('lista_precios.precio_quitado', 'DELETE', '/api/listas-precios/:id/precios/:productoId', 'precios', 'normal', '❌', 'Se quitó un precio de una lista', { entidad: { rotulo: 'Lista', tabla: 'listas_precios' } }),

  // --- Transformaciones -----------------------------------------------------
  ev('transformacion.salidas_comunes', 'PUT', '/api/transformaciones/config/salidas-comunes/:productoId', 'transformacion', 'normal', '⚙️', 'Se configuraron las salidas comunes de un producto'),
  ev('transformacion.valoracion', 'PATCH', '/api/transformaciones/:id/valoracion', 'transformacion', 'normal', '💲', 'Se valoró una transformación', { entidad: { rotulo: 'Transformación', resp: 'transformacion' } }),
  ev('transformacion.editada', 'PATCH', '/api/transformaciones/:id/editar', 'transformacion', 'critica', '✏️', 'Se EDITÓ una transformación', {
    entidad: { rotulo: 'Transformación', resp: 'transformacion' }, detalles: detallesTransformacionEditada, enriquecer: 'auditoria',
  }),
  ev('transformacion.merma_editada', 'PATCH', '/api/transformaciones/:id/merma', 'transformacion', 'critica', '✏️', 'Se editó la merma por tipo de una transformación', {
    entidad: { rotulo: 'Transformación', resp: 'transformacion' }, detalles: detallesTransformacionEditada, enriquecer: 'auditoria',
  }),
  ev('transformacion.creada', 'POST', '/api/transformaciones', 'transformacion', 'normal', '♻️', 'Se inició una transformación', { entidad: { rotulo: 'Transformación', resp: 'transformacion' }, detalles: detallesTransformacion }),
  ev('transformacion.completada', 'PATCH', '/api/transformaciones/:id/completar', 'transformacion', 'normal', '✅', 'Se completó una transformación', { entidad: { rotulo: 'Transformación', resp: 'transformacion' }, detalles: detallesTransformacion }),
  ev('transformacion.ferroso_creada', 'POST', '/api/transformaciones/ferroso', 'transformacion', 'normal', '♻️', 'Se inició una transformación de productos', { entidad: { rotulo: 'Transformación', resp: 'transformacion' }, detalles: detallesTransformacion }),
  ev('transformacion.ferroso_completada', 'PATCH', '/api/transformaciones/:id/completar-ferroso', 'transformacion', 'normal', '✅', 'Se completó una transformación de productos', { entidad: { rotulo: 'Transformación', resp: 'transformacion' }, detalles: detallesTransformacion }),
  ev('transformacion.pcb_creada', 'POST', '/api/transformaciones/pcb', 'transformacion', 'normal', '♻️', 'Se inició una transformación de lote', { entidad: { rotulo: 'Transformación', resp: 'transformacion' }, detalles: detallesTransformacion }),
  ev('transformacion.pcb_completada', 'PATCH', '/api/transformaciones/:id/completar-pcb', 'transformacion', 'normal', '✅', 'Se completó una transformación de lote', { entidad: { rotulo: 'Transformación', resp: 'transformacion' }, detalles: detallesTransformacion }),
  ev('transformacion.mixta_completada', 'PATCH', '/api/transformaciones/:id/completar-mixta', 'transformacion', 'normal', '✅', 'Se completó una transformación con salida mixta', { entidad: { rotulo: 'Transformación', resp: 'transformacion' }, detalles: detallesTransformacion }),
  ev('transformacion.eliminada', 'DELETE', '/api/transformaciones/:id', 'transformacion', 'critica', '🗑️', 'Se ELIMINÓ una transformación', { entidad: { rotulo: 'Transformación', tabla: 'transformaciones' }, detalles: detallesTransformacion }),

  // --- Traslados ------------------------------------------------------------
  ev('traslado.creado', 'POST', '/api/traslados', 'traslado', 'normal', '🚚', 'Se creó un traslado entre almacenes', { entidad: { rotulo: 'Traslado', resp: 'traslado' } }),
  ev('traslado.completado', 'PATCH', '/api/traslados/:id/completar', 'traslado', 'normal', '📥', 'Se completó (recibió) un traslado', { entidad: { rotulo: 'Traslado', resp: 'traslado' } }),
  ev('traslado.editado', 'PATCH', '/api/traslados/:id/editar', 'traslado', 'critica', '✏️', 'Se EDITÓ un traslado', {
    entidad: { rotulo: 'Traslado', resp: 'traslado' }, detalles: detallesCambios, enriquecer: 'auditoria',
  }),

  // --- Toma física ----------------------------------------------------------
  ev('toma_fisica.iniciada', 'POST', '/api/tomas-fisicas', 'toma_fisica', 'normal', '📋', 'Se inició una toma física de inventario', {
    entidad: { rotulo: 'Toma física', resp: 'tomaFisica' },
    detalles: ctx => linea('Descripción', txt(rec(ctx.resBody.tomaFisica).descripcion)),
  }),
  ev('toma_fisica.pesaje', 'POST', '/api/tomas-fisicas/:id/pesajes', 'toma_fisica', 'ruidosa', '⚖️', 'Se registró una pesada en la toma física', { entidad: { rotulo: 'Toma física', tabla: 'tomas_fisicas_inventario' } }),
  ev('toma_fisica.pesaje_eliminado', 'DELETE', '/api/tomas-fisicas/:id/pesajes/:detalleId', 'toma_fisica', 'normal', '❌', 'Se eliminó una pesada de la toma física', { entidad: { rotulo: 'Toma física', tabla: 'tomas_fisicas_inventario' } }),
  ev('toma_fisica.culminada', 'POST', '/api/tomas-fisicas/:id/culminar', 'toma_fisica', 'critica', '🏁', 'Se CERRÓ una toma física (ajusta el inventario)', { entidad: { rotulo: 'Toma física', tabla: 'tomas_fisicas_inventario' } }),
  ev('toma_fisica.cancelada', 'POST', '/api/tomas-fisicas/:id/cancelar', 'toma_fisica', 'critica', '🛑', 'Se CANCELÓ una toma física', { entidad: { rotulo: 'Toma física', tabla: 'tomas_fisicas_inventario' } }),
  // El reporte ya es el aviso (lo manda el propio servicio al grupo): no genera un aviso adicional.
  ev('toma_fisica.reporte_abiertas', 'POST', '/api/tomas-fisicas/reporte-telegram', 'toma_fisica', 'ignorable', '📋', 'Se envió el reporte de tomas físicas abiertas'),
  ev('toma_fisica.reporte', 'POST', '/api/tomas-fisicas/:id/reporte-telegram', 'toma_fisica', 'ignorable', '📋', 'Se envió el reporte de una toma física'),
  // Solo se avisa del archivo de una inversión, sin identificar la inversión ni al usuario.
  ev('panorama.inversion_creada', 'POST', '/api/panorama/inversiones', 'maestros', 'ignorable', '💼', 'Se registró una inversión (reservado: no se avisa al grupo)'),
  ev('panorama.inversion_actualizada', 'PATCH', '/api/panorama/inversiones/:id', 'maestros', 'ignorable', '💼', 'Se actualizó el valor de una inversión (reservado: no se avisa al grupo)'),
  ev('panorama.inversion_archivada', 'DELETE', '/api/panorama/inversiones/:id', 'maestros', 'normal', '💼', 'Se archivó una inversión', { omitirActor: true }),
  ev('inventario.desechos_vaciados', 'POST', '/api/inventario/desechos/:productoId/vaciar', 'inventario', 'critica', '🗑️', 'Se vació el producto DESECHOS (basura llevada al vertedero)', { entidad: { rotulo: 'Producto', tabla: 'productos' } }),

  // --- Usuarios y seguridad -------------------------------------------------
  ev('usuario.creado', 'POST', '/api/usuarios', 'usuarios', 'critica', '👤', 'Se creó un usuario', {
    entidad: { rotulo: 'Usuario', resp: 'usuario' },
    detalles: ctx => linea('Rol', txt(rec(ctx.resBody.usuario).rol)),
  }),
  ev('usuario.editado', 'PATCH', '/api/usuarios/:id', 'usuarios', 'critica', '✏️', 'Se editó un usuario', {
    entidad: { rotulo: 'Usuario', tabla: 'users' }, detalles: detallesUsuarioEditado,
  }),
  ev('usuario.bancas', 'PUT', '/api/usuarios/:id/bancas', 'usuarios', 'critica', '🏦', 'Se cambió el acceso de un usuario a cuentas/cajas', { entidad: { rotulo: 'Usuario', tabla: 'users' } }),
  ev('usuario.desactivado', 'POST', '/api/usuarios/:id/desactivar', 'usuarios', 'critica', '⏸️', 'Se DESACTIVÓ un usuario', { entidad: { rotulo: 'Usuario', tabla: 'users' } }),
  ev('usuario.reactivado', 'POST', '/api/usuarios/:id/reactivar', 'usuarios', 'critica', '▶️', 'Se reactivó un usuario', { entidad: { rotulo: 'Usuario', tabla: 'users' } }),
  ev('usuario.eliminado', 'DELETE', '/api/usuarios/:id', 'usuarios', 'critica', '🗑️', 'Se ELIMINÓ un usuario', { entidad: { rotulo: 'Usuario', tabla: 'users' } }),
  ev('llave.generada', 'POST', '/api/llaves-edicion', 'seguridad', 'critica', '🔑', 'Se generó una llave de edición', {
    // Solo el tipo de documento: el código de la llave está en la respuesta y NO se lee.
    detalles: ctx => {
      const tipo = txt(ctx.reqBody.entidadTipo);
      return tipo ? [`Para: ${ENTIDAD_LLAVE[tipo] ?? sanitizarValor(tipo)}`] : [];
    },
  }),
  // Solicitudes de llave: sus avisos (con botón) los emite services/solicitud-llave-aviso.ts, no el aviso genérico.
  ev('llave_solicitud.creada', 'POST', '/api/llaves-solicitudes', 'seguridad', 'ignorable', '🔑', 'Solicitud de llave de edición'),
  ev('llave_solicitud.aprobada', 'POST', '/api/llaves-solicitudes/:id/aprobar', 'seguridad', 'ignorable', '✅', 'Solicitud de llave aprobada'),
  ev('llave_solicitud.rechazada', 'POST', '/api/llaves-solicitudes/:id/rechazar', 'seguridad', 'ignorable', '❌', 'Solicitud de llave rechazada'),
  ev('llave_solicitud.telegram_callback', 'POST', '/api/llaves-solicitudes/telegram-callback', 'seguridad', 'ignorable', '🔑', 'Solicitud de llave resuelta desde Telegram'),
  // Enlace del Telegram del propio usuario: se avisa en privado, no al grupo.
  ev('usuario.telegram_link_generado', 'POST', '/api/usuarios/:id/telegram/generar-link', 'usuarios', 'ignorable', '🔗', 'Enlace de Telegram de usuario generado'),
  ev('usuario.telegram_desvinculado', 'DELETE', '/api/usuarios/:id/telegram', 'usuarios', 'critica', '🔌', 'Se desvinculó el Telegram de un usuario'),

  // --- Citas de despacho ----------------------------------------------------
  ev('cita.creada', 'POST', '/api/citas', 'citas', 'normal', '📅', 'Se agendó una cita de despacho', {
    contexto: ctx => contextoDeEntidadTipo(ctx.reqBody.entidadTipo, ctx.reqBody.entidadId), detalles: detallesCita,
  }),
  ev('cita.estado', 'PATCH', '/api/citas/:id/estado', 'citas', 'normal', '📅', 'Cambió el estado de una cita de despacho', {
    detalles: ctx => linea('Nuevo estado', txt(ctx.reqBody.estado)),
  }),
  ev('portal.cita_agendada', 'POST', '/api/portal/agendar', 'citas', 'normal', '📅', 'Un proveedor/cliente agendó una cita desde el portal', { detalles: detallesCita }),
  ev('portal.cita_cancelada', 'POST', '/api/portal/agendar/:id/cancelar', 'citas', 'normal', '📅', 'Un proveedor/cliente canceló una cita desde el portal'),

  // --- Packing list de exportación -------------------------------------------
  ev('packing_list.creado', 'POST', '/api/packing-lists', 'citas', 'normal', '📦', 'Se creó un packing list de exportación', {
    detalles: ctx => linea('Contenedor', txt(ctx.reqBody.contenedor)),
  }),
  ev('packing_list.editado', 'PUT', '/api/packing-lists/:id', 'citas', 'normal', '✏️', 'Se editó un packing list de exportación', {
    detalles: ctx => linea('Contenedor', txt(ctx.reqBody.contenedor)),
  }),
  ev('packing_list.eliminado', 'DELETE', '/api/packing-lists/:id', 'citas', 'critica', '🗑️', 'Se ELIMINÓ un packing list de exportación'),
  ev('packing_list.empresa_editada', 'PUT', '/api/packing-lists/empresas/:idioma', 'citas', 'normal', '🏢', 'Se editaron los datos de la empresa del packing list'),
  ev('packing_list.foto_subida', 'POST', '/api/packing-lists/fotos', 'acceso', 'ignorable', '📎', 'Subida de foto de control interno de una paleta'),
];

function detallesFactura(ctx: ContextoEvento): string[] {
  const f = rec(ctx.resBody.factura);
  const total = num(f.total);
  const tickets = arr(f.ticketIds).length;
  return [
    ...linea(f.tipo === 'venta' ? 'Cliente' : 'Proveedor', txt(f.nombreEntidad)),
    ...(total !== null ? [`Total: ${usd(total)}`] : []),
    ...(tickets > 0 ? [`Tickets incluidos: ${tickets}`] : []),
  ];
}

function detallesCita(ctx: ContextoEvento): string[] {
  const fecha = txt(ctx.reqBody.fecha);
  const hora = txt(ctx.reqBody.hora);
  return fecha ? [`Fecha: ${fecha}${hora ? ` ${hora}` : ''}`] : [];
}

/** Montos de banca vienen en la moneda de la banca: se muestra el número sin símbolo. */
function formatMontoBanca(monto: number, moneda: string | null): string {
  return moneda ? `${monto} ${moneda}` : String(monto);
}

// --- Transferencias con mesa de cambio: aviso de cobro / completada -------------------------

/** "Transferencia MV-0005" (correlativo del movimiento, en la respuesta); sin correlativo, solo el rótulo. */
export function etiquetaTransferenciaMesa(ctx: ContextoEvento): string {
  const numero = num(rec(ctx.resBody.movimiento).numeroSistema);
  return numero === null ? 'Transferencia con mesa de cambio' : `Transferencia MV-${pad4(numero)}`;
}

/** Cuentas de la transferencia (origen y destino) leídas de la respuesta: el body del cobro no las trae. */
export function cuerpoCuentasTransferenciaMesa(ctx: ContextoEvento): Record<string, unknown> {
  const movimiento = rec(ctx.resBody.movimiento);
  const origen = txt(movimiento.bancaOrigenId);
  if (!origen) return {};
  const acreditado = num(ctx.resBody.montoAcreditado);
  return {
    tipo: 'transferencia',
    bancaId: origen,
    bancaDestinoId: txt(movimiento.bancaDestinoId),
    monto: num(movimiento.monto),
    moneda: txt(movimiento.moneda),
    // Lo que llegó al destino en ESTE cobro; si no acreditó nada (ya completada), el monto destino del movimiento.
    montoDestino: acreditado !== null && acreditado > 0 ? acreditado : num(movimiento.montoDestino),
  };
}

/** Monto de la transferencia, comisión de la mesa (si la hay) y, si el cobro fue parcial, cuánto falta. */
export function detallesTransferenciaMesaCompletada(ctx: ContextoEvento): string[] {
  const movimiento = rec(ctx.resBody.movimiento);
  const monto = num(movimiento.monto);
  const comision = num(movimiento.mesaComision);
  const pendiente = num(ctx.resBody.montoPendiente);
  return [
    ...(monto !== null ? [`Monto: ${formatMontoBanca(monto, txt(movimiento.moneda))}`] : []),
    // El egreso de la comisión solo existe cuando el cobro completa la transferencia.
    ...(comision !== null && comision > 0 && ctx.resBody.completada === true ? [`Comisión de la mesa: ${comision.toFixed(2)}`] : []),
    // Cobro parcial: el cambista entregó solo una parte; avisa cuánto falta (moneda de la cuenta destino).
    ...(pendiente !== null && pendiente > 0 ? [`Cobro PARCIAL: faltan ${pendiente.toFixed(2)} por cobrar al cambista`] : []),
    ...linea('Observación', txt(ctx.reqBody.observacion)),
  ];
}

// --- Modificación y anulación de dinero (pagos, cobros, movimientos de banca, notas) ---------

const CLAVES_ETIQUETA_DINERO = ['codigo', 'numeroCodigo', 'numeroPago', 'numeroCobro', 'numero'];

/** "Pago PAG-0042": código que traiga la respuesta (en la raíz o dentro de la clave indicada); si no, solo el rótulo. */
function etiquetaDinero(rotulo: string, clave: string) {
  return (ctx: ContextoEvento): string => {
    for (const fuente of [ctx.resBody, rec(ctx.resBody[clave])]) {
      for (const campo of CLAVES_ETIQUETA_DINERO) {
        const valor = txt(fuente[campo]) ?? (num(fuente[campo]) !== null ? String(fuente[campo]) : null);
        if (valor) return `${rotulo} ${valor}`;
      }
    }
    return rotulo;
  };
}

/** Quién entregó la llave: auditoría o, si la respuesta lo trae, su campo `autorizadoPor`. */
function autorizoDinero(ctx: ContextoEvento): string[] {
  const quien = ctx.extra.autorizadoPor ?? txt(ctx.resBody.autorizadoPor);
  return quien ? [`🔑 Autorizó: ${sanitizarValor(quien)}`] : [];
}

/** Lo que cambió: auditoría, o `cambios` de la respuesta; sin ninguno, los valores nuevos del body. Solo dinero, sin precios de materiales. */
function detallesModificacionDinero(ctx: ContextoEvento): string[] {
  const deRespuesta = rec(ctx.resBody.cambios) as unknown as CambiosAuditoria;
  const cambios = formatearCambios(ctx.extra.cambios ?? (Object.keys(deRespuesta).length > 0 ? deRespuesta : null));
  if (cambios.length > 0) return [...autorizoDinero(ctx), 'Cambios:', ...cambios];
  const monto = num(ctx.reqBody.montoUsd) ?? num(ctx.reqBody.monto);
  const moneda = txt(ctx.reqBody.moneda);
  return [
    ...autorizoDinero(ctx),
    ...(monto !== null ? [`Nuevo monto: ${moneda ? formatMontoBanca(monto, moneda) : usd(monto)}`] : []),
    ...detallesExtraDinero(ctx.reqBody),
  ];
}

function detallesAnulacionDinero(ctx: ContextoEvento): string[] {
  return [...autorizoDinero(ctx), ...linea('Motivo', txt(ctx.reqBody.motivo))];
}

/** Par editado/anulado de un documento de dinero; ambos van al grupo de cajas. */
function eventosModificacionDinero(
  prefijo: string, base: string, param: string, rotulo: string, clave: string, articulo: 'el' | 'la'
): EventoCatalogo[] {
  return [
    ev(`${prefijo}.editado`, 'PATCH', `${base}/:${param}`, 'tesoreria', 'critica', '✏️', `${rotulo} MODIFICAD${articulo === 'el' ? 'O' : 'A'}`, {
      etiqueta: etiquetaDinero(rotulo, clave), detalles: detallesModificacionDinero, enriquecer: 'auditoria',
    }),
    ev(`${prefijo}.anulado`, 'POST', `${base}/:${param}/anular`, 'tesoreria', 'critica', '🗑️', `${rotulo} ANULAD${articulo === 'el' ? 'O' : 'A'}`, {
      etiqueta: etiquetaDinero(rotulo, clave), detalles: detallesAnulacionDinero, enriquecer: 'auditoria',
    }),
  ];
}

// ---------------------------------------------------------------------------
// Búsqueda
// ---------------------------------------------------------------------------

interface PatronCompilado {
  evento: EventoCatalogo;
  regex: RegExp;
  nombres: string[];
  parametros: number;
}

function compilar(evento: EventoCatalogo): PatronCompilado {
  const nombres: string[] = [];
  const fuente = evento.ruta
    .split('/')
    .map(seg => {
      if (seg.startsWith(':')) {
        nombres.push(seg.slice(1));
        return '([^/]+)';
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { evento, regex: new RegExp(`^${fuente}/?$`), nombres, parametros: nombres.length };
}

const PATRONES = CATALOGO_EVENTOS.map(compilar);

export interface EventoEncontrado {
  evento: EventoCatalogo;
  params: Record<string, string>;
}

/** Busca la fila del catálogo para una petición concreta. Gana la ruta con menos parámetros
 *  (así "/productos/reordenar" no se confunde con "/productos/:id"). */
export function buscarEvento(metodo: string, ruta: string): EventoEncontrado | null {
  const metodoNorm = metodo.toUpperCase();
  let mejor: { p: PatronCompilado; m: RegExpMatchArray } | null = null;
  for (const p of PATRONES) {
    if (p.evento.metodo !== metodoNorm) continue;
    const m = ruta.match(p.regex);
    if (m && (!mejor || p.parametros < mejor.p.parametros)) mejor = { p, m };
  }
  if (!mejor) return null;
  const params: Record<string, string> = {};
  mejor.p.nombres.forEach((nombre, i) => {
    try {
      params[nombre] = decodeURIComponent(mejor!.m[i + 1]);
    } catch {
      params[nombre] = mejor!.m[i + 1];
    }
  });
  return { evento: mejor.p.evento, params };
}

export interface FiltroSilencio {
  silenciados: ReadonlyArray<string>;
  incluirRuidosos: boolean;
}

/** Categorías enteras que manejan dinero: nunca se avisan al grupo de operaciones. */
const CATEGORIAS_DINERO: ReadonlyArray<CategoriaEvento> = ['tesoreria', 'facturacion', 'precios'];
/** Eventos sueltos de otras categorías que también tocan costos o valoración. */
const CLAVES_DINERO: ReadonlyArray<string> = ['inventario.costos_referencia_editados', 'transformacion.valoracion'];

/** ¿El evento tiene que ver con plata (pagos, cobros, facturas, notas, precios, costos)? */
export function esEventoDeDinero(evento: Pick<EventoCatalogo, 'clave' | 'categoria'>): boolean {
  return CATEGORIAS_DINERO.includes(evento.categoria) || CLAVES_DINERO.includes(evento.clave);
}

/** Grupos de Telegram a los que puede ir un aviso. */
export type DestinoGrupo = 'operaciones' | 'cajas';

/**
 * A qué grupo va un evento (null = a ninguno). Primero los filtros comunes (ignorables, ruidosos,
 * silenciados); después el ruteo por tema:
 *  - tesorería, facturas (emitidas, con su PDF), notas, estado de cuenta -> cajas ("P.S Cajas Pagos")
 *  - precios, costos y valoración   -> ninguno (no son movimientos de dinero)
 *  - todo lo demás                  -> operaciones
 * Así el dinero (facturas incluidas) NUNCA llega al grupo de operaciones.
 */
export function destinoEvento(
  evento: Pick<EventoCatalogo, 'clave' | 'categoria' | 'importancia'>, filtro: FiltroSilencio
): DestinoGrupo | null {
  if (evento.importancia === 'ignorable') return null;
  if (evento.importancia === 'ruidosa' && !filtro.incluirRuidosos) return null;
  if (filtro.silenciados.includes(evento.clave) || filtro.silenciados.includes(evento.categoria)) return null;
  if (!esEventoDeDinero(evento)) return 'operaciones';
  return evento.categoria === 'tesoreria' || evento.categoria === 'facturacion' ? 'cajas' : null;
}

/** ¿Este evento debe avisarse al grupo de OPERACIONES? (El dinero va a cajas: ver destinoEvento.) */
export function debeNotificar(evento: Pick<EventoCatalogo, 'clave' | 'categoria' | 'importancia'>, filtro: FiltroSilencio): boolean {
  return destinoEvento(evento, filtro) === 'operaciones';
}

/** Aplica la variante dinámica (ej. ticket creado ya completo) sobre la fila base. */
export function resolverVariante(evento: EventoCatalogo, ctx: ContextoEvento): EventoCatalogo {
  const v = evento.variante?.(ctx);
  return v ? { ...evento, ...v } : evento;
}
