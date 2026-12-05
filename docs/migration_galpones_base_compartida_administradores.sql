begin;

create table if not exists pronoia_operaciones.administradores (
  galpon_id uuid not null references pronoia_operaciones.galpones(id),
  usuario_id uuid not null references public.users(id),
  primary key (galpon_id, usuario_id)
);
alter table pronoia_operaciones.administradores enable row level security;
revoke all on pronoia_operaciones.administradores from public, anon, authenticated, service_role;

create or replace function public.resolver_ambito_galpon(
  p_usuario uuid, p_galpon uuid default null
)
returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.users u where u.id = p_usuario and u.activo)
      then null
    when p_galpon is null and not exists (
      select 1 from pronoia_operaciones.cuentas_exclusivas c where c.usuario_id = p_usuario
    ) then 'principal'
    when not exists (
      select 1 from pronoia_operaciones.galpones g where g.id = p_galpon and g.habilitado
    ) then null
    when exists (
      select 1 from public.users u
      where u.id = p_usuario and u.rol = 'superadmin'
        and (
          exists (select 1 from pronoia_operaciones.duenio d where d.usuario_id = u.id)
          or exists (
            select 1 from pronoia_operaciones.administradores a
            where a.usuario_id = u.id and a.galpon_id = p_galpon
          )
        )
    ) then 'duenio'
    when exists (
      select 1 from pronoia_operaciones.gerentes g
      where g.usuario_id = p_usuario and g.galpon_id = p_galpon and g.retirado_en is null
    ) then 'gerente'
    else null
  end
$$;

create or replace function public.listar_galpones_del_duenio(p_usuario uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with titular as (
    select exists (
      select 1 from pronoia_operaciones.duenio d
      join public.users u on u.id = d.usuario_id
      where u.id = p_usuario and u.activo and u.rol = 'superadmin'
    ) as es_titular
  ), listado as (
    select jsonb_agg(jsonb_build_object(
      'id', g.id, 'nombre', g.nombre, 'habilitado', g.habilitado,
      'gerentes', coalesce((
        select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'email', u.email) order by m.puesto)
        from pronoia_operaciones.gerentes m join public.users u on u.id = m.usuario_id
        where m.galpon_id = g.id and m.retirado_en is null and u.activo
      ), '[]'::jsonb)
    ) order by lower(g.nombre), g.id) as galpones
    from pronoia_operaciones.galpones g
    cross join titular t
    where t.es_titular or public.resolver_ambito_galpon(p_usuario, g.id) = 'duenio'
  )
  select case when es_titular then coalesce(galpones, '[]'::jsonb) else galpones end
  from titular cross join listado;
$$;

revoke all on function public.resolver_ambito_galpon(uuid, uuid), public.listar_galpones_del_duenio(uuid)
  from public, anon, authenticated;
grant execute on function public.resolver_ambito_galpon(uuid, uuid), public.listar_galpones_del_duenio(uuid)
  to service_role;

commit;
