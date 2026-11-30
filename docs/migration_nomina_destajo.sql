-- =============================================================================
-- Nómina: personal a destajo / tiempo determinado (tipo 'DESTAJO').
--
--   1. public.nomina_trabajadores.tipo y public.nominas.tipo admiten 'DESTAJO' además de ADMINISTRATIVO y OPERATIVO.
--      El personal a destajo se registra y se carga en la nómina semanal igual que el operativo (misma tabla, mismas
--      reglas, misma fórmula: tarifa x jornadas), pero con su propio apartado en pantalla. Una nómina por (tipo, semana).
--   2. nomina_pagar y nomina_pagar_trabajador: el texto del egreso dice «Personal a destajo / tiempo determinado» para
--      ese tipo (antes cualquier tipo distinto de administrativo decía «Personal operativo»). Se parchea el texto de la
--      función VIGENTE (no se reescribe) y solo si todavía trae la versión vieja; idempotente.
--   3. Categorías del Wallet (public.categorias_uso): si 'nomina_operativo' o 'nomina_administrativo' siguen SIN categoría
--      asignada, se asignan buscando por nombre (primero «NOMINA PERSONAL OBRERO», luego «NOMINA PERSONAL OPERATIVO»;
--      para administrativo «NOMINA PERSONAL ADMINISTRATIVO» o la escrita «ADMISNTRATIVO»). No crea categorías ni toca
--      asignaciones existentes. El personal a destajo usa la del obrero (nomina_operativo). Esa categoría es también la que
--      llevan los egresos de préstamos y adelantos según el tipo del trabajador (lo hace el backend).
--
-- ORDEN DE APLICACIÓN: debe aplicarse DESPUÉS de migration_nomina_dos_sueldos_cargo.sql, de
-- migration_nomina_pago_por_banca.sql y de cualquier otra migración que recree nomina_pagar o nomina_pagar_trabajador.
-- El parche del punto 2 se hace sobre el texto de la función vigente: volver a aplicar una de esas migraciones anteriores
-- recrea la función con el texto viejo y PIERDE el parche (hay que volver a correr esta migración, que es idempotente).
-- La migración FALLA (no queda a medias: todo va en una transacción) si las funciones no existen exactamente una vez, o si
-- su texto no es ni el esperado ni el ya parchado. Para comprobar el resultado:
--   select proname, prosrc like '%Personal a destajo%' as parchada from pg_proc
--    where pronamespace = 'public'::regnamespace and proname in ('nomina_pagar', 'nomina_pagar_trabajador');
--   -- esperado: dos filas, parchada = true en ambas.
--
-- No se aplica desde el código. Aditiva; no modifica filas existentes.
-- ROLLBACK: docs/migration_nomina_destajo_ROLLBACK.sql (se niega si ya hay personal o nóminas a destajo).
-- =============================================================================

begin;

-- 1. Tipo DESTAJO ------------------------------------------------------------
-- Solo se reemplaza el CHECK esperado '<tabla>_tipo_check'. Si hay otro CHECK que menciona tipo y OPERATIVO con otro nombre,
-- se falla en vez de borrarlo a ciegas: hay que revisarlo a mano.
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
        raise exception 'public.%: CHECK inesperado "%" sobre tipo; se esperaba "%_tipo_check". Revísalo a mano antes de aplicar esta migración.',
          v_tabla, v_con.conname, v_tabla;
      end if;
      execute format('alter table public.%I drop constraint %I', v_tabla, v_con.conname);
    end loop;
    execute format('alter table public.%I drop constraint if exists %I', v_tabla, v_tabla || '_tipo_check');
    execute format(
      'alter table public.%I add constraint %I check (tipo in (''ADMINISTRATIVO'', ''OPERATIVO'', ''DESTAJO''))',
      v_tabla, v_tabla || '_tipo_check');
  end loop;
end $$;

-- 2. Texto del egreso de la nómina -------------------------------------------
-- Cada función debe existir exactamente una vez (sin sobrecargas) y, al terminar, contener el texto nuevo. Si no trae ni el
-- texto viejo ni el nuevo, la función vigente difiere de lo esperado y se falla en vez de seguir como si nada.
do $$
declare
  c_viejo constant text :=
    'case v_n.tipo when ''ADMINISTRATIVO'' then ''Personal administrativo'' else ''Personal operativo'' end';
  c_nuevo constant text :=
    'case v_n.tipo when ''ADMINISTRATIVO'' then ''Personal administrativo'' when ''DESTAJO'' then ''Personal a destajo / tiempo determinado'' else ''Personal operativo'' end';
  v_nombre text;
  v_cuenta int;
  v_oid    oid;
  v_def    text;
begin
  foreach v_nombre in array array['nomina_pagar', 'nomina_pagar_trabajador'] loop
    select count(*), min(p.oid) into v_cuenta, v_oid
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v_nombre;
    if v_cuenta <> 1 then
      raise exception 'public.% debe existir exactamente una vez (hay %); aplica antes las migraciones de nómina anteriores.', v_nombre, v_cuenta;
    end if;

    v_def := pg_get_functiondef(v_oid);
    if position(c_viejo in v_def) > 0 then
      execute replace(v_def, c_viejo, c_nuevo);
    elsif position(c_nuevo in v_def) = 0 then
      raise exception 'public.%: la función vigente difiere del texto esperado (no contiene ni la versión vieja ni la nueva del texto del egreso); no se parchó.', v_nombre;
    end if;

    if position(c_nuevo in pg_get_functiondef(v_oid)) = 0 then
      raise exception 'public.%: el parche no quedó aplicado (falta "Personal a destajo / tiempo determinado").', v_nombre;
    end if;
  end loop;
end $$;

-- 3. Categorías de nómina (solo si siguen sin asignar) ----------------------------
do $$
begin
  if to_regclass('public.categorias_uso') is null or to_regclass('public.categorias_wallet') is null then
    return;
  end if;
  insert into public.categorias_uso (uso, categoria_id)
  select distinct on (s.uso) s.uso, c.id
  from (values
    ('nomina_operativo',      'NOMINA PERSONAL OBRERO',         1),
    ('nomina_operativo',      'NOMINA PERSONAL OPERATIVO',      2),
    ('nomina_administrativo', 'NOMINA PERSONAL ADMINISTRATIVO', 1),
    ('nomina_administrativo', 'NOMINA PERSONAL ADMISNTRATIVO',  2)
  ) as s(uso, nombre, prioridad)
  join public.categorias_wallet c
    on upper(btrim(c.nombre)) = s.nombre and c.padre_id is not null and c.activo and c.tipo <> 'INGRESO'
  where not exists (select 1 from public.categorias_uso u where u.uso = s.uso)
  order by s.uso, s.prioridad
  on conflict do nothing;
end $$;

commit;

-- Verificación (a mano):
--   select conrelid::regclass, pg_get_constraintdef(oid) from pg_constraint
--    where conrelid in ('public.nomina_trabajadores'::regclass, 'public.nominas'::regclass) and contype = 'c' and conname like '%tipo%';
--   select u.uso, c.nombre from public.categorias_uso u join public.categorias_wallet c on c.id = u.categoria_id
--    where u.uso like 'nomina_%';   -- esperado: una fila por cada uno de los dos usos
--   select proname, prosrc like '%Personal a destajo%' as parchada from pg_proc
--    where proname in ('nomina_pagar', 'nomina_pagar_trabajador');

notify pgrst, 'reload schema';
