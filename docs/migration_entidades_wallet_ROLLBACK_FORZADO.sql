-- =============================================================================
-- ROLLBACK FORZADO de docs/migration_entidades_wallet.sql  --  ADVERTENCIA
--
-- BORRA TODO lo que creó esa migración, INCLUIDO el trabajo humano: etiquetas confirmadas, personas agregadas a mano,
-- reglas aprendidas, fichas unidas y cuentas con dueño. No hay vuelta atrás salvo los respaldos que este archivo deja:
-- antes de borrar copia cada tabla a public._bak_<tabla> (si ya existe un respaldo con ese nombre, aborta para no
-- pisarlo). No toca ninguna tabla existente (movimientos, proveedores, etc.).
--
-- Úsalo solo si Julio lo pidió de forma explícita. Para un rollback seguro usa migration_entidades_wallet_ROLLBACK.sql.
-- =============================================================================

begin;

do $$
declare t text;
begin
  foreach t in array array['entidades_wallet','entidad_fichas','banca_entidad','movimiento_entidades','entidad_reglas','etiquetado_cola','etiquetado_auditoria'] loop
    if to_regclass('public._bak_' || t) is not null then
      raise exception 'Ya existe el respaldo public._bak_%: revísalo o renómbralo antes de repetir el rollback forzado.', t;
    end if;
    if to_regclass('public.' || t) is not null then
      execute format('create table public._bak_%I as select * from public.%I', t, t);
      execute format('alter table public._bak_%I enable row level security', t);
      execute format('revoke all on public._bak_%I from anon, authenticated', t);
      execute format('create policy %I on public._bak_%I for all to anon, authenticated using (false) with check (false)', '_bak_' || t || '_deny_anon', t);
    end if;
  end loop;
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

-- Los respaldos public._bak_* quedan para revisión; bórralos a mano cuando ya no hagan falta.
