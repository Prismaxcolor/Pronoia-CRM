-- Ejecutar en una base de prueba con la migración de control aplicada.
begin;

do $$
declare
  jefe uuid;
  gerente uuid;
  gerente_dos uuid;
  tercero uuid;
  norte uuid;
  sur uuid;
begin
  insert into public.users (email, nombre, rol, password_hash)
  values ('duenio-control@ejemplo.invalid', 'Dueño de prueba', 'superadmin', 'prueba')
  returning id into jefe;
  insert into public.users (email, nombre, rol, password_hash)
  values ('gerente-control@ejemplo.invalid', 'Gerente de prueba', 'trabajador', 'prueba')
  returning id into gerente;
  insert into public.users (email, nombre, rol, password_hash)
  values ('gerente-dos-control@ejemplo.invalid', 'Segundo gerente de prueba', 'trabajador', 'prueba')
  returning id into gerente_dos;
  insert into public.users (email, nombre, rol, password_hash)
  values ('tercero-control@ejemplo.invalid', 'Tercer gerente de prueba', 'trabajador', 'prueba')
  returning id into tercero;

  insert into pronoia_operaciones.duenio (usuario_id) values (jefe);
  insert into pronoia_operaciones.galpones (nombre) values ('Galpón Norte de prueba') returning id into norte;
  insert into pronoia_operaciones.galpones (nombre, habilitado) values ('Galpón Sur de prueba', true) returning id into sur;
  insert into pronoia_operaciones.cuentas_exclusivas (usuario_id) values (gerente), (gerente_dos), (tercero);
  insert into pronoia_operaciones.gerentes (galpon_id, usuario_id, puesto)
  values (norte, gerente, 1), (norte, gerente_dos, 2);

  if public.resolver_ambito_galpon(gerente, norte) is not null
     or public.resolver_ambito_galpon(jefe, norte) is not null then
    raise exception 'Se obtuvo acceso a un galpón todavía deshabilitado';
  end if;
  update pronoia_operaciones.galpones set habilitado = true where id = norte;
  if public.resolver_ambito_galpon(jefe) is distinct from 'principal'
     or public.resolver_ambito_galpon(jefe, norte) is distinct from 'duenio'
     or public.resolver_ambito_galpon(jefe, sur) is distinct from 'duenio' then
    raise exception 'El dueño no conservó acceso a sus ámbitos';
  end if;
  if public.resolver_ambito_galpon(gerente, norte) is distinct from 'gerente'
     or public.resolver_ambito_galpon(gerente, sur) is not null
     or public.resolver_ambito_galpon(gerente) is not null then
    raise exception 'El gerente pudo salir de su galpón';
  end if;
  begin
    insert into pronoia_operaciones.gerentes (galpon_id, usuario_id, puesto) values (norte, tercero, 2);
    raise exception 'Se asignaron tres gerentes activos';
  exception when unique_violation then null;
  end;
  begin
    insert into pronoia_operaciones.gerentes (galpon_id, usuario_id, puesto) values (sur, gerente, 1);
    raise exception 'El mismo gerente quedó activo en dos galpones';
  exception when unique_violation then null;
  end;

  update pronoia_operaciones.gerentes set retirado_en = now() where usuario_id = gerente;
  if public.resolver_ambito_galpon(gerente, norte) is not null
     or public.resolver_ambito_galpon(gerente) is not null then
    raise exception 'La cuenta retirada conservó acceso';
  end if;
  insert into pronoia_operaciones.gerentes (galpon_id, usuario_id, puesto) values (norte, tercero, 1);
  update public.users set activo = false where id = tercero;
  if public.resolver_ambito_galpon(tercero, norte) is not null then
    raise exception 'El usuario inactivo conservó acceso';
  end if;

  if has_function_privilege('anon', 'public.resolver_ambito_galpon(uuid,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.resolver_ambito_galpon(uuid,uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.resolver_ambito_galpon(uuid,uuid)', 'EXECUTE')
     or has_schema_privilege('service_role', 'pronoia_operaciones', 'USAGE') then
    raise exception 'Permisos inesperados en el registro de galpones';
  end if;
end
$$;

rollback;
