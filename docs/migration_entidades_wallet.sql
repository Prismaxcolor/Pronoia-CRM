-- =============================================================================
-- Wallet: etiquetas por persona/entidad (lista cerrada, asignación automática con aprendizaje).
-- Diseño: clients/PRONOIA/wallet-espejo/L-etiquetas-por-persona-diseno.md (§1 modelo de datos).
--
--   * entidades_wallet       : catálogo ÚNICO de personas/empresas/vehículos a elegir. Apunta (opcional) a las
--                              fichas de proveedores, clientes, cambistas, trabajadores, vehículos y usuarios; no
--                              duplica contacto, saldo ni estado de cuenta. NUNCA se borran: se archivan (activo=false).
--   * entidad_fichas         : fichas ADICIONALES de la misma persona (p. ej. dos fichas de proveedor de una sola
--                              persona). Una ficha pertenece a una sola entidad.
--   * movimiento_entidades   : relación movimiento <-> entidad (principal y hasta UNA secundaria). NO agrega columnas
--                              a `movimientos` (tabla caliente con triggers).
--   * entidad_reglas         : lo que el sistema aprende (alias, categoría, cuenta, patrón) con aciertos/desaciertos.
--   * etiquetado_cola        : bandeja "Sin identificar".
--   * etiquetado_auditoria   : solo inserción: quién, cuándo, origen manual/automático, confianza.
--   * banca_entidad          : cuentas cuyo dueño es un tercero (p. ej. una cuenta de un socio).
--   * entidades_normalizar() : normalización de nombres (espejo de la de TypeScript, solo para el catálogo).
--   * entidades_wallet_sincronizar() : crea una entidad por cada ficha activa sin entidad (idempotente; NO fusiona
--                              personas por parecido de nombre; no usa triggers sobre las tablas de otros módulos).
--   * etiquetado_aplicar()   : escritura ATÓMICA de una asignación (manual/automática/quitar) + auditoría + cola.
--                              Garantiza en la base que lo confirmado por una persona no lo pisa el sistema.
--
-- Aditiva e idempotente; atómica (begin/commit); NO modifica ninguna tabla existente ni sus triggers.
-- Seguridad: RLS activado + política "deny-all" para anon/authenticated y revoke all (igual que categorias_uso);
-- solo el backend (service_role) accede. Las funciones solo las ejecuta service_role.
-- NO SE APLICA DESDE EL CÓDIGO. Antes de aplicar: respaldo y ensayo con ROLLBACK (ver ..._ROLLBACK.sql).
-- =============================================================================

begin;

-- Comprobación previa: las tablas fuente existen; si falta alguna, se aborta sin cambiar nada.
do $$
begin
  if to_regclass('public.movimientos') is null or to_regclass('public.proveedores') is null
     or to_regclass('public.clientes') is null or to_regclass('public.cambistas') is null
     or to_regclass('public.nomina_trabajadores') is null or to_regclass('public.vehiculos') is null
     or to_regclass('public.users') is null or to_regclass('public.bancas') is null
     or to_regclass('public.categorias_wallet') is null then
    raise exception 'Faltan tablas base; no se aplica migration_entidades_wallet.sql';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Normalización de nombres (mayúsculas, sin acentos, sin puntuación, espacios colapsados).
-- Es un respaldo: el backend calcula y compara con su propia función de TypeScript.
-- ---------------------------------------------------------------------------
-- Mismo orden que la versión de TypeScript: recorta a 500, mayúsculas, quita acentos (Ñ->N, Ç->C, Ã->A, Õ->O...),
-- une siglas con punto ("P.S", "P. S" y "P S" -> "PS") y reemplaza todo lo que no es letra o número por un espacio.
create or replace function public.entidades_normalizar(p_texto text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select btrim(regexp_replace(
    replace(
      regexp_replace(
        translate(upper(left(coalesce(p_texto, ''), 500)), 'ÁÀÂÄÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÇÑ', 'AAAAAAEEEEIIIIOOOOOUUUUCN'),
        '\m([A-Z])\.\s*(?=[A-Z]\M)', '\1', 'g'),
      'P S', 'PS'),
    '[^A-Z0-9]+', ' ', 'g'))
$$;

-- ---------------------------------------------------------------------------
-- Catálogo
-- ---------------------------------------------------------------------------
create table if not exists public.entidades_wallet (
  id            uuid primary key default gen_random_uuid(),
  nombre        text not null check (length(btrim(nombre)) between 1 and 80),
  nombre_norm   text not null check (length(nombre_norm) between 1 and 80),
  clase         text not null default 'persona' check (clase in ('persona','empresa','vehiculo','otra')),
  roles         text[] not null default '{}',
  proveedor_id  uuid references public.proveedores(id)         on delete set null,
  cliente_id    uuid references public.clientes(id)            on delete set null,
  cambista_id   uuid references public.cambistas(id)           on delete set null,
  trabajador_id uuid references public.nomina_trabajadores(id) on delete set null,
  vehiculo_id   uuid references public.vehiculos(id)           on delete set null,
  user_id       uuid references public.users(id)               on delete set null,
  color         text check (color is null or color ~ '^#[0-9A-F]{6}$'),
  activo        boolean not null default true,
  orden         int,
  origen        text not null default 'manual' check (origen in ('sistema','siembra_app','manual')),
  etiqueta_app_original text[] not null default '{}',
  creado_por    uuid references public.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists uq_entidades_nombre_norm on public.entidades_wallet (nombre_norm) where activo;
create unique index if not exists uq_entidades_proveedor   on public.entidades_wallet (proveedor_id)  where proveedor_id  is not null;
create unique index if not exists uq_entidades_cliente     on public.entidades_wallet (cliente_id)    where cliente_id    is not null;
create unique index if not exists uq_entidades_cambista    on public.entidades_wallet (cambista_id)   where cambista_id   is not null;
create unique index if not exists uq_entidades_trabajador  on public.entidades_wallet (trabajador_id) where trabajador_id is not null;
create unique index if not exists uq_entidades_vehiculo    on public.entidades_wallet (vehiculo_id)   where vehiculo_id   is not null;
create unique index if not exists uq_entidades_user        on public.entidades_wallet (user_id)       where user_id       is not null;

-- Fichas adicionales de una misma persona (unir dos fichas en UNA etiqueta, p. ej. dos proveedores de una persona).
create table if not exists public.entidad_fichas (
  tipo       text not null check (tipo in ('proveedor','cliente','cambista','trabajador','vehiculo')),
  ficha_id   uuid not null,
  entidad_id uuid not null references public.entidades_wallet(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (tipo, ficha_id)
);
create index if not exists idx_entidad_fichas_entidad on public.entidad_fichas (entidad_id);

-- Una ficha pertenece a UNA sola entidad: ni en dos filas de entidad_fichas (clave primaria) ni a la vez en una
-- columna propia de otra entidad y en entidad_fichas. Solo triggers sobre las tablas de ESTA migración.
create or replace function public.entidad_fichas_unica() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if exists (
    select 1 from public.entidades_wallet e
     where e.id <> new.entidad_id
       and ((new.tipo = 'proveedor' and e.proveedor_id = new.ficha_id) or (new.tipo = 'cliente' and e.cliente_id = new.ficha_id)
         or (new.tipo = 'cambista' and e.cambista_id = new.ficha_id) or (new.tipo = 'trabajador' and e.trabajador_id = new.ficha_id)
         or (new.tipo = 'vehiculo' and e.vehiculo_id = new.ficha_id))
  ) then
    raise exception 'Esa ficha ya pertenece a otra persona o entidad.';
  end if;
  return new;
end $$;
create or replace trigger trg_entidad_fichas_unica before insert or update on public.entidad_fichas
  for each row execute function public.entidad_fichas_unica();

create or replace function public.entidades_wallet_ficha_unica() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if exists (
    select 1 from public.entidad_fichas f
     where f.entidad_id <> new.id
       and ((f.tipo = 'proveedor' and f.ficha_id = new.proveedor_id) or (f.tipo = 'cliente' and f.ficha_id = new.cliente_id)
         or (f.tipo = 'cambista' and f.ficha_id = new.cambista_id) or (f.tipo = 'trabajador' and f.ficha_id = new.trabajador_id)
         or (f.tipo = 'vehiculo' and f.ficha_id = new.vehiculo_id))
  ) then
    raise exception 'Esa ficha ya pertenece a otra persona o entidad.';
  end if;
  return new;
end $$;
create or replace trigger trg_entidades_wallet_ficha_unica before insert or update on public.entidades_wallet
  for each row execute function public.entidades_wallet_ficha_unica();

-- Cuentas cuyo dueño es una persona/entidad externa (señal "la cuenta es de X").
create table if not exists public.banca_entidad (
  banca_id   uuid primary key references public.bancas(id) on delete cascade,
  entidad_id uuid not null references public.entidades_wallet(id) on delete restrict,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Relación movimiento <-> entidad
-- ---------------------------------------------------------------------------
create table if not exists public.movimiento_entidades (
  movimiento_id  uuid not null references public.movimientos(id) on delete cascade,
  rol            text not null check (rol in ('principal','secundaria')),
  entidad_id     uuid references public.entidades_wallet(id) on delete restrict,
  estado         text not null check (estado in ('automatica','confirmada','no_aplica','importada')),
  fuente         text not null check (fuente in ('estructural','traslado','categoria','alias','regla','manual','importacion')),
  puntaje        numeric(4,3) check (puntaje is null or (puntaje >= 0 and puntaje <= 1)),
  regla_id       uuid,
  confirmado_por uuid references public.users(id) on delete set null,
  confirmado_en  timestamptz,
  created_at     timestamptz not null default now(),
  primary key (movimiento_id, rol),
  check ((entidad_id is null) = (estado = 'no_aplica')),
  check (rol = 'principal' or estado <> 'no_aplica')
);
create index if not exists idx_mov_ent_entidad on public.movimiento_entidades (entidad_id, movimiento_id);
create index if not exists idx_mov_ent_estado  on public.movimiento_entidades (estado) where estado in ('automatica','importada');

-- ---------------------------------------------------------------------------
-- Aprendizaje, cola y auditoría
-- ---------------------------------------------------------------------------
create table if not exists public.entidad_reglas (
  id           uuid primary key default gen_random_uuid(),
  tipo         text not null check (tipo in ('alias','categoria','cuenta','patron')),
  patron_norm  text not null,
  banca_id     uuid references public.bancas(id) on delete cascade,
  categoria_id uuid references public.categorias_wallet(id) on delete cascade,
  entidad_id   uuid references public.entidades_wallet(id) on delete cascade,
  accion       text not null default 'asignar' check (accion in ('asignar','no_aplica')),
  aciertos     int not null default 0 check (aciertos >= 0),
  desaciertos  int not null default 0 check (desaciertos >= 0),
  origen       text not null check (origen in ('siembra','manual','aprendida')),
  activa       boolean not null default true,
  ultima_vez   timestamptz,
  -- Quiénes confirmaron / corrigieron (ids distintos, máx. 20): una regla aprendida solo actúa sola con confirmaciones
  -- de 2+ USUARIOS distintos y solo se desactiva con correcciones de 2+ usuarios distintos (un solo usuario no puede
  -- ni envenenarla ni sabotearla). Una regla de categoría aprendida nace "pendiente" hasta que la apruebe un administrador.
  confirmadores uuid[] not null default '{}' check (cardinality(confirmadores) <= 20),
  desactivadores uuid[] not null default '{}' check (cardinality(desactivadores) <= 20),
  aprobada     boolean not null default true,
  aprobada_por uuid references public.users(id) on delete set null,
  aprobada_en  timestamptz,
  creada_por   uuid references public.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  check ((accion = 'asignar') = (entidad_id is not null))
);
create unique index if not exists uq_entidad_reglas on public.entidad_reglas
  (tipo, patron_norm,
   coalesce(banca_id,     '00000000-0000-0000-0000-000000000000'::uuid),
   coalesce(categoria_id, '00000000-0000-0000-0000-000000000000'::uuid),
   accion,
   coalesce(entidad_id,   '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists idx_entidad_reglas_busca on public.entidad_reglas (tipo, patron_norm) where activa;

create table if not exists public.etiquetado_cola (
  movimiento_id       uuid primary key references public.movimientos(id) on delete cascade,
  estado              text not null default 'pendiente' check (estado in ('pendiente','pospuesta','resuelta')),
  motivo              text not null check (motivo in ('sin_senal','ambigua','confianza_media')),
  sugerencias         jsonb not null default '[]'::jsonb,
  lote_importacion_id uuid,
  creado_en           timestamptz not null default now(),
  resuelta_por        uuid references public.users(id) on delete set null,
  resuelta_en         timestamptz
);
create index if not exists idx_etq_cola_pend on public.etiquetado_cola (creado_en) where estado = 'pendiente';

create table if not exists public.etiquetado_auditoria (
  id                  bigserial primary key,
  movimiento_id       uuid references public.movimientos(id) on delete set null,
  entidad_anterior_id uuid,
  entidad_nueva_id    uuid,
  accion              text not null,
  fuente              text,
  puntaje             numeric(4,3),
  regla_id            uuid,
  usuario_id          uuid references public.users(id) on delete set null,
  detalle             jsonb not null default '{}'::jsonb,
  creado_en           timestamptz not null default now()
);
create index if not exists idx_etq_aud_mov on public.etiquetado_auditoria (movimiento_id, creado_en desc);

-- ---------------------------------------------------------------------------
-- Seguridad: igual que categorias_uso (RLS activado, deny-all, sin permisos a anon/authenticated).
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['entidades_wallet','entidad_fichas','banca_entidad','movimiento_entidades','entidad_reglas','etiquetado_cola','etiquetado_auditoria'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = t || '_deny_anon') then
      execute format('create policy %I on public.%I for all to anon, authenticated using (false) with check (false)', t || '_deny_anon', t);
    end if;
  end loop;
end $$;
revoke all on sequence public.etiquetado_auditoria_id_seq from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Sincronización: una entidad por cada ficha ACTIVA que aún no tiene (no fusiona por parecido de nombre) y, para las
-- ya vinculadas, actualiza nombre y estado activo desde su ficha. Idempotente.
-- Devuelve cuántas creó y cuántas fichas quedaron sin entidad porque su nombre ya lo usa otra entidad activa
-- (esas las une una persona: son posibles duplicados, nunca se resuelven solas).
-- ---------------------------------------------------------------------------
create or replace function public.entidades_wallet_sincronizar() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_creadas int := 0;
  v_omitidas int := 0;
  v_actualizadas int := 0;
  k int;
begin
  for r in select * from (values
    ('proveedores',         'proveedor_id',  's.nombre',                                                'proveedor',  'proveedor',  'persona'),
    ('clientes',            'cliente_id',    's.nombre',                                                'cliente',    'cliente',    'persona'),
    ('cambistas',           'cambista_id',   's.nombre',                                                'cambista',   'cambista',   'persona'),
    ('nomina_trabajadores', 'trabajador_id', 'btrim(coalesce(s.nombres,'''') || '' '' || coalesce(s.apellidos,''''))', 'personal', 'trabajador', 'persona'),
    ('vehiculos',           'vehiculo_id',   's.nombre',                                                'vehiculo',   'vehiculo',   'vehiculo')
  ) as t(tabla, col, expr, rol, tipo_ficha, clase) loop
    execute format($f$
      insert into public.entidades_wallet (nombre, nombre_norm, clase, roles, %1$I, origen)
      select left(n.nombre, 80), left(public.entidades_normalizar(n.nombre), 80), %2$L, array[%3$L], n.id, 'sistema'
      from (select s.id, %4$s as nombre, coalesce(s.activo, true) as activo from public.%5$I s) n
      where n.activo and public.entidades_normalizar(n.nombre) <> ''
        and not exists (select 1 from public.entidades_wallet e where e.%1$I = n.id)
        and not exists (select 1 from public.entidad_fichas f where f.tipo = %6$L and f.ficha_id = n.id)
        and not exists (select 1 from public.entidades_wallet e where e.nombre_norm = left(public.entidades_normalizar(n.nombre), 80) and e.activo)
      on conflict do nothing
    $f$, r.col, r.clase, r.rol, r.expr, r.tabla, r.tipo_ficha);
    get diagnostics k = row_count;
    v_creadas := v_creadas + k;

    execute format($f$
      select count(*) from (select s.id, coalesce(s.activo, true) as activo from public.%2$I s) n
      where n.activo
        and not exists (select 1 from public.entidades_wallet e where e.%1$I = n.id)
        and not exists (select 1 from public.entidad_fichas f where f.tipo = %3$L and f.ficha_id = n.id)
    $f$, r.col, r.tabla, r.tipo_ficha) into k;
    v_omitidas := v_omitidas + k;

    -- Mantiene al día el nombre (sin chocar con otra entidad activa) y el estado activo de las entidades ya vinculadas.
    execute format($f$
      update public.entidades_wallet e
         set nombre = left(n.nombre, 80), nombre_norm = left(public.entidades_normalizar(n.nombre), 80), updated_at = now()
        from (select s.id, %4$s as nombre from public.%5$I s) n
       where e.%1$I = n.id and public.entidades_normalizar(n.nombre) <> ''
         and e.nombre_norm <> left(public.entidades_normalizar(n.nombre), 80)
         and not exists (select 1 from public.entidades_wallet x where x.id <> e.id and x.activo
                           and x.nombre_norm = left(public.entidades_normalizar(n.nombre), 80))
    $f$, r.col, r.clase, r.rol, r.expr, r.tabla, r.tipo_ficha);
    get diagnostics k = row_count;
    v_actualizadas := v_actualizadas + k;

    execute format($f$
      update public.entidades_wallet e set activo = n.activo, updated_at = now()
        from (select s.id, coalesce(s.activo, true) as activo from public.%5$I s) n
       where e.%1$I = n.id and e.activo <> n.activo
         and (not n.activo or not exists (select 1 from public.entidades_wallet x where x.id <> e.id and x.activo and x.nombre_norm = e.nombre_norm))
    $f$, r.col, r.clase, r.rol, r.expr, r.tabla, r.tipo_ficha);
    get diagnostics k = row_count;
    v_actualizadas := v_actualizadas + k;
  end loop;
  return jsonb_build_object('creadas', v_creadas, 'actualizadas', v_actualizadas, 'omitidas_por_nombre_repetido', v_omitidas);
end $$;

-- ---------------------------------------------------------------------------
-- Escritura atómica de una asignación. Bloquea la fila del movimiento (for no key update) para que dos escrituras
-- sobre el mismo movimiento se serialicen: así el motor no puede leer "sin asignación" mientras una persona confirma.
-- Además el ON CONFLICT del modo automático NO actualiza filas confirmadas, importadas ni "No aplica" manual. Modos: 'manual' (una persona), 'automatica' (el motor), 'quitar'.
--  * El modo 'automatica' NUNCA pisa lo confirmado/importado ni un "No aplica" puesto por una persona.
--  * Si no cambia nada (reintento) no escribe ni audita: es idempotente.
--  * Marca resuelta la fila de la cola y deja la auditoría en la misma transacción.
-- ---------------------------------------------------------------------------
create or replace function public.etiquetado_aplicar(
  p_movimiento_id uuid,
  p_modo          text,
  p_principal     uuid,
  p_secundaria    uuid,
  p_no_aplica     boolean,
  p_fuente        text,
  p_puntaje       numeric,
  p_regla_id      uuid,
  p_fuente_sec    text,
  p_puntaje_sec   numeric,
  p_usuario       uuid,
  p_detalle       jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_anulado     boolean;
  v_hay_prev    boolean;
  v_prev_ent    uuid;
  v_prev_estado text;
  v_prev_fuente text;
  v_prev_sec    uuid;
  v_estado      text;
  v_manual      boolean := (p_modo = 'manual');
begin
  if p_modo not in ('manual','automatica','quitar') then
    raise exception 'Modo de etiquetado inválido.';
  end if;
  select m.anulado into v_anulado from public.movimientos m where m.id = p_movimiento_id for no key update;
  if not found then raise exception 'Movimiento no encontrado.'; end if;
  if coalesce(v_anulado, false) then raise exception 'No se puede etiquetar un movimiento anulado.'; end if;

  select e.entidad_id, e.estado, e.fuente into v_prev_ent, v_prev_estado, v_prev_fuente
    from public.movimiento_entidades e where e.movimiento_id = p_movimiento_id and e.rol = 'principal' for update;
  v_hay_prev := found;
  select e.entidad_id into v_prev_sec
    from public.movimiento_entidades e where e.movimiento_id = p_movimiento_id and e.rol = 'secundaria';

  if p_modo = 'quitar' then
    delete from public.movimiento_entidades where movimiento_id = p_movimiento_id;
    if v_hay_prev then
      insert into public.etiquetado_auditoria (movimiento_id, entidad_anterior_id, entidad_nueva_id, accion, fuente, usuario_id, detalle)
      values (p_movimiento_id, v_prev_ent, null, 'quitar', 'manual', p_usuario,
              coalesce(p_detalle, '{}'::jsonb) || jsonb_build_object('estado_anterior', v_prev_estado, 'secundaria_anterior', v_prev_sec));
    end if;
    insert into public.etiquetado_cola (movimiento_id, estado, motivo, sugerencias)
    values (p_movimiento_id, 'pendiente', 'sin_senal', '[]'::jsonb)
    on conflict (movimiento_id) do update set estado = 'pendiente', motivo = 'sin_senal', resuelta_por = null, resuelta_en = null;
    return jsonb_build_object('cambio', v_hay_prev);
  end if;

  if not coalesce(p_no_aplica, false) then
    if p_principal is null or not exists (select 1 from public.entidades_wallet where id = p_principal and activo) then
      raise exception 'La persona o entidad elegida no existe o está archivada.';
    end if;
  elsif p_principal is not null then
    raise exception 'Con "No aplica" no se elige una persona.';
  end if;
  if p_secundaria is not null and (coalesce(p_no_aplica, false) or p_secundaria = p_principal
       or not exists (select 1 from public.entidades_wallet where id = p_secundaria and activo)) then
    raise exception 'La segunda persona no es válida.';
  end if;

  if p_modo = 'automatica' and v_hay_prev and
     (v_prev_estado in ('confirmada','importada') or (v_prev_estado = 'no_aplica' and v_prev_fuente = 'manual')) then
    return jsonb_build_object('cambio', false, 'omitido', true);
  end if;

  v_estado := case when coalesce(p_no_aplica, false) then 'no_aplica' when v_manual then 'confirmada' else 'automatica' end;
  if v_hay_prev and v_prev_ent is not distinct from p_principal and v_prev_estado = v_estado
     and v_prev_sec is not distinct from p_secundaria then
    return jsonb_build_object('cambio', false);
  end if;

  insert into public.movimiento_entidades (movimiento_id, rol, entidad_id, estado, fuente, puntaje, regla_id, confirmado_por, confirmado_en)
  values (p_movimiento_id, 'principal', p_principal, v_estado, p_fuente, p_puntaje, p_regla_id,
          case when v_manual then p_usuario end, case when v_manual then now() end)
  on conflict (movimiento_id, rol) do update set
    entidad_id = excluded.entidad_id, estado = excluded.estado, fuente = excluded.fuente, puntaje = excluded.puntaje,
    regla_id = excluded.regla_id, confirmado_por = excluded.confirmado_por, confirmado_en = excluded.confirmado_en
    where p_modo = 'manual' or (movimiento_entidades.estado not in ('confirmada','importada')
      and not (movimiento_entidades.estado = 'no_aplica' and movimiento_entidades.fuente = 'manual'));

  if p_secundaria is null then
    delete from public.movimiento_entidades where movimiento_id = p_movimiento_id and rol = 'secundaria';
  else
    insert into public.movimiento_entidades (movimiento_id, rol, entidad_id, estado, fuente, puntaje, confirmado_por, confirmado_en)
    values (p_movimiento_id, 'secundaria', p_secundaria, v_estado, coalesce(p_fuente_sec, p_fuente), p_puntaje_sec,
            case when v_manual then p_usuario end, case when v_manual then now() end)
    on conflict (movimiento_id, rol) do update set
      entidad_id = excluded.entidad_id, estado = excluded.estado, fuente = excluded.fuente, puntaje = excluded.puntaje,
      confirmado_por = excluded.confirmado_por, confirmado_en = excluded.confirmado_en
      where p_modo = 'manual' or movimiento_entidades.estado not in ('confirmada','importada');
  end if;

  insert into public.etiquetado_auditoria (movimiento_id, entidad_anterior_id, entidad_nueva_id, accion, fuente, puntaje, regla_id, usuario_id, detalle)
  values (p_movimiento_id, v_prev_ent, p_principal, case when v_manual then 'asignar_manual' else 'asignar_automatica' end,
          p_fuente, p_puntaje, p_regla_id, p_usuario,
          coalesce(p_detalle, '{}'::jsonb) || jsonb_build_object(
            'origen', case when v_manual then 'manual' else 'automatico' end,
            'estado_anterior', v_prev_estado, 'estado_nuevo', v_estado,
            'secundaria_anterior', v_prev_sec, 'secundaria_nueva', p_secundaria));

  update public.etiquetado_cola set estado = 'resuelta', resuelta_por = case when v_manual then p_usuario end, resuelta_en = now()
   where movimiento_id = p_movimiento_id and estado <> 'resuelta';

  return jsonb_build_object('cambio', true, 'anterior_entidad', v_prev_ent, 'anterior_estado', v_prev_estado);
end $$;

-- ---------------------------------------------------------------------------
-- Administración de una regla aprendida (desactivar / reactivar / aprobar) con auditoría en la misma transacción.
-- Nunca borra la regla. Idempotente: repetir la misma acción no cambia ni audita.
-- ---------------------------------------------------------------------------
create or replace function public.etiquetado_regla_cambiar(p_regla_id uuid, p_accion text, p_usuario uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_activa boolean;
  v_aprobada boolean;
begin
  if p_accion not in ('desactivar','reactivar','aprobar') then
    raise exception 'Acción de regla inválida.';
  end if;
  select r.activa, r.aprobada into v_activa, v_aprobada from public.entidad_reglas r where r.id = p_regla_id for update;
  if not found then return jsonb_build_object('existe', false, 'cambio', false); end if;
  if p_accion = 'desactivar' and v_activa then
    update public.entidad_reglas set activa = false where id = p_regla_id;
  elsif p_accion = 'reactivar' and not v_activa then
    update public.entidad_reglas set activa = true, desactivadores = '{}' where id = p_regla_id;
  elsif p_accion = 'aprobar' and not v_aprobada then
    update public.entidad_reglas set aprobada = true, aprobada_por = p_usuario, aprobada_en = now() where id = p_regla_id;
  else
    return jsonb_build_object('existe', true, 'cambio', false);
  end if;
  insert into public.etiquetado_auditoria (movimiento_id, accion, fuente, usuario_id, detalle)
  values (null, 'regla_' || p_accion, 'manual', p_usuario, jsonb_build_object('regla_id', p_regla_id));
  return jsonb_build_object('existe', true, 'cambio', true);
end $$;

revoke execute on function public.entidades_normalizar(text) from public, anon, authenticated;
grant execute on function public.entidades_normalizar(text) to service_role;
revoke execute on function public.etiquetado_regla_cambiar(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.etiquetado_regla_cambiar(uuid, text, uuid) to service_role;
revoke execute on function public.entidad_fichas_unica() from public, anon, authenticated;
revoke execute on function public.entidades_wallet_ficha_unica() from public, anon, authenticated;
revoke execute on function public.entidades_wallet_sincronizar() from public, anon, authenticated;
revoke execute on function public.etiquetado_aplicar(uuid, text, uuid, uuid, boolean, text, numeric, uuid, text, numeric, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.entidades_wallet_sincronizar() to service_role;
grant execute on function public.etiquetado_aplicar(uuid, text, uuid, uuid, boolean, text, numeric, uuid, text, numeric, uuid, jsonb) to service_role;

commit;

notify pgrst, 'reload schema';

-- Verificación a mano tras aplicar (solo lectura):
--   select tablename, rowsecurity from pg_tables where schemaname = 'public'
--     and tablename in ('entidades_wallet','entidad_fichas','banca_entidad','movimiento_entidades','entidad_reglas','etiquetado_cola','etiquetado_auditoria');
--   -- esperado: 7 filas con rowsecurity = true
-- Después de aplicar, el catálogo se llena con:  select public.entidades_wallet_sincronizar();   (decisión de Julio)
-- Esperado hoy: ~48 entidades (25 proveedores + 6 clientes + 5 cambistas + 8 trabajadores + 4 vehículos), sin fusionar
-- a las personas con varias fichas (Dioni, Jonatan, Gimmi): esas se unen a mano con entidad_fichas.
