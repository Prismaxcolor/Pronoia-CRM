import { supabaseAdmin } from '../config/supabase.js';
import { esObjetoInexistente } from '../utils/migracion-pendiente.js';
import type { AsignacionPrevia, FuenteMotor, MovimientoMotor } from '../utils/entidades-motor.js';
import { falloBd, type CatalogoCargado, type FalloEntidades } from './entidades-wallet-datos.js';

/**
 * Arma lo que el motor necesita de cada movimiento: el trabajador de nómina (si es el pago de uno), el dueño de las
 * cuentas, la asignación que ya tiene y la de su movimiento padre (si es una comisión). Solo lee.
 */

export type FilaMovimiento = Record<string, unknown>;

/** Tamaño de los trozos de ids por consulta (los ids van en la URL de PostgREST). */
const TROZO_IDS = 100;

export function enTrozos<T>(lista: readonly T[], tamano = TROZO_IDS): T[][] {
  const trozos: T[][] = [];
  for (let i = 0; i < lista.length; i += tamano) trozos.push(lista.slice(i, i + tamano));
  return trozos;
}

type Fila = Record<string, unknown>;

/** Lee `tabla` filtrando `columna in ids` por trozos. Una tabla inexistente (módulo sin migrar) cuenta como vacía. */
async function leerPorIds(tabla: string, columnas: string, columna: string, ids: readonly string[]): Promise<Fila[] | FalloEntidades> {
  const salida: Fila[] = [];
  for (const trozo of enTrozos(ids)) {
    const { data, error } = await supabaseAdmin.from(tabla).select(columnas).in(columna, trozo);
    if (error) {
      if (esObjetoInexistente(error) && tabla.startsWith('nomina_')) return [];
      return falloBd(error, `leer_${tabla}`);
    }
    salida.push(...((data as unknown as Fila[] | null) ?? []));
  }
  return salida;
}

const esFalloLista = (x: Fila[] | FalloEntidades): x is FalloEntidades => !Array.isArray(x);

/** movimiento_id -> trabajador_id, para los pagos de nómina de UN trabajador (los de toda la nómina no tienen uno). */
export async function trabajadoresPorMovimiento(ids: readonly string[]): Promise<Map<string, string> | FalloEntidades> {
  const pagos = await leerPorIds('nomina_pagos', 'movimiento_id, linea_id', 'movimiento_id', ids);
  const prestamos = await leerPorIds('nomina_prestamo_pagos', 'movimiento_id, prestamo_id', 'movimiento_id', ids);
  if (esFalloLista(pagos)) return pagos;
  if (esFalloLista(prestamos)) return prestamos;
  const lineaIds = [...new Set(pagos.map(p => p.linea_id).filter((x): x is string => typeof x === 'string'))];
  const prestamoIds = [...new Set(prestamos.map(p => p.prestamo_id).filter((x): x is string => typeof x === 'string'))];
  const lineas = await leerPorIds('nomina_lineas', 'id, trabajador_id', 'id', lineaIds);
  const prest = await leerPorIds('nomina_prestamos', 'id, trabajador_id', 'id', prestamoIds);
  if (esFalloLista(lineas)) return lineas;
  if (esFalloLista(prest)) return prest;
  const trabDeLinea = new Map(lineas.map(l => [l.id as string, l.trabajador_id as string | null] as const));
  const trabDePrestamo = new Map(prest.map(p => [p.id as string, p.trabajador_id as string | null] as const));
  const salida = new Map<string, string>();
  for (const p of pagos) {
    const t = typeof p.linea_id === 'string' ? trabDeLinea.get(p.linea_id) : null;
    if (t) salida.set(p.movimiento_id as string, t);
  }
  for (const p of prestamos) {
    const t = typeof p.prestamo_id === 'string' ? trabDePrestamo.get(p.prestamo_id) : null;
    if (t) salida.set(p.movimiento_id as string, t);
  }
  return salida;
}

/** movimiento_id -> asignación PRINCIPAL que ya tiene (para respetar lo confirmado y heredar en comisiones). */
export async function principalesPorMovimiento(ids: readonly string[]): Promise<Map<string, AsignacionPrevia> | FalloEntidades> {
  const filas = await leerPorIds('movimiento_entidades', 'movimiento_id, entidad_id, estado, fuente, puntaje, rol', 'movimiento_id', ids);
  if (esFalloLista(filas)) return filas;
  return new Map(filas.filter(f => f.rol === 'principal').map(f => [f.movimiento_id as string, {
    entidadId: (f.entidad_id as string | null) ?? null,
    estado: f.estado as AsignacionPrevia['estado'],
    puntaje: f.puntaje === null || f.puntaje === undefined ? null : Number(f.puntaje),
    fuente: f.fuente as FuenteMotor,
  }] as const));
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function aMotor(m: FilaMovimiento, ctx: {
  trabajadores: ReadonlyMap<string, string>; principales: ReadonlyMap<string, AsignacionPrevia>; cat: CatalogoCargado;
}): MovimientoMotor {
  const id = m.id as string;
  const padreId = texto(m.comision_de_id) ?? texto(m.mesa_comision_de_id);
  const origen = texto(m.banca_origen_id);
  const destino = texto(m.banca_destino_id);
  return {
    tipo: m.tipo as string,
    descripcion: texto(m.descripcion),
    categoriaId: texto(m.categoria_id),
    bancaOrigenId: origen,
    bancaDestinoId: destino,
    proveedorId: texto(m.proveedor_id),
    clienteId: texto(m.cliente_id),
    mesaCambistaId: texto(m.mesa_cambista_id),
    trabajadorId: ctx.trabajadores.get(id) ?? null,
    comisionDeId: padreId,
    asignacionPadre: padreId ? ctx.principales.get(padreId) ?? null : null,
    duenoOrigenEntidadId: origen ? ctx.cat.duenos.get(origen) ?? null : null,
    duenoDestinoEntidadId: destino ? ctx.cat.duenos.get(destino) ?? null : null,
    anulado: m.anulado === true,
    asignacionActual: ctx.principales.get(id) ?? null,
  };
}

/** Convierte filas de `movimientos` en entradas del motor (id -> entrada). */
export async function prepararMovimientosMotor(cat: CatalogoCargado, filas: readonly FilaMovimiento[]): Promise<Map<string, MovimientoMotor> | FalloEntidades> {
  const ids = filas.map(f => f.id as string);
  const padres = filas.map(f => texto(f.comision_de_id) ?? texto(f.mesa_comision_de_id)).filter((x): x is string => x !== null);
  const [trabajadores, principales] = await Promise.all([trabajadoresPorMovimiento(ids), principalesPorMovimiento([...new Set([...ids, ...padres])])]);
  if (!(trabajadores instanceof Map)) return trabajadores;
  if (!(principales instanceof Map)) return principales;
  return new Map(filas.map(f => [f.id as string, aMotor(f, { trabajadores, principales, cat })] as const));
}

export type ConPadre<T> = T & { proveedor_padre_id: string | null; padre_no_verificable: boolean };

const idPadre = (f: object): string | null => {
  const r = f as Record<string, unknown>;
  return texto(r.comision_de_id) ?? texto(r.mesa_comision_de_id);
};

/**
 * Agrega a cada fila el proveedor de su movimiento padre (si es una comisión), para ocultar los hijos de un
 * movimiento de proveedor oculto aunque el hijo no tenga proveedor propio. Si el padre no se puede leer, el hijo
 * queda marcado `padre_no_verificable` (se oculta: falla cerrado).
 */
export async function conProveedorDelPadre<T extends object>(filas: readonly T[]): Promise<Array<ConPadre<T>>> {
  const padres = [...new Set(filas.map(idPadre).filter((x): x is string => x !== null))];
  const proveedores = new Map<string, string | null>();
  let falla = false;
  for (const trozo of enTrozos(padres)) {
    const { data, error } = await supabaseAdmin.from('movimientos').select('id, proveedor_id').in('id', trozo);
    if (error) { falla = true; break; }
    for (const p of (data as Array<{ id: string; proveedor_id: string | null }> | null) ?? []) proveedores.set(p.id, p.proveedor_id ?? null);
  }
  return filas.map(f => {
    const padre = idPadre(f);
    return { ...f, proveedor_padre_id: padre ? proveedores.get(padre) ?? null : null, padre_no_verificable: padre !== null && (falla || !proveedores.has(padre)) };
  });
}

/** Ids de las cuentas (origen y destino) de varios movimientos; lanza si la base falla (quien llama debe fallar cerrado). */
export async function idsBancasDeMovimientos(ids: readonly string[]): Promise<string[]> {
  const salida = new Set<string>();
  for (const trozo of enTrozos(ids)) {
    const { data, error } = await supabaseAdmin.from('movimientos').select('banca_origen_id, banca_destino_id').in('id', trozo);
    if (error) throw new Error(error.message);
    for (const f of (data as Array<{ banca_origen_id: string | null; banca_destino_id: string | null }> | null) ?? []) {
      if (f.banca_origen_id) salida.add(f.banca_origen_id);
      if (f.banca_destino_id) salida.add(f.banca_destino_id);
    }
  }
  return [...salida];
}
