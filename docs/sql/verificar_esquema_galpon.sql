-- Ensayo en una base de prueba. Ejecutar con psql -v galpon=<UUID> -f este-archivo.
\set ON_ERROR_STOP on
begin read only;
select set_config('pronoia.verificar_galpon', (:'galpon')::uuid::text, true);

do $$
declare
  esquema text := 'galpon_' || replace(current_setting('pronoia.verificar_galpon'), '-', '');
  ambito oid;
  rol pg_roles%rowtype;
begin
  select oid into ambito from pg_namespace where nspname = esquema;
  select * into rol from pg_roles where rolname = esquema;
  if ambito is null or rol.oid is null then
    raise exception 'Falta el esquema o el rol de %', esquema;
  end if;
  if rol.rolsuper or rol.rolbypassrls or rol.rolinherit or rol.rolcanlogin
    or rol.rolcreatedb or rol.rolcreaterole or rol.rolreplication
    or not pg_has_role('authenticator', rol.oid, 'MEMBER')
    or exists (select 1 from pg_auth_members where member = rol.oid) then
    raise exception 'El rol de % tiene privilegios o membresías inesperados', esquema;
  end if;
  if exists (
    select 1 from unnest(array['anon', 'authenticated', 'service_role']) as externos(nombre)
    where has_schema_privilege(nombre, ambito, 'USAGE,CREATE')
  ) or has_schema_privilege(rol.oid, ambito, 'CREATE') then
    raise exception 'Los permisos sobre el esquema % permiten acceso directo o creación de objetos', esquema;
  end if;
  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where (n.nspname in ('public', 'pronoia_operaciones') or n.nspname ~ '^galpon_[0-9a-f]{32}$')
      and n.oid <> ambito and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and has_table_privilege(rol.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
  ) then
    raise exception 'El rol de % puede acceder a tablas o vistas de otra operación', esquema;
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname in ('public', 'pronoia_operaciones') or n.nspname ~ '^galpon_[0-9a-f]{32}$')
      and n.oid <> ambito and p.prosecdef and has_schema_privilege(rol.oid, n.oid, 'USAGE')
      and has_function_privilege(rol.oid, p.oid, 'EXECUTE')
  ) then
    raise exception 'El rol de % puede ejecutar funciones privilegiadas de otra operación', esquema;
  end if;
  if exists (
    select 1 from pg_constraint k join pg_class origen on origen.oid = k.conrelid
    join pg_class destino on destino.oid = k.confrelid
    where k.contype = 'f' and origen.relnamespace = ambito and destino.relnamespace <> ambito
  ) or exists (
    select 1 from pg_rewrite w join pg_class vista on vista.oid = w.ev_class
    join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = w.oid
    join pg_class origen on origen.oid = d.refobjid
    where d.refclassid = 'pg_class'::regclass and vista.relnamespace = ambito and origen.relnamespace <> ambito
  ) then
    raise exception 'Una clave foránea o vista de % depende de otro esquema', esquema;
  end if;
  if exists (
    select 1 from pg_proc p
    where p.pronamespace = ambito and (
      p.prosecdef or p.prosrc ~* '\m(public|pronoia_operaciones|auth|storage)\s*\.'
      or exists (
        select 1 from regexp_matches(p.prosrc, '\mgalpon_[0-9a-f]{32}\M', 'gi') as referencias(nombre)
        where lower(nombre[1]) <> esquema
      )
    )
  ) then
    raise exception 'Una función de % eleva privilegios o tiene referencias fuera de la operación', esquema;
  end if;
end $$;

rollback;
