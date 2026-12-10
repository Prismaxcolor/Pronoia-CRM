begin;
set local lock_timeout = '5s';
set local statement_timeout = '25s';

do $$
declare
  esquema text;
  almacen uuid;
  almacenes uuid[];
begin
  select 'galpon_' || replace(id::text, '-', '') into strict esquema
  from pronoia_operaciones.galpones where lower(btrim(nombre)) = 'alcoven' and habilitado;

  execute format('lock table %I.tickets_pesaje, %I.almacenes in share row exclusive mode', esquema, esquema);
  execute format('select array(select id from %I.almacenes)', esquema) into almacenes;

  if cardinality(almacenes) = 0 then
    execute format(
      'insert into %I.almacenes (nombre, activo, es_predeterminado) values (''Roosvelt'', true, true) returning id', esquema
    ) into almacen;
  elsif cardinality(almacenes) = 1 then
    almacen := almacenes[1];
    execute format('update %I.almacenes set nombre = ''Roosvelt'', activo = true, es_predeterminado = true where id = $1', esquema) using almacen;
  else
    raise exception 'ALCOVEN tiene varios almacenes. Revisa su inventario antes de consolidarlos.';
  end if;

  execute format('update %I.tickets_pesaje set almacen_id = $1 where almacen_id is distinct from $1', esquema) using almacen;
  execute format('alter table %I.tickets_pesaje alter column almacen_id set not null', esquema);
  execute format('alter table %I.tickets_pesaje drop constraint if exists pesaje_almacen_fijo_alcoven', esquema);
  execute format('alter table %I.tickets_pesaje add constraint pesaje_almacen_fijo_alcoven check (almacen_id = %L::uuid)', esquema, almacen);
  execute format('alter table %I.almacenes drop constraint if exists almacen_fijo_alcoven', esquema);
  execute format('alter table %I.almacenes add constraint almacen_fijo_alcoven
    check (id = %L::uuid and nombre = ''Roosvelt'' and activo and es_predeterminado)', esquema, almacen);
end;
$$;

notify pgrst, 'reload schema';
commit;
