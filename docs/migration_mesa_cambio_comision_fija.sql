-- =============================================================================
-- Mesa de cambio, parte 6: COMISION FIJA del cambista (no se prorratea en los cobros parciales).
-- Requisito: migration_mesa_cambio_comision_asiento.sql (y las anteriores de la mesa). NO edita ninguna migración previa.
--
-- Problema: con la versión anterior, un cobro parcial saldaba el CARGO bruto en proporción al neto (cargo x cobro / neto),
-- o sea la comisión se reducía por porcentaje, y el asiento COMISION solo nacía al completar (con riesgo de doble crédito).
--
-- Asiento resultante (ejemplo: CARGO USD 1.000, comisión 20, neto 980, cobro parcial de 392 = 40% del neto):
--   CARGO     1.000   (suma al saldo: el cambista debe el bruto)           saldo  1.000
--   COMISION     20   (gasto a favor del cambista, asentado COMPLETO ya)   saldo    980
--   COBRO       392   (40% del neto en USD, no del bruto)                  saldo    588
--   ... los cobros siguientes saldan el resto del neto (588) y el último cierra exacto: saldo 0.
-- Sin comisión nada cambia (COMISION = 0, COBRO = cargo x cobro / neto como siempre).
--
-- Reglas:
--  * El asiento COMISION se crea UNA vez, en el PRIMER cobro (parcial o total), por cargo x comisión / bruto (a centavos).
--    Lleva fecha y referencia de la transferencia; anular la transferencia lo anula (RPC de anulación sin cambios).
--  * Los COBRO saldan el neto en USD (CARGO - COMISION): parcial = neto_usd x cobro / neto; el que completa toma el resto.
--  * HISTÓRICO INTACTO: no se modifica ningún asiento existente. Una transferencia con cobros previos y sin asiento
--    COMISION (modelo anterior) sigue con ese modelo hasta cerrarse (no se le asienta comisión: ya va incluida en lo cobrado).
--  * El egreso de comisión en Wallet y el saldo de la cuenta destino no cambian (se crean al completar, como antes).
--  * Solo cambia cobrar_transferencia_mesa_cambio; base = la versión de migration_mesa_cambio_comision_asiento.sql.
--
-- Idempotente (CREATE OR REPLACE). Haz backup antes de aplicar. NO se aplica sola.
-- Orden: DESPUÉS de migration_mesa_cambio_comision_asiento.sql. ROLLBACK: docs/migration_mesa_cambio_comision_fija_ROLLBACK.sql.
-- =============================================================================

begin;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cambista_asientos_comision_con_movimiento') then
    raise exception 'Falta migration_mesa_cambio_comision_asiento.sql: aplícala antes.';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'movimientos' and column_name = 'mesa_comision_de_id') then
    raise exception 'Falta la columna movimientos.mesa_comision_de_id (migration_mesa_cambio_comision_movimiento.sql): aplícala antes.';
  end if;
  if not exists (select 1 from pg_trigger
                  where tgrelid = 'public.movimientos'::regclass and tgname = 'trg_movimientos_mesa_comision_proteger'
                    and not tgisinternal) then
    raise exception 'Falta el trigger trg_movimientos_mesa_comision_proteger (migration_mesa_cambio_comision_guardian.sql): aplícala antes.';
  end if;
  if to_regprocedure('public.cobrar_transferencia_mesa_cambio(uuid, numeric, numeric, uuid)') is null then
    raise exception 'Falta la función base public.cobrar_transferencia_mesa_cambio (migraciones de la mesa de cambio): aplícalas antes.';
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
  v_com_ya     numeric;
  v_com_aplic  numeric;
  v_neto_usd   numeric;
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

  -- COMISION FIJA: la comisión no se prorratea entre los cobros. Se asienta COMPLETA en el primer cobro (gasto a favor
  -- del cambista) y los COBRO saldan solo el neto en USD (CARGO - COMISION). Histórico: si ya hubo cobros sin asiento
  -- COMISION (modelo anterior, cobros prorrateados sobre el CARGO bruto) no se asienta nada y el cierre sigue igual.
  select coalesce(sum(monto_usd), 0) into v_com_ya from public.cambista_asientos
   where movimiento_id = m.id and tipo = 'COMISION' and not anulado;
  v_com_as_usd := case when v_comision > 0 and m.mesa_monto_bruto > 0
                       then round(v_cargo.monto_usd * v_comision / m.mesa_monto_bruto, 2) else 0 end;
  -- "Primer cobro" = nada cobrado todavía (v_cobrado = 0, monto total en moneda destino), no "USD cobrado = 0": un cobro
  -- histórico con USD 0 no debe provocar la comisión en el segundo cobro.
  v_com_aplic := case when v_com_ya > 0 then v_com_ya
                      when v_cobrado = 0 then v_com_as_usd
                      else 0 end;
  v_neto_usd := round(v_cargo.monto_usd - v_com_aplic, 2);
  v_usd := case when v_completa then round(v_neto_usd - v_usd_ya, 2)
                else round(v_neto_usd * v_cobro / v_neto, 2) end;
  -- Sin recortes silenciosos (todo ANTES de asentar la comisión o mover saldos; la transacción revierte igual):
  --  * cobro parcial que redondea a 0 USD: se rechaza (igual que planificarCobroMesa);
  --  * cobro que completa con USD < 0: los parciales previos ya cobraron de más por redondeo y el CARGO dejaría de
  --    cuadrar: se rechaza en lugar de ocultarlo;
  --  * cobro que completa con USD = 0 exacto: es válido (el CARGO ya cuadra), solo no se inserta asiento COBRO de 0.
  if not v_completa and v_usd <= 0 then
    raise exception 'El monto a cobrar (%) es demasiado pequeño para registrarse en USD. Cobra un monto mayor.', v_cobro;
  end if;
  if v_completa and v_usd < 0 then
    raise exception 'Descuadre de redondeo: los cobros parciales previos superan el neto en USD en %. Avisa al administrador.', abs(v_usd);
  end if;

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

  -- Gasto a favor del cambista por la comisión (reduce su saldo: se le debe más): una sola vez, en el primer cobro,
  -- por el monto completo. Si redondea a 0 no hay asiento (monto_usd > 0).
  if v_com_ya = 0 and v_cobrado = 0 and v_com_as_usd > 0 then
    insert into public.cambista_asientos
      (cambista_id, tipo, monto_usd, fecha, nota, referencia, registrado_por, movimiento_id)
    values
      (m.mesa_cambista_id, 'COMISION', v_com_as_usd, v_dia,
       'Comisión de la mesa — transferencia ' || btrim(v_mv) || ' (' || v_mon_d || ' ' || v_comision || ')',
       m.referencia, p_usuario, m.id)
    returning id into v_com_as_id;
  else
    v_com_as_usd := 0;
  end if;

  if v_usd > 0 then
    insert into public.cambista_asientos
      (cambista_id, tipo, monto_usd, fecha, nota, referencia, registrado_por, movimiento_id)
    values
      (m.mesa_cambista_id, 'COBRO', v_usd, v_dia, v_nota, m.referencia, p_usuario, m.id)
    returning id into v_as_id;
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

-- Verificación a mano (solo lectura, después de aplicar y de un cobro parcial de prueba):
--   -- Balance por movimiento_id. Al completar (mesa_estado = 'completada'), cuadre = 0: CARGO = COMISION + COBROS.
--   -- (Las transferencias del modelo anterior no tienen COMISION: CARGO = COBROS.)
--   select a.movimiento_id, m.mesa_estado,
--          coalesce(sum(a.monto_usd) filter (where a.tipo = 'CARGO'), 0)    as cargo,
--          coalesce(sum(a.monto_usd) filter (where a.tipo = 'COMISION'), 0) as comision,
--          coalesce(sum(a.monto_usd) filter (where a.tipo = 'COBRO'), 0)    as cobros,
--          coalesce(sum(a.monto_usd) filter (where a.tipo = 'CARGO'), 0)
--            - coalesce(sum(a.monto_usd) filter (where a.tipo = 'COMISION'), 0)
--            - coalesce(sum(a.monto_usd) filter (where a.tipo = 'COBRO'), 0) as cuadre
--     from public.cambista_asientos a
--     join public.movimientos m on m.id = a.movimiento_id
--    where not a.anulado and not m.anulado
--    group by a.movimiento_id, m.mesa_estado
--   having m.mesa_estado = 'completada'
--      and coalesce(sum(a.monto_usd) filter (where a.tipo = 'CARGO'), 0)
--          <> coalesce(sum(a.monto_usd) filter (where a.tipo = 'COMISION'), 0)
--           + coalesce(sum(a.monto_usd) filter (where a.tipo = 'COBRO'), 0);
--   -- Debe devolver 0 filas.
--
-- Verificación manual en una base de PRUEBA (nunca en producción). Transferencia con CARGO USD 1.000, comisión 20
-- (neto 980). Secuencia esperada del saldo del cambista (CARGO suma, COMISION y COBRO restan):
--   1. Alta de la transferencia ........... CARGO 1000                              saldo 1000
--   2. Cobro parcial 392 (40% del neto) ... COMISION 20 + COBRO 392 (mesa parcial)  saldo  588
--   3. Cobro parcial 98 ................... COBRO 98 (sin nueva COMISION)           saldo  490
--   4. Cobro del resto (490, completa) .... COBRO 490, mesa completada              saldo    0
--   5. Anular la transferencia ............ CARGO, COMISION y COBRO quedan anulados; saldo 0
--   Rechazos esperados (sin dejar rastro): monto 0,01 sobre neto 40000 con CARGO 1000 -> "demasiado pequeño";
--   monto mayor al pendiente -> "supera lo pendiente".
--   Rerun de la consulta de verificación tras el paso 4: 0 filas.
