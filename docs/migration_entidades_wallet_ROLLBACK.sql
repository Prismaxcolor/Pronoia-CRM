-- =============================================================================
-- ROLLBACK de docs/migration_entidades_wallet.sql (etiquetas por persona/entidad).
--
-- Quita SOLO lo que esa migración creó (7 tablas, 2 triggers y 6 funciones). No toca ninguna tabla ni trigger
-- existente, así que no hay datos ajenos que restaurar.
--
-- PROTEGE EL TRABAJO HUMANO: se niega (sin borrar nada) si encuentra algo que hicieron personas:
--   * etiquetas confirmadas, importadas o "No aplica" marcado a mano (el "No aplica" automático de los traslados
--     NO cuenta: lo recalcula el motor);
--   * entidades creadas a mano o desde la siembra de la app;
--   * reglas manuales o aprendidas (las sembradas no cuentan);
--   * fichas unidas (entidad_fichas) y cuentas con dueño (banca_entidad).
-- En ese caso, si de verdad quieres borrarlo todo, usa el archivo EXPLÍCITO
-- docs/migration_entidades_wallet_ROLLBACK_FORZADO.sql (hace respaldo antes de borrar).
-- Idempotente: se puede correr dos veces.
-- =============================================================================

begin;

do $$
declare
  v_humano text := '';
begin
  if to_regclass('public.movimiento_entidades') is not null and exists (
       select 1 from public.movimiento_entidades
        where estado in ('confirmada', 'importada') or (estado = 'no_aplica' and fuente = 'manual')) then
    v_humano := v_humano || ' etiquetas confirmadas o importadas;';
  end if;
  if to_regclass('public.entidades_wallet') is not null and exists (
       select 1 from public.entidades_wallet where origen in ('manual', 'siembra_app')) then
    v_humano := v_humano || ' personas agregadas a mano o desde la app;';
  end if;
  if to_regclass('public.entidad_reglas') is not null and exists (
       select 1 from public.entidad_reglas where origen in ('manual', 'aprendida')) then
    v_humano := v_humano || ' reglas manuales o aprendidas;';
  end if;
  if to_regclass('public.entidad_fichas') is not null and exists (select 1 from public.entidad_fichas) then
    v_humano := v_humano || ' fichas unidas;';
  end if;
  if to_regclass('public.banca_entidad') is not null and exists (select 1 from public.banca_entidad) then
    v_humano := v_humano || ' cuentas con dueño;';
  end if;
  if v_humano <> '' then
    raise exception 'Hay trabajo hecho por personas:%. No se borró nada. Si de verdad quieres borrarlo, usa docs/migration_entidades_wallet_ROLLBACK_FORZADO.sql', v_humano;
  end if;
end $$;

drop function if exists public.etiquetado_aplicar(uuid, text, uuid, uuid, boolean, text, numeric, uuid, text, numeric, uuid, jsonb);
drop function if exists public.etiquetado_regla_cambiar(uuid, text, uuid);
drop function if exists public.entidades_wallet_sincronizar();
drop function if exists public.entidades_normalizar(text);

drop table if exists public.etiquetado_auditoria;
drop table if exists public.etiquetado_cola;
drop table if exists public.entidad_reglas;
drop table if exists public.movimiento_entidades;
drop table if exists public.banca_entidad;
drop table if exists public.entidad_fichas;
drop table if exists public.entidades_wallet;
drop function if exists public.entidad_fichas_unica();
drop function if exists public.entidades_wallet_ficha_unica();

commit;

notify pgrst, 'reload schema';

-- Verificación a mano (solo lectura):
--   select count(*) from pg_tables where schemaname = 'public'
--     and tablename in ('entidades_wallet','entidad_fichas','banca_entidad','movimiento_entidades','entidad_reglas','etiquetado_cola','etiquetado_auditoria');
--   -- esperado: 0
