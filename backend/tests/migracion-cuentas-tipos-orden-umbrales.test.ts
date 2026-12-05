import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TIPOS_WALLET } from '../../shared/types/banca-wallet.js';

/** Guardas de la migración M2 de T8 (solo lectura del archivo; NO se aplica en ninguna base). */
const leer = (n: string): string => readFileSync(join(__dirname, '..', '..', 'docs', n), 'utf8');
const sql = leer('migration_cuentas_tipos_orden_umbrales.sql');
const rollback = leer('migration_cuentas_tipos_orden_umbrales_ROLLBACK.sql');
const COLUMNAS = ['tipo_wallet', 'numero_cuenta', 'saldo_minimo', 'saldo_maximo', 'orden'];

describe('migration_cuentas_tipos_orden_umbrales.sql', () => {
  it('es atómica (begin/commit) y comprueba que exista bancas antes de tocar nada', () => {
    expect(sql).toMatch(/^begin;/m);
    expect(sql).toMatch(/^commit;/m);
    expect(sql.indexOf("to_regclass('public.bancas')")).toBeLessThan(sql.indexOf('alter table public.bancas'));
  });

  it('agrega las 5 columnas de forma idempotente y sin default (las cuentas actuales quedan en NULL)', () => {
    for (const c of COLUMNAS) expect(sql).toMatch(new RegExp(`add column if not exists ${c}\\b`));
    expect(sql).not.toMatch(/add column[^;]*\bdefault\b/i);
  });

  it('cada restricción se crea solo si no existe', () => {
    for (const c of ['bancas_tipo_wallet_check', 'bancas_numero_cuenta_largo', 'bancas_umbrales_coherentes', 'bancas_orden_no_negativo']) {
      expect(sql).toMatch(new RegExp(`conname = '${c}'`));
    }
  });

  it('la restricción de tipo lista exactamente los 10 tipos de la app', () => {
    for (const t of TIPOS_WALLET) expect(sql).toContain(`'${t}'`);
    const restriccion = sql.slice(sql.indexOf('bancas_tipo_wallet_check'), sql.indexOf('bancas_numero_cuenta_largo'));
    expect((restriccion.match(/'(cuenta_general|efectivo|cuenta_corriente|tarjeta_credito|cuenta_ahorros|bono|seguro|inversion|prestamo|hipoteca)'/g) ?? [])).toHaveLength(10);
  });

  it('EXIGE categorias_wallet y auditoria_ediciones (el ajuste falla cerrado) y crea la categoría "Ajuste de saldo" solo si no existe', () => {
    expect(sql).toMatch(/to_regclass\('public\.categorias_wallet'\) is null then\s+raise exception/);
    expect(sql).toMatch(/to_regclass\('public\.auditoria_ediciones'\) is null then\s+raise exception/);
    expect(sql).toMatch(/not exists \(\s*select 1 from public\.categorias_wallet/);
    expect(sql).toContain("'Ajuste de saldo', 'AMBOS'");
  });

  it('NO duplica la columna grupo_wallet (tiene su propia migración) y documenta el orden de aplicación', () => {
    expect(sql).not.toMatch(/add column if not exists grupo_wallet/);
    expect(sql).toContain('migration_bancas_grupo_wallet.sql');
  });

  it('no toca saldos ni movimientos existentes', () => {
    expect(sql).not.toMatch(/\bdelete\b[^;]*\b(bancas|movimientos)\b/i);
    expect(sql).not.toMatch(/update\s+public\.bancas\s+b?\s*set\s+saldo/i);
    expect(sql).not.toMatch(/\bsaldo\s*=\s*(saldo|v_|p_)/i);
  });
});

/** Cuerpos de las dos funciones SQL de la migración. */
const ajuste = sql.slice(sql.indexOf('create or replace function public.ajustar_saldo_banca'), sql.indexOf('create or replace function public.reordenar_bancas'));
const orden = sql.slice(sql.indexOf('create or replace function public.reordenar_bancas'));

describe('public.ajustar_saldo_banca: atomicidad contra la concurrencia (TOCTOU)', () => {
  it('bloquea la fila de la cuenta con `for update` ANTES de comparar el saldo y de insertar', () => {
    const bloqueo = ajuste.indexOf('for update');
    expect(bloqueo).toBeGreaterThan(-1);
    expect(bloqueo).toBeLessThan(ajuste.indexOf('if v_act <> v_esp'));
    expect(bloqueo).toBeLessThan(ajuste.indexOf('insert into public.movimientos'));
  });

  it('valida que el saldo actual es el esperado y, si no, devuelve conflicto SIN insertar', () => {
    const comparacion = ajuste.indexOf('if v_act <> v_esp');
    const conflicto = ajuste.indexOf("'conflicto', true");
    expect(comparacion).toBeGreaterThan(-1);
    expect(conflicto).toBeGreaterThan(comparacion);
    expect(conflicto).toBeLessThan(ajuste.indexOf('insert into public.movimientos'));
  });

  it('inserta el movimiento con el mismo insert que el backend (el trigger de saldo lo aplica) y NO edita bancas.saldo', () => {
    expect(ajuste).toMatch(/insert into public\.movimientos \(tipo, monto, moneda, descripcion, banca_origen_id, fecha, registrado_por, categoria_id\)/);
    expect(ajuste).not.toMatch(/update\s+public\.bancas/i);
    expect(ajuste).not.toMatch(/saldo\s*=\s*/i);
  });

  it('la moneda sale de la fila de la cuenta (no hay parámetro de moneda)', () => {
    expect(ajuste).toMatch(/select b\.saldo, b\.moneda/);
    expect(ajuste).not.toMatch(/p_moneda/);
  });

  it('verifica el saldo final contra el objetivo y revierte con `raise exception` si no coincide', () => {
    const verif = ajuste.indexOf('if abs(v_final - p_saldo_objetivo) >= 0.005');
    expect(verif).toBeGreaterThan(ajuste.indexOf('insert into public.movimientos'));
    expect(ajuste.slice(verif, verif + 400)).toContain('raise exception');
  });

  it('la auditoría va en la MISMA función (misma transacción) y después de verificar el saldo', () => {
    const auditoria = ajuste.indexOf('insert into public.auditoria_ediciones');
    expect(auditoria).toBeGreaterThan(ajuste.indexOf('if abs(v_final - p_saldo_objetivo) >= 0.005'));
    expect(ajuste).toContain("'ajuste_saldo'");
    expect(ajuste).toContain("'movimiento_banca'");
  });

  it('rechaza objetivo negativo, más de 2 decimales, motivo corto, cuenta archivada o inexistente y diferencia cero', () => {
    for (const texto of ['no puede quedar negativo', 'máximo 2 decimales', 'Escribe el motivo', 'está archivada', 'La cuenta no existe', 'no hay nada que ajustar', 'Falta la categoría']) {
      expect(ajuste).toContain(texto);
    }
  });

  it('es una sola función plpgsql (una transacción) con search_path vacío y sin permiso para public/anon/authenticated', () => {
    expect(ajuste).toMatch(/language plpgsql/);
    expect(ajuste).toMatch(/set search_path = ''/);
    expect(sql).toMatch(/revoke execute on function public\.ajustar_saldo_banca\([^)]*\) from public, anon, authenticated;/);
    // Sin control de transacción propio (los comentarios no cuentan).
    expect(ajuste.replace(/--.*$/gm, '')).not.toMatch(/\bcommit\b|\brollback\b/i);
  });
});

describe('public.reordenar_bancas: orden global atómico', () => {
  it('serializa con un bloqueo consultivo por transacción y escribe con UNA sola sentencia UPDATE', () => {
    expect(orden).toContain("pg_advisory_xact_lock(hashtext('bancas_orden'))");
    expect(orden.match(/\bupdate public\.bancas\b/g)).toHaveLength(1);
    expect(orden.indexOf('pg_advisory_xact_lock')).toBeLessThan(orden.indexOf('update public.bancas'));
  });

  it('solo escribe la columna orden y valida ids repetidos o inexistentes', () => {
    expect(orden).toMatch(/set orden = s\.pos - 1/);
    expect(orden).not.toMatch(/set\s+(saldo|nombre)/i);
    expect(orden).toContain('Hay cuentas repetidas');
    expect(orden).toContain('no existe');
  });

  it('las cuentas indicadas ocupan solo las posiciones que ya tenían (ranuras) y las demás no se mueven', () => {
    expect(orden).toContain('ranuras');
    expect(orden).toMatch(/where not \(a\.id = any\(p_ids\)\)/);
  });

  it('sin permiso de ejecución para public/anon/authenticated', () => {
    expect(sql).toMatch(/revoke execute on function public\.reordenar_bancas\(uuid\[\]\) from public, anon, authenticated;/);
  });
});

describe('migration_cuentas_tipos_orden_umbrales_ROLLBACK.sql', () => {
  it('quita las dos funciones (con su firma completa)', () => {
    expect(rollback).toMatch(/drop function if exists public\.ajustar_saldo_banca\(uuid, numeric, numeric, text, text, uuid, date, uuid\)/);
    expect(rollback).toMatch(/drop function if exists public\.reordenar_bancas\(uuid\[\]\)/);
  });

  it('es atómico, idempotente y quita las 5 columnas y sus restricciones', () => {
    expect(rollback).toMatch(/^begin;/m);
    expect(rollback).toMatch(/^commit;/m);
    for (const c of COLUMNAS) expect(rollback).toMatch(new RegExp(`drop column if exists ${c}\\b`));
    expect(rollback.match(/drop constraint if exists/g)).toHaveLength(4);
  });

  it('solo borra la categoría de ajuste si ningún movimiento la usa', () => {
    expect(rollback).toMatch(/not exists \(\s*select 1 from public\.movimientos m/);
  });
});

describe('endurecimiento tras la revisión de base de datos', () => {
  const verificacion = join('C:', 'dev', 'OCH8-migracion', 'clients', 'PRONOIA', 'wallet-espejo', 'N-verificacion-migracion-cuentas.sql');

  it('las variables que se insertan en columnas de tipo dudoso se declaran con %type (tipo y moneda de movimientos/bancas)', () => {
    expect(ajuste).toMatch(/v_tipo\s+public\.movimientos\.tipo%type/);
    expect(ajuste).toMatch(/v_moneda\s+public\.bancas\.moneda%type/);
    expect(ajuste).toMatch(/v_mov\s+public\.movimientos\.id%type/);
    expect(ajuste).not.toMatch(/v_tipo\s+text/);
  });

  it('la categoría de ajuste existente se REACTIVA y se deja en AMBOS (idempotente); más de una raíz con ese nombre detiene la migración', () => {
    const bloque = sql.slice(sql.indexOf('-- 3. Categoría'), sql.indexOf('-- 4. Ajuste de saldo'));
    expect(bloque).toMatch(/set activo = true, tipo = 'AMBOS'/);
    expect(bloque).toMatch(/activo is distinct from true or tipo is distinct from 'AMBOS'/);
    expect(bloque).toMatch(/v_n > 1 then\s+raise exception/);
    expect(bloque).toMatch(/v_n = 0 then\s+insert into public\.categorias_wallet/);
  });

  it('el saldo negativo solo se admite en tarjeta_credito, prestamo e hipoteca (leído de la fila ya bloqueada)', () => {
    const lectura = ajuste.indexOf('for update');
    const regla = ajuste.indexOf("not in ('tarjeta_credito', 'prestamo', 'hipoteca')");
    expect(regla).toBeGreaterThan(lectura);
    expect(regla).toBeLessThan(ajuste.indexOf('insert into public.movimientos'));
    expect(ajuste).toContain('b.tipo_wallet');
  });

  it('valida entradas nulas, longitudes con tope y que la categoría sea EXACTAMENTE la de "Ajuste de saldo" (raíz, activa, AMBOS)', () => {
    expect(ajuste).toMatch(/p_usuario is null or p_fecha is null or p_descripcion is null/);
    expect(ajuste).toMatch(/char_length\(p_motivo\) > 150 or char_length\(p_descripcion\) > 200/);
    expect(ajuste).toMatch(/c\.id = p_categoria_id and c\.padre_id is null and lower\(btrim\(c\.nombre\)\) = 'ajuste de saldo'/);
    expect(ajuste).toMatch(/c\.activo and c\.tipo = 'AMBOS'/);
  });

  it('decimales: el objetivo con más de 2 decimales se rechaza y el chequeo final tolera solo menos de medio centavo', () => {
    expect(ajuste).toMatch(/p_saldo_objetivo <> round\(p_saldo_objetivo, 2\)/);
    expect(ajuste).toMatch(/abs\(v_final - p_saldo_objetivo\) >= 0\.005/);
  });

  it('lock_timeout acotado en las dos funciones (no se cuelgan esperando un bloqueo)', () => {
    expect(ajuste).toContain("set_config('lock_timeout', '10s', true)");
    expect(orden).toContain("set_config('lock_timeout', '10s', true)");
  });

  it('reordenar_bancas: rechaza NULL dentro de p_ids y bloquea las filas de bancas ORDENADAS POR ID antes del UPDATE', () => {
    expect(orden).toMatch(/where x is null\) then\s+raise exception 'Hay una cuenta vacía/);
    const bloqueo = orden.indexOf('perform 1 from public.bancas b order by b.id for no key update');
    expect(bloqueo).toBeGreaterThan(orden.indexOf('pg_advisory_xact_lock'));
    expect(bloqueo).toBeLessThan(orden.indexOf('update public.bancas'));
  });

  it('permisos como las demás RPC: revoke a public/anon/authenticated y grant EXPLÍCITO a service_role', () => {
    expect(sql).toMatch(/grant execute on function public\.ajustar_saldo_banca\([^)]*\) to service_role;/);
    expect(sql).toMatch(/grant execute on function public\.reordenar_bancas\(uuid\[\]\) to service_role;/);
  });

  it('recarga el esquema de PostgREST al final (migración y rollback), después del commit', () => {
    expect(sql.trimEnd().endsWith("notify pgrst, 'reload schema';")).toBe(true);
    expect(sql.lastIndexOf('commit;')).toBeLessThan(sql.lastIndexOf('notify pgrst'));
    expect(rollback.trimEnd().endsWith("notify pgrst, 'reload schema';")).toBe(true);
  });

  it('documenta el orden global (secuencia completa), los decimales, el negativo de deuda y los reportes', () => {
    for (const texto of ['secuencia completa', 'DECIMALES', 'REGLA DE SALDO NEGATIVO', 'REPORTES', 'NO VERIFICADO']) expect(sql).toContain(texto);
  });

  it('el script de verificación del operador existe y es SOLO LECTURA (solo SELECT, sin ejecutar las funciones nuevas)', () => {
    expect(existsSync(verificacion)).toBe(true);
    const codigo = readFileSync(verificacion, 'utf8').replace(/--.*$/gm, '');
    expect(codigo).not.toMatch(/\b(insert|update|delete|drop|alter|create|truncate|grant|revoke)\b/i);
    expect(codigo).not.toMatch(/\bselect\s+public\.(ajustar_saldo_banca|reordenar_bancas)/i);
    expect((codigo.match(/\bselect\b/gi) ?? []).length).toBeGreaterThan(10);
  });
});
