-- =============================================================================
-- ROLLBACK de docs/migration_mesa_cambio_comision_fija.sql (atómico: un solo archivo, una transacción).
--
-- La migración solo redefine la función cobrar_transferencia_mesa_cambio (no cambia tablas ni datos). Este archivo
--  (a) se niega si hay transferencias en cobro parcial con COMISION ya asentada (la función anterior intentaría
--      insertar otra COMISION al completar y el índice único (movimiento_id, tipo) la rechazaría), y
--  (b) restaura con CREATE OR REPLACE la versión de docs/migration_mesa_cambio_comision_asiento.sql (comisión asentada
--      al completar, cobros prorrateados sobre el CARGO bruto), con los mismos GRANT/REVOKE y search_path.
--
-- Los asientos ya creados NO se borran ni se tocan (los asientos solo se anulan). Si el guard se niega, completa o
-- anula esas transferencias y vuelve a ejecutar este archivo.
-- =============================================================================

begin;

do $$
begin
  if exists (
    select 1 from public.movimientos m
     where m.mesa_estado = 'parcial' and not m.anulado
       and exists (select 1 from public.cambista_asientos a where a.movimiento_id = m.id and a.tipo = 'COMISION' and not a.anulado)
  ) then
    raise exception 'Hay transferencias en cobro parcial con comisión ya asentada: complétalas o anúlalas antes del rollback.';
  end if;
end $$;

create or replace function public.cobrar_transferencia_mesa_cambio(
  p_movimiento_id uuid, p_monto numeric, p_pendiente_esperado numeric, p_usuario uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  m          public.movimientos;
  v_neto     numeric;
  v_cobrado  numeric;
  v_pend     numeric;
  v_cobro    numeric;
  v_nuevo    numeric;
  v_completa boolean;
  v_cargo    public.cambista_asientos;
  v_usd_ya   numeric;
  v_usd      numeric;
  v_nom_d    text;
  v_mon_d    text;
  v_arch_d   boolean;
  v_dia      date := (now() at time zone 'America/Caracas')::date;
  v_mv       text;
  v_nota     text;
  v_as_id    uuid;
  v_comision numeric;
  v_con_com  boolean;
  v_cat      uuid;
  v_com_id   uuid;
  v_com_usd  numeric;
  v_com_as_usd numeric;
  v_com_as_id  uuid;
begin
  perform set_config('app.mesa_cambio_rpc', 'on', true);
  if p_usuario is null then raise exception 'Falta el usuario que registra el cobro.'; end if;

  select * into m from public.movimientos where id = p_movimiento_id for update;
  if not found then raise exception 'Transferencia no encontrada.'; end if;
  if m.mesa_cambista_id is null then raise exception 'Este movimiento no es una transferencia con mesa de cambio.'; end if;
  if m.anulado then raise exception 'Esta transferencia fue anulada y no se puede cobrar.'; end if;

  v_comision := coalesce(m.mesa_comision, 0);
  v_neto     := round(m.mesa_monto_bruto - v_comision, 2);
  v_cobrado  := coalesce(m.mesa_monto_cobrado, 0);
  if m.mesa_estado = 'completada' then
    return jsonb_build_object('movimientoId', m.id, 'yaCompletada', true, 'completada', true, 'montoAcreditado', 0,
      'montoCobrado', coalesce(m.mesa_monto_cobrado, coalesce(m.monto_destino, m.monto)), 'montoPendiente', 0);
  end if;

  v_pend := round(v_neto - v_cobrado, 2);
  if p_pendiente_esperado is not null and round(p_pendiente_esperado, 2) <> v_pend then
    raise exception 'El pendiente cambió: ahora faltan %. Revisa y vuelve a intentar.', v_pend;
  end if;
  v_cobro := coalesce(round(p_monto, 2), v_pend);
  if v_cobro <= 0 then raise exception 'El monto a cobrar debe ser mayor a 0.'; end if;
  if v_cobro > v_pend then
    raise exception 'El monto a cobrar (%) supera lo pendiente (%).', v_cobro, v_pend;
  end if;
  v_nuevo    := round(v_cobrado + v_cobro, 2);
  v_completa := v_nuevo = v_neto;
  v_con_com  := v_completa and v_comision > 0;

  select nombre, moneda, archivada into v_nom_d, v_mon_d, v_arch_d from public.bancas where id = m.banca_destino_id for update;
  if v_nom_d is null then raise exception 'Cuenta de destino no encontrada.'; end if;
  if v_arch_d then raise exception 'La cuenta % está archivada: restáurala antes de cobrar.', v_nom_d; end if;

  select * into v_cargo from public.cambista_asientos
   where movimiento_id = m.id and tipo = 'CARGO' and not anulado;
  if not found then raise exception 'No se encontró el asiento de deuda de esta transferencia. Avisa al administrador.'; end if;

  select coalesce(sum(monto_usd), 0) into v_usd_ya from public.cambista_asientos
   where movimiento_id = m.id and tipo = 'COBRO' and not anulado;
  v_usd := case when v_completa then round(v_cargo.monto_usd - v_usd_ya, 2)
                else round(v_cargo.monto_usd * v_cobro / v_neto, 2) end;
  if v_usd < 0 then v_usd := 0; end if;

  -- Con comisión, el destino recibe además la comisión que el egreso (trigger de saldo) vuelve a descontar: saldo neto igual.
  update public.bancas set saldo = saldo + v_cobro + case when v_con_com then v_comision else 0 end
   where id = m.banca_destino_id;

  update public.movimientos
     set mesa_monto_cobrado = v_nuevo,
         mesa_estado = case when v_completa then 'completada' else 'parcial' end,
         mesa_completada_at  = case when v_completa then now() else mesa_completada_at end,
         mesa_completada_por = case when v_completa then p_usuario else mesa_completada_por end,
         monto_destino = case when not v_completa then monto_destino
                              -- Con egreso de comisión la transferencia registra el BRUTO (el egreso resta la comisión).
                              when v_con_com and m.monto_destino is null and m.mesa_monto_bruto = m.monto then null
                              when v_con_com then m.mesa_monto_bruto
                              when m.monto_destino is null and v_neto = m.monto then null
                              else v_neto end
   where id = m.id;

  v_mv := coalesce('MV-' || lpad(m.numero_sistema::text, 4, '0') || ' ', '');

  if v_con_com then
    -- Acepta el nombre nuevo y, por seguridad, el viejo (si la categoría no se hubiera renombrado todavía).
    select id into v_cat from public.categorias_wallet
     where translate(lower(btrim(nombre)), 'áéíóú', 'aeiou') in ('comision % por cambio de divisas', 'comision cambio de divisas')
       and activo and tipo in ('EGRESO', 'AMBOS')
     order by (translate(lower(btrim(nombre)), 'áéíóú', 'aeiou') = 'comision % por cambio de divisas') desc, created_at
     limit 1;
    -- USD proporcional a la comisión (null si no hay equivalente o redondea a 0: monto_usd debe ser > 0).
    v_com_usd := nullif(round(coalesce(m.monto_usd, 0) * v_comision / m.mesa_monto_bruto, 2), 0);
    insert into public.movimientos
      (tipo, monto, moneda, descripcion, banca_origen_id, fecha, referencia, registrado_por,
       monto_usd, categoria_id, mesa_comision_de_id)
    values
      ('egreso', v_comision, v_mon_d, 'Comisión cambio de divisas — transferencia ' || btrim(v_mv),
       m.banca_destino_id, v_dia, m.referencia, p_usuario, v_com_usd, v_cat, m.id)
    returning id into v_com_id;
  end if;

  v_nota := case
    when v_completa and v_cobrado = 0 then 'Transferencia ' || v_mv || 'completada'
    when v_completa then 'Transferencia ' || v_mv || 'completada (último cobro)'
    else 'Cobro parcial de la transferencia ' || v_mv || '(' || v_nuevo || ' de ' || v_neto || ')'
  end;

  if v_usd > 0 then
    insert into public.cambista_asientos
      (cambista_id, tipo, monto_usd, fecha, nota, referencia, registrado_por, movimiento_id)
    values
      (m.mesa_cambista_id, 'COBRO', v_usd, v_dia, v_nota, m.referencia, p_usuario, m.id)
    returning id into v_as_id;
  end if;

  -- Gasto a favor del cambista por la comisión (reduce su saldo: se le debe más). Mismo reparto que el estado de
  -- cuenta (cargo x comisión / bruto, a centavos); si redondea a 0 no hay asiento (monto_usd > 0).
  if v_con_com then
    v_com_as_usd := round(v_cargo.monto_usd * v_comision / m.mesa_monto_bruto, 2);
    if v_com_as_usd > 0 then
      insert into public.cambista_asientos
        (cambista_id, tipo, monto_usd, fecha, nota, referencia, registrado_por, movimiento_id)
      values
        (m.mesa_cambista_id, 'COMISION', v_com_as_usd, v_dia,
         'Comisión de la mesa — transferencia ' || btrim(v_mv) || ' (' || v_mon_d || ' ' || v_comision || ')',
         m.referencia, p_usuario, m.id)
      returning id into v_com_as_id;
    end if;
  end if;

  return jsonb_build_object(
    'movimientoId', m.id, 'yaCompletada', false, 'completada', v_completa, 'montoAcreditado', v_cobro,
    'montoCobrado', v_nuevo, 'montoPendiente', round(v_neto - v_nuevo, 2), 'montoUsd', v_usd,
    'comision', v_comision, 'asientoId', v_as_id, 'comisionMovimientoId', v_com_id,
    'comisionAsientoId', v_com_as_id, 'comisionAsientoUsd', v_com_as_usd);
end;
$$;

revoke execute on function public.cobrar_transferencia_mesa_cambio(uuid, numeric, numeric, uuid) from public, anon, authenticated;
grant execute on function public.cobrar_transferencia_mesa_cambio(uuid, numeric, numeric, uuid) to service_role;

commit;

notify pgrst, 'reload schema';
