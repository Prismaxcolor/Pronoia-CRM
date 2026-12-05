-- Metadatos del panel de Jesús. No se publican los registros de control en PostgREST.
begin;

create or replace function public.listar_galpones_del_duenio(p_usuario uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when exists (
    select 1 from pronoia_operaciones.duenio d
    join public.users u on u.id = d.usuario_id
    where u.id = p_usuario and u.activo and u.rol = 'superadmin'
  ) then coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', g.id, 'nombre', g.nombre, 'habilitado', g.habilitado,
      'gerentes', coalesce((
        select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'email', u.email) order by m.puesto)
        from pronoia_operaciones.gerentes m join public.users u on u.id = m.usuario_id
        where m.galpon_id = g.id and m.retirado_en is null and u.activo
      ), '[]'::jsonb)
    ) order by lower(g.nombre), g.id)
    from pronoia_operaciones.galpones g
  ), '[]'::jsonb) end;
$$;

revoke all on function public.listar_galpones_del_duenio(uuid) from public, anon, authenticated;
grant execute on function public.listar_galpones_del_duenio(uuid) to service_role;

commit;
