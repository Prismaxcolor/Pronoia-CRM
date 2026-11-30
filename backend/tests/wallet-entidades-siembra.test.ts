import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  aliasDeEtiqueta, generarCsv, generarSql, resumenPorGrupo, validarMapaPrivado,
  type MapaPrivado,
} from '../src/utils/entidades-siembra.js';
import { normalizarTexto } from '../src/utils/entidades-texto.js';

const DOCS = path.resolve(import.meta.dirname, '../../docs');
const SRC = path.resolve(import.meta.dirname, '../src');
const TESTS = import.meta.dirname;
const MIGRACION = readFileSync(path.join(DOCS, 'migration_entidades_wallet.sql'), 'utf8');
const ROLLBACK = readFileSync(path.join(DOCS, 'migration_entidades_wallet_ROLLBACK.sql'), 'utf8');
const FORZADO = readFileSync(path.join(DOCS, 'migration_entidades_wallet_ROLLBACK_FORZADO.sql'), 'utf8');

const sinComentarios = (sql: string): string => sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');

/** Mapa SINTÉTICO (nombres inventados): el real vive fuera del repo, en un archivo local sin versionar. */
const MAPA: MapaPrivado = {
  etiquetas: [
    { etiqueta: 'Ana Prueba', grupo: 'A', destino: 'ANA PRUEBA LOPEZ', nota: 'ok' },
    { etiqueta: 'Proveedor Beto Ficticio', grupo: 'A', destino: 'BETO FICTICIO', nota: 'ok' },
    { etiqueta: 'Proveedor Beto F.', grupo: 'A', destino: 'BETO FICTICIO', nota: 'ok' },
    { etiqueta: 'Carla Dudosa', grupo: 'B', destino: 'CARLA DUDOSA O CARLOTA', nota: 'confirmar' },
    { etiqueta: 'Proveedor Dario Nuevo', grupo: 'C', destino: null, roles: ['proveedor'], clase: 'persona', nota: 'sin ficha' },
    { etiqueta: 'Camioneta Azul', grupo: 'C', destino: null, roles: ['vehiculo'], clase: 'vehiculo', nota: 'sin ficha' },
    { etiqueta: 'Gastos Varios', grupo: 'D', destino: null, nota: 'concepto' },
  ],
  categorias: [
    { categoria: 'CAMIONETA ROJA CAT', entidad: 'CAMIONETA ROJA', aplicable: true },
    { categoria: 'CAMIONETA AZUL CAT', entidad: 'Camioneta Azul', aplicable: false },
  ],
  uniones: [{ persona: 'Eva Doble (cambista + trabajadora)', principal: 'EVA DOBLE', tipo: 'trabajador', otra: 'EVA MARIA DOBLE DOBLE' }],
};

describe('el mapa de datos reales NO vive en el repo', () => {
  it('el código solo tiene lógica: validarMapaPrivado exige estructura y textos acotados', () => {
    expect(validarMapaPrivado(MAPA)).toBe(MAPA);
    expect(() => validarMapaPrivado(null)).toThrow();
    expect(() => validarMapaPrivado({ etiquetas: [], categorias: [] })).toThrow();
    expect(() => validarMapaPrivado({ ...MAPA, etiquetas: [{ etiqueta: 'x', grupo: 'Z', destino: null, nota: '' }] })).toThrow(/Etiqueta inválida/);
    expect(() => validarMapaPrivado({ ...MAPA, categorias: [{ categoria: '', entidad: 'x', aplicable: true }] })).toThrow();
    expect(() => validarMapaPrivado({ ...MAPA, uniones: [{ persona: 'x' }] })).toThrow();
  });
  it('si existe el mapa privado local, ninguno de sus nombres aparece en el código ni en los tests del repo', () => {
    const ruta = process.env.ENTIDADES_MAPA_PRIVADO ?? 'C:/dev/OCH8-migracion/clients/PRONOIA/wallet-espejo/siembra-entidades/mapa-privado.json';
    if (!existsSync(ruta)) return; // en otro equipo no existe: se omite
    const privado = validarMapaPrivado(JSON.parse(readFileSync(ruta, 'utf8')));
    const nombres = [
      ...privado.etiquetas.map(e => e.destino), ...privado.uniones.flatMap(u => [u.principal, u.otra]),
    ].filter((n): n is string => !!n && n.length >= 8 && !n.includes(' / '));
    // Solo los archivos de ESTA funcionalidad (los demás módulos tienen sus propios fixtures).
    const archivos = [...ls(SRC), ...ls(TESTS)].filter(f => /entidades/.test(path.basename(f)) && f.endsWith('.ts') && !f.endsWith('wallet-entidades-siembra.test.ts'));
    for (const f of archivos) {
      const texto = readFileSync(f, 'utf8').toUpperCase();
      for (const n of nombres) expect(texto.includes(n.toUpperCase()), `${path.basename(f)} contiene un nombre del mapa privado`).toBe(false);
    }
  });
  it('el código de la siembra no revela que existan proveedores ocultos', () => {
    const texto = readFileSync(path.join(SRC, 'utils/entidades-siembra.ts'), 'utf8');
    expect(texto).not.toMatch(/oculta/i);
  });
});

function ls(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(d => (d.isDirectory() ? ls(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}

describe('lógica de la siembra con un mapa sintético', () => {
  it('resume por grupo y escapa el CSV', () => {
    expect(resumenPorGrupo(MAPA.etiquetas)).toEqual({ A: 3, B: 1, C: 2, D: 1 });
    const lineas = generarCsv(MAPA.etiquetas).trim().split('\n');
    expect(lineas).toHaveLength(8);
    expect(lineas[0]).toBe('etiqueta_app,grupo,accion_propuesta,entidad_destino,roles,nota');
  });
  it('dos etiquetas pueden apuntar a UNA sola entidad', () => {
    const sql = sinComentarios(generarSql(MAPA));
    expect((sql.match(/BETO FICTICIO/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
  it('aliasDeEtiqueta quita el prefijo de rol y normaliza', () => {
    expect(aliasDeEtiqueta('Proveedor Zorrilandia')).toBe('ZORRILANDIA');
    expect(aliasDeEtiqueta('Prov NICO FICTICIO')).toBe('NICO FICTICIO');
    expect(aliasDeEtiqueta('Proveedor')).toBe('PROVEEDOR');
    expect(aliasDeEtiqueta('Sra Ximena')).toBe('XIMENA');
  });
  it('NUNCA crea ni borra entidades de forma ejecutable', () => {
    const activo = sinComentarios(generarSql(MAPA)).toLowerCase();
    expect(activo).not.toMatch(/insert into public\.entidades_wallet/);
    expect(activo).not.toMatch(/\b(delete|drop|truncate)\b/);
    expect(activo).not.toMatch(/insert into public\.(proveedores|clientes)/);
  });
  it('lo ejecutable solo toca entidad_reglas y etiqueta_app_original dentro de una transacción', () => {
    const activo = sinComentarios(generarSql(MAPA));
    expect(activo).toMatch(/begin;/);
    expect(activo).toMatch(/commit;/);
    expect(activo).toMatch(/insert into public\.entidad_reglas/);
    const actualizaciones = [...activo.matchAll(/update public\.(\w+) set (\w+)/g)];
    expect(actualizaciones.length).toBeGreaterThan(0);
    for (const u of actualizaciones) expect([u[1], u[2]]).toEqual(['entidades_wallet', 'etiqueta_app_original']);
  });
  it('las categorías aplicables se siembran; las de entidades aún inexistentes y las uniones quedan comentadas', () => {
    const activo = sinComentarios(generarSql(MAPA));
    expect(activo).toContain('CAMIONETA ROJA CAT');
    expect(activo).not.toContain('CAMIONETA AZUL CAT');
    expect(generarSql(MAPA)).toContain('CAMIONETA AZUL CAT');
    expect(activo).not.toContain('entidad_fichas');
    expect(generarSql(MAPA)).toContain('EVA MARIA DOBLE DOBLE');
  });
  it('escapa comillas simples en los nombres', () => {
    const sql = generarSql({ ...MAPA, etiquetas: [{ etiqueta: "D'Angelo", grupo: 'A', destino: "D'ANGELO SRL", nota: '' }] });
    expect(sql).toContain("''");
  });
});

describe('migración (comprobaciones estáticas; el SQL NO está ensayado en una base)', () => {
  const TABLAS = ['entidades_wallet', 'entidad_fichas', 'banca_entidad', 'movimiento_entidades', 'entidad_reglas', 'etiquetado_cola', 'etiquetado_auditoria'];
  it('es atómica, idempotente y con comprobaciones previas', () => {
    expect(MIGRACION).toMatch(/^begin;/m);
    expect(MIGRACION).toMatch(/^commit;/m);
    expect(MIGRACION).toContain('Faltan tablas base');
    for (const t of TABLAS) expect(MIGRACION).toMatch(new RegExp(`create table if not exists public\\.${t}\\b`));
    expect(MIGRACION).not.toMatch(/create table (?!if not exists)/);
    expect(MIGRACION).not.toMatch(/create (unique )?index (?!if not exists)/);
  });
  it('RLS deny-all en las 7 tablas; funciones solo para service_role', () => {
    for (const t of TABLAS) expect(MIGRACION).toContain(`'${t}'`);
    expect(MIGRACION).toContain('enable row level security');
    expect(MIGRACION).toContain('revoke all on public.%I from anon, authenticated');
    expect(MIGRACION).toContain('using (false) with check (false)');
    for (const f of ['etiquetado_aplicar\\([^)]*\\)', 'etiquetado_regla_cambiar\\([^)]*\\)', 'entidades_wallet_sincronizar\\(\\)', 'entidades_normalizar\\(text\\)']) {
      expect(MIGRACION, f).toMatch(new RegExp(`revoke execute on function public\\.${f} from public, anon, authenticated`));
      expect(MIGRACION, f).toMatch(new RegExp(`grant execute on function public\\.${f} to service_role`));
    }
  });
  it('todas las funciones fijan search_path con pg_temp', () => {
    const funciones = [...MIGRACION.matchAll(/create or replace function[\s\S]*?(?:as \$\$|as \$f\$)/g)].map(m => m[0]);
    expect(funciones.length).toBeGreaterThanOrEqual(6);
    for (const f of funciones) expect(f, f.slice(0, 80)).toContain('set search_path = public, pg_temp');
  });
  it('NO modifica ninguna tabla existente, ni agrega columnas a movimientos; sus únicos triggers son sobre tablas propias', () => {
    const activo = sinComentarios(MIGRACION).toLowerCase();
    expect(activo).not.toMatch(/alter table public\.(movimientos|proveedores|clientes|cambistas|bancas|users|vehiculos|nomina_)/);
    expect(activo).not.toMatch(/\bdrop\b/);
    expect(activo).not.toMatch(/\bdelete from public\.(movimientos|proveedores|clientes)/);
    const triggers = [...activo.matchAll(/create (?:or replace )?trigger \w+ [^;]*? on public\.(\w+)/g)].map(m => m[1]);
    expect(triggers.sort()).toEqual(['entidad_fichas', 'entidades_wallet']);
  });
  it('toda referencia a users tiene ON DELETE SET NULL', () => {
    const refs = [...MIGRACION.matchAll(/references public\.users\(id\)([^,\n]*)/g)];
    expect(refs.length).toBeGreaterThanOrEqual(7);
    for (const r of refs) expect(r[1], r[0]).toContain('on delete set null');
  });
  it('CARRERA: bloquea la fila del movimiento para escritura y el modo automático no pisa lo humano ni en ON CONFLICT', () => {
    expect(MIGRACION).toMatch(/where m\.id = p_movimiento_id for no key update;/);
    expect(MIGRACION).not.toMatch(/for share/);
    expect(MIGRACION).toMatch(/p_modo = 'automatica' and v_hay_prev and\s+\(v_prev_estado in \('confirmada','importada'\) or \(v_prev_estado = 'no_aplica' and v_prev_fuente = 'manual'\)\)/);
    const conflictos = [...MIGRACION.matchAll(/on conflict \(movimiento_id, rol\) do update set[\s\S]*?;/g)].map(m => m[0]);
    expect(conflictos).toHaveLength(2);
    for (const c of conflictos) {
      expect(c).toMatch(/where p_modo = 'manual' or/);
      expect(c).toMatch(/movimiento_entidades\.estado not in \('confirmada','importada'\)/);
    }
    expect(conflictos[0]).toMatch(/movimiento_entidades\.estado = 'no_aplica' and movimiento_entidades\.fuente = 'manual'/);
  });
  it('el aprendizaje exige usuarios distintos y las reglas de categoría aprendidas nacen pendientes (columnas en la base)', () => {
    expect(MIGRACION).toMatch(/confirmadores uuid\[\] not null default '\{\}' check \(cardinality\(confirmadores\) <= 20\)/);
    expect(MIGRACION).toMatch(/desactivadores uuid\[\] not null default '\{\}' check \(cardinality\(desactivadores\) <= 20\)/);
    expect(MIGRACION).toMatch(/aprobada\s+boolean not null default true/);
  });
  it('la función de reglas audita en la misma transacción, es idempotente y nunca borra', () => {
    const f = MIGRACION.match(/create or replace function public\.etiquetado_regla_cambiar[\s\S]*?end \$\$;/)?.[0] ?? '';
    expect(f).toContain('insert into public.etiquetado_auditoria');
    expect(f).toContain("'cambio', false");
    expect(f).not.toMatch(/\bdelete\b/i);
  });
  it('una ficha no puede estar en dos entidades (triggers sobre las dos tablas propias)', () => {
    expect(MIGRACION).toContain('trg_entidad_fichas_unica');
    expect(MIGRACION).toContain('trg_entidades_wallet_ficha_unica');
    expect(MIGRACION).toContain("Esa ficha ya pertenece a otra persona o entidad.");
  });
  it('la sincronización también actualiza nombre y estado activo, sin chocar con otra entidad activa', () => {
    const f = MIGRACION.match(/create or replace function public\.entidades_wallet_sincronizar[\s\S]*?end \$\$;/)?.[0] ?? '';
    expect(f).toContain('update public.entidades_wallet e');
    expect(f).toContain('set activo = n.activo');
    expect(f).toContain("'actualizadas', v_actualizadas");
    expect((f.match(/not exists \(select 1 from public\.entidades_wallet x where x\.id <> e\.id/g) ?? []).length).toBe(2);
  });
  it('la función de aplicar y el servicio usan los mismos 12 parámetros', () => {
    const firma = MIGRACION.match(/create or replace function public\.etiquetado_aplicar\(([\s\S]*?)\) returns jsonb/)?.[1] ?? '';
    const parametros = firma.split(',').map(p => p.trim().split(/\s+/)[0]);
    const servicio = readFileSync(path.join(SRC, 'services/entidades-etiquetado-service.ts'), 'utf8');
    const usados = [...(servicio.match(/rpc\('etiquetado_aplicar', \{([\s\S]*?)\}\)/)?.[1] ?? '').matchAll(/(p_\w+):/g)].map(m => m[1]);
    expect(parametros).toHaveLength(12);
    expect([...usados].sort()).toEqual([...parametros].sort());
  });
});

describe('normalización SQL = normalización TypeScript', () => {
  const sql = MIGRACION.match(/translate\(upper\(left\(coalesce\(p_texto, ''\), 500\)\), '([^']+)', '([^']+)'\)/);
  it('la tabla de acentos del SQL tiene el mismo largo en ambos lados y cubre Ç, Ã, Õ, Ñ y Å', () => {
    expect(sql).not.toBeNull();
    const [, de, a] = sql as RegExpMatchArray;
    expect([...de]).toHaveLength([...a].length);
    for (const c of 'ÇÃÕÑÅ') expect(de).toContain(c);
  });
  it('cada letra con acento se normaliza igual en SQL y en TypeScript', () => {
    const [, de, a] = sql as RegExpMatchArray;
    const mapa = new Map([...de].map((c, i) => [c, [...a][i]] as const));
    for (const [c, esperado] of mapa) {
      expect(normalizarTexto(`x${c}y`), c).toBe(`X${esperado}Y`);
      expect(normalizarTexto(`x${c.toLowerCase()}y`), c.toLowerCase()).toBe(`X${esperado}Y`);
    }
  });
  it('las siglas con punto: la regla del SQL existe y TypeScript la cumple (P.S, P. S, P S -> PS)', () => {
    expect(MIGRACION).toContain("'\\m([A-Z])\\.\\s*(?=[A-Z]\\M)', '\\1', 'g'");
    expect(MIGRACION).toContain("'P S', 'PS'");
    for (const e of ['caja P.S', 'caja P. S', 'caja P S']) expect(normalizarTexto(e)).toBe('CAJA PS');
    expect(normalizarTexto('Peña, Ç Ã/Õ')).toBe('PENA C A O');
  });
});

describe('rollback', () => {
  const TABLAS = ['entidades_wallet', 'entidad_fichas', 'banca_entidad', 'movimiento_entidades', 'entidad_reglas', 'etiquetado_cola', 'etiquetado_auditoria'];
  it('protege TODO el trabajo humano y apunta al archivo forzado (no a una variable imposible de usar)', () => {
    for (const parte of ["estado in ('confirmada', 'importada')", "estado = 'no_aplica' and fuente = 'manual'", "origen in ('manual', 'siembra_app')",
      "origen in ('manual', 'aprendida')", 'from public.entidad_fichas', 'from public.banca_entidad']) {
      expect(ROLLBACK, parte).toContain(parte);
    }
    expect(ROLLBACK).toContain('migration_entidades_wallet_ROLLBACK_FORZADO.sql');
    expect(ROLLBACK).not.toContain('set local app.');
    expect(ROLLBACK).not.toContain('current_setting');
  });
  it('el no_aplica AUTOMÁTICO de los traslados no cuenta como trabajo humano', () => {
    expect(ROLLBACK).not.toMatch(/estado in \([^)]*'no_aplica'/);
  });
  it('quita solo lo creado, es atómico e idempotente', () => {
    for (const t of TABLAS) expect(ROLLBACK).toMatch(new RegExp(`drop table if exists public\\.${t};`));
    for (const f of ['etiquetado_aplicar', 'etiquetado_regla_cambiar', 'entidades_wallet_sincronizar', 'entidades_normalizar', 'entidad_fichas_unica', 'entidades_wallet_ficha_unica']) {
      expect(ROLLBACK).toContain(`drop function if exists public.${f}`);
    }
    expect(ROLLBACK).toMatch(/^begin;/m);
    expect(ROLLBACK).toMatch(/^commit;/m);
    expect(sinComentarios(ROLLBACK)).not.toMatch(/alter table|delete from|truncate/i);
  });
  it('el forzado advierte, respalda cada tabla antes de borrar y no pisa un respaldo previo', () => {
    expect(FORZADO).toMatch(/ADVERTENCIA/);
    expect(FORZADO).toContain("create table public._bak_%I as select * from public.%I");
    expect(FORZADO.indexOf('create table public._bak_')).toBeLessThan(FORZADO.indexOf('drop table if exists'));
    expect(FORZADO).toContain('Ya existe el respaldo public._bak_');
    for (const t of TABLAS) expect(FORZADO).toMatch(new RegExp(`drop table if exists public\\.${t};`));
    expect(sinComentarios(FORZADO)).not.toMatch(/alter table public\.(movimientos|proveedores|clientes|users)|delete from|truncate/i);
  });
});
