-- Rollback de migration_inversiones.sql. DESCARTA todas las inversiones y su historial de valoraciones.
-- Haz backup antes si hay datos que conservar. Idempotente.
begin;

drop trigger if exists trg_inversiones_valoracion_upd on public.inversiones;
drop trigger if exists trg_inversiones_valoracion_ins on public.inversiones;
drop function if exists public.inversiones_registrar_valoracion();
drop table if exists public.inversiones_valoraciones;
drop table if exists public.inversiones;

commit;
