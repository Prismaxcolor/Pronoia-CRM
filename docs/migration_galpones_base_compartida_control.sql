-- Registro de galpones para el mismo proyecto PostgreSQL de Pronoia.
-- Esta fase no habilita rutas de negocio ni convierte cuentas del principal.
begin;

create schema if not exists pronoia_operaciones;
revoke all on schema pronoia_operaciones from public, anon, authenticated, service_role;

create table if not exists pronoia_operaciones.duenio (
  unico boolean primary key default true check (unico),
  usuario_id uuid not null references public.users(id)
);

create table if not exists pronoia_operaciones.galpones (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(btrim(nombre)) between 1 and 80),
  habilitado boolean not null default false,
  creado_en timestamptz not null default now()
);
create unique index if not exists operaciones_galpon_nombre
  on pronoia_operaciones.galpones (lower(btrim(nombre)));

-- Se conserva la marca de la cuenta al retirarle la membresía. Así se puede
-- negar el acceso al principal incluso antes de elegir otra asignación.
create table if not exists pronoia_operaciones.cuentas_exclusivas (
  usuario_id uuid primary key references public.users(id)
);

create table if not exists pronoia_operaciones.gerentes (
  id uuid primary key default gen_random_uuid(),
  galpon_id uuid not null references pronoia_operaciones.galpones(id),
  usuario_id uuid not null references pronoia_operaciones.cuentas_exclusivas(usuario_id),
  puesto smallint not null check (puesto in (1, 2)),
  asignado_en timestamptz not null default now(),
  retirado_en timestamptz
);
create unique index if not exists operaciones_gerente_activo
  on pronoia_operaciones.gerentes (usuario_id) where retirado_en is null;
create unique index if not exists operaciones_puesto_activo
  on pronoia_operaciones.gerentes (galpon_id, puesto) where retirado_en is null;

alter table pronoia_operaciones.duenio enable row level security;
alter table pronoia_operaciones.galpones enable row level security;
alter table pronoia_operaciones.cuentas_exclusivas enable row level security;
alter table pronoia_operaciones.gerentes enable row level security;

-- Para las rutas del servidor: consulta la membresía y la cuenta vigentes.
-- Una sesión sin galpón es elegible únicamente para una cuenta del principal.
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
      select 1 from pronoia_operaciones.duenio d
      join public.users u on u.id = d.usuario_id
      where d.usuario_id = p_usuario and u.rol = 'superadmin'
    ) then 'duenio'
    when exists (
      select 1 from pronoia_operaciones.gerentes g
      where g.usuario_id = p_usuario and g.galpon_id = p_galpon and g.retirado_en is null
    ) then 'gerente'
    else null
  end
$$;
revoke all on function public.resolver_ambito_galpon(uuid, uuid) from public, anon, authenticated;
grant execute on function public.resolver_ambito_galpon(uuid, uuid) to service_role;

commit;
