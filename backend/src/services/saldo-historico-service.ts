import { supabaseAdmin } from '../config/supabase.js';
import { contextoGalponActual } from '../config/contexto-galpon.js';
import { ErrorLecturaBd, leerPaginado, trocear } from '../utils/paginacion.js';
import { MENSAJE_ERROR_GENERICO } from '../utils/errores-bd.js';
import { bancaPermitida, MENSAJE_SIN_ACCESO_BANCA, type BancasPermitidas } from '../utils/banca-acceso.js';
import { finDeDiaCaracas } from '../utils/equivalente-usd.js';
import { logger } from '../utils/logger.js';
import { idsProveedoresOcultos, peticionOcultaOcultos, sinProveedoresOcultos } from './proveedor-oculto.js';
import {
  calcularSaldoHistorico, type CuentaEntrada, type MovimientoSaldo, type TasaCaptura,
} from '../utils/saldo-historico.js';
import type { FiltroSaldoHistorico } from '../schemas/saldo-historico.js';
import type { SaldoHistorico } from '../../../shared/types/saldo-historico.js';

/**
 * GET /api/cochinito/saldo-historico (solo lectura). Contrato de respuesta: shared/types/saldo-historico.ts.
 *
 * Una sola pasada: se leen una vez todas las bancas, los movimientos vigentes hasta `hasta` de las cuentas pedidas
 * (paginados por 1000, ordenados por fecha e id) y, si hay cuentas en bolívares, las capturas de tasa del rango.
 * Los movimientos anteriores a `desde` alimentan el saldo de apertura; no hay consulta por cuenta ni por día.
 * Cuentas: sin `bancas` salen todas las que el usuario puede ver (sin archivadas salvo incluirArchivadas); con `bancas`,
 * las pedidas (404 si no existe, 403 si no tiene acceso a alguna).
 * Proveedores ocultos: como en los reportes, quien no es superadmin no ve esos movimientos; su serie puede diferir de
 * bancas.saldo y `diferenciaConSaldoActual` lo deja a la vista.
 */

export interface FalloSaldoHistorico { error: string; codigo: 403 | 404 | 500 }
export type PermitidasOPromesa = BancasPermitidas | PromiseLike<BancasPermitidas>;

type Fila = Record<string, unknown>;
const FUENTES_TASA = ['Binance', 'BCV'];
const MS_POR_DIA = 86_400_000;
const COLUMNAS_MOVIMIENTO =
  'id, tipo, monto, monto_destino, fecha, banca_origen_id, banca_destino_id, anulado, mesa_estado, mesa_monto_cobrado';

/** Ids por consulta .or(): con 2 columnas y UUID de 36 caracteres, 80 ids son ~6 KB de URL. */
const IDS_POR_URL = 80;
/** Vida de una respuesta en caché; un movimiento nuevo puede tardar hasta esto en verse en la serie. */
const TTL_CACHE_MS = 30_000;
const MAX_ENTRADAS_CACHE = 200;

const aNumeroONull = (v: unknown): number | null => (v != null ? Number(v) : null);

function aCuenta(r: Fila): CuentaEntrada {
  return { id: r.id as string, nombre: r.nombre as string, moneda: r.moneda as string, archivada: Boolean(r.archivada), saldoActual: Number(r.saldo ?? 0) };
}

function aMovimiento(r: Fila): MovimientoSaldo {
  return {
    id: r.id as string,
    tipo: r.tipo as MovimientoSaldo['tipo'],
    monto: Number(r.monto),
    montoDestino: aNumeroONull(r.monto_destino),
    fecha: String(r.fecha),
    bancaOrigenId: (r.banca_origen_id as string) ?? null,
    bancaDestinoId: (r.banca_destino_id as string) ?? null,
    anulado: Boolean(r.anulado),
    mesaEstado: (r.mesa_estado as MovimientoSaldo['mesaEstado']) ?? null,
    mesaMontoCobrado: aNumeroONull(r.mesa_monto_cobrado),
  };
}

function falloDeLectura(e: unknown): FalloSaldoHistorico {
  const error = e instanceof ErrorLecturaBd ? e : null;
  logger.error({ evento: 'saldo_historico_error', codigoBd: error?.code, mensaje: e instanceof Error ? e.message : String(e) });
  return { error: MENSAJE_ERROR_GENERICO, codigo: 500 };
}

/** Decide qué cuentas entran: las pedidas (validadas) o todas las visibles. */
function elegirCuentas(
  todas: readonly CuentaEntrada[], f: FiltroSaldoHistorico, permitidas: BancasPermitidas,
): { cuentas: CuentaEntrada[] } | FalloSaldoHistorico {
  if (f.bancas.length === 0) {
    return { cuentas: todas.filter(c => bancaPermitida(permitidas, c.id) && (f.incluirArchivadas || !c.archivada)) };
  }
  const porId = new Map(todas.map(c => [c.id, c]));
  if (f.bancas.some(id => !porId.has(id))) return { error: 'Cuenta no encontrada.', codigo: 404 };
  if (f.bancas.some(id => !bancaPermitida(permitidas, id))) return { error: MENSAJE_SIN_ACCESO_BANCA, codigo: 403 };
  return { cuentas: f.bancas.map(id => porId.get(id) as CuentaEntrada) };
}

async function leerTrozo(ocultos: string[], hasta: string, ids: readonly string[] | null): Promise<Fila[]> {
  const lista = ids?.join(',');
  return leerPaginado<Fila>((d, h) => {
    let q = sinProveedoresOcultos(supabaseAdmin.from('movimientos').select(COLUMNAS_MOVIMIENTO), ocultos, 'proveedor_id')
      .eq('anulado', false)
      .lte('fecha', hasta);
    if (lista) q = q.or(`banca_origen_id.in.(${lista}),banca_destino_id.in.(${lista})`);
    return q.order('fecha').order('id').range(d, h);
  });
}

async function leerMovimientos(ids: readonly string[], todas: boolean, hasta: string): Promise<MovimientoSaldo[]> {
  const ocultos = await idsProveedoresOcultos();
  // Todas las cuentas: sin filtro. Si no, trozos de IDS_POR_URL ids (URL corta); una transferencia entre trozos llega
  // dos veces y se deduplica por id.
  const trozos = todas ? [null] : trocear(ids, IDS_POR_URL);
  const filas = (await Promise.all(trozos.map(t => leerTrozo(ocultos, hasta, t)))).flat();
  const unicas = new Map(filas.map(r => [r.id as string, r]));
  return [...unicas.values()].map(aMovimiento);
}

function aCapturas(data: unknown): TasaCaptura[] {
  const filas = Array.isArray(data) ? (data as Fila[]) : [];
  return filas.map(r => ({ tasa: Number(r.tasa), fecha: String(r.fecha ?? ''), fuente: r.fuente as string | undefined }));
}

/** Capturas USD->VES del día anterior a `desde` hasta el fin de `hasta`, más la última anterior de cada fuente. */
async function leerTasas(desde: string, hasta: string): Promise<{ capturas: TasaCaptura[]; fallo: boolean }> {
  const inicio = new Date(finDeDiaCaracas(desde) - 2 * MS_POR_DIA + 1).toISOString();
  const fin = new Date(finDeDiaCaracas(hasta)).toISOString();
  const base = (fuente: string) => supabaseAdmin.from('tasas_cambio').select('tasa, fecha, fuente')
    .eq('moneda_origen', 'USD').eq('moneda_destino', 'VES').eq('fuente', fuente);
  try {
    const lecturas = FUENTES_TASA.map(async fuente => {
      const [rango, previa] = await Promise.all([
        leerPaginado<Fila>((d, h) => base(fuente).gte('fecha', inicio).lte('fecha', fin).order('fecha').order('id').range(d, h)),
        base(fuente).lt('fecha', inicio).order('fecha', { ascending: false }).limit(1),
      ]);
      return [...aCapturas(rango), ...aCapturas(previa.data)];
    });
    return { capturas: (await Promise.all(lecturas)).flat(), fallo: false };
  } catch (e) {
    // Sin tasas el saldo en USD de las cuentas en Bs queda en null (nunca se inventa una tasa) y la respuesta lo avisa.
    logger.warn({ evento: 'saldo_historico_sin_tasas', mensaje: e instanceof Error ? e.message : String(e) });
    return { capturas: [], fallo: true };
  }
}

type Resultado = { saldoHistorico: SaldoHistorico } | FalloSaldoHistorico;

const cache = new Map<string, { vence: number; valor: { saldoHistorico: SaldoHistorico } }>();

/** Vacía la caché (pruebas). */
export function limpiarCacheSaldoHistorico(): void { cache.clear(); }

/** La clave incluye usuario, cuentas visibles, si oculta movimientos y todos los parámetros: nunca se mezclan usuarios. */
function claveCache(usuarioId: string, permitidas: BancasPermitidas, oculta: boolean, f: FiltroSaldoHistorico): string {
  const visibles = permitidas === null ? '*' : [...permitidas].sort().join(',');
  return JSON.stringify([contextoGalponActual()?.id, usuarioId, visibles, oculta, f.desde, f.hasta, [...f.bancas].sort(), f.incluirArchivadas, f.puntos ?? null]);
}

function guardarEnCache(clave: string, valor: { saldoHistorico: SaldoHistorico }): void {
  if (cache.size >= MAX_ENTRADAS_CACHE) cache.delete(cache.keys().next().value as string);
  cache.set(clave, { vence: Date.now() + TTL_CACHE_MS, valor });
}

async function calcular(f: FiltroSaldoHistorico, cuentas: CuentaEntrada[], totalBancas: number, oculta: boolean): Promise<{ saldoHistorico: SaldoHistorico }> {
  const base = { desde: f.desde, hasta: f.hasta, cuentas, ocultaMovimientos: oculta, puntos: f.puntos };
  if (cuentas.length === 0) return { saldoHistorico: calcularSaldoHistorico({ ...base, movimientos: [], tasas: [] }) };
  const hayBs = cuentas.some(c => c.moneda === 'VES');
  const [movimientos, tasas] = await Promise.all([
    leerMovimientos(cuentas.map(c => c.id), cuentas.length === totalBancas, f.hasta),
    hayBs ? leerTasas(f.desde, f.hasta) : Promise.resolve({ capturas: [] as TasaCaptura[], fallo: false }),
  ]);
  // Faltó la lectura: falló, o no hay ninguna captura válida para convertir las cuentas en bolívares.
  const tasasNoDisponibles = hayBs && (tasas.fallo || tasas.capturas.length === 0);
  return { saldoHistorico: calcularSaldoHistorico({ ...base, movimientos, tasas: tasas.capturas, tasasNoDisponibles }) };
}

/** `usuarioId` activa la caché de ~30 s (sin él no se guarda nada). */
export async function obtenerSaldoHistorico(
  filtro: FiltroSaldoHistorico, permitidasOPromesa: PermitidasOPromesa, usuarioId?: string,
): Promise<Resultado> {
  try {
    const oculta = peticionOcultaOcultos();
    const permitidas = await permitidasOPromesa;
    const clave = usuarioId ? claveCache(usuarioId, permitidas, oculta, filtro) : null;
    const guardado = clave ? cache.get(clave) : undefined;
    if (guardado && guardado.vence > Date.now()) return guardado.valor;
    const bancas = await leerPaginado<Fila>((d, h) =>
      supabaseAdmin.from('bancas').select('id, nombre, moneda, saldo, archivada').order('nombre').order('id').range(d, h));
    const eleccion = elegirCuentas(bancas.map(aCuenta), filtro, permitidas);
    if ('error' in eleccion) return eleccion;
    const r = await calcular(filtro, eleccion.cuentas, bancas.length, oculta);
    if (clave) guardarEnCache(clave, r);
    return r;
  } catch (e) {
    return falloDeLectura(e);
  }
}
