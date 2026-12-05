-- =============================================================================
-- Panorama: inversiones con valor manual en USD (bitcoin, oro, XRP...).
--
--   * public.inversiones              : una fila por activo; valor_usd es el valor que alguien escribió a mano en
--                                       fecha_valoracion. NO es precio de mercado y NO mueve dinero ni cuentas.
--   * public.inversiones_valoraciones : historial de cada valor registrado (lo llena un trigger, así que el backend
--                                       no puede olvidarlo y insertar + historial es atómico).
--
-- Reglas que vigila la BD (el backend ya las valida; esto es la última barrera):
--   * valor_usd >= 0 y < 1e12; tipo_activo y nombre no vacíos.
--   * El nombre es único entre las inversiones activas, sin distinguir mayúsculas ni espacios sobrantes.
--   * Sin borrado físico desde la app: "archivar" = activo = false (el historial se conserva).
--
-- Seguridad: RLS activado y deny-all para anon/authenticated; solo el backend Express (service_role, que bypassa RLS)
-- accede. La función del trigger fija search_path vacío. El backend responde 503 con un mensaje claro en
-- /api/panorama/inversiones mientras estas tablas no existan.
--
-- Migración 100% aditiva e idempotente, en UNA transacción; no se aplica desde el código.
-- ROLLBACK: docs/migration_inversiones_ROLLBACK.sql
-- CÓMO APLICAR: Supabase Studio -> SQL Editor, con backup previo.
-- =============================================================================

begin;

-- 0. Comprobación previa: las FK apuntan a public.users.
do $$
begin
  if to_regclass('public.users') is null then
    raise exception 'Falta la tabla public.users: aplica primero el esquema base (docs/supabase-schema.sql).';
  end if;
end $$;

-- 1. Tablas ------------------------------------------------------------------
create table if not exists public.inversiones (
  id                uuid          primary key default gen_random_uuid(),
  nombre            text          not null,
  tipo_activo       text          not null,
  valor_usd         numeric(16,2) not null,
  nota              text,
  fecha_valoracion  date          not null,
  activo            boolean       not null default true,
  creado_por        uuid          references public.users(id) on delete set null,
  actualizado_por   uuid          references public.users(id) on delete set null,
  created_at        timestamptz   not null default now(),
  updated_at        timestamptz   not null default now(),
  constraint inversiones_nombre_chk      check (length(btrim(nombre)) between 1 and 120),
  constraint inversiones_tipo_activo_chk check (length(btrim(tipo_activo)) between 1 and 20),
  constraint inversiones_valor_chk       check (valor_usd >= 0 and valor_usd < 1000000000000),
  constraint inversiones_nota_chk        check (nota is null or length(nota) <= 500)
);

create table if not exists public.inversiones_valoraciones (
  id                uuid          primary key default gen_random_uuid(),
  inversion_id      uuid          not null references public.inversiones(id) on delete cascade,
  valor_usd         numeric(16,2) not null,
  fecha_valoracion  date          not null,
  nota              text,
  registrado_por    uuid          references public.users(id) on delete set null,
  created_at        timestamptz   not null default now()
);

-- 2. Índices -----------------------------------------------------------------
create unique index if not exists uq_inversiones_nombre_activo
  on public.inversiones (lower(btrim(nombre))) where activo;
create index if not exists idx_inversiones_activo
  on public.inversiones (activo, nombre);
create index if not exists idx_inversiones_valoraciones_inversion
  on public.inversiones_valoraciones (inversion_id, fecha_valoracion desc, created_at desc);

-- 3. Trigger: historial de valoraciones (atómico con el insert/update) ------------
create or replace function public.inversiones_registrar_valoracion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    -- Solo se anota cuando cambia la valoración (valor o fecha); reenviar lo mismo no duplica historial.
    if new.valor_usd = old.valor_usd and new.fecha_valoracion = old.fecha_valoracion then
      return new;
    end if;
  end if;
  insert into public.inversiones_valoraciones (inversion_id, valor_usd, fecha_valoracion, nota, registrado_por)
  values (new.id, new.valor_usd, new.fecha_valoracion, new.nota, new.actualizado_por);
  return new;
end;
$$;

revoke all on function public.inversiones_registrar_valoracion() from public, anon, authenticated;

-- BEFORE UPDATE para poder fijar updated_at; AFTER INSERT para que la fila ya exista al insertar el historial (FK).
drop trigger if exists trg_inversiones_valoracion_upd on public.inversiones;
create trigger trg_inversiones_valoracion_upd
  before update on public.inversiones
  for each row execute function public.inversiones_registrar_valoracion();

drop trigger if exists trg_inversiones_valoracion_ins on public.inversiones;
create trigger trg_inversiones_valoracion_ins
  after insert on public.inversiones
  for each row execute function public.inversiones_registrar_valoracion();

-- 4. RLS: deny-all para anon/authenticated (service_role bypassa RLS) -----------
alter table public.inversiones enable row level security;
alter table public.inversiones_valoraciones enable row level security;

revoke all on public.inversiones from anon, authenticated;
revoke all on public.inversiones_valoraciones from anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'inversiones' and policyname = 'inversiones_deny_anon'
  ) then
    create policy inversiones_deny_anon
      on public.inversiones for all to anon, authenticated using (false) with check (false);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'inversiones_valoraciones' and policyname = 'inversiones_valoraciones_deny_anon'
  ) then
    create policy inversiones_valoraciones_deny_anon
      on public.inversiones_valoraciones for all to anon, authenticated using (false) with check (false);
  end if;
end $$;

commit;
