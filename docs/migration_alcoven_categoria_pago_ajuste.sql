begin;

do $migration$
declare
  esquema text;
  funcion text;
  origen record;
  categoria uuid;
begin
  select 'galpon_' || replace(id::text, '-', '') into strict esquema
    from pronoia_operaciones.galpones
   where lower(btrim(nombre)) = 'alcoven' and habilitado;

  execute format('alter table %I.bancas add column if not exists tipo_wallet text', esquema);

  execute format(
    'insert into %I.categorias_wallet (nombre, tipo, activo)
     values (''Ajuste de saldo'', ''AMBOS'', true)
     on conflict do nothing', esquema);
  execute format(
    'update %I.categorias_wallet set tipo = ''AMBOS'', activo = true
     where padre_id is null and lower(btrim(nombre)) = ''ajuste de saldo''', esquema);
  -- Usar la definici?n versionada incluso si el esquema principal a?n no instal? esta funci?n.
  funcion := $definicion$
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
$definicion$;
  execute replace(funcion, 'public.', quote_ident(esquema) || '.');
  execute format('revoke all on function %I.ajustar_saldo_banca(uuid,numeric,numeric,text,text,uuid,date,uuid) from public, anon, authenticated', esquema);
  execute format('grant execute on function %I.ajustar_saldo_banca(uuid,numeric,numeric,text,text,uuid,date,uuid) to %I', esquema, esquema);

  select c.nombre, p.nombre as padre into strict origen
    from public.categorias_uso u
    join public.categorias_wallet c on c.id = u.categoria_id
    left join public.categorias_wallet p on p.id = c.padre_id
   where u.uso = 'pago_proveedor' and c.activo and c.tipo in ('EGRESO', 'AMBOS');
  execute format(
    'select c.id from %1$I.categorias_wallet c
      left join %1$I.categorias_wallet p on p.id = c.padre_id
      where c.activo and c.tipo in (''EGRESO'', ''AMBOS'')
        and lower(btrim(c.nombre)) = lower(btrim($1))
        and lower(btrim(p.nombre)) is not distinct from lower(btrim($2))
        and (c.padre_id is null or p.activo)', esquema)
    into strict categoria using origen.nombre, origen.padre;
  execute format('delete from %I.categorias_uso where uso = ''pago_proveedor'' and categoria_id <> $1', esquema)
    using categoria;
  execute format('insert into %I.categorias_uso (uso, categoria_id) values (''pago_proveedor'', $1) on conflict do nothing', esquema)
    using categoria;
end;
$migration$;

notify pgrst, 'reload schema';
commit;
