-- Instala la comprobación para PostgREST sobre el registro de control.
-- El operador conecta el hook en el entorno ensayado tras revisar si ya hay otro.
begin;

create or replace function public.verificar_peticion_galpon()
returns void
language plpgsql security invoker set search_path = '' as $$
declare
  headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  actor text := headers ->> 'x-pronoia-actor';
  ambito text := headers ->> 'x-pronoia-ambito';
  perfil text := coalesce(headers ->> 'content-profile', headers ->> 'accept-profile');
  esquema text;
begin
  if actor is null and ambito is null then
    if perfil like 'galpon\_%' escape '\' then
      raise insufficient_privilege using message = 'El esquema requiere sesión de galpón.';
    end if;
    return;
  end if;

  if current_user <> 'service_role' or actor is null or ambito is null or
    actor !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or
    ambito !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise insufficient_privilege using message = 'Solicitud de galpón inválida.';
  end if;
  esquema := 'galpon_' || replace(ambito, '-', '');
  if perfil is distinct from esquema
    or (headers ->> 'accept-profile' is not null and headers ->> 'accept-profile' <> esquema)
    or (headers ->> 'content-profile' is not null and headers ->> 'content-profile' <> esquema)
    or public.resolver_ambito_galpon(actor::uuid, ambito::uuid) is null then
    raise insufficient_privilege using message = 'No tienes acceso a ese galpón.';
  end if;

  perform set_config('role', esquema, true);
end;
$$;

revoke all on function public.verificar_peticion_galpon() from public;
grant execute on function public.verificar_peticion_galpon() to anon, authenticated, service_role;

commit;
