-- =============================================================================
-- Transformaciones: varias taras por salida al completar (nov-2026).
-- Al completar una transformación, cada salida puede llevar varias taras
-- (saca + cesta, un kg manual...), igual que el pesaje y la recepción de traslados.
--
-- ADITIVA y retrocompatible:
--   * transformacion_salida_detalle.taras_detalle jsonb NULL. La columna `tara`
--     sigue siendo la SUMA (peso_neto, stock, merma y valoración la leen de ahí).
--     Cada elemento: {tipo:'tabla'|'manual', tara_id?, nombre, cantidad?, kg}.
--   * Las RPC completar_transformacion_* NO cambian: el backend guarda el desglose
--     justo después de completar (mejor esfuerzo, como la observación de cierre).
--   * Las salidas ya completadas quedan con NULL (una sola tara): no hay backfill.
--   * Backend nuevo contra BD sin migrar funciona: completa igual y avisa que el
--     desglose no se guardó hasta aplicar este archivo.
--
-- CÓMO APLICAR: pegar en Supabase Studio -> SQL Editor y ejecutar.
-- ROLLBACK: docs/migration_transformacion_salida_taras_detalle_ROLLBACK.sql
-- =============================================================================

begin;

alter table public.transformacion_salida_detalle
  add column if not exists taras_detalle jsonb;

comment on column public.transformacion_salida_detalle.taras_detalle is
  'Desglose de la tara de la salida: [{tipo, tara_id?, nombre, cantidad?, kg}]. NULL = sin desglose (solo la suma en tara).';

-- -----------------------------------------------------------------------------
-- Coherencia: si una sentencia cambia `tara` sin tocar `taras_detalle` (p. ej. editar
-- con llave: editar_transformacion_pesos / agregar_salidas), el desglose queda obsoleto
-- y se pone en NULL (la tara pasa a ser una sola). Si el mismo UPDATE sí cambia
-- `taras_detalle` (guardado del desglose tras completar), no se toca.
-- Solo importa `tara`: el desglose suma la tara, no el peso bruto.
-- -----------------------------------------------------------------------------
create or replace function public.trg_salida_detalle_invalida_taras()
returns trigger
language plpgsql
as $$
begin
  if new.taras_detalle is not distinct from old.taras_detalle then
    new.taras_detalle := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_salida_detalle_invalida_taras on public.transformacion_salida_detalle;
create trigger trg_salida_detalle_invalida_taras
  before update on public.transformacion_salida_detalle
  for each row
  when (old.tara is distinct from new.tara)
  execute function public.trg_salida_detalle_invalida_taras();

commit;
