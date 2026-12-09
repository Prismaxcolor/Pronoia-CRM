begin;

create or replace function public.enviar_fondos_alcoven(
  p_usuario uuid, p_intento uuid, p_origen uuid, p_destino uuid, p_monto numeric, p_descripcion text, p_comprobantes text[]
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  galpon uuid := pronoia_operaciones.destino_envio_alcoven_wallet(p_usuario);
  esquema text;
  origen public.bancas%rowtype;
  destino jsonb;
  egreso public.movimientos%rowtype;
  ingreso jsonb;
  categoria_origen uuid;
  categoria_destino uuid;
  ref text := 'ENVIO-ALCOVEN:' || p_intento::text;
  descripcion text := nullif(btrim(p_descripcion), '');
  adjuntos text[] := coalesce(p_comprobantes, array[]::text[]);
  fecha date := (now() at time zone 'America/Caracas')::date;
begin
  if galpon is null or not pronoia_operaciones.puede_enviar_wallet_alcoven(p_usuario, p_origen) then return 'sin_acceso'; end if;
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
       and egreso.monto = p_monto and (descripcion is null or egreso.descripcion = descripcion)
       and egreso.comprobantes = adjuntos and ingreso->>'banca_origen_id' = p_destino::text then return 'repetido'; end if;
    return 'intento_reusado';
  end if;

  select * into origen from public.bancas where id = p_origen for update;
  if not found or origen.archivada then return 'origen_invalido'; end if;
  execute pg_catalog.format('select to_jsonb(b) from %I.bancas b where id = $1 for update', esquema) into destino using p_destino;
  if destino is null or (destino->>'archivada')::boolean then return 'destino_invalido'; end if;
  if origen.moneda is distinct from destino->>'moneda' then return 'monedas_distintas'; end if;
  if origen.saldo < p_monto then return 'saldo_insuficiente'; end if;
  -- El operador principal no recibe sesi?n ni permisos en ALCOVEN; solo una referencia local para auditor?a.
  execute pg_catalog.format(
    'insert into %I.users (id, email, nombre, rol, activo, password_hash)
     values ($1, $2, $3, ''trabajador'', true, ''sesion-central-requerida'') on conflict (id) do nothing', esquema)
    using p_usuario, p_usuario::text || '@galpon.invalid',
      (select u.nombre from public.users u where u.id = p_usuario);


  insert into public.categorias_wallet (nombre, tipo) values ('Transferencia entre operaciones', 'AMBOS') on conflict do nothing;
  select id into strict categoria_origen from public.categorias_wallet
    where padre_id is null and lower(btrim(nombre)) = 'transferencia entre operaciones' for share;
  execute pg_catalog.format(
    'insert into %I.categorias_wallet (nombre, tipo) values (''Transferencia entre operaciones'', ''AMBOS'') on conflict do nothing', esquema);
  execute pg_catalog.format(
    'select id from %I.categorias_wallet where padre_id is null and lower(btrim(nombre)) = ''transferencia entre operaciones'' for share', esquema)
    into strict categoria_destino;

  insert into public.movimientos
    (id, grupo_id, tipo, monto, moneda, banca_origen_id, descripcion, fecha, referencia, registrado_por, categoria_id, comprobantes)
    values (p_intento, p_intento, 'egreso', p_monto, origen.moneda, p_origen,
      coalesce(descripcion, 'Envío a ALCOVEN · ' || (destino->>'nombre')), fecha, ref, p_usuario, categoria_origen, adjuntos);
  execute pg_catalog.format(
    'insert into %I.movimientos
     (grupo_id, tipo, monto, moneda, banca_origen_id, descripcion, fecha, referencia, registrado_por, categoria_id, comprobantes)
     values ($1, ''ingreso'', $2, $3, $4, $9, $5, $6, $7, $8, $10)', esquema)
    using p_intento, p_monto, origen.moneda, p_destino, fecha, ref, p_usuario, categoria_destino, coalesce(descripcion, 'Transferencia desde Pronoia'), adjuntos;
  return 'enviado';
end;
$$;

revoke all on function public.enviar_fondos_alcoven(uuid, uuid, uuid, uuid, numeric, text, text[]) from public, anon, authenticated;
grant execute on function public.enviar_fondos_alcoven(uuid, uuid, uuid, uuid, numeric, text, text[]) to service_role;
notify pgrst, 'reload schema';
commit;
