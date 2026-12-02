begin;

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
      where u.id = p_usuario
        and (
          (u.rol = 'superadmin' and exists (
            select 1 from pronoia_operaciones.duenio d where d.usuario_id = u.id
          ))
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

commit;
