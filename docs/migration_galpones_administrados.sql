-- Aplicar en la operación principal. El directorio no contiene credenciales.
begin;

create table if not exists public.galpones_administrados (
  id uuid primary key,
  nombre text not null check (length(btrim(nombre)) between 1 and 80),
  listo boolean not null default false,
  creado_en timestamptz not null default now()
);
create unique index if not exists galpones_administrados_nombre
  on public.galpones_administrados (lower(btrim(nombre)));
alter table public.galpones_administrados enable row level security;
revoke all on public.galpones_administrados from public, anon, authenticated;
grant select, update on public.galpones_administrados to service_role;

create or replace function public.reservar_galpon_administrado(p_nombre text, p_destinos uuid[])
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_fila public.galpones_administrados%rowtype;
  v_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(907154001);
  select * into v_fila from public.galpones_administrados where lower(btrim(nombre)) = lower(btrim(p_nombre));
  if found then return to_jsonb(v_fila); end if;
  select d.id into v_id from unnest(p_destinos) with ordinality as d(id, orden)
    where not exists (select 1 from public.galpones_administrados g where g.id = d.id)
    order by d.orden limit 1;
  if v_id is null then return null; end if;
  insert into public.galpones_administrados (id, nombre) values (v_id, btrim(p_nombre)) returning * into v_fila;
  return to_jsonb(v_fila);
end;
$$;
revoke all on function public.reservar_galpon_administrado(text, uuid[]) from public, anon, authenticated;
-- La función usa SECURITY INVOKER y se ejecuta exclusivamente desde la API.
grant insert on public.galpones_administrados to service_role;
grant execute on function public.reservar_galpon_administrado(text, uuid[]) to service_role;
commit;
