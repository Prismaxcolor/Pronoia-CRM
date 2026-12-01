-- Credenciales exclusivas para gerentes de galpón. El hash de la cuenta
-- principal corresponde a una clave aleatoria que no se entrega al gerente.
begin;

alter table pronoia_operaciones.cuentas_exclusivas
  add column if not exists password_hash text;
alter table public.users
  add column if not exists galpon_compartido_exclusivo boolean not null default false;
alter table pronoia_operaciones.gerentes
  add column if not exists asignado_por uuid references public.users(id),
  add column if not exists retirado_por uuid references public.users(id);

create or replace function public.asignar_gerente_galpon(
  p_duenio uuid, p_galpon uuid, p_nombre text, p_email text,
  p_hash_galpon text, p_hash_principal text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  puesto_libre integer;
  usuario uuid;
begin
  perform 1 from pronoia_operaciones.galpones where id = p_galpon for update;
  if public.resolver_ambito_galpon(p_duenio, p_galpon) is distinct from 'duenio' then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  select p into puesto_libre from generate_series(1, 2) as p
  where not exists (
    select 1 from pronoia_operaciones.gerentes g
    where g.galpon_id = p_galpon and g.puesto = p and g.retirado_en is null
  ) order by p limit 1;
  if puesto_libre is null then return jsonb_build_object('estado', 'limite'); end if;

  insert into public.users(email, nombre, rol, activo, password_hash, galpon_compartido_exclusivo)
  values (lower(btrim(p_email)), btrim(p_nombre), 'trabajador', true, p_hash_principal, true)
  returning id into usuario;
  insert into pronoia_operaciones.cuentas_exclusivas(usuario_id, password_hash)
  values (usuario, p_hash_galpon);
  insert into pronoia_operaciones.gerentes(galpon_id, usuario_id, puesto, asignado_por)
  values (p_galpon, usuario, puesto_libre, p_duenio);
  return jsonb_build_object('estado', 'asignado', 'id', usuario);
exception when unique_violation then
  return jsonb_build_object('estado', 'duplicado');
end;
$$;

create or replace function public.retirar_gerente_galpon(p_duenio uuid, p_galpon uuid, p_gerente uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from pronoia_operaciones.galpones where id = p_galpon for update;
  if public.resolver_ambito_galpon(p_duenio, p_galpon) is distinct from 'duenio' then
    return false;
  end if;
  update pronoia_operaciones.gerentes set retirado_en = now(), retirado_por = p_duenio
  where galpon_id = p_galpon and usuario_id = p_gerente and retirado_en is null;
  if not found then return false; end if;
  update public.users set activo=false where id = p_gerente;
  return true;
end;
$$;

create or replace function public.credencial_gerente_galpon(p_galpon uuid, p_email text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('usuario', u.id, 'hash', c.password_hash)
  from pronoia_operaciones.cuentas_exclusivas c
  join public.users u on u.id = c.usuario_id
  where u.email = lower(btrim(p_email)) and c.password_hash is not null
    and public.resolver_ambito_galpon(u.id, p_galpon) = 'gerente';
$$;

revoke all on function public.asignar_gerente_galpon(uuid, uuid, text, text, text, text),
  public.retirar_gerente_galpon(uuid, uuid, uuid), public.credencial_gerente_galpon(uuid, text)
  from public, anon, authenticated;
grant execute on function public.asignar_gerente_galpon(uuid, uuid, text, text, text, text),
  public.retirar_gerente_galpon(uuid, uuid, uuid), public.credencial_gerente_galpon(uuid, text)
  to service_role;

commit;
