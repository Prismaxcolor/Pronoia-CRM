-- Crea una referencia local para las claves foráneas de la operación.
-- La autenticación y el acceso vigentes siguen resolviéndose en el principal.
begin;

create or replace function public.preparar_actor_galpon(p_usuario uuid, p_galpon uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  esquema text := 'galpon_' || replace(p_galpon::text, '-', '');
  usuario public.users%rowtype;
begin
  if p_galpon is null or public.resolver_ambito_galpon(p_usuario, p_galpon) is null
     or pg_catalog.to_regclass(esquema || '.users') is null then
    return false;
  end if;
  select * into strict usuario from public.users where id = p_usuario;
  execute pg_catalog.format(
    'insert into %I.users (id, email, nombre, rol, activo, password_hash)
     values ($1, $2, $3, ''superadmin'', true, ''sesion-central-requerida'')
     on conflict (id) do nothing', esquema)
    using usuario.id, usuario.id::text || '@galpon.invalid', usuario.nombre;
  return true;
end
$$;

revoke all on function public.preparar_actor_galpon(uuid, uuid) from public, anon, authenticated;
grant execute on function public.preparar_actor_galpon(uuid, uuid) to service_role;

commit;
