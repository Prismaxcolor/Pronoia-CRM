/**
 * Motor PURO de asignación automática de personas/entidades a un movimiento del Wallet (sin base de datos,
 * sin reloj, sin red). Entrada: movimiento + catálogo + reglas; salida: una propuesta.
 *
 * Garantías (L-etiquetas-por-persona-diseno.md §2.3):
 *  1. NUNCA crea entidades: solo avisa de nombres que no reconoce (`nombresNoReconocidos`).
 *  2. NUNCA reasigna lo que una persona confirmó, marcó "No aplica" ni lo importado pendiente de visto bueno.
 *  3. NUNCA actúa sobre movimientos anulados.
 *  4. No usa reglas desactivadas ni con más desaciertos que aciertos.
 *  5. No toca montos, categorías ni nada de `movimientos`: solo propone.
 *
 * Todas las decisiones por defecto (umbrales, confirmaciones para actuar solo) son constantes exportadas.
 */
import {
  derivarAliases, detectarNombresNoReconocidos, huellaDeNota, normalizarTexto, posicionesDeAlias, tokensDe,
} from './entidades-texto.js';

// ---------------------------------------------------------------------------
// Constantes configurables (decisiones por defecto; ajustables con la medición de la tanda L5)
// ---------------------------------------------------------------------------

export const UMBRAL_ALTA = 0.9;
export const UMBRAL_MEDIA = 0.6;
/** Dos candidatos distintos con puntaje >= UMBRAL_MEDIA y el segundo >= este múltiplo del primero = ambigüedad. */
export const RATIO_AMBIGUEDAD = 0.6;
export const PUNTAJE_TOPE = 0.99;
/** Confirmaciones humanas iguales para que una regla aprendida actúe sola (pregunta 4 del diseño; por defecto 2). */
export const CONFIRMACIONES_PARA_AUTO = 2;
export const CONFIANZA_MINIMA_AUTO = 0.75;
/** Una regla cuya confianza baja de este valor se desactiva. */
export const CONFIANZA_DESACTIVAR = 0.5;
/** Una regla sembrada parte como si tuviera estos aciertos. */
export const ACIERTOS_DE_SIEMBRA = 3;
export const MAX_SUGERENCIAS = 3;
/** Usuarios DISTINTOS que deben confirmar una regla aprendida para que actúe sola (un solo usuario no puede enseñar al sistema). */
export const USUARIOS_MIN_PARA_PROMOVER = 2;
/** Usuarios distintos que deben corregir una regla para que baje su confianza o se desactive (un solo usuario no puede sabotearla). */
export const USUARIOS_MIN_PARA_DESACTIVAR = 2;
/** Tope de ids de usuarios que se guardan por regla (no crece sin límite). */
export const MAX_USUARIOS_RASTREADOS = 20;

export const PUNTAJES = {
  estructural: 1,
  traslado: 0.95,
  categoriaSembrada: 0.9,
  cuentaConDueno: 0.9,
  textoCompleto: 0.9,
  textoUnaPalabra: 0.75,
  textoSigla: 0.7,
  beneficiario: 0.9,
} as const;

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export type EstadoAsignacionMotor = 'automatica' | 'confirmada' | 'no_aplica' | 'importada';
export type FuenteMotor = 'estructural' | 'traslado' | 'categoria' | 'alias' | 'regla' | 'manual' | 'importacion';
export type TipoRegla = 'alias' | 'categoria' | 'cuenta' | 'patron';

export interface FichasEntidad {
  proveedorIds: readonly string[];
  clienteIds: readonly string[];
  cambistaIds: readonly string[];
  trabajadorIds: readonly string[];
  vehiculoIds: readonly string[];
}

export interface EntidadMotor {
  id: string;
  nombre: string;
  activo: boolean;
  fichas: FichasEntidad;
}

export interface ReglaMotor {
  id: string;
  tipo: TipoRegla;
  patronNorm: string;
  bancaId: string | null;
  categoriaId: string | null;
  /** null solo con accion 'no_aplica'. */
  entidadId: string | null;
  accion: 'asignar' | 'no_aplica';
  aciertos: number;
  desaciertos: number;
  origen: 'siembra' | 'manual' | 'aprendida';
  activa: boolean;
  /** Ids de los usuarios distintos que la confirmaron (la promoción exige USUARIOS_MIN_PARA_PROMOVER). */
  confirmadores?: readonly string[];
  /** Ids de los usuarios distintos que la corrigieron. */
  desactivadores?: readonly string[];
  /** false = pendiente de aprobación de un administrador (p. ej. una regla de categoría aprendida): no se usa. */
  aprobada?: boolean;
}

export interface AsignacionPrevia {
  entidadId: string | null;
  estado: EstadoAsignacionMotor;
  puntaje: number | null;
  /** Con estado 'no_aplica': 'manual' = lo marcó una persona; cualquier otra = lo puso el motor (se puede reevaluar). */
  fuente?: FuenteMotor;
}

/** "No aplica" puesto por una persona (o sin dato de fuente: se asume persona, el lado seguro). */
export function esDecisionHumana(a: AsignacionPrevia | null | undefined): boolean {
  if (!a) return false;
  if (a.estado === 'confirmada' || a.estado === 'importada') return true;
  return a.estado === 'no_aplica' && (a.fuente === undefined || a.fuente === 'manual');
}

export interface MovimientoMotor {
  tipo: 'ingreso' | 'egreso' | 'transferencia' | string;
  descripcion: string | null;
  /** Campo previsto (FRM-18); no existe en producción todavía: solo se usa si llega. */
  beneficiario?: string | null;
  categoriaId: string | null;
  bancaOrigenId: string | null;
  bancaDestinoId: string | null;
  proveedorId: string | null;
  clienteId: string | null;
  mesaCambistaId: string | null;
  /** Trabajador de nómina cuando el movimiento es el pago de UN trabajador (o de su préstamo). */
  trabajadorId?: string | null;
  /** Movimiento padre de una comisión (comision_de_id o mesa_comision_de_id). */
  comisionDeId?: string | null;
  asignacionPadre?: AsignacionPrevia | null;
  /** Entidad dueña de la cuenta cuando es de un tercero (CITI BANK JESUS CUBAS...). */
  duenoOrigenEntidadId?: string | null;
  duenoDestinoEntidadId?: string | null;
  anulado?: boolean;
  asignacionActual?: AsignacionPrevia | null;
}

export interface AliasIndexado {
  entidadId: string | null;
  tokens: readonly string[];
  clase: 'completo' | 'palabra' | 'sigla';
  reglaId: string | null;
}

export interface CatalogoMotor {
  entidades: ReadonlyMap<string, EntidadMotor>;
  porFicha: {
    proveedor: ReadonlyMap<string, string>;
    cliente: ReadonlyMap<string, string>;
    cambista: ReadonlyMap<string, string>;
    trabajador: ReadonlyMap<string, string>;
    vehiculo: ReadonlyMap<string, string>;
  };
  aliases: readonly AliasIndexado[];
  /** Reglas de categoría, cuenta y patrón ya filtradas (activas y confiables). */
  reglas: readonly ReglaMotor[];
  /** Palabras (normalizadas) de todos los nombres del catálogo, para detectar nombres que NO están. */
  palabrasConocidas: ReadonlySet<string>;
}

export interface Candidato {
  /** null = "No aplica". */
  entidadId: string | null;
  puntaje: number;
  fuente: FuenteMotor;
  reglaId: string | null;
  motivo: string;
}

export type MotivoCola = 'sin_senal' | 'ambigua' | 'confianza_media';
export type MotivoOmision = 'anulado' | 'confirmado_por_persona' | 'padre_sin_asignar';

export interface Propuesta {
  /** asignar = alta confianza (se aplica sola); sugerir = media (a la cola con sugerencia); preguntar = a la cola. */
  decision: 'asignar' | 'sugerir' | 'preguntar' | 'omitir';
  motivoCola: MotivoCola | null;
  motivoOmision: MotivoOmision | null;
  principal: Candidato | null;
  secundaria: Candidato | null;
  /** Las mejores opciones (hasta 3), incluida "No aplica" si compite. */
  candidatos: Candidato[];
  nombresNoReconocidos: string[];
}

// ---------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------

/** Desaciertos que cuentan: solo si los dieron 2+ usuarios distintos (una sola persona no puede sabotear una regla). */
export function desaciertosEfectivos(r: Pick<ReglaMotor, 'desaciertos' | 'desactivadores'>): number {
  return (r.desactivadores?.length ?? 0) >= USUARIOS_MIN_PARA_DESACTIVAR ? r.desaciertos : 0;
}

/** Confianza suavizada (aciertos+1)/(total+2); la siembra parte con ACIERTOS_DE_SIEMBRA aciertos. */
export function confianzaDeRegla(r: Pick<ReglaMotor, 'aciertos' | 'desaciertos' | 'origen' | 'desactivadores'>): number {
  const aciertos = r.aciertos + (r.origen === 'siembra' ? ACIERTOS_DE_SIEMBRA : 0);
  return (aciertos + 1) / (aciertos + desaciertosEfectivos(r) + 2);
}

/** Promovida = actúa sola: confirmaciones suficientes Y de 2+ usuarios distintos (siembra y reglas manuales de un administrador, no). */
export function reglaEstaPromovida(r: ReglaMotor): boolean {
  const aciertos = r.aciertos + (r.origen === 'siembra' ? ACIERTOS_DE_SIEMBRA : 0);
  const confiable = r.origen !== 'aprendida' || (r.confirmadores?.length ?? 0) >= USUARIOS_MIN_PARA_PROMOVER;
  return confiable && aciertos >= CONFIRMACIONES_PARA_AUTO && confianzaDeRegla(r) >= CONFIANZA_MINIMA_AUTO;
}

export function puntajeDeRegla(r: ReglaMotor): number {
  if (r.origen === 'siembra' && r.tipo === 'categoria') return PUNTAJES.categoriaSembrada;
  const base = 0.5 + 0.45 * confianzaDeRegla(r);
  return reglaEstaPromovida(r) ? Math.max(base, UMBRAL_ALTA) : Math.min(base, UMBRAL_ALTA - 0.01);
}

/** true si la regla puede usarse: activa, aprobada y sin más desaciertos (de 2+ usuarios) que aciertos. */
export function reglaEsUsable(r: ReglaMotor): boolean {
  const aciertos = r.aciertos + (r.origen === 'siembra' ? ACIERTOS_DE_SIEMBRA : 0);
  return r.activa && r.aprobada !== false && desaciertosEfectivos(r) <= aciertos && confianzaDeRegla(r) >= CONFIANZA_DESACTIVAR;
}

function claseDeAliasDeRegla(tokens: readonly string[]): AliasIndexado['clase'] {
  if (tokens.length > 1) return 'completo';
  return tokens[0] !== undefined && tokens[0].length <= 3 ? 'sigla' : 'palabra';
}

function indexarFichas(entidades: readonly EntidadMotor[], campo: keyof FichasEntidad): Map<string, string> {
  const m = new Map<string, string>();
  for (const e of entidades) for (const f of e.fichas[campo]) m.set(f, e.id);
  return m;
}

/** Arma el índice de búsqueda una sola vez para evaluar muchos movimientos. Ignora entidades archivadas. */
export function construirCatalogo(entidadesTodas: readonly EntidadMotor[], reglas: readonly ReglaMotor[]): CatalogoMotor {
  const entidades = entidadesTodas.filter(e => e.activo);
  const aliases: AliasIndexado[] = [];
  const palabras = new Set<string>();
  for (const e of entidades) {
    for (const t of tokensDe(normalizarTexto(e.nombre))) palabras.add(t);
    for (const a of derivarAliases(e.nombre)) aliases.push({ entidadId: e.id, tokens: a.tokens, clase: a.clase, reglaId: null });
  }
  const ids = new Set(entidades.map(e => e.id));
  const usables = reglas.filter(r => reglaEsUsable(r) && (r.entidadId === null || ids.has(r.entidadId)));
  for (const r of usables.filter(x => x.tipo === 'alias')) {
    const tokens = tokensDe(r.patronNorm);
    if (tokens.length > 0) aliases.push({ entidadId: r.entidadId, tokens, clase: claseDeAliasDeRegla(tokens), reglaId: r.id });
  }
  return {
    entidades: new Map(entidades.map(e => [e.id, e])),
    porFicha: {
      proveedor: indexarFichas(entidades, 'proveedorIds'),
      cliente: indexarFichas(entidades, 'clienteIds'),
      cambista: indexarFichas(entidades, 'cambistaIds'),
      trabajador: indexarFichas(entidades, 'trabajadorIds'),
      vehiculo: indexarFichas(entidades, 'vehiculoIds'),
    },
    aliases,
    reglas: usables.filter(r => r.tipo !== 'alias'),
    palabrasConocidas: palabras,
  };
}

// ---------------------------------------------------------------------------
// Señales
// ---------------------------------------------------------------------------

interface Senal {
  entidadId: string | null;
  fuente: FuenteMotor;
  puntaje: number;
  /** Señal fuerte e independiente del texto (ficha, cuenta, categoría, traslado): puede fijar la principal. */
  ancla: boolean;
  reglaId: string | null;
  motivo: string;
}

const CLAVE_NO_APLICA = '__no_aplica__';
const claveDe = (entidadId: string | null): string => entidadId ?? CLAVE_NO_APLICA;

function senalEstructural(entidadId: string | undefined, motivo: string): Senal[] {
  return entidadId === undefined
    ? []
    : [{ entidadId, fuente: 'estructural', puntaje: PUNTAJES.estructural, ancla: true, reglaId: null, motivo }];
}

function senalDePadre(mov: MovimientoMotor): Senal[] {
  const padre = mov.asignacionPadre;
  if (!mov.comisionDeId || !padre || padre.estado === 'importada') return [];
  const puntaje = esDecisionHumana(padre) ? PUNTAJES.estructural : Math.min(padre.puntaje ?? PUNTAJES.textoCompleto, PUNTAJE_TOPE);
  return [{ entidadId: padre.entidadId, fuente: 'estructural', puntaje, ancla: puntaje >= UMBRAL_ALTA, reglaId: null, motivo: 'es la comisión de otro movimiento' }];
}

function senalesDeFichas(mov: MovimientoMotor, cat: CatalogoMotor): Senal[] {
  const p = cat.porFicha;
  return [
    ...senalEstructural(mov.proveedorId ? p.proveedor.get(mov.proveedorId) : undefined, 'tiene proveedor'),
    ...senalEstructural(mov.clienteId ? p.cliente.get(mov.clienteId) : undefined, 'tiene cliente'),
    ...senalEstructural(mov.mesaCambistaId ? p.cambista.get(mov.mesaCambistaId) : undefined, 'es una operación con el cambista'),
    ...senalEstructural(mov.trabajadorId ? p.trabajador.get(mov.trabajadorId) : undefined, 'es un pago de nómina'),
    ...senalDePadre(mov),
  ];
}

function senalesDeCuentas(mov: MovimientoMotor): Senal[] {
  const duenos = [mov.duenoOrigenEntidadId, mov.duenoDestinoEntidadId].filter((d): d is string => !!d);
  if (duenos.length > 0) {
    return [...new Set(duenos)].map(id => ({
      entidadId: id, fuente: 'estructural' as const, puntaje: PUNTAJES.cuentaConDueno, ancla: true, reglaId: null, motivo: 'la cuenta es de esa persona',
    }));
  }
  const esTraslado = mov.tipo === 'transferencia' && !!mov.bancaDestinoId && !mov.mesaCambistaId;
  return esTraslado
    ? [{ entidadId: null, fuente: 'traslado', puntaje: PUNTAJES.traslado, ancla: true, reglaId: null, motivo: 'traslado entre cuentas propias' }]
    : [];
}

interface GrupoTexto { entidadId: string | null; indices: Set<number>; completo: boolean; palabras: Set<number>; sigla: boolean; reglaId: string | null; texto: string }

function agruparCoincidencias(nota: readonly string[], aliases: readonly AliasIndexado[]): Map<string, GrupoTexto> {
  const grupos = new Map<string, GrupoTexto>();
  for (const a of aliases) {
    const posiciones = posicionesDeAlias(nota, a.tokens);
    if (posiciones.length === 0) continue;
    const k = claveDe(a.entidadId);
    const g = grupos.get(k) ?? { entidadId: a.entidadId, indices: new Set<number>(), completo: false, palabras: new Set<number>(), sigla: false, reglaId: null, texto: a.tokens.join(' ') };
    for (const pos of posiciones) {
      for (let i = 0; i < a.tokens.length; i += 1) g.indices.add(pos + i);
      if (a.clase === 'palabra') g.palabras.add(pos);
    }
    if (a.clase === 'completo') { g.completo = true; g.texto = a.tokens.join(' '); }
    if (a.clase === 'sigla') g.sigla = true;
    g.reglaId ??= a.reglaId;
    grupos.set(k, g);
  }
  return grupos;
}

function puntajeDeTexto(g: GrupoTexto, forzado: number | null): number {
  if (forzado !== null) return forzado;
  if (g.completo || g.palabras.size >= 2) return PUNTAJES.textoCompleto;
  return g.palabras.size === 1 ? PUNTAJES.textoUnaPalabra : PUNTAJES.textoSigla;
}

/** Descarta los candidatos débiles cuyas palabras ya las explicó un nombre más completo de OTRA entidad. */
function sinPalabrasYaExplicadas(grupos: GrupoTexto[], forzado: number | null): GrupoTexto[] {
  const orden = [...grupos].sort((a, b) => puntajeDeTexto(b, forzado) - puntajeDeTexto(a, forzado) || b.indices.size - a.indices.size);
  const consumidas = new Set<number>();
  const salida: GrupoTexto[] = [];
  for (const g of orden) {
    const fuerte = g.completo || g.palabras.size >= 2;
    if (!fuerte && g.indices.size > 0 && [...g.indices].every(i => consumidas.has(i))) continue;
    if (fuerte) g.indices.forEach(i => consumidas.add(i));
    salida.push(g);
  }
  return salida;
}

function senalesDeTexto(nota: readonly string[], cat: CatalogoMotor, forzado: number | null, etiquetaCampo: string): Senal[] {
  const grupos = [...agruparCoincidencias(nota, cat.aliases).values()];
  return sinPalabrasYaExplicadas(grupos, forzado).map(g => ({
    entidadId: g.entidadId, fuente: 'alias' as const, puntaje: puntajeDeTexto(g, forzado), ancla: false, reglaId: g.reglaId,
    motivo: `dice '${g.texto}' en ${etiquetaCampo}`,
  }));
}

function nivelDeRegla(r: ReglaMotor): number {
  if (r.tipo === 'patron') return 3 + (r.categoriaId ? 1 : 0) + (r.bancaId ? 1 : 0);
  return r.tipo === 'categoria' ? 2 : 1;
}

function reglaCoincide(r: ReglaMotor, mov: MovimientoMotor, huella: string): boolean {
  const enCuenta = r.bancaId === null || r.bancaId === mov.bancaOrigenId || r.bancaId === mov.bancaDestinoId;
  const enCategoria = r.categoriaId === null || r.categoriaId === mov.categoriaId;
  if (r.tipo === 'categoria') return mov.categoriaId !== null && r.categoriaId === mov.categoriaId && enCuenta;
  if (r.tipo === 'cuenta') return r.bancaId !== null && enCuenta && enCategoria;
  return r.patronNorm !== '' && r.patronNorm === huella && enCuenta && enCategoria;
}

function textoDeRegla(r: ReglaMotor): string {
  if (r.tipo === 'categoria') return 'la categoría lo indica';
  if (r.tipo === 'cuenta') return 'la cuenta lo indica';
  return 'mismo texto que movimientos anteriores';
}

/** Aplica solo las reglas más específicas que coinciden; si dos del mismo nivel chocan, avisa para preguntar. */
function senalesDeReglas(mov: MovimientoMotor, cat: CatalogoMotor, huella: string): { senales: Senal[]; choque: boolean } {
  const coinciden = cat.reglas.filter(r => reglaCoincide(r, mov, huella));
  if (coinciden.length === 0) return { senales: [], choque: false };
  const tope = Math.max(...coinciden.map(nivelDeRegla));
  const elegidas = coinciden.filter(r => nivelDeRegla(r) === tope);
  const claves = new Set(elegidas.map(r => claveDe(r.accion === 'no_aplica' ? null : r.entidadId)));
  const senales = elegidas.map(r => {
    const puntaje = puntajeDeRegla(r);
    const fuente: FuenteMotor = r.tipo === 'categoria' ? 'categoria' : 'regla';
    return {
      entidadId: r.accion === 'no_aplica' ? null : r.entidadId, fuente, puntaje,
      // Una regla APRENDIDA nunca es ancla: no puede imponerse sobre las demás señales (solo siembra y reglas de un administrador).
      ancla: (r.tipo === 'categoria' || r.tipo === 'cuenta') && r.origen !== 'aprendida' && puntaje >= UMBRAL_ALTA, reglaId: r.id, motivo: textoDeRegla(r),
    };
  });
  return { senales, choque: claves.size > 1 };
}

// ---------------------------------------------------------------------------
// Combinación y decisión
// ---------------------------------------------------------------------------

interface Grupo { entidadId: string | null; puntaje: number; ancla: boolean; mejor: Senal; reglaIds: string[] }

/** Une las señales de una misma entidad: p = 1 - producto(1 - pi), con tope; una señal estructural vale 1. */
function combinar(senales: readonly Senal[]): Grupo[] {
  const porClave = new Map<string, Senal[]>();
  for (const s of senales) porClave.set(claveDe(s.entidadId), [...(porClave.get(claveDe(s.entidadId)) ?? []), s]);
  const grupos: Grupo[] = [];
  for (const lista of porClave.values()) {
    const mejor = [...lista].sort((a, b) => b.puntaje - a.puntaje || Number(b.ancla) - Number(a.ancla))[0];
    const independiente = 1 - lista.reduce((acc, s) => acc * (1 - s.puntaje), 1);
    const puntaje = lista.some(s => s.puntaje >= PUNTAJES.estructural) ? PUNTAJES.estructural : Math.min(independiente, PUNTAJE_TOPE);
    grupos.push({
      entidadId: mejor.entidadId, puntaje, ancla: lista.some(s => s.ancla && s.puntaje >= UMBRAL_ALTA), mejor,
      reglaIds: lista.map(s => s.reglaId).filter((x): x is string => !!x),
    });
  }
  return grupos.sort((a, b) => b.puntaje - a.puntaje || Number(b.ancla) - Number(a.ancla));
}

function aCandidato(g: Grupo): Candidato {
  return { entidadId: g.entidadId, puntaje: g.puntaje, fuente: g.mejor.fuente, reglaId: g.reglaIds[0] ?? null, motivo: g.mejor.motivo };
}

function hayAmbiguedad(grupos: readonly Grupo[]): boolean {
  const [a, b] = grupos;
  return !!a && !!b && b.puntaje >= UMBRAL_MEDIA && b.puntaje >= RATIO_AMBIGUEDAD * a.puntaje;
}

function propuestaBase(over: Partial<Propuesta>): Propuesta {
  return { decision: 'preguntar', motivoCola: null, motivoOmision: null, principal: null, secundaria: null, candidatos: [], nombresNoReconocidos: [], ...over };
}

/** Los movimientos que el motor no debe tocar: anulados y los que una persona ya decidió. */
export function motivoDeOmision(mov: Pick<MovimientoMotor, 'anulado' | 'asignacionActual'>): MotivoOmision | null {
  if (mov.anulado) return 'anulado';
  return esDecisionHumana(mov.asignacionActual) ? 'confirmado_por_persona' : null;
}

function decidirConAncla(grupos: readonly Grupo[], ancla: Grupo): Pick<Propuesta, 'decision' | 'principal' | 'secundaria'> {
  const otra = grupos.find(g => g !== ancla && g.entidadId !== null && g.puntaje >= UMBRAL_ALTA);
  return {
    decision: 'asignar', principal: aCandidato(ancla), secundaria: ancla.entidadId !== null && otra ? aCandidato(otra) : null,
  };
}

function decidirSinAncla(grupos: readonly Grupo[], choque: boolean): Pick<Propuesta, 'decision' | 'principal' | 'motivoCola'> {
  const top = grupos[0];
  if (!top || top.puntaje < UMBRAL_MEDIA) return { decision: 'preguntar', principal: null, motivoCola: 'sin_senal' };
  if (choque || hayAmbiguedad(grupos)) return { decision: 'preguntar', principal: null, motivoCola: 'ambigua' };
  if (top.puntaje >= UMBRAL_ALTA) return { decision: 'asignar', principal: aCandidato(top), motivoCola: null };
  return { decision: 'sugerir', principal: aCandidato(top), motivoCola: 'confianza_media' };
}

/** Reúne todas las señales de un movimiento. */
function reunirSenales(mov: MovimientoMotor, cat: CatalogoMotor, notaTokens: readonly string[]): { senales: Senal[]; choque: boolean } {
  const reglas = senalesDeReglas(mov, cat, huellaDeNota(mov.descripcion));
  const beneficiario = tokensDe(normalizarTexto(mov.beneficiario));
  const senales = [
    ...senalesDeFichas(mov, cat),
    ...senalesDeCuentas(mov),
    ...reglas.senales,
    ...senalesDeTexto(notaTokens, cat, null, 'la nota'),
    ...(beneficiario.length > 0 ? senalesDeTexto(beneficiario, cat, PUNTAJES.beneficiario, 'el beneficiario') : []),
  ];
  return { senales, choque: reglas.choque };
}

/** Evalúa un movimiento y devuelve qué hacer con él. No escribe nada. */
export function proponerEntidades(mov: MovimientoMotor, cat: CatalogoMotor): Propuesta {
  const omision = motivoDeOmision(mov);
  if (omision) return propuestaBase({ decision: 'omitir', motivoOmision: omision });
  const nota = tokensDe(normalizarTexto(mov.descripcion));
  const { senales, choque } = reunirSenales(mov, cat, nota);
  const grupos = combinar(senales);
  const candidatos = grupos.slice(0, MAX_SUGERENCIAS).map(aCandidato);
  const noReconocidos = detectarNombresNoReconocidos(nota, cat.palabrasConocidas);
  const ancla = grupos.find(g => g.ancla);
  if (ancla) return propuestaBase({ ...decidirConAncla(grupos, ancla), candidatos, nombresNoReconocidos: noReconocidos });
  const d = decidirSinAncla(grupos, choque);
  // Una comisión sin señal propia espera a su movimiento padre (hereda su persona cuando alguien la asigna).
  if (mov.comisionDeId && !mov.asignacionPadre && d.motivoCola === 'sin_senal') return propuestaBase({ decision: 'omitir', motivoOmision: 'padre_sin_asignar', candidatos });
  return propuestaBase({ ...d, candidatos, nombresNoReconocidos: noReconocidos });
}

/** Estado en que se guarda lo que el motor asigna solo: "No aplica" tiene su propio estado. */
export function estadoDeAsignacionAutomatica(c: Candidato): EstadoAsignacionMotor {
  return c.entidadId === null ? 'no_aplica' : 'automatica';
}
