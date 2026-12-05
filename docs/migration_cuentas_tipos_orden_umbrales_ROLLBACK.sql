-- =============================================================================
-- ROLLBACK de migration_cuentas_tipos_orden_umbrales.sql
--
-- Quita las funciones ajustar_saldo_banca y reordenar_bancas y las columnas nuevas de public.bancas (se pierden los
-- tipos, números de cuenta, umbrales y el orden global guardados). NO borra la categoría "Ajuste de saldo" si algún
-- movimiento ya la usa (los movimientos históricos conservan su categoría); si nadie la usa, se elimina. No toca saldos
-- ni movimientos. Los ajustes ya registrados quedan como movimientos normales y sus entradas de auditoría se conservan.
-- Idempotente y atómico. No se aplica desde el código.
-- =============================================================================

begin;

do $$
begin
  if to_regclass('public.bancas') is null then
    raise exception 'Falta la tabla public.bancas.';
  end if;
end $$;

drop function if exists public.ajustar_saldo_banca(uuid, numeric, numeric, text, text, uuid, date, uuid);
drop function if exists public.reordenar_bancas(uuid[]);

-- Categoría de ajuste: solo si ningún movimiento la usa.
do $$
begin
  if to_regclass('public.categorias_wallet') is not null
     and not exists (
       select 1 from public.movimientos m
       join public.categorias_wallet c on c.id = m.categoria_id
       where c.padre_id is null and lower(btrim(c.nombre)) = 'ajuste de saldo'
     ) then
    delete from public.categorias_wallet
    where padre_id is null and lower(btrim(nombre)) = 'ajuste de saldo';
  end if;
end $$;

alter table public.bancas drop constraint if exists bancas_tipo_wallet_check;
alter table public.bancas drop constraint if exists bancas_numero_cuenta_largo;
alter table public.bancas drop constraint if exists bancas_umbrales_coherentes;
alter table public.bancas drop constraint if exists bancas_orden_no_negativo;

alter table public.bancas
  drop column if exists tipo_wallet,
  drop column if exists numero_cuenta,
  drop column if exists saldo_minimo,
  drop column if exists saldo_maximo,
  drop column if exists orden;

commit;

-- Recarga el esquema de PostgREST (las funciones y columnas quitadas dejan de verse sin reiniciar).
notify pgrst, 'reload schema';
