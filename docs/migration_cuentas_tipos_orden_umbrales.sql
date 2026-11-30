-- =============================================================================
-- Wallet nueva (T8): tipos de cuenta, número de cuenta, saldo mínimo/máximo, orden global, categoría de ajuste
-- y las dos funciones que hacen atómicos el "Ajustar saldo" y el reordenamiento.
--
--   * bancas.tipo_wallet     : uno de los 10 tipos de la app (null = se deduce de grupo_wallet / tipo).
--   * bancas.numero_cuenta   : número de cuenta bancaria (texto libre, opcional, hasta 40 caracteres).
--   * bancas.saldo_minimo    : umbral de aviso EN PANTALLA (D-21); null = apagado. Sin notificaciones push.
--   * bancas.saldo_maximo    : ídem para el máximo; null = apagado. Con los dos encendidos, mínimo < máximo.
--   * bancas.orden           : posición GLOBAL de la cuenta (D-11 b); null = sin orden guardado.
--   * categorias_wallet      : categoría raíz "Ajuste de saldo" (tipo AMBOS, activa) para los ajustes (D-07 b).
--   * public.ajustar_saldo_banca(...) : ajuste de saldo en UNA transacción (ver abajo).
--   * public.reordenar_bancas(uuid[]) : orden global en UNA sentencia atómica, serializada.
--
-- AJUSTAR SALDO (TOCA DINERO). La función bloquea la fila de la cuenta (`for update`), comprueba que el saldo actual es
-- el que la persona vio (si no, devuelve {conflicto:true} SIN insertar nada), inserta el movimiento de ajuste con el
-- MISMO insert que usa el backend para ingresos/egresos manuales (backend/src/services/banca-service.ts crearMovimiento:
-- no existe una RPC de creación; es un insert en public.movimientos y el TRIGGER de saldo existente aplica el saldo, que
-- aquí NO se duplica ni se evita), verifica que el saldo final es el objetivo (si no, `raise exception` revierte todo) y
-- deja la entrada de auditoría en la misma transacción. Los movimientos concurrentes de otras operaciones esperan en el
-- bloqueo de la fila (el trigger de saldo actualiza esa misma fila), así que no pueden colarse entre la lectura y el insert.
-- Nunca se edita bancas.saldo directamente.
--
-- REGLA DE SALDO NEGATIVO (decisión por defecto, pendiente de confirmar por Julio): un ajuste puede dejar la cuenta en
-- negativo SOLO si su tipo_wallet es de deuda (tarjeta_credito, prestamo, hipoteca); en las demás el objetivo debe ser >= 0.
-- La misma regla vive en el backend (utils/ajuste-saldo.ts) y en el frontend (wallet-tipos-cuenta.ts); un test las compara.
--
-- DECIMALES: el objetivo admite como máximo 2 decimales (si trae más, se rechaza). Si el saldo guardado tuviera
-- fracciones de centavo, el ajuste se calcula sobre el saldo REDONDEADO a centavos; la verificación final tolera solo
-- una diferencia menor a medio centavo respecto al objetivo (esa fracción heredada no se corrige ni se oculta).
--
-- ORDEN GLOBAL: el cliente envía SIEMPRE la secuencia completa que está viendo (todas las cuentas de su pantalla) y la
-- función la escribe tal cual en las posiciones que esas cuentas ocupan; solo las cuentas que quien reordena NO ve
-- (p. ej. archivadas ocultas) conservan su posición. Así el resultado no depende del collation de la base: el
-- desempate por nombre (SQL, collation de la base; pantalla, localeCompare 'es') solo decide dónde caen esas cuentas
-- ocultas y las que aún no tienen `orden` la primera vez.
--
-- REPORTES: los ajustes quedan como un ingreso o egreso normal con la categoría "Ajuste de saldo", así que cuentan en
-- los reportes y estadísticas por categoría (NO VERIFICADO si algún reporte ya los excluye). Para excluirlos, filtrar
-- por la categoría raíz de nombre "Ajuste de saldo" (movimientos.categoria_id) en los reportes de ingresos/gastos.
--
-- ORDEN DE APLICACIÓN
--   1. docs/migration_bancas_grupo_wallet.sql   (columna grupo_wallet; NO está aplicada en producción a 2026-11-20;
--      esta migración no la duplica, pero la pantalla guarda tipo y grupo juntos: aplícala antes).
--   2. docs/migration_wallet_categorias.sql     (tabla categorias_wallet y movimientos.categoria_id: ya aplicada;
--      esta migración la EXIGE: el ajuste de saldo falla cerrado sin la categoría).
--   3. docs/migration_auditoria_ediciones.sql   (ya aplicada; la auditoría del ajuste es obligatoria).
--   4. ESTA migración. Verificación antes/después: clients/PRONOIA/wallet-espejo/N-verificacion-migracion-cuentas.sql
--
-- No toca saldos, movimientos ni registros existentes (salvo reactivar/ensanchar la categoría "Ajuste de saldo" si ya
-- existía archivada o no AMBOS): las cuentas actuales quedan con las columnas nuevas en NULL. El backend y la UI
-- degradan con un mensaje claro mientras esta migración no esté aplicada.
-- Idempotente y atómica (una sola transacción). No se aplica desde el código.
-- ROLLBACK: docs/migration_cuentas_tipos_orden_umbrales_ROLLBACK.sql
-- CÓMO APLICAR: Supabase Studio -> SQL Editor, con backup previo.
-- =============================================================================

begin;

-- 0. Comprobaciones previas -------------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.bancas') is null then
    raise exception 'Falta la tabla public.bancas: no se puede aplicar esta migración.';
  end if;
  if to_regclass('public.movimientos') is null then
    raise exception 'Falta la tabla public.movimientos: no se puede aplicar esta migración.';
  end if;
  if to_regclass('public.categorias_wallet') is null then
    raise exception 'Falta public.categorias_wallet: aplica antes docs/migration_wallet_categorias.sql.';
  end if;
  if to_regclass('public.auditoria_ediciones') is null then
    raise exception 'Falta public.auditoria_ediciones: aplica antes docs/migration_auditoria_ediciones.sql.';
  end if;
end $$;

-- 1. Columnas nuevas ----------------------------------------------------------------------------------------------
alter table public.bancas
  add column if not exists tipo_wallet   text,
  add column if not exists numero_cuenta text,
  add column if not exists saldo_minimo  numeric(18,2),
  add column if not exists saldo_maximo  numeric(18,2),
  add column if not exists orden         integer;

-- 2. Restricciones (cada una solo si no existe) ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bancas_tipo_wallet_check' and conrelid = 'public.bancas'::regclass) then
    alter table public.bancas add constraint bancas_tipo_wallet_check
      check (tipo_wallet is null or tipo_wallet in (
        'cuenta_general','efectivo','cuenta_corriente','tarjeta_credito','cuenta_ahorros',
        'bono','seguro','inversion','prestamo','hipoteca'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'bancas_numero_cuenta_largo' and conrelid = 'public.bancas'::regclass) then
    alter table public.bancas add constraint bancas_numero_cuenta_largo
      check (numero_cuenta is null or char_length(numero_cuenta) <= 40);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'bancas_umbrales_coherentes' and conrelid = 'public.bancas'::regclass) then
    alter table public.bancas add constraint bancas_umbrales_coherentes
      check (saldo_minimo is null or saldo_maximo is null or saldo_minimo < saldo_maximo);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'bancas_orden_no_negativo' and conrelid = 'public.bancas'::regclass) then
    alter table public.bancas add constraint bancas_orden_no_negativo
      check (orden is null or orden >= 0);
  end if;
end $$;

-- 3. Categoría "Ajuste de saldo" (raíz, AMBOS, activa) ---------------------------------------------------------------
-- Si ya existía (archivada o solo INGRESO/EGRESO) se reactiva y se deja en AMBOS: ensanchar el tipo de una raíz y
-- reactivarla es seguro para el trigger de categorías (no estrecha nada). Más de una raíz con ese nombre normalizado
-- no es seguro de arreglar solo: se detiene con un aviso claro.
do $$
declare
  v_n integer;
begin
  select count(*) into v_n
    from public.categorias_wallet
   where padre_id is null and lower(btrim(nombre)) = 'ajuste de saldo';
  if v_n > 1 then
    raise exception 'Hay % categorías raíz llamadas "Ajuste de saldo": deja una sola y vuelve a aplicar esta migración.', v_n;
  elsif v_n = 0 then
    insert into public.categorias_wallet (nombre, tipo, color, padre_id, activo)
    values ('Ajuste de saldo', 'AMBOS', '#475569', null, true);
  else
    update public.categorias_wallet
       set activo = true, tipo = 'AMBOS'
     where padre_id is null and lower(btrim(nombre)) = 'ajuste de saldo'
       and (activo is distinct from true or tipo is distinct from 'AMBOS');
  end if;
end $$;

-- 4. Ajuste de saldo atómico ---------------------------------------------------------------------------------------
create or replace function public.ajustar_saldo_banca(
  p_banca_id       uuid,
  p_saldo_esperado numeric,
  p_saldo_objetivo numeric,
  p_motivo         text,
  p_descripcion    text,
  p_usuario        uuid,
  p_fecha          date,
  p_categoria_id   uuid
)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_saldo      public.bancas.saldo%type;
  v_moneda     public.bancas.moneda%type;
  v_archivada  boolean;
  v_wallet     public.bancas.tipo_wallet%type;
  v_act        bigint;
  v_esp        bigint;
  v_obj        bigint;
  v_dif        bigint;
  v_tipo       public.movimientos.tipo%type;
  v_mov        public.movimientos.id%type;
  v_final      numeric;
  v_usuario    text;
begin
  -- Entradas: nada nulo, longitudes con tope y objetivo con a lo sumo 2 decimales.
  if p_banca_id is null or p_usuario is null or p_fecha is null or p_descripcion is null
     or p_saldo_objetivo is null or p_saldo_esperado is null then
    raise exception 'Faltan datos del ajuste de saldo.';
  end if;
  if p_motivo is null or char_length(btrim(p_motivo)) < 3 then
    raise exception 'Escribe el motivo del ajuste.';
  end if;
  if char_length(p_motivo) > 150 or char_length(p_descripcion) > 200 then
    raise exception 'El motivo del ajuste es demasiado largo.';
  end if;
  if abs(p_saldo_objetivo) > 1000000000000 then
    raise exception 'El saldo es demasiado grande.';
  end if;
  if p_saldo_objetivo <> round(p_saldo_objetivo, 2) then
    raise exception 'El saldo admite como máximo 2 decimales.';
  end if;
  -- Solo la categoría "Ajuste de saldo" (raíz, activa, AMBOS) es válida para un ajuste.
  if p_categoria_id is null or not exists (
    select 1 from public.categorias_wallet c
     where c.id = p_categoria_id and c.padre_id is null and lower(btrim(c.nombre)) = 'ajuste de saldo'
       and c.activo and c.tipo = 'AMBOS'
  ) then
    raise exception 'Falta la categoría "Ajuste de saldo": aplica la migración de cuentas.';
  end if;

  -- Espera acotada: si otra operación tiene la cuenta bloqueada mucho tiempo, falla en vez de colgarse.
  perform set_config('lock_timeout', '10s', true);

  -- Bloqueo de la fila: desde aquí ningún otro movimiento puede cambiar el saldo de esta cuenta hasta el commit.
  select b.saldo, b.moneda, coalesce(b.archivada, false), b.tipo_wallet
    into v_saldo, v_moneda, v_archivada, v_wallet
    from public.bancas b
   where b.id = p_banca_id
     for update;
  if not found then
    raise exception 'La cuenta no existe.';
  end if;
  if v_archivada then
    raise exception 'La cuenta está archivada: restáurala antes de ajustar su saldo.';
  end if;
  -- Saldo negativo: solo en cuentas de deuda (tarjeta de crédito, préstamo, hipoteca).
  if p_saldo_objetivo < 0 and coalesce(v_wallet, '') not in ('tarjeta_credito', 'prestamo', 'hipoteca') then
    raise exception 'El saldo de esta cuenta no puede quedar negativo (solo tarjeta de crédito, préstamo e hipoteca admiten saldo negativo).';
  end if;

  v_act := round(v_saldo * 100)::bigint;
  v_esp := round(p_saldo_esperado * 100)::bigint;
  v_obj := round(p_saldo_objetivo * 100)::bigint;

  -- El saldo cambió desde que la persona lo vio: NO se inserta nada.
  if v_act <> v_esp then
    return jsonb_build_object('conflicto', true, 'saldoActual', v_saldo);
  end if;

  v_dif := v_obj - v_act;
  if v_dif = 0 then
    raise exception 'La cuenta ya tiene ese saldo: no hay nada que ajustar.';
  end if;
  v_tipo := case when v_dif > 0 then 'ingreso' else 'egreso' end;

  -- Mismo insert que el backend usa para un ingreso/egreso manual; el trigger de saldo existente lo aplica.
  insert into public.movimientos (tipo, monto, moneda, descripcion, banca_origen_id, fecha, registrado_por, categoria_id)
  values (v_tipo, abs(v_dif)::numeric / 100, v_moneda, p_descripcion, p_banca_id, p_fecha, p_usuario, p_categoria_id)
  returning id into v_mov;

  -- Verificación final: el saldo debe quedar en el objetivo (tolerancia: menos de medio centavo, por si el saldo
  -- guardado traía fracciones de centavo).
  select b.saldo into v_final from public.bancas b where b.id = p_banca_id;
  if abs(v_final - p_saldo_objetivo) >= 0.005 then
    raise exception 'El saldo final no coincide con el indicado: el ajuste se canceló. Vuelve a leer el saldo e inténtalo de nuevo.';
  end if;

  select coalesce(u.nombre, 'desconocido') into v_usuario from public.users u where u.id = p_usuario;
  insert into public.auditoria_ediciones (entidad_tipo, entidad_id, accion, usuario_id, usuario_nombre, cambios)
  values (
    'movimiento_banca', v_mov, 'ajuste_saldo', p_usuario, coalesce(v_usuario, 'desconocido'),
    jsonb_build_object(
      'saldo',  jsonb_build_object('antes', v_saldo, 'despues', v_final),
      'motivo', jsonb_build_object('antes', null, 'despues', p_motivo)
    )
  );

  return jsonb_build_object('movimientoId', v_mov, 'saldoAnterior', v_saldo, 'saldoResultante', v_final);
end;
$function$;

-- 5. Orden global atómico -------------------------------------------------------------------------------------------
-- El cliente envía la secuencia completa que ve; las cuentas indicadas se escriben tal cual en las posiciones que ya
-- ocupaban y las que no ve no se mueven. Antes del UPDATE se bloquean TODAS las filas de bancas en orden de id (el
-- mismo orden en que las demás operaciones bloquean cuentas) para que dos reordenamientos, o uno y un movimiento, no
-- se crucen en un deadlock; un bloqueo consultivo serializa además los reordenamientos entre sí.
create or replace function public.reordenar_bancas(p_ids uuid[])
returns uuid[]
language plpgsql
set search_path = ''
as $function$
begin
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    raise exception 'Indica al menos una cuenta.';
  end if;
  if exists (select 1 from unnest(p_ids) as x where x is null) then
    raise exception 'Hay una cuenta vacía en el orden.';
  end if;
  if (select count(distinct x) from unnest(p_ids) as x) <> array_length(p_ids, 1) then
    raise exception 'Hay cuentas repetidas en el orden.';
  end if;
  perform set_config('lock_timeout', '10s', true);
  perform pg_advisory_xact_lock(hashtext('bancas_orden'));
  perform 1 from public.bancas b order by b.id for no key update;
  if exists (select 1 from unnest(p_ids) as x where not exists (select 1 from public.bancas b where b.id = x)) then
    raise exception 'Alguna de las cuentas del orden no existe.';
  end if;

  with actual as (
    select b.id, row_number() over (order by b.orden nulls last, b.nombre, b.id) as pos
      from public.bancas b
  ),
  ranuras as (
    select a.pos, row_number() over (order by a.pos) as k from actual a where a.id = any(p_ids)
  ),
  nuevo as (
    select t.id, t.k from unnest(p_ids) with ordinality as t(id, k)
  ),
  asignado as (
    select a.id, a.pos from actual a where not (a.id = any(p_ids))
    union all
    select n.id, r.pos from nuevo n join ranuras r on r.k = n.k
  )
  update public.bancas b
     set orden = s.pos - 1
    from asignado s
   where b.id = s.id
     and b.orden is distinct from (s.pos - 1)::integer;

  return p_ids;
end;
$function$;

-- 6. Permisos: solo el backend (service_role) ejecuta las funciones ----------------------------------------------------
revoke execute on function public.ajustar_saldo_banca(uuid, numeric, numeric, text, text, uuid, date, uuid) from public, anon, authenticated;
revoke execute on function public.reordenar_bancas(uuid[]) from public, anon, authenticated;
grant execute on function public.ajustar_saldo_banca(uuid, numeric, numeric, text, text, uuid, date, uuid) to service_role;
grant execute on function public.reordenar_bancas(uuid[]) to service_role;

commit;

-- Recarga el esquema de PostgREST (columnas y funciones nuevas visibles para el backend sin reiniciar).
notify pgrst, 'reload schema';
