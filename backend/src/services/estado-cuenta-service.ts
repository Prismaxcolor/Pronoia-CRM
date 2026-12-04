import { supabaseAdmin } from '../config/supabase.js';
import { logger } from '../utils/logger.js';
import { proveedorVisible } from './proveedor-oculto.js';
import { cuentaVisible, TEXTO_CUENTA_RESTRINGIDA, type BancasPermitidas } from '../utils/banca-acceso.js';
import { totalesEstadoCuenta } from '../utils/estado-cuenta-totales.js';
import { leerPaginado, trocear } from '../utils/paginacion.js';
import {
  formatCodigoPagoProveedor,
  formatCodigoAdelanto,
  formatCodigoNotaCredito,
  formatCodigoNotaDebito,
  formatCodigoCobroCliente,
  formatCodigoAnticipoCliente,
  formatCodigoNotaCreditoCliente,
  formatCodigoNotaDebitoCliente,
} from '../utils/codigos.js';
import type { CategoriaDeNota } from '../utils/categoria-nota.js';
import { categoriasParaNotas, leerConCategoria } from './categoria-nota-service.js';
import { diaNegocio, inicioDiaNegocio, finDiaNegocio } from '../utils/fecha-negocio.js';
import { sinTextoCombinado } from '../utils/descripcion-pago.js';
import { esColumnaInexistente } from '../utils/migracion-pendiente.js';
import { saldoFactura, tieneSaldoPendiente, derivarEstadoFactura, type EstadoFacturaGuardado } from '../utils/estado-factura.js';

export type TipoEntidad = 'proveedor' | 'cliente';
type EntidadEstadoCuenta = { id: string; tipo: TipoEntidad; nombre: string; imagenUrl?: string | null };

/** Duplicado intencional de factura-service.ts (mismo patrón que formatCodigoPesaje). */
function formatCodigo(tipoEntidad: TipoEntidad, numero: number): string {
  return tipoEntidad === 'proveedor'
    ? `C-${String(numero).padStart(4, '0')}`
    : `V-${String(numero).padStart(4, '0')}`;
}

export interface EntradaEstadoCuenta {
  /** Fecha ISO (YYYY-MM-DD). */
  fecha: string;
  /** Instante (timestamptz ISO) en que se registró, para mostrar la hora; ausente si no se conoce (datos legacy). */
  instante?: string | null;
  tipo: 'factura' | 'pago' | 'adelanto' | 'nota_credito' | 'nota_debito';
  descripcion: string;
  /** Correlativo formateado (C-0001, PG-0007, AD-0003, NC-0004...). */
  referencia: string | null;
  /** Texto libre que el usuario tipeó a mano (ej. "TRF-432"), aparte del correlativo. */
  referenciaExterna?: string | null;
  /** Aumenta el saldo (facturas, notas de débito). */
  cargo: number;
  /** Reduce el saldo (pagos/cobros, notas de crédito). */
  abono: number;
  /** Solo notas: id para poder anularla. Ausente para facturas/pagos. */
  notaId?: string;
  /** Solo facturas: id para abrir el detalle. Ausente para pagos/notas. */
  facturaId?: string;
  facturaPendiente?: number;
  /** Solo pagos/adelantos: id para abrir el comprobante imprimible — es el
   *  grupo_id de la operación, o el id del movimiento si es una fila legacy
   *  sin grupo_id (mismo criterio que agruparPagos). Ausente para facturas/notas. */
  pagoId?: string;
  /** Solo notas: fue anulada (queda en historial; cargo/abono = 0, no afecta el saldo). */
  anulada?: boolean;
  /** Solo notas anuladas: monto original, para mostrarlo tachado (cargo/abono van en 0). */
  montoAnulado?: number;
  /** Solo notas: ya se aplicó COMPLETA en pagos/cobros (una nota aplicada solo en parte sigue en false). */
  pagada?: boolean;
  /** Solo notas vigentes: monto (USD) ya aplicado a pagos/cobros (dato interno: decide si se puede anular). */
  notaAplicada?: number;
  /** Solo notas vigentes: lo que le queda por aplicar (monto - notaAplicada); 0 si ya está pagada. */
  notaDisponible?: number;
  /** Solo adelantos: cuánto ya se aplicó a facturas (dato interno de saldos; la pantalla del estado de cuenta no lo muestra). */
  adelantoAplicado?: number;
  /** Solo adelantos: lo que sigue disponible (abono - aplicado). */
  adelantoDisponible?: number;
  /** Solo notas: id de la factura de compra a la que está asociada (ajuste ligado a
   *  una factura puntual). Null si es un ajuste general sin factura de por medio. */
  facturaAsociadaId?: string | null;
  /** Solo notas: código de esa factura (C-0007), ya resuelto. */
  facturaAsociadaCodigo?: string | null;
  /** Solo pagos/cobros/adelantos con imagen: URLs de sus comprobantes (ya sin los de cuentas sin acceso). Ausente si no tiene. */
  comprobantes?: string[];
  /** Solo notas: categoría del Wallet (nombre, color, imagen); ausente si la nota no tiene. */
  categoria?: CategoriaDeNota | null;
}

/** Rango de fechas (YYYY-MM-DD) con el que se consultó el estado de cuenta. */
export interface PeriodoEstadoCuenta {
  desde: string | null;
  hasta: string | null;
}

export interface EstadoCuenta {
  entidad: EntidadEstadoCuenta;
  entradas: EntradaEstadoCuenta[];
  /** Del periodo consultado: con rango de fechas es solo lo ocurrido dentro del rango; sin rango, todo el historial. */
  totales: { facturado: number; pagado: number; saldo: number };
  /** Saldo real de hoy: de toda la cuenta, sin importar el rango consultado (sin rango == totales.saldo). */
  saldoActual: number;
  /** Rango consultado; ausente si se pidió todo el historial. */
  periodo?: PeriodoEstadoCuenta;
  /** true si los adelantos/notas aplicados no se pudieron cargar completos (el saldo no depende de ellos). */
  datosCruceIncompletos?: true;
}

function soloFecha(valor: string): string {
  return diaNegocio(valor) ?? valor.slice(0, 10);
}

// ---- núcleo puro (testeable sin BD) ----------------------------------------

export interface FacturaCruda { id: string; total: number; descripcion: string | null; fecha: string; codigo?: string | null; pendiente?: number }

/** `fecha` de una factura es su created_at (instante): la hora solo aplica si trae parte horaria. */
const instanteSiTrae = (valor: string | null | undefined): string | null => (valor && valor.length > 10 ? valor : null);
export interface PagoCrudo {
  id: string;
  monto: number;
  descripcion: string | null;
  /** Texto libre que el usuario tipeó (ej. "TRF-432"), no el correlativo. */
  referencia: string | null;
  fecha: string;
  /** Instante de registro (movimientos.creado_en). */
  instante?: string | null;
  subtipo?: 'pago' | 'adelanto' | 'cobro' | 'anticipo' | null;
  numero?: number | null;
  grupoId?: string | null;
  /** URLs de los comprobantes de la fila (movimientos.comprobantes), ya filtrados por acceso a la cuenta. */
  comprobantes?: string[];
}
export interface NotaCruda {
  id: string; tipo: 'credito' | 'debito'; monto: number; motivo: string; anulada: boolean; pagada: boolean; fecha: string; numero?: number | null;
  /** Monto ya aplicado a pagos/cobros (suma de pago_aplicaciones vigentes); ausente = no se pudo leer. Una nota `pagada` cuenta como aplicada completa. */
  aplicado?: number;
  /** Instante de registro (created_at de la nota). */
  instante?: string | null;
  /** Ya resueltos por obtenerEstadoCuenta (segunda query a facturas_compra + Map), no se
   *  vuelven a resolver acá — mismo patrón que FacturaCruda.codigo. */
  facturaAsociadaId?: string | null;
  facturaAsociadaCodigo?: string | null;
  /** Categoría de la nota (opcional), ya resuelta por obtenerEstadoCuenta. */
  categoria?: CategoriaDeNota | null;
}

/** Adelantos y notas ya aplicados a pagos/cobros, cargados por obtenerEstadoCuenta (no cambian el saldo). */
export interface DatosCruce {
  /** Monto ya aplicado de cada adelanto, por su pagoId (grupo_id, o id si es legacy). */
  adelantoAplicadoPorId: Map<string, number>;
  /** Monto ya aplicado de cada nota (aplicación parcial), por id de la nota. */
  notaAplicadaPorId?: Map<string, number>;
  /** true si alguna consulta de aplicaciones falló: esos datos son parciales. */
  incompleto?: boolean;
}

/** Formatea el correlativo de un movimiento de pago/cobro según entidad y
 *  subtipo: proveedor → PG-/AD-, cliente → CB-/AC- (numeración propia). */
function formatCodigoPago(
  tipoEntidad: TipoEntidad,
  subtipo: 'pago' | 'adelanto' | 'cobro' | 'anticipo' | null | undefined,
  numero: number | null | undefined
): string | null {
  if (numero == null) return null;
  if (tipoEntidad === 'proveedor') {
    return subtipo === 'adelanto' ? formatCodigoAdelanto(numero) : formatCodigoPagoProveedor(numero);
  }
  return subtipo === 'anticipo' ? formatCodigoAnticipoCliente(numero) : formatCodigoCobroCliente(numero);
}

/** Formatea el correlativo de una nota según entidad: proveedor → NC-/ND-,
 *  cliente → NCV-/NDV- (numeración propia). */
function formatCodigoNota(tipoEntidad: TipoEntidad, tipo: 'credito' | 'debito', numero: number): string {
  if (tipoEntidad === 'proveedor') {
    return tipo === 'credito' ? formatCodigoNotaCredito(numero) : formatCodigoNotaDebito(numero);
  }
  return tipo === 'credito' ? formatCodigoNotaCreditoCliente(numero) : formatCodigoNotaDebitoCliente(numero);
}

const redondear2 = (n: number): number => Math.round(n * 100) / 100;

/** Comprobantes de una fila de movimientos: solo URLs de texto, y vacío si la cuenta de la fila no es accesible para quien consulta. */
export function comprobantesVisibles(permitidas: BancasPermitidas, bancaId: string | null | undefined, comprobantes: unknown): string[] {
  if (!cuentaVisible(permitidas, bancaId) || !Array.isArray(comprobantes)) return [];
  return comprobantes.filter((c): c is string => typeof c === 'string' && c !== '');
}

/** Cuánto de la nota ya se aplicó a pagos/cobros: toda si está `pagada`; si no, lo que dicen las aplicaciones vigentes (nunca más que su monto). */
export function aplicadoDeNota(nota: Pick<NotaCruda, 'id' | 'monto' | 'pagada' | 'aplicado'>, porId?: Map<string, number>): number {
  const monto = Number(nota.monto);
  if (nota.pagada) return redondear2(monto);
  const leido = porId?.get(nota.id) ?? nota.aplicado ?? 0;
  return redondear2(Math.min(monto, Math.max(0, leido)));
}

/**
 * Colapsa filas de `movimientos` que pertenecen a una misma operación (un
 * pago repartido entre varias bancas, y/o con una porción de adelanto,
 * genera varias filas — Bloque 39) en una sola entrada por documento,
 * sumando el monto. Filas legacy sin `grupoId` (de antes del Bloque 38/39)
 * se tratan cada una como su propio grupo, así no se pierden ni se mezclan
 * pagos históricos que nunca compartieron operación.
 */
export function agruparPagos(rows: PagoCrudo[]): PagoCrudo[] {
  const grupos = new Map<string, PagoCrudo>();

  for (const r of rows) {
    const clave = `${r.grupoId ?? r.id}#${r.subtipo ?? ''}`;
    const existente = grupos.get(clave);
    if (existente) {
      existente.monto = Number(existente.monto) + Number(r.monto);
      existente.comprobantes = [...new Set([...(existente.comprobantes ?? []), ...(r.comprobantes ?? [])])];
      // El documento nace con su primera fila: se queda con el instante más temprano del grupo.
      if (r.instante && (!existente.instante || Date.parse(r.instante) < Date.parse(existente.instante))) existente.instante = r.instante;
    } else {
      grupos.set(clave, { ...r, monto: Number(r.monto) });
    }
  }

  return [...grupos.values()];
}

const idDeEntrada = (e: EntradaEstadoCuenta): string => e.facturaId ?? e.notaId ?? e.pagoId ?? '';

/**
 * Orden del estado de cuenta: por instante de creación del documento (created_at / creado_en), no por la fecha
 * del documento. Sin instante (dato legacy) se usa el inicio de su fecha. Empate: correlativo (numérico, así
 * C-0002 va antes que C-0010) y luego id, para que el orden y el saldo corrido sean siempre los mismos.
 * Ordena `entradas` in situ (es un arreglo recién armado, no un dato externo).
 */
export function ordenarPorCreacion(entradas: EntradaEstadoCuenta[]): EntradaEstadoCuenta[] {
  const momento = (e: EntradaEstadoCuenta): number => {
    const ms = Date.parse(e.instante ?? e.fecha);
    return Number.isNaN(ms) ? 0 : ms;
  };
  return entradas.sort((a, b) =>
    momento(a) - momento(b)
    || (a.referencia ?? '').localeCompare(b.referencia ?? '', 'es', { numeric: true })
    || idDeEntrada(a).localeCompare(idDeEntrada(b)));
}

/**
 * Arma el estado de cuenta a partir de facturas (cargos), pagos (abonos) y
 * notas de crédito/débito (ajuste manual) ya cargados. Función pura: ordena,
 * suma totales y calcula el saldo. `pagos` debe venir ya agrupado por
 * operación (ver agruparPagos) — acá 1 elemento = 1 línea del estado de cuenta.
 */
export function construirEstadoCuenta(
  entidad: EntidadEstadoCuenta,
  facturas: FacturaCruda[],
  pagos: PagoCrudo[],
  notas: NotaCruda[] = [],
  datosCruce: DatosCruce = { adelantoAplicadoPorId: new Map() }
): EstadoCuenta {
  const entradas: EntradaEstadoCuenta[] = [];

  for (const f of facturas) {
    entradas.push({
      fecha: soloFecha(f.fecha),
      instante: instanteSiTrae(f.fecha),
      tipo: 'factura',
      descripcion: f.descripcion ?? 'Factura',
      referencia: f.codigo ?? f.id.slice(0, 8),
      cargo: Number(f.total),
      abono: 0,
      facturaId: f.id,
      ...(f.pendiente !== undefined ? { facturaPendiente: f.pendiente } : {}),
    });
  }
  for (const p of pagos) {
    const codigo = formatCodigoPago(entidad.tipo, p.subtipo, p.numero);
    const esAnticipo = p.subtipo === 'adelanto' || p.subtipo === 'anticipo';
    const pagoId = p.grupoId ?? p.id;
    const aplicado = esAnticipo ? Math.round((datosCruce.adelantoAplicadoPorId.get(pagoId) ?? 0) * 100) / 100 : 0;
    entradas.push({
      fecha: soloFecha(p.fecha),
      instante: p.instante ?? null,
      tipo: esAnticipo ? 'adelanto' : 'pago',
      descripcion: sinTextoCombinado(p.descripcion) ?? (esAnticipo ? 'Adelanto' : 'Pago'),
      referencia: codigo ?? p.referencia,
      referenciaExterna: codigo ? p.referencia : null,
      cargo: 0,
      abono: Number(p.monto),
      pagoId,
      ...(p.comprobantes && p.comprobantes.length > 0 ? { comprobantes: [...p.comprobantes] } : {}),
      ...(esAnticipo ? { adelantoAplicado: aplicado, adelantoDisponible: Math.max(0, Math.round((Number(p.monto) - aplicado) * 100) / 100) } : {}),
    });
  }
  // Nota de crédito: descuento a favor de la empresa (proveedor) o del
  // cliente, resta del saldo (abono). Nota de débito: monto a favor de la
  // entidad, suma al saldo (cargo). Una nota anulada NO afecta el saldo
  // (cargo/abono = 0): se lista con su monto original en montoAnulado para
  // mostrarla tachada; anular no crea ninguna nota contraria.
  for (const n of notas) {
    const vigente = !n.anulada;
    const aplicado = aplicadoDeNota(n, datosCruce.notaAplicadaPorId);
    entradas.push({
      fecha: soloFecha(n.fecha),
      instante: n.instante ?? null,
      tipo: n.tipo === 'credito' ? 'nota_credito' : 'nota_debito',
      descripcion: n.motivo,
      referencia: n.numero != null ? formatCodigoNota(entidad.tipo, n.tipo, n.numero) : null,
      cargo: vigente && n.tipo === 'debito' ? Number(n.monto) : 0,
      abono: vigente && n.tipo === 'credito' ? Number(n.monto) : 0,
      ...(vigente ? {} : { montoAnulado: Number(n.monto) }),
      notaId: n.id,
      anulada: n.anulada,
      pagada: n.pagada,
      ...(vigente ? { notaAplicada: aplicado, notaDisponible: redondear2(Number(n.monto) - aplicado) } : {}),
      facturaAsociadaId: n.facturaAsociadaId ?? null,
      facturaAsociadaCodigo: n.facturaAsociadaCodigo ?? null,
      ...(n.categoria ? { categoria: n.categoria } : {}),
    });
  }

  ordenarPorCreacion(entradas);

  // Única función de totales (compartida con el frontend): cargos, abonos y saldo en centavos exactos.
  const { totalCargos: facturado, totalAbonos: pagado, saldoFinal: saldo } = totalesEstadoCuenta(entradas);

  return {
    entidad,
    entradas,
    totales: { facturado, pagado, saldo },
    // Con todo el historial el saldo del periodo ya es el saldo actual; con rango lo reemplaza conSaldoActual.
    saldoActual: saldo,
    ...(datosCruce.incompleto ? { datosCruceIncompletos: true as const } : {}),
  };
}

/**
 * Con rango de fechas, el estado de cuenta debe mostrar además el saldo real de hoy: toma el saldo de la
 * cuenta completa (`completo`, sin rango) y lo deja junto al del periodo, junto con el rango consultado.
 * Sin rango devuelve el estado tal cual. No muta ninguno de los dos.
 */
export function conSaldoActual(periodo: EstadoCuenta, completo: EstadoCuenta, desde?: string, hasta?: string): EstadoCuenta {
  if (!desde && !hasta) return periodo;
  return { ...periodo, saldoActual: completo.totales.saldo, periodo: { desde: desde ?? null, hasta: hasta ?? null } };
}

// ---- acceso a datos --------------------------------------------------------

/**
 * Estado de cuenta de un proveedor o cliente: facturas (cargos) + movimientos de
 * tesorería atribuidos a la entidad (abonos). Devuelve null si no existe.
 */
export async function obtenerEstadoCuenta(
  tipoEntidad: TipoEntidad,
  id: string,
  desde?: string,
  hasta?: string,
  permitidas: BancasPermitidas = null
): Promise<EstadoCuenta | null> {
  const esProveedor = tipoEntidad === 'proveedor';
  const tablaEntidad = esProveedor ? 'proveedores' : 'clientes';
  const tablaFacturas = esProveedor ? 'facturas_compra' : 'facturas_venta';
  const columnaEntidad = esProveedor ? 'proveedor_id' : 'cliente_id';
  const tipoMovAbono = esProveedor ? 'egreso' : 'ingreso';

  const leerEntidad = (columnas: string) => supabaseAdmin.from(tablaEntidad).select(columnas).eq('id', id)
    .maybeSingle<{ id: string; nombre: string; imagen_url?: string | null }>();
  const conImagen = await leerEntidad('id, nombre, imagen_url');
  const { data: entidad, error: errEnt } = esColumnaInexistente(conImagen.error, 'imagen_url')
    ? await leerEntidad('id, nombre')
    : conImagen;
  if (errEnt || !entidad) return null;
  if (esProveedor && !(await proveedorVisible(id))) return null; // proveedor oculto: igual que si no existiera

  // Las facturas anuladas (ticket corregido con llave de edición) no son deuda: no entran al estado de cuenta.
  const columnasFactura = 'id, numero, total, descripcion, created_at';
  const facturasData = await leerPaginado<{
    id: string; numero: number | null; total: number; descripcion: string | null; created_at: string;
    estado?: EstadoFacturaGuardado; monto_pagado?: number | null;
  }>((inicio, fin) => {
    let consulta = supabaseAdmin.from(tablaFacturas)
      .select(esProveedor ? `${columnasFactura}, estado, monto_pagado` : columnasFactura)
      .eq(columnaEntidad, id).neq('estado', 'anulada');
    if (desde) consulta = consulta.gte('created_at', inicioDiaNegocio(desde));
    if (hasta) consulta = consulta.lte('created_at', finDiaNegocio(hasta));
    return consulta.order('id').range(inicio, fin);
  });
  const facturas: FacturaCruda[] = facturasData.map(f => {
    const montos = { total: Number(f.total), montoPagado: Number(f.monto_pagado ?? 0) };
    const pendiente = f.estado && tieneSaldoPendiente(derivarEstadoFactura({ ...montos, estado: f.estado }))
      ? saldoFactura(montos) : 0;
    return {
      id: f.id,
      total: f.total,
      descripcion: f.descripcion,
      fecha: f.created_at,
      codigo: f.numero != null ? formatCodigo(tipoEntidad, f.numero) : null,
      ...(esProveedor ? { pendiente } : {}),
    };
  });

  const pagosData = await leerPaginado<{
    id: string; monto: number; monto_usd: number | null; descripcion: string | null;
    referencia: string | null; fecha: string; subtipo: 'pago' | 'adelanto' | 'cobro' | 'anticipo' | null;
    numero: number | null; grupo_id: string | null; creado_en?: string | null; banca_origen_id?: string | null;
    comprobantes?: string[] | null;
  }>((inicio, fin) => {
    let consulta = supabaseAdmin.from('movimientos')
      .select('id, monto, monto_usd, descripcion, referencia, fecha, subtipo, numero, grupo_id, creado_en, banca_origen_id, comprobantes')
      .eq(columnaEntidad, id).eq('tipo', tipoMovAbono).eq('anulado', false);
    if (desde) consulta = consulta.gte('fecha', desde);
    if (hasta) consulta = consulta.lte('fecha', hasta);
    return consulta.order('id').range(inicio, fin);
  });
  const pagosCrudos: PagoCrudo[] = pagosData
    // El estado de cuenta se lleva en USD (facturas_compra/venta.total está en USD).
    // monto_usd es el equivalente correcto cuando el pago salió de una banca en
    // otra moneda (ej. Bs); si no está presente, el movimiento ya estaba en USD.
    .map(p => ({
      id: p.id,
      monto: Number(p.monto_usd ?? p.monto),
      descripcion: p.descripcion,
      // Las filas no se filtran por banca (falsearía el saldo de la contraparte): solo se oculta la referencia.
      referencia: cuentaVisible(permitidas, p.banca_origen_id) ? p.referencia : TEXTO_CUENTA_RESTRINGIDA,
      fecha: p.fecha,
      instante: p.creado_en ?? null,
      subtipo: p.subtipo,
      numero: p.numero,
      grupoId: p.grupo_id,
      comprobantes: comprobantesVisibles(permitidas, p.banca_origen_id, p.comprobantes),
    }));
  // Un pago repartido entre varias bancas (y/o con porción de adelanto)
  // llega como varias filas de movimientos — se agrupan en una sola línea
  // por documento antes de armar el estado de cuenta (ver agruparPagos).
  const pagos = agruparPagos(pagosCrudos);
  const datosCruce = await cargarDatosCruce(pagos, id, esProveedor);

  // Notas de crédito/débito: notas_ajuste_proveedor / notas_ajuste_cliente
  // son tablas separadas (numeración propia cada una, Bloque 45), pero se
  // leen con la misma forma acá — solo cambia tabla/columna/tabla-de-facturas.
  const tablaNotas = esProveedor ? 'notas_ajuste_proveedor' : 'notas_ajuste_cliente';

  const notasCrudas = await leerPaginado<{
    id: string; tipo: 'credito' | 'debito'; monto: number; motivo: string; anulada: boolean;
    pagada: boolean; fecha: string; numero: number | null; factura_id: string | null; created_at?: string | null;
    categoria_id?: string | null;
  }>(async (inicio, fin) => {
    const { data, error } = await leerConCategoria(columnas => {
      let qNotas = supabaseAdmin.from(tablaNotas).select(columnas).eq(columnaEntidad, id);
      if (desde) qNotas = qNotas.gte('fecha', desde);
      if (hasta) qNotas = qNotas.lte('fecha', hasta);
      return qNotas.order('id').range(inicio, fin);
    }, 'id, tipo, monto, motivo, anulada, pagada, fecha, numero, factura_id, created_at');
    return { data, error: error ? { code: error.code, message: error.message ?? 'No se pudieron leer las notas de ajuste.' } : null };
  });

  // Selects planos, no embedding anidado de PostgREST — mismo estilo que
  // nota-ajuste-service.ts: se resuelve el código de cada factura asociada
  // con una segunda query + Map en vez de select('*, facturas_compra(numero)').
  const facturaIds = [...new Set(notasCrudas.map(n => n.factura_id).filter((x): x is string => x != null))];
  const codigoPorFacturaId = new Map<string, string | null>();
  if (facturaIds.length > 0) {
    const { data: facturasData } = await supabaseAdmin
      .from(tablaFacturas)
      .select('id, numero')
      .in('id', facturaIds);
    for (const f of (facturasData as Array<{ id: string; numero: number | null }> | null) ?? []) {
      codigoPorFacturaId.set(f.id, f.numero != null ? formatCodigo(tipoEntidad, f.numero) : null);
    }
  }

  const categoriaPorId = await categoriasParaNotas(notasCrudas.map(n => n.categoria_id));
  const notaAplicadaPorId = await cargarAplicadoDeNotas(notasCrudas.filter(n => !n.pagada && !n.anulada).map(n => n.id));
  const datosCruceConNotas: DatosCruce = {
    ...datosCruce,
    notaAplicadaPorId: notaAplicadaPorId ?? new Map(),
    ...(notaAplicadaPorId ? {} : { incompleto: true }),
  };
  const notas: NotaCruda[] = notasCrudas.map(n => ({
    id: n.id,
    tipo: n.tipo,
    monto: Number(n.monto),
    motivo: n.motivo,
    anulada: n.anulada,
    pagada: n.pagada,
    fecha: n.fecha,
    instante: n.created_at ?? null,
    numero: n.numero,
    facturaAsociadaId: n.factura_id,
    facturaAsociadaCodigo: n.factura_id ? (codigoPorFacturaId.get(n.factura_id) ?? null) : null,
    categoria: n.categoria_id ? (categoriaPorId.get(n.categoria_id) ?? null) : null,
  }));

  const delPeriodo = construirEstadoCuenta({
    id: entidad.id, tipo: tipoEntidad, nombre: entidad.nombre, ...(entidad.imagen_url ? { imagenUrl: entidad.imagen_url } : {}),
  }, facturas, pagos, notas, datosCruceConNotas);
  if (!desde && !hasta) return delPeriodo;
  // Con rango también se calcula la cuenta completa para mostrar el saldo real de hoy.
  const completo = await obtenerEstadoCuenta(tipoEntidad, id, undefined, undefined, permitidas);
  return completo ? conSaldoActual(delPeriodo, completo, desde, hasta) : delPeriodo;
}

/**
 * Cuánto de cada adelanto/anticipo ya se aplicó a facturas (pago_aplicaciones tipo 'adelanto'). Es un dato interno
 * (lista de saldos, anulación de notas): el estado de cuenta ya no lista cruces. Si falla la consulta se degrada a
 * "sin datos": el saldo del estado de cuenta no depende de esto.
 */
async function cargarDatosCruce(pagos: PagoCrudo[], entidadId: string, esProveedor: boolean): Promise<DatosCruce> {
  const adelantoIds = [...new Set(pagos.filter(p => p.subtipo === 'adelanto' || p.subtipo === 'anticipo').map(p => p.grupoId ?? p.id))];
  try {
    return { adelantoAplicadoPorId: await sumarAplicaciones(['adelanto'], 'item_id', adelantoIds) };
  } catch (e) {
    logger.warn({ evento: 'estado_cuenta.aplicaciones_incompleto', detalle: e instanceof Error ? e.message : String(e), entidadId, esProveedor });
    return { adelantoAplicadoPorId: new Map(), incompleto: true };
  }
}

/** Monto ya aplicado (aplicación parcial) de cada nota con saldo vivo. null si no se pudo leer: el estado de cuenta se marca incompleto. */
async function cargarAplicadoDeNotas(notaIds: string[]): Promise<Map<string, number> | null> {
  if (notaIds.length === 0) return new Map();
  try {
    return await sumarAplicaciones(['nota_debito', 'nota_credito'], 'item_id', notaIds);
  } catch (e) {
    logger.warn({ evento: 'estado_cuenta.notas_aplicadas_incompleto', detalle: e instanceof Error ? e.message : String(e) });
    return null;
  }
}

/** Suma monto_usd de pago_aplicaciones de un tipo, agrupado por `columnaClave`,
 *  consultando por lotes de ids y paginando. Lanza si alguna consulta falla. */
async function sumarAplicaciones(
  tipos: readonly ('adelanto' | 'factura' | 'nota_debito' | 'nota_credito')[],
  columnaClave: 'item_id' | 'grupo_id',
  ids: string[]
): Promise<Map<string, number>> {
  const sumas = new Map<string, number>();
  for (const lote of trocear(ids)) {
    const filas = await leerPaginado<Record<string, string | number>>((desde, hasta) =>
      supabaseAdmin
        .from('pago_aplicaciones')
        .select(`id, ${columnaClave}, monto_usd`)
        .in('tipo', [...tipos])
        .eq('anulada', false)
        .in(columnaClave, lote)
        .order('id', { ascending: true })
        .range(desde, hasta)
    );
    for (const a of filas) {
      const clave = String(a[columnaClave]);
      sumas.set(clave, (sumas.get(clave) ?? 0) + Number(a.monto_usd));
    }
  }
  return sumas;
}
