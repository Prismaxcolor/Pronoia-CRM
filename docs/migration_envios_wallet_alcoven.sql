begin;
set local lock_timeout = '5s';
set local statement_timeout = '25s';

create or replace function pronoia_operaciones.destino_envio_alcoven(p_usuario uuid)
returns uuid
language sql stable set search_path = '' as $$
  select g.id
  from pronoia_operaciones.galpones g
  where lower(btrim(g.nombre)) = 'alcoven' and g.habilitado
    and public.resolver_ambito_galpon(p_usuario, null) = 'principal'
    and public.resolver_ambito_galpon(p_usuario, g.id) = 'duenio';
$$;

revoke all on function pronoia_operaciones.destino_envio_alcoven(uuid) from public, anon, authenticated, service_role;

create or replace function public.listar_cajas_envio_alcoven(p_usuario uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  galpon uuid := pronoia_operaciones.destino_envio_alcoven(p_usuario);
  cajas jsonb;
begin
  if galpon is null then return null; end if;
  execute pg_catalog.format(
    'select coalesce(jsonb_agg(jsonb_build_object(''id'', id, ''nombre'', nombre, ''moneda'', moneda) order by nombre), ''[]''::jsonb)
     from %I.bancas where not archivada', 'galpon_' || replace(galpon::text, '-', '')) into cajas;
  return cajas;
end;
$$;

create or replace function pronoia_operaciones.proteger_asiento_envio_alcoven()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.referencia = 'ENVIO-ALCOVEN:' || old.grupo_id::text then
    raise exception 'El asiento pertenece a un envío entre operaciones y se debe corregir junto con su contrapartida.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function pronoia_operaciones.proteger_asiento_envio_alcoven() from public, anon, authenticated, service_role;

create or replace trigger proteger_envio_alcoven before update or delete on public.movimientos
for each row execute function pronoia_operaciones.proteger_asiento_envio_alcoven();

do $$
declare
  esquema text;
begin
  select 'galpon_' || replace(id::text, '-', '') into esquema
    from pronoia_operaciones.galpones where lower(btrim(nombre)) = 'alcoven' and habilitado;
  if esquema is null then raise exception 'ALCOVEN debe estar habilitado.'; end if;
  execute pg_catalog.format(
    'create or replace trigger proteger_envio_alcoven before update or delete on %I.movimientos
     for each row execute function pronoia_operaciones.proteger_asiento_envio_alcoven()', esquema);
end;
$$;

create or replace function public.enviar_fondos_alcoven(
  p_usuario uuid, p_intento uuid, p_origen uuid, p_destino uuid, p_monto numeric
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  galpon uuid := pronoia_operaciones.destino_envio_alcoven(p_usuario);
  esquema text;
  origen public.bancas%rowtype;
  destino jsonb;
  egreso public.movimientos%rowtype;
  ingreso jsonb;
  categoria_origen uuid;
  categoria_destino uuid;
  ref text := 'ENVIO-ALCOVEN:' || p_intento::text;
  fecha date := (now() at time zone 'America/Caracas')::date;
begin
  if galpon is null then return 'sin_acceso'; end if;
  if p_intento is null or p_origen is null or p_destino is null or p_monto is null
     or p_monto <= 0 or p_monto > 1000000000000 or round(p_monto, 2) <> p_monto then return 'monto_invalido'; end if;
  esquema := 'galpon_' || replace(galpon::text, '-', '');
  if not exists (select 1 from pg_catalog.pg_trigger
    where tgrelid = pg_catalog.to_regclass(esquema || '.movimientos') and tgname = 'proteger_envio_alcoven' and tgenabled = 'O') then
    return 'no_disponible';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(ref, 0));
  select * into egreso from public.movimientos where id = p_intento;
  if found then
    execute pg_catalog.format('select to_jsonb(m) from %I.movimientos m where grupo_id = $1 and referencia = $2', esquema)
      into ingreso using p_intento, ref;
    if egreso.referencia = ref and egreso.registrado_por = p_usuario and egreso.banca_origen_id = p_origen
       and egreso.monto = p_monto and ingreso->>'banca_origen_id' = p_destino::text then return 'repetido'; end if;
    return 'intento_reusado';
  end if;

  select * into origen from public.bancas where id = p_origen for update;
  if not found or origen.archivada then return 'origen_invalido'; end if;
  execute pg_catalog.format('select to_jsonb(b) from %I.bancas b where id = $1 for update', esquema) into destino using p_destino;
  if destino is null or (destino->>'archivada')::boolean then return 'destino_invalido'; end if;
  if origen.moneda is distinct from destino->>'moneda' then return 'monedas_distintas'; end if;
  if origen.saldo < p_monto then return 'saldo_insuficiente'; end if;
  if not public.preparar_actor_galpon(p_usuario, galpon) then return 'sin_acceso'; end if;

  insert into public.categorias_wallet (nombre, tipo) values ('Transferencia entre operaciones', 'AMBOS') on conflict do nothing;
  select id into strict categoria_origen from public.categorias_wallet
    where padre_id is null and lower(btrim(nombre)) = 'transferencia entre operaciones' for share;
  execute pg_catalog.format(
    'insert into %I.categorias_wallet (nombre, tipo) values (''Transferencia entre operaciones'', ''AMBOS'') on conflict do nothing', esquema);
  execute pg_catalog.format(
    'select id from %I.categorias_wallet where padre_id is null and lower(btrim(nombre)) = ''transferencia entre operaciones'' for share', esquema)
    into strict categoria_destino;

  insert into public.movimientos
    (id, grupo_id, tipo, monto, moneda, banca_origen_id, descripcion, fecha, referencia, registrado_por, categoria_id)
    values (p_intento, p_intento, 'egreso', p_monto, origen.moneda, p_origen,
      'Envío a ALCOVEN · ' || (destino->>'nombre'), fecha, ref, p_usuario, categoria_origen);
  execute pg_catalog.format(
    'insert into %I.movimientos
     (grupo_id, tipo, monto, moneda, banca_origen_id, descripcion, fecha, referencia, registrado_por, categoria_id)
     values ($1, ''ingreso'', $2, $3, $4, ''Transferencia desde Pronoia'', $5, $6, $7, $8)', esquema)
    using p_intento, p_monto, origen.moneda, p_destino, fecha, ref, p_usuario, categoria_destino;
  return 'enviado';
end;
$$;

revoke all on function public.listar_cajas_envio_alcoven(uuid) from public, anon, authenticated;
revoke all on function public.enviar_fondos_alcoven(uuid, uuid, uuid, uuid, numeric) from public, anon, authenticated;
grant execute on function public.listar_cajas_envio_alcoven(uuid) to service_role;
grant execute on function public.enviar_fondos_alcoven(uuid, uuid, uuid, uuid, numeric) to service_role;

notify pgrst, 'reload schema';
commit;
