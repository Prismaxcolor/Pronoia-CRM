/**
 * Siembra del catálogo de personas con las etiquetas de la app Wallet (A-registros-y-formulario.md, apéndice B),
 * según el mapa propuesto en L-etiquetas-por-persona-diseno.md §4.1. PURO: solo genera texto (CSV y SQL) para que
 * Julio lo revise; no lee ni escribe ninguna base.
 *
 * PRIVACIDAD: el mapa REAL (nombres de personas, trabajadores de nómina, etc.) NO vive en el repo. Se lee en
 * ejecución de un archivo local sin versionar (ver scripts/sembrar-entidades-wallet.ts). Aquí solo hay la lógica.
 *
 *  - Grupo A (32): coincide con una ficha existente -> alias sembrados y etiqueta original guardada (SQL ejecutable).
 *  - Grupo B (6): coincide pero hay que confirmarlo -> NO se siembra nada; queda como pendiente.
 *  - Grupo C (18): sin ficha -> se propone crearla como persona SIN estado de cuenta; el SQL va COMENTADO y nunca se
 *    crea sola (ni siquiera aquí): requiere visto bueno de quien administra el catálogo.
 *  - Grupo D (2): no son personas (conceptos) -> se descartan o pasan a categoría con aprobación.
 */
import { normalizarTexto } from './entidades-texto.js';

const GRUPOS: readonly string[] = ['A', 'B', 'C', 'D'];

export type GrupoSiembra = 'A' | 'B' | 'C' | 'D';

export interface EtiquetaApp {
  etiqueta: string;
  grupo: GrupoSiembra;
  /** Nombre de la ficha/entidad del sistema a la que apunta (A), o la que se sospecha (B). */
  destino: string | null;
  /** Roles con que se crearía la persona (C). */
  roles?: string[];
  clase?: 'persona' | 'empresa' | 'vehiculo' | 'otra';
  nota: string;
}

export interface CategoriaEntidad { categoria: string; entidad: string; aplicable: boolean }
export interface UnionPersona { persona: string; principal: string; tipo: string; otra: string }

/** Contenido del archivo privado local (no versionado). */
export interface MapaPrivado {
  etiquetas: readonly EtiquetaApp[];
  categorias: readonly CategoriaEntidad[];
  uniones: readonly UnionPersona[];
}

const esTexto = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;

/** Valida el JSON privado (viene de un archivo editable a mano): estructura, grupos y textos acotados. Lanza si es inválido. */
export function validarMapaPrivado(crudo: unknown): MapaPrivado {
  const o = crudo as Partial<Record<keyof MapaPrivado, unknown>> | null;
  if (!o || !Array.isArray(o.etiquetas) || !Array.isArray(o.categorias) || !Array.isArray(o.uniones)) {
    throw new Error('Mapa privado inválido: se esperan "etiquetas", "categorias" y "uniones".');
  }
  for (const e of o.etiquetas as EtiquetaApp[]) {
    if (!esTexto(e?.etiqueta) || !GRUPOS.includes(e.grupo) || typeof e.nota !== 'string' || (e.destino !== null && !esTexto(e.destino))) {
      throw new Error(`Etiqueta inválida en el mapa privado: ${JSON.stringify(e?.etiqueta)}`);
    }
  }
  for (const c of o.categorias as CategoriaEntidad[]) {
    if (!esTexto(c?.categoria) || !esTexto(c.entidad) || typeof c.aplicable !== 'boolean') throw new Error('Categoría inválida en el mapa privado.');
  }
  for (const u of o.uniones as UnionPersona[]) {
    if (!esTexto(u?.persona) || !esTexto(u.principal) || !esTexto(u.otra) || !esTexto(u.tipo)) throw new Error('Unión inválida en el mapa privado.');
  }
  return o as MapaPrivado;
}

const PREFIJOS_QUE_NO_SON_NOMBRE = new Set(['PROVEEDOR', 'PROV', 'CLIENTE', 'SRA', 'SR']);

/** Alias de nota que sale de una etiqueta: la etiqueta sin el prefijo de rol ("Proveedor Zorrilandia" -> ZORRILANDIA). */
export function aliasDeEtiqueta(etiqueta: string): string {
  const tokens = normalizarTexto(etiqueta).split(' ').filter(t => t !== '');
  while (tokens.length > 1 && PREFIJOS_QUE_NO_SON_NOMBRE.has(tokens[0])) tokens.shift();
  return tokens.join(' ');
}

const sqlTexto = (s: string): string => `'${s.replace(/'/g, "''")}'`;
const porNombre = (nombre: string): string => `public.entidades_normalizar(${sqlTexto(nombre)})`;
const comentar = (bloque: string): string => bloque.split('\n').map(l => `-- ${l}`).join('\n');

export function resumenPorGrupo(mapa: readonly EtiquetaApp[]): Record<GrupoSiembra, number> {
  const r: Record<GrupoSiembra, number> = { A: 0, B: 0, C: 0, D: 0 };
  for (const e of mapa) r[e.grupo] += 1;
  return r;
}

const csvCelda = (v: string): string => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const ACCION_POR_GRUPO: Record<GrupoSiembra, string> = {
  A: 'vincular (alias + etiqueta original)', B: 'PENDIENTE: confirmar con Jesús', C: 'PENDIENTE: crear como persona sin ficha (con aprobación)', D: 'PENDIENTE: descartar o pasar a categoría',
};

/** CSV de revisión (equivale al `mapa_etiquetas.csv` del diseño). Una fila por etiqueta de la app. */
export function generarCsv(mapa: readonly EtiquetaApp[]): string {
  const filas = mapa.map(e => [e.etiqueta, e.grupo, ACCION_POR_GRUPO[e.grupo], e.destino ?? '', (e.roles ?? []).join('|'), e.nota].map(csvCelda).join(','));
  return ['etiqueta_app,grupo,accion_propuesta,entidad_destino,roles,nota', ...filas].join('\n') + '\n';
}

function sqlGrupoA(mapa: readonly EtiquetaApp[]): string {
  return mapa.filter(e => e.grupo === 'A' && e.destino).map(e => [
    `-- ${e.etiqueta}  ->  ${e.destino}`,
    `insert into public.entidad_reglas (tipo, patron_norm, entidad_id, accion, origen, aciertos)`,
    `select 'alias', ${sqlTexto(aliasDeEtiqueta(e.etiqueta))}, x.id, 'asignar', 'siembra', 0`,
    `from public.entidades_wallet x where x.nombre_norm = ${porNombre(e.destino as string)} and x.activo`,
    `on conflict do nothing;`,
    `update public.entidades_wallet set etiqueta_app_original = array(select distinct unnest(etiqueta_app_original || array[${sqlTexto(e.etiqueta)}]))`,
    `where nombre_norm = ${porNombre(e.destino as string)} and activo;`,
  ].join('\n')).join('\n\n');
}

function sqlCategorias(categorias: readonly CategoriaEntidad[]): string {
  return categorias.map(c => {
    const bloque = [
      `-- Categoría ${c.categoria} -> ${c.entidad}${c.aplicable ? '' : '  (PENDIENTE: la entidad aún no existe)'}`,
      `insert into public.entidad_reglas (tipo, patron_norm, categoria_id, entidad_id, accion, origen, aciertos)`,
      `select 'categoria', '', k.id, x.id, 'asignar', 'siembra', 0`,
      `from public.categorias_wallet k join public.entidades_wallet x on x.nombre_norm = ${porNombre(c.entidad)} and x.activo`,
      `where public.entidades_normalizar(k.nombre) = ${porNombre(c.categoria)} and k.activo`,
      `on conflict do nothing;`,
    ].join('\n');
    return c.aplicable ? bloque : comentar(bloque);
  }).join('\n\n');
}

function sqlGrupoC(mapa: readonly EtiquetaApp[]): string {
  return mapa.filter(e => e.grupo === 'C').map(e => comentar([
    `insert into public.entidades_wallet (nombre, nombre_norm, clase, roles, origen, etiqueta_app_original)`,
    `values (${sqlTexto(e.etiqueta.replace(/^(Proveedor|Prov|Cliente)\s+/i, ''))}, ${porNombre(e.etiqueta.replace(/^(Proveedor|Prov|Cliente)\s+/i, ''))}, '${e.clase ?? 'persona'}', array[${(e.roles ?? []).map(sqlTexto).join(', ')}]::text[], 'siembra_app', array[${sqlTexto(e.etiqueta)}])`,
    `on conflict do nothing;`,
  ].join('\n'))).join('\n');
}

function sqlUniones(uniones: readonly UnionPersona[]): string {
  return uniones.map(u => comentar([
    `Unir ${u.persona} en UNA etiqueta (pregunta 1, recomendación A). Solo sirve ANTES de que la entidad duplicada tenga movimientos.`,
    `insert into public.entidad_fichas (tipo, ficha_id, entidad_id)`,
    `select '${u.tipo}', d.trabajador_id, p.id from public.entidades_wallet d, public.entidades_wallet p`,
    `where d.nombre_norm = ${porNombre(u.otra)} and p.nombre_norm = ${porNombre(u.principal)} and d.trabajador_id is not null`,
    `on conflict do nothing;`,
    `delete from public.entidades_wallet d where d.nombre_norm = ${porNombre(u.otra)}`,
    `  and not exists (select 1 from public.movimiento_entidades m where m.entidad_id = d.id)`,
    `  and exists (select 1 from public.entidad_fichas f where f.ficha_id = d.trabajador_id);`,
  ].join('\n'))).join('\n\n');
}

/** SQL de revisión. Lo único ejecutable son aliases y la etiqueta original; todo lo que crea o borra va comentado. */
export function generarSql(privado: MapaPrivado): string {
  const mapa = privado.etiquetas;
  const r = resumenPorGrupo(mapa);
  return [
    `-- SIEMBRA de etiquetas por persona (NO APLICADA). Generada por backend/scripts/sembrar-entidades-wallet.ts.`,
    `-- Mapa propuesto por nombre, sin hablar con Jesús (NO VERIFICADO): A=${r.A} directas, B=${r.B} por confirmar, C=${r.C} sin ficha, D=${r.D} no son personas.`,
    `-- Orden: 1) aplicar migration_entidades_wallet.sql  2) select public.entidades_wallet_sincronizar();  3) revisar y correr este archivo.`,
    `-- Lo ejecutable solo agrega aliases y la etiqueta original a entidades que YA existen; no crea ni borra nada.`,
    `-- Los grupos B, C y D y las uniones van COMENTADOS: requieren decisión de Julio/Jesús.`,
    ``,
    `begin;`,
    ``,
    `-- === Grupo A: ${r.A} etiquetas que coinciden con una ficha existente ===`,
    sqlGrupoA(mapa),
    ``,
    `-- === Categorías que SON una entidad (vehículos, organismos) ===`,
    sqlCategorias(privado.categorias),
    ``,
    `commit;`,
    ``,
    `-- === Grupo C: ${r.C} personas sin ficha (PENDIENTES; descomentar solo las aprobadas; nunca crean proveedor ni cliente) ===`,
    sqlGrupoC(mapa),
    ``,
    `-- === Uniones de una persona con varias fichas (PENDIENTES de la pregunta 1) ===`,
    sqlUniones(privado.uniones),
    ``,
    `-- === Grupos B y D: sin SQL; ver el CSV (mapa_etiquetas.csv) ===`,
    ``,
  ].join('\n');
}
