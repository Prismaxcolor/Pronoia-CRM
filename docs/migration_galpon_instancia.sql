-- Aplicar solo en cada destino independiente, después de instalar el esquema de Pronoia.
begin;

do $$
begin
  if to_regclass('public.galpon_instancia') is null and exists (select 1 from public.users) then
    raise exception 'Este SQL se instala en una instancia nueva sin usuarios';
  end if;
end;
$$;

-- El navegador solo usa la API Express. La política del destino es independiente de la instalación central.
revoke all on all tables in schema public from public, anon, authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
revoke all on storage.objects, storage.buckets from public, anon, authenticated;
grant usage on schema storage to service_role;
grant select on storage.objects, storage.buckets to service_role;

alter table public.users add column if not exists galpon_cuenta_gestionada boolean not null default false;

create table if not exists public.galpon_instancia (
  unico boolean primary key default true check (unico),
  id uuid not null unique,
  nombre text not null,
  duenio_id uuid not null references public.users(id)
);

create table if not exists public.galpon_gerentes (
  puesto smallint primary key check (puesto in (1, 2)),
  usuario_id uuid not null unique references public.users(id)
);

create table if not exists public.galpon_entradas (
  hash text primary key,
  expira_en timestamptz not null
);

create table if not exists public.galpon_auditoria_administracion (
  id uuid primary key default gen_random_uuid(),
  accion text not null check (accion in ('activado', 'gerente_asignado', 'gerente_retirado')),
  duenio_id uuid not null references public.users(id),
  usuario_id uuid references public.users(id),
  creado_en timestamptz not null default now()
);

alter table public.galpon_instancia enable row level security;
alter table public.galpon_gerentes enable row level security;
alter table public.galpon_entradas enable row level security;
alter table public.galpon_auditoria_administracion enable row level security;
revoke all on public.galpon_instancia, public.galpon_gerentes, public.galpon_entradas, public.galpon_auditoria_administracion from public, anon, authenticated;
grant select, insert, update, delete on public.galpon_instancia, public.galpon_gerentes, public.galpon_entradas to service_role;
grant select, insert on public.galpon_auditoria_administracion to service_role;

create or replace function public.proteger_usuarios_galpon()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('pronoia.galpon_gestion', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op <> 'INSERT' and (old.rol = 'superadmin' or old.galpon_cuenta_gestionada) then
    if tg_op = 'DELETE' then raise exception 'Usuario protegido del galpón'; end if;
    if (new.rol, new.id, new.activo, new.email, new.galpon_cuenta_gestionada)
       is distinct from (old.rol, old.id, old.activo, old.email, old.galpon_cuenta_gestionada) then
      raise exception 'Usuario protegido del galpón';
    end if;
  elsif tg_op <> 'DELETE' and (new.rol = 'superadmin' or new.galpon_cuenta_gestionada) then
    raise exception 'Los gerentes se asignan desde la operación principal';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
drop trigger if exists proteger_usuarios_galpon on public.users;
create trigger proteger_usuarios_galpon before insert or update or delete on public.users
for each row execute function public.proteger_usuarios_galpon();
revoke all on function public.proteger_usuarios_galpon() from public, anon, authenticated;

create or replace function public.gestionar_instancia_galpon(p_id uuid, p_operacion jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_instancia public.galpon_instancia%rowtype;
  v_tipo text := p_operacion->>'tipo';
  v_id uuid;
  v_puesto smallint;
  v_gerentes jsonb;
  v_tabla text;
  v_ocupada boolean;
begin
  perform pg_catalog.pg_advisory_xact_lock(907154002);
  select * into v_instancia from public.galpon_instancia;
  if v_tipo = 'activar' then
    if v_instancia.id is not null then
      if v_instancia.id = p_id and v_instancia.duenio_id = (p_operacion->>'duenioId')::uuid then
        return jsonb_build_object('ok', true);
      end if;
      return jsonb_build_object('error', 'El destino ya pertenece a otra operación.');
    end if;
    if exists (select 1 from public.users) or exists (select 1 from public.productos)
       or exists (select 1 from public.movimientos) or exists (select 1 from public.tickets_pesaje)
       or exists (select 1 from public.facturas_compra) or exists (select 1 from public.facturas_venta)
       or exists (select 1 from public.bancas) or exists (select 1 from public.clientes)
       or exists (select 1 from public.proveedores) or exists (select 1 from storage.objects)
       or exists (select 1 from storage.buckets where public) then
      return jsonb_build_object('error', 'El destino debe estar vacío y tener almacenamiento privado.');
    end if;
    for v_tabla in
      select tablename from pg_catalog.pg_tables where schemaname = 'public'
        and tablename not in ('galpon_instancia', 'galpon_gerentes', 'galpon_entradas')
    loop
      execute format('select exists (select 1 from public.%I)', v_tabla) into v_ocupada;
      if v_ocupada then return jsonb_build_object('error', 'El destino contiene datos previos.'); end if;
    end loop;
    perform set_config('pronoia.galpon_gestion', 'on', true);
    v_id := (p_operacion->>'duenioId')::uuid;
    insert into public.users (id, email, nombre, rol, activo, password_hash, galpon_cuenta_gestionada)
    values (v_id, p_operacion->>'email', p_operacion->>'nombreDuenio', 'superadmin', true, p_operacion->>'passwordHash', true);
    insert into public.galpon_instancia (id, nombre, duenio_id) values (p_id, p_operacion->>'nombre', v_id);
    insert into public.galpon_auditoria_administracion (accion, duenio_id) values ('activado', v_id);
    return jsonb_build_object('ok', true);
  end if;

  if v_instancia.id is distinct from p_id then return jsonb_build_object('error', 'El galpón no está activo.'); end if;
  if v_tipo = 'entrada' then
    delete from public.galpon_entradas where expira_en <= now();
    insert into public.galpon_entradas (hash, expira_en) values (p_operacion->>'hash', now() + interval '1 minute');
    return jsonb_build_object('ok', true);
  end if;

  if v_tipo = 'alta' then
    select id into v_id from public.users where lower(email) = lower(p_operacion->>'email');
    if exists (select 1 from public.galpon_gerentes where usuario_id = v_id) then
      return jsonb_build_object('ok', true);
    end if;
    if v_id is not null then return jsonb_build_object('error', 'El correo ya tiene una cuenta en el galpón.'); end if;
    select n into v_puesto from generate_series(1, 2) n
      where not exists (select 1 from public.galpon_gerentes where puesto = n) order by n limit 1;
    if v_puesto is null then return jsonb_build_object('error', 'Este galpón ya tiene dos gerentes.'); end if;
    perform set_config('pronoia.galpon_gestion', 'on', true);
    insert into public.users (email, nombre, rol, activo, password_hash, galpon_cuenta_gestionada)
    values (p_operacion->>'email', p_operacion->>'nombre', 'superadmin', true, p_operacion->>'passwordHash', true) returning id into v_id;
    insert into public.galpon_gerentes (puesto, usuario_id) values (v_puesto, v_id);
    insert into public.galpon_auditoria_administracion (accion, duenio_id, usuario_id)
    values ('gerente_asignado', v_instancia.duenio_id, v_id);
    return jsonb_build_object('ok', true);
  end if;

  if v_tipo = 'baja' then
    delete from public.galpon_gerentes where usuario_id = (p_operacion->>'usuarioId')::uuid returning usuario_id into v_id;
    if v_id is not null then
      perform set_config('pronoia.galpon_gestion', 'on', true);
      update public.users set activo = false, rol = 'trabajador', permisos = '[]'::jsonb,
        email = v_id::text || '@retirado.invalid' where id = v_id;
      insert into public.galpon_auditoria_administracion (accion, duenio_id, usuario_id)
      values ('gerente_retirado', v_instancia.duenio_id, v_id);
    end if;
    return jsonb_build_object('ok', true);
  end if;

  if v_tipo = 'gerentes' then
    select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'email', u.email) order by g.puesto), '[]')
      into v_gerentes from public.galpon_gerentes g join public.users u on u.id = g.usuario_id;
    return jsonb_build_object('gerentes', v_gerentes);
  end if;
  return jsonb_build_object('error', 'Operación desconocida.');
end;
$$;

create or replace function public.canjear_entrada_galpon(p_id uuid, p_hash text)
returns uuid language sql set search_path = '' as $$
  with consumido as (
    delete from public.galpon_entradas where hash = p_hash and expira_en > now()
      and exists (select 1 from public.galpon_instancia where id = p_id)
    returning hash
  )
  select duenio_id from public.galpon_instancia where id = p_id and exists (select 1 from consumido);
$$;
revoke all on function public.gestionar_instancia_galpon(uuid, jsonb), public.canjear_entrada_galpon(uuid, text) from public, anon, authenticated;
grant execute on function public.gestionar_instancia_galpon(uuid, jsonb), public.canjear_entrada_galpon(uuid, text) to service_role;
commit;
