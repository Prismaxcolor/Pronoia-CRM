-- =============================================================================
-- ROLLBACK de docs/migration_nomina_destajo.sql
--
--   * Se NIEGA a continuar si ya existe personal o alguna nómina de tipo DESTAJO (no se borran ni reclasifican datos).
--   * Devuelve los check de tipo a (ADMINISTRATIVO, OPERATIVO) y el texto del egreso a su versión anterior.
--   * No toca public.categorias_uso (las asignaciones sembradas son válidas con o sin destajo). Idempotente.
-- =============================================================================

begin;

do $$
begin
  if exists (select 1 from public.nomina_trabajadores where tipo = 'DESTAJO')
     or exists (select 1 from public.nominas where tipo = 'DESTAJO') then
    raise exception 'Hay personal o nóminas de tipo DESTAJO: no se puede revertir sin reclasificarlos o anularlos antes.';
  end if;
end $$;

do $$
declare
  v_tabla text;
  v_con   record;
begin
  foreach v_tabla in array array['nomina_trabajadores', 'nominas'] loop
    for v_con in
      select c.conname
      from pg_constraint c
      where c.conrelid = ('public.' || v_tabla)::regclass
        and c.contype = 'c'
        and pg_get_constraintdef(c.oid) ilike '%tipo%'
        and pg_get_constraintdef(c.oid) ilike '%OPERATIVO%'
    loop
      if v_con.conname <> v_tabla || '_tipo_check' then
        raise exception 'public.%: CHECK inesperado "%" sobre tipo; se esperaba "%_tipo_check". Revísalo a mano.', v_tabla, v_con.conname, v_tabla;
      end if;
      execute format('alter table public.%I drop constraint %I', v_tabla, v_con.conname);
    end loop;
    execute format('alter table public.%I drop constraint if exists %I', v_tabla, v_tabla || '_tipo_check');
    execute format(
      'alter table public.%I add constraint %I check (tipo in (''ADMINISTRATIVO'', ''OPERATIVO''))',
      v_tabla, v_tabla || '_tipo_check');
  end loop;
end $$;

do $$
declare
  c_nuevo constant text :=
    'case v_n.tipo when ''ADMINISTRATIVO'' then ''Personal administrativo'' when ''DESTAJO'' then ''Personal a destajo / tiempo determinado'' else ''Personal operativo'' end';
  c_viejo constant text :=
    'case v_n.tipo when ''ADMINISTRATIVO'' then ''Personal administrativo'' else ''Personal operativo'' end';
  v_fn  record;
  v_def text;
begin
  for v_fn in
    select p.oid
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in ('nomina_pagar', 'nomina_pagar_trabajador')
  loop
    v_def := pg_get_functiondef(v_fn.oid);
    if position(c_nuevo in v_def) > 0 then
      execute replace(v_def, c_nuevo, c_viejo);
    end if;
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';
