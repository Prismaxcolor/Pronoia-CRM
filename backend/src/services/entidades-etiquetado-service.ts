import { supabaseAdmin } from '../config/supabase.js';
import { logger } from '../utils/logger.js';
import { bancaPermitida } from '../utils/banca-acceso.js';
import { accesoBancas, bancasPermitidas } from './banca-acceso-service.js';
import {
  construirCatalogo, estadoDeAsignacionAutomatica, proponerEntidades,
  type Candidato, type MovimientoMotor, type Propuesta,
} from '../utils/entidades-motor.js';
import { movimientoEsVisible, NOMBRE_NO_APLICA, puedeAdministrarCatalogo, type Actor, type NivelVisibilidad } from '../utils/entidades-acceso.js';
import { aplicarAprendizaje } from './entidades-aprendizaje-service.js';
import { conProveedorDelPadre, prepararMovimientosMotor, type FilaMovimiento } from './entidades-etiquetado-contexto.js';
import {
  cargarCatalogo, entidadesParaMotor, esFallo, falloBd, type CatalogoCargado, type FalloEntidades,
} from './entidades-wallet-datos.js';
import { calcularVisibilidades, leerAsignaciones, nombreParaActor, type AsignacionApi } from './entidades-wallet-service.js';
import type { AsignarEntidadesInput, BorradorSugerencia, FiltroCola } from '../schemas/entidades-wallet.js';

/**
 * Asignar, quitar, bandeja "Sin identificar", sugerencias y reevaluación. Espejo de shared/types/entidades-wallet.ts.
 * Solo clasifica: jamás toca montos, saldos, categorías, proveedor/cliente ni nada de `movimientos`.
 */

export interface SugerenciaApi { entidadId: string | null; nombre: string; puntaje: number; motivo: string }

export interface ItemColaApi {
  movimiento: {
    id: string; tipo: string; monto: number; moneda: string; descripcion: string; fecha: string;
    categoriaId: string | null; bancaOrigenId: string; bancaDestinoId: string | null;
  };
  motivo: 'sin_senal' | 'ambigua' | 'confianza_media';
  estado: 'pendiente' | 'pospuesta' | 'resuelta';
  sugerencias: SugerenciaApi[];
  creadoEn: string;
}

const NO_ENCONTRADO: FalloEntidades = { error: 'Movimiento no encontrado.', codigo: 404 };
const ENTIDAD_NO_ENCONTRADA: FalloEntidades = { error: 'Persona o entidad no encontrada.', codigo: 404 };
const ANULADO: FalloEntidades = { error: 'No se puede etiquetar un movimiento anulado.', codigo: 409 };
/** Tope de filas de la bandeja que se leen para filtrar por permisos (la bandeja ronda los cientos). */
const LIMITE_COLA_LEIDA = 2000;
const MAX_SUGERENCIAS_COLA = 3;
const DECIMALES_PUNTAJE = 1000;

const redondear = (n: number): number => Math.round(n * DECIMALES_PUNTAJE) / DECIMALES_PUNTAJE;

async function leerMovimiento(id: string): Promise<FilaMovimiento | null | FalloEntidades> {
  const { data, error } = await supabaseAdmin.from('movimientos').select('*').eq('id', id).maybeSingle();
  if (error) return falloBd(error, 'leer_movimiento');
  return (data as FilaMovimiento | null) ?? null;
}

interface ParametrosRpc {
  movimientoId: string; modo: 'manual' | 'automatica' | 'quitar'; principal: string | null; secundaria: string | null; noAplica: boolean;
  fuente: string; puntaje: number | null; reglaId: string | null; fuenteSec: string | null; puntajeSec: number | null;
  usuarioId: string | null; detalle: Record<string, unknown>;
}

async function aplicarRpc(p: ParametrosRpc): Promise<{ cambio: boolean; omitido: boolean } | FalloEntidades> {
  const { data, error } = await supabaseAdmin.rpc('etiquetado_aplicar', {
    p_movimiento_id: p.movimientoId, p_modo: p.modo, p_principal: p.principal, p_secundaria: p.secundaria, p_no_aplica: p.noAplica,
    p_fuente: p.fuente, p_puntaje: p.puntaje, p_regla_id: p.reglaId, p_fuente_sec: p.fuenteSec, p_puntaje_sec: p.puntajeSec,
    p_usuario: p.usuarioId, p_detalle: p.detalle,
  });
  if (error) return falloBd(error, 'etiquetado_aplicar');
  const r = (data ?? {}) as { cambio?: boolean; omitido?: boolean };
  return { cambio: r.cambio === true, omitido: r.omitido === true };
}

/** true si el movimiento (o el padre de una comisión) es de un proveedor oculto para esta petición: se trata como inexistente. */
async function esOcultoPorProveedor(cat: CatalogoCargado, fila: FilaMovimiento): Promise<boolean> {
  const [conPadre] = await conProveedorDelPadre([fila]);
  return !movimientoEsVisible(conPadre as { proveedor_id?: string | null }, null, cat.ocultos);
}

function entidadElegidaValida(cat: CatalogoCargado, niveles: ReadonlyMap<string, NivelVisibilidad>, id: string): boolean {
  const fila = cat.filas.find(f => f.id === id);
  return !!fila && fila.activo && niveles.get(id) === 'visible';
}

// ---------------------------------------------------------------------------
// Asignar / quitar (decisión humana)
// ---------------------------------------------------------------------------

/** Propone como si el movimiento no tuviera asignación, para saber qué reglas influyeron antes de la decisión. */
function propuestaPrevia(cat: CatalogoCargado, motor: MovimientoMotor | undefined): Propuesta | null {
  return motor ? proponerEntidades({ ...motor, asignacionActual: null }, cat.motor) : null;
}

/** Mueve a las comisiones del movimiento la persona recién decidida. Best-effort: nunca falla la asignación. */
async function propagarAComisiones(actor: Actor, movimientoId: string): Promise<void> {
  try {
    const { data } = await supabaseAdmin.from('movimientos').select('id').or(`comision_de_id.eq.${movimientoId},mesa_comision_de_id.eq.${movimientoId}`).limit(20);
    const ids = ((data as Array<{ id: string }> | null) ?? []).map(h => h.id);
    if (ids.length > 0) await reevaluarMovimientos(actor, ids);
  } catch (e) {
    logger.warn({ evento: 'entidades_propagar_comisiones_fallido', movimientoId, mensaje: e instanceof Error ? e.message : String(e) });
  }
}

const PERSONA_PREVIA_NO_VISIBLE: FalloEntidades = { error: 'No se puede cambiar la persona de este movimiento.', codigo: 409 };

/**
 * ¿El movimiento ya tiene una persona que este actor NO puede ver (entidad oculta o desconocida)? Para él figura como «Sin identificar»:
 * no debe poder sobrescribirla ni quitarla sin saberlo. La respuesta es genérica y no revela quién es.
 */
async function personaPreviaNoVisible(cat: CatalogoCargado, actor: Actor, movimientoId: string): Promise<boolean | FalloEntidades> {
  const { data, error } = await supabaseAdmin.from('movimiento_entidades').select('entidad_id').eq('movimiento_id', movimientoId);
  if (error) return falloBd(error, 'persona_previa');
  const niveles = calcularVisibilidades(cat, actor);
  return ((data as Array<{ entidad_id: string | null }> | null) ?? []).some(a => a.entidad_id !== null && (niveles.get(a.entidad_id) ?? 'oculta') === 'oculta');
}

export async function asignarEntidades(
  actor: Actor, movimientoId: string, input: AsignarEntidadesInput
): Promise<{ ok: true; cambio: boolean; asignaciones: AsignacionApi[] } | FalloEntidades> {
  const cat = await cargarCatalogo();
  if (esFallo(cat)) return cat;
  const fila = await leerMovimiento(movimientoId);
  if (esFallo(fila)) return fila;
  if (!fila || (await esOcultoPorProveedor(cat, fila))) return NO_ENCONTRADO;
  if (fila.anulado === true) return ANULADO;
  const previa = await personaPreviaNoVisible(cat, actor, movimientoId);
  if (previa !== false) return previa === true ? PERSONA_PREVIA_NO_VISIBLE : previa;
  const noAplica = 'noAplica' in input.principal;
  const principal = 'entidadId' in input.principal ? input.principal.entidadId : null;
  const secundaria = input.secundaria?.entidadId ?? null;
  const niveles = calcularVisibilidades(cat, actor);
  if ([principal, secundaria].some(id => id !== null && !entidadElegidaValida(cat, niveles, id))) return ENTIDAD_NO_ENCONTRADA;
  const motores = await prepararMovimientosMotor(cat, [fila]);
  if (esFallo(motores)) return motores;
  const motor = motores.get(movimientoId);
  const propuesta = propuestaPrevia(cat, motor);
  const r = await aplicarRpc({
    movimientoId, modo: 'manual', principal, secundaria, noAplica, fuente: 'manual', puntaje: null, reglaId: null,
    fuenteSec: 'manual', puntajeSec: null, usuarioId: actor.userId, detalle: { origen_peticion: 'asignar' },
  });
  if (esFallo(r)) return r;
  if (r.cambio) {
    await aplicarAprendizaje({
      userId: actor.userId, movimiento: { descripcion: motor?.descripcion ?? null, categoriaId: motor?.categoriaId ?? null, anulado: false },
      entidadId: principal, propuesta, reglas: cat.reglas,
    });
    await propagarAComisiones(actor, movimientoId);
  }
  const leidas = await leerAsignaciones(actor, [movimientoId]);
  return esFallo(leidas) ? leidas : { ok: true, cambio: r.cambio, asignaciones: leidas.asignaciones };
}

/** Deja el movimiento sin persona: borra su asignación y lo vuelve a poner en "Sin identificar". */
export async function quitarEntidades(actor: Actor, movimientoId: string): Promise<{ ok: true; cambio: boolean } | FalloEntidades> {
  const cat = await cargarCatalogo();
  if (esFallo(cat)) return cat;
  const fila = await leerMovimiento(movimientoId);
  if (esFallo(fila)) return fila;
  if (!fila || (await esOcultoPorProveedor(cat, fila))) return NO_ENCONTRADO;
  if (fila.anulado === true) return ANULADO;
  const previa = await personaPreviaNoVisible(cat, actor, movimientoId);
  if (previa !== false) return previa === true ? PERSONA_PREVIA_NO_VISIBLE : previa;
  const r = await aplicarRpc({
    movimientoId, modo: 'quitar', principal: null, secundaria: null, noAplica: false, fuente: 'manual', puntaje: null, reglaId: null,
    fuenteSec: null, puntajeSec: null, usuarioId: actor.userId, detalle: { origen_peticion: 'quitar' },
  });
  return esFallo(r) ? r : { ok: true, cambio: r.cambio };
}

// ---------------------------------------------------------------------------
// Bandeja "Sin identificar"
// ---------------------------------------------------------------------------

type FilaCola = {
  movimiento_id: string; estado: ItemColaApi['estado']; motivo: ItemColaApi['motivo'];
  sugerencias: unknown; creado_en: string; movimiento: Record<string, unknown> | null;
};
type SugerenciaGuardada = { entidadId: string | null; puntaje: number; motivo: string };

function leerSugerenciasGuardadas(crudo: unknown): SugerenciaGuardada[] {
  if (!Array.isArray(crudo)) return [];
  return crudo.filter((s): s is SugerenciaGuardada =>
    typeof s === 'object' && s !== null && typeof (s as SugerenciaGuardada).puntaje === 'number' && typeof (s as SugerenciaGuardada).motivo === 'string');
}

/** Sugerencias visibles para el actor: sin entidades ocultas ni sin permiso; "No aplica" siempre se puede. */
function sugerenciasParaActor(cat: CatalogoCargado, niveles: ReadonlyMap<string, NivelVisibilidad>, lista: readonly SugerenciaGuardada[]): SugerenciaApi[] {
  const porId = new Map(cat.filas.map(f => [f.id, f] as const));
  const salida: SugerenciaApi[] = [];
  for (const s of lista) {
    if (s.entidadId === null) { salida.push({ entidadId: null, nombre: NOMBRE_NO_APLICA, puntaje: s.puntaje, motivo: s.motivo }); continue; }
    const fila = porId.get(s.entidadId);
    if (!fila || !fila.activo || niveles.get(fila.id) !== 'visible') continue;
    salida.push({ entidadId: fila.id, nombre: nombreParaActor(fila, cat.fichas.get(fila.id) ?? { proveedor: [], cliente: [], cambista: [], trabajador: [], vehiculo: [] }, 'visible') ?? '', puntaje: s.puntaje, motivo: s.motivo });
  }
  return salida.slice(0, MAX_SUGERENCIAS_COLA);
}

function aItemCola(f: FilaCola, sugerencias: SugerenciaApi[]): ItemColaApi {
  const m = f.movimiento as Record<string, unknown>;
  return {
    movimiento: {
      id: m.id as string, tipo: m.tipo as string, monto: Number(m.monto), moneda: m.moneda as string,
      descripcion: (m.descripcion as string | null) ?? '', fecha: m.fecha as string, categoriaId: (m.categoria_id as string | null) ?? null,
      bancaOrigenId: m.banca_origen_id as string, bancaDestinoId: (m.banca_destino_id as string | null) ?? null,
    },
    motivo: f.motivo, estado: f.estado, sugerencias, creadoEn: f.creado_en,
  };
}

const COLUMNAS_MOVIMIENTO_COLA = 'id, tipo, monto, moneda, descripcion, fecha, categoria_id, banca_origen_id, banca_destino_id, proveedor_id, comision_de_id, mesa_comision_de_id, anulado';

export async function listarCola(actor: Actor, filtro: FiltroCola) {
  const estados = filtro.incluirPospuestas ? ['pendiente', 'pospuesta'] : ['pendiente'];
  const [cat, filas, permitidas] = await Promise.all([
    cargarCatalogo(),
    supabaseAdmin.from('etiquetado_cola').select(`movimiento_id, estado, motivo, sugerencias, creado_en, movimiento:movimientos(${COLUMNAS_MOVIMIENTO_COLA})`)
      .in('estado', estados).order('creado_en', { ascending: false }).limit(LIMITE_COLA_LEIDA),
    bancasPermitidas(actor.userId, actor.rol),
  ]);
  if (esFallo(cat)) return cat;
  if (filas.error) return falloBd(filas.error, 'cola_leer');
  const niveles = calcularVisibilidades(cat, actor);
  const crudas = (filas.data as unknown as FilaCola[] | null) ?? [];
  // Los hijos (comisiones) de un movimiento de proveedor oculto también se ocultan: se mira el proveedor del padre.
  const conPadre = await conProveedorDelPadre(crudas.map(f => f.movimiento ?? {}));
  const visibles = crudas.map((f, i) => ({ ...f, movimiento: f.movimiento ? conPadre[i] : null }))
    .filter(f => f.movimiento && f.movimiento.anulado !== true && (!filtro.motivo || f.motivo === filtro.motivo)
      && movimientoEsVisible(f.movimiento, permitidas, cat.ocultos))
    .sort((a, b) => String(b.movimiento?.fecha).localeCompare(String(a.movimiento?.fecha)) || b.creado_en.localeCompare(a.creado_en));
  const pagina = visibles.slice(filtro.desplazamiento, filtro.desplazamiento + filtro.limite);
  return {
    items: pagina.map(f => {
      const guardadas = leerSugerenciasGuardadas(f.sugerencias);
      const visibles = sugerenciasParaActor(cat, niveles, guardadas);
      // Si se descartó alguna sugerencia por privacidad, el motivo ("ambigua"...) podría delatarla: se degrada a uno genérico.
      const recortada = guardadas.slice(0, MAX_SUGERENCIAS_COLA).some(g => g.entidadId !== null && !visibles.some(v => v.entidadId === g.entidadId));
      return aItemCola({ ...f, motivo: recortada ? 'sin_senal' : f.motivo }, visibles);
    }),
    total: visibles.length, limite: filtro.limite, desplazamiento: filtro.desplazamiento,
  };
}

/** Pospone una tarjeta de la bandeja ("Saltar por ahora"). No la resuelve ni cambia la asignación. */
export async function posponerCola(actor: Actor, movimientoId: string): Promise<{ ok: true } | FalloEntidades> {
  const cat = await cargarCatalogo();
  if (esFallo(cat)) return cat;
  const fila = await leerMovimiento(movimientoId);
  if (esFallo(fila)) return fila;
  if (!fila || (await esOcultoPorProveedor(cat, fila))) return NO_ENCONTRADO;
  const { data, error } = await supabaseAdmin.from('etiquetado_cola').update({ estado: 'pospuesta' }).eq('movimiento_id', movimientoId).in('estado', ['pendiente', 'pospuesta']).select('movimiento_id');
  if (error) return falloBd(error, 'cola_posponer');
  return (data?.length ?? 0) > 0 ? { ok: true } : { error: 'Ese movimiento no está pendiente en la bandeja.', codigo: 404 };
}

// ---------------------------------------------------------------------------
// Sugerencias para un borrador (formulario "+")
// ---------------------------------------------------------------------------

function candidatoASugerencia(c: Candidato, cat: CatalogoCargado, niveles: ReadonlyMap<string, NivelVisibilidad>): SugerenciaApi | null {
  return sugerenciasParaActor(cat, niveles, [{ entidadId: c.entidadId, puntaje: redondear(c.puntaje), motivo: c.motivo }])[0] ?? null;
}

export async function sugerirParaBorrador(actor: Actor, b: BorradorSugerencia) {
  const [cat, permitidas] = await Promise.all([cargarCatalogo(), bancasPermitidas(actor.userId, actor.rol)]);
  if (esFallo(cat)) return cat;
  // El motor corre SOLO con lo que este actor puede ver: así ni las sugerencias, ni la ambigüedad, ni los nombres
  // "no reconocidos" delatan una entidad oculta o de nómina.
  const niveles = calcularVisibilidades(cat, actor);
  const visibles = cat.filas.filter(f => niveles.get(f.id) === 'visible');
  const idsVisibles = new Set(visibles.map(f => f.id));
  const motorVisible = construirCatalogo(entidadesParaMotor(visibles, cat.fichas), cat.reglas.filter(r => r.entidadId === null || idsVisibles.has(r.entidadId)));
  const cuenta = (id: string | undefined): string | null => (id && bancaPermitida(permitidas, id) ? id : null);
  const dueno = (banca: string | null): string | null => {
    const d = banca ? cat.duenos.get(banca) ?? null : null;
    return d && idsVisibles.has(d) ? d : null;
  };
  const origen = cuenta(b.bancaOrigenId);
  const destino = cuenta(b.bancaDestinoId);
  const mov: MovimientoMotor = {
    tipo: b.tipo, descripcion: b.descripcion, beneficiario: b.beneficiario ?? null, categoriaId: b.categoriaId ?? null,
    bancaOrigenId: origen, bancaDestinoId: destino, proveedorId: b.proveedorId ?? null, clienteId: b.clienteId ?? null,
    mesaCambistaId: b.mesaCambistaId ?? null, duenoOrigenEntidadId: dueno(origen), duenoDestinoEntidadId: dueno(destino),
  };
  const propuesta = proponerEntidades(mov, motorVisible);
  const sugerencias = propuesta.candidatos.map(c => candidatoASugerencia(c, cat, niveles)).filter((s): s is SugerenciaApi => s !== null);
  const principalVisible = propuesta.principal && sugerencias.some(s => s.entidadId === propuesta.principal?.entidadId);
  const decision = propuesta.decision === 'omitir' || !principalVisible ? 'preguntar' : propuesta.decision;
  // Solo quien administra el catálogo puede agregar personas: a los demás no se les devuelve qué nombres "faltan".
  const nombresNoReconocidos = puedeAdministrarCatalogo(actor.rol) ? propuesta.nombresNoReconocidos : [];
  return { decision, sugerencias, nombresNoReconocidos };
}

// ---------------------------------------------------------------------------
// Reevaluación por lotes (motor)
// ---------------------------------------------------------------------------

export interface ResultadoReevaluacionApi { asignadas: number; sugeridas: number; preguntar: number; omitidas: number; fallidas: number }

const sinResultado = (): ResultadoReevaluacionApi => ({ asignadas: 0, sugeridas: 0, preguntar: 0, omitidas: 0, fallidas: 0 });

function sugerenciasGuardables(p: Propuesta): SugerenciaGuardada[] {
  return p.candidatos.map(c => ({ entidadId: c.entidadId, puntaje: redondear(c.puntaje), motivo: c.motivo }));
}

async function encolar(movimientoId: string, p: Propuesta): Promise<FalloEntidades | null> {
  // Sin la columna `estado` a propósito: una tarjeta pospuesta o resuelta conserva su estado al actualizar motivo y sugerencias.
  const { error } = await supabaseAdmin.from('etiquetado_cola').upsert(
    { movimiento_id: movimientoId, motivo: p.motivoCola ?? 'sin_senal', sugerencias: sugerenciasGuardables(p) }, { onConflict: 'movimiento_id' },
  );
  return error ? falloBd(error, 'cola_encolar') : null;
}

/** Aplica la propuesta del motor a UN movimiento. Devuelve la asignación principal si la dejó puesta. */
async function aplicarPropuesta(movimientoId: string, p: Propuesta, cat: CatalogoCargado): Promise<'asignada' | 'sugerida' | 'preguntar' | 'omitida' | FalloEntidades> {
  if (p.decision === 'omitir') return 'omitida';
  if (p.decision !== 'asignar' || !p.principal) {
    const fallo = await encolar(movimientoId, p);
    return fallo ?? (p.decision === 'sugerir' ? 'sugerida' : 'preguntar');
  }
  const c = p.principal;
  const r = await aplicarRpc({
    movimientoId, modo: 'automatica', principal: c.entidadId, secundaria: p.secundaria?.entidadId ?? null,
    noAplica: estadoDeAsignacionAutomatica(c) === 'no_aplica', fuente: c.fuente, puntaje: redondear(c.puntaje), reglaId: c.reglaId,
    fuenteSec: p.secundaria?.fuente ?? null, puntajeSec: p.secundaria ? redondear(p.secundaria.puntaje) : null, usuarioId: null,
    detalle: { motivo: c.motivo, candidatos: p.candidatos.length, catalogo: cat.filas.length },
  });
  return esFallo(r) ? r : r.omitido ? 'omitida' : 'asignada';
}

/**
 * Corre el motor sobre varios movimientos y escribe lo que corresponde: asigna solo con alta confianza y manda el
 * resto a la bandeja. NUNCA pisa lo confirmado por una persona (el motor lo omite y la base lo vuelve a garantizar).
 * Las comisiones se evalúan después de sus movimientos padre para heredar su persona.
 */
export async function reevaluarMovimientos(actor: Actor, ids: readonly string[]): Promise<ResultadoReevaluacionApi | FalloEntidades> {
  const cat = await cargarCatalogo();
  if (esFallo(cat)) return cat;
  const { data, error } = await supabaseAdmin.from('movimientos').select('*').in('id', ids as string[]);
  if (error) return falloBd(error, 'reevaluar_leer');
  // Escribir (asignar solo o propagar) exige acceso de EDICIÓN a las cuentas, no solo de lectura; y un hijo de un padre oculto se omite.
  const acceso = await accesoBancas(actor.userId, actor.rol);
  const conPadre = await conProveedorDelPadre((data as FilaMovimiento[] | null) ?? []);
  const filas = conPadre.filter(f => movimientoEsVisible(f as { banca_origen_id?: string }, acceso.editar, cat.ocultos));
  const motores = await prepararMovimientosMotor(cat, filas);
  if (esFallo(motores)) return motores;
  const resultado = { ...sinResultado(), fallidas: ids.length - filas.length };
  const esHija = (f: FilaMovimiento): boolean => !!(f.comision_de_id ?? f.mesa_comision_de_id);
  const asignadasAhora = new Map<string, Candidato>();
  for (const f of [...filas.filter(x => !esHija(x)), ...filas.filter(esHija)]) {
    const id = f.id as string;
    const base = motores.get(id) as MovimientoMotor;
    const padreId = (f.comision_de_id ?? f.mesa_comision_de_id) as string | undefined;
    const heredada = padreId ? asignadasAhora.get(padreId) : undefined;
    const mov: MovimientoMotor = heredada
      ? { ...base, asignacionPadre: { entidadId: heredada.entidadId, estado: estadoDeAsignacionAutomatica(heredada), puntaje: heredada.puntaje, fuente: heredada.fuente } }
      : base;
    const propuesta = proponerEntidades(mov, cat.motor);
    const r = await aplicarPropuesta(id, propuesta, cat);
    if (esFallo(r)) { resultado.fallidas += 1; logger.warn({ evento: 'entidades_reevaluar_fallo', movimientoId: id, codigo: r.codigo }); continue; }
    if (r === 'asignada' && propuesta.principal) asignadasAhora.set(id, propuesta.principal);
    const campo = { asignada: 'asignadas', sugerida: 'sugeridas', preguntar: 'preguntar', omitida: 'omitidas' } as const;
    resultado[campo[r]] += 1;
  }
  return resultado;
}

/**
 * Punto de integración para el servicio que CREA movimientos (banca-service): llamarlo DESPUÉS de insertar y sin
 * esperar el resultado a efectos del guardado. Nunca lanza: un error del motor no debe impedir guardar el movimiento.
 */
export async function etiquetarMovimientoAutomatico(actor: Actor, movimientoId: string): Promise<void> {
  try {
    const r = await reevaluarMovimientos(actor, [movimientoId]);
    if (esFallo(r)) logger.warn({ evento: 'entidades_etiquetado_automatico_omitido', movimientoId, codigo: r.codigo });
  } catch (e) {
    logger.error({ evento: 'entidades_etiquetado_automatico_error', movimientoId, mensaje: e instanceof Error ? e.message : String(e) });
  }
}
