begin;
set local lock_timeout = '5s';
set local statement_timeout = '25s';

create or replace function public.anular_envio_alcoven(
  p_usuario uuid, p_envio uuid, p_motivo text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  galpon uuid := pronoia_operaciones.destino_envio_alcoven(p_usuario);
  esquema text;
  ref text := 'ENVIO-ALCOVEN:' || p_envio::text;
  motivo text := btrim(p_motivo);
  egreso public.movimientos%rowtype;
  ingreso jsonb;
  banca_receptora uuid;
  saldo_receptor numeric;
  registrado_en timestamptz := now();
  filas integer;
  permiso_previo text;
begin
  if galpon is null or not exists (
    select 1 from public.users where id = p_usuario and activo and rol = 'superadmin'
  ) then return 'sin_acceso'; end if;
  if p_envio is null then return 'no_encontrado'; end if;
  if motivo is null or char_length(motivo) not between 1 and 300 then return 'motivo_invalido'; end if;
  esquema := 'galpon_' || replace(galpon::text, '-', '');

  -- El alta del envio usa la misma llave y bloquea las bancas en el mismo orden.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(ref, 0));
  select * into egreso from public.movimientos
    where id = p_envio and grupo_id = p_envio and referencia = ref and tipo = 'egreso'
    for update;
  if not found then return 'no_encontrado'; end if;

  begin
    execute pg_catalog.format(
      'select to_jsonb(m) from %I.movimientos m where grupo_id = $1 and referencia = $2 and tipo = ''ingreso'' for update',
      esquema
    ) into strict ingreso using p_envio, ref;
  exception when no_data_found or too_many_rows then
    return 'asientos_incoherentes';
  end;
  if (ingreso->>'monto')::numeric is distinct from egreso.monto
     or ingreso->>'moneda' is distinct from egreso.moneda
     or (ingreso->>'anulado')::boolean is distinct from egreso.anulado
  then return 'asientos_incoherentes'; end if;
  if egreso.anulado then return 'repetido'; end if;

  banca_receptora := (ingreso->>'banca_origen_id')::uuid;
  perform 1 from public.bancas where id = egreso.banca_origen_id for update;
  if not found then return 'asientos_incoherentes'; end if;
  execute pg_catalog.format('select saldo from %I.bancas where id = $1 for update', esquema)
    into saldo_receptor using banca_receptora;
  if saldo_receptor is null then return 'asientos_incoherentes'; end if;
  if saldo_receptor < egreso.monto then return 'saldo_insuficiente'; end if;
  if not public.preparar_actor_galpon(p_usuario, galpon) then return 'sin_acceso'; end if;

  -- El disparador de saldos corre solo en INSERT. Se revierten ambos efectos de forma explicita.
  update public.bancas set saldo = saldo + egreso.monto where id = egreso.banca_origen_id;
  execute pg_catalog.format('update %I.bancas set saldo = saldo - $1 where id = $2', esquema)
    using egreso.monto, banca_receptora;

  permiso_previo := current_setting('pronoia.anulacion_envio_alcoven', true);
  perform set_config('pronoia.anulacion_envio_alcoven', ref, true);
  update public.movimientos
    set anulado = true, anulado_at = registrado_en, anulado_por = p_usuario, anulado_motivo = motivo
    where id = p_envio;
  get diagnostics filas = row_count;
  if filas <> 1 then raise exception 'El egreso del envio no se pudo anular.'; end if;
  execute pg_catalog.format(
    'update %I.movimientos set anulado = true, anulado_at = $1, anulado_por = $2, anulado_motivo = $3 where id = $4',
    esquema
  ) using registrado_en, p_usuario, motivo, (ingreso->>'id')::uuid;
  get diagnostics filas = row_count;
  if filas <> 1 then raise exception 'La contrapartida del envio no se pudo anular.'; end if;
  perform set_config('pronoia.anulacion_envio_alcoven', coalesce(permiso_previo, ''), true);
  return 'anulado';
end;
$$;

revoke all on function public.anular_envio_alcoven(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.anular_envio_alcoven(uuid, uuid, text) to service_role;

create or replace function pronoia_operaciones.proteger_asiento_envio_alcoven()
returns trigger
language plpgsql set search_path = '' as $$
declare
  campos_anulacion constant text[] := array['anulado', 'anulado_at', 'anulado_por', 'anulado_motivo'];
begin
  if old.referencia = 'ENVIO-ALCOVEN:' || old.grupo_id::text then
    if tg_op = 'UPDATE'
       and old.referencia = current_setting('pronoia.anulacion_envio_alcoven', true)
       and current_user = (
         select pg_catalog.pg_get_userbyid(proowner) from pg_catalog.pg_proc
         where oid = 'public.anular_envio_alcoven(uuid,uuid,text)'::regprocedure
       )
       and not old.anulado and new.anulado
       and new.anulado_at is not null and new.anulado_por is not null and new.anulado_motivo is not null
       and to_jsonb(old) - campos_anulacion = to_jsonb(new) - campos_anulacion
    then return new; end if;
    raise exception 'El asiento pertenece a un envio entre operaciones y se debe corregir junto con su contrapartida.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

notify pgrst, 'reload schema';
commit;
