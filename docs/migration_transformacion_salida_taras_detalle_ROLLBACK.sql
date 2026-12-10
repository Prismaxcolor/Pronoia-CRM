-- Revierte migration_transformacion_salida_taras_detalle.sql.
-- Pierde el desglose de taras de las salidas (la columna `tara` con la suma no se toca).
begin;

drop trigger if exists trg_salida_detalle_invalida_taras on public.transformacion_salida_detalle;
drop function if exists public.trg_salida_detalle_invalida_taras();

alter table public.transformacion_salida_detalle
  drop column if exists taras_detalle;

commit;
