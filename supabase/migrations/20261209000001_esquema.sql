-- Don Boletero · Esquema base (Fase 1)
-- Importes en centavos de MXN (bigint). Fechas de negocio en America/Monterrey.
-- Inicio financiero: 1 de enero de 2027.

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;

-- ---------------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------------

create or replace function hoy_mty() returns date
language sql stable as $$
  select (now() at time zone 'America/Monterrey')::date
$$;

-- Fecha estadística: lo anterior al 1 de enero de 2027 cuenta ese día.
create or replace function fecha_estadistica(p_fecha_real date) returns date
language sql immutable as $$
  select greatest(p_fecha_real, date '2027-01-01')
$$;

-- Texto normalizado para búsqueda tolerante (minúsculas, sin acentos).
create or replace function normalizar(p text) returns text
language sql immutable as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p, '')))
$$;

create or replace function tocar_actualizado() returns trigger
language plpgsql as $$
begin
  new.actualizado_en := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Usuarios
-- ---------------------------------------------------------------------------

create table perfiles (
  usuario_id uuid primary key,
  nombre text not null,
  rol text not null default 'consulta'
    check (rol in ('administrador', 'compras', 'ventas', 'finanzas', 'consulta')),
  creado_en timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Catálogos
-- ---------------------------------------------------------------------------

create table recintos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  ciudad text not null default '',
  alias text[] not null default '{}',
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (nombre, ciudad)
);

-- Secciones y filas que se van usando en cada recinto (sugerencias de captura).
create table secciones_recinto (
  recinto_id uuid not null references recintos(id),
  seccion text not null,
  usos int not null default 1,
  primary key (recinto_id, seccion)
);

create table filas_recinto (
  recinto_id uuid not null references recintos(id),
  seccion text not null,
  fila text not null,
  usos int not null default 1,
  primary key (recinto_id, seccion, fila)
);

create table eventos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  artista text,
  tipo text not null default 'concierto' check (tipo in ('concierto', 'deporte', 'espectaculo', 'otro')),
  recinto_id uuid not null references recintos(id),
  alias text[] not null default '{}',
  busqueda text generated always as (normalizar(nombre || ' ' || coalesce(artista, ''))) stored,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index eventos_busqueda_trgm on eventos using gin (busqueda extensions.gin_trgm_ops);

create table funciones (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references eventos(id),
  fecha_hora timestamptz not null,
  estado text not null default 'programada'
    check (estado in ('programada', 'pospuesta', 'cancelada', 'realizada')),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (evento_id, fecha_hora)
);

create table contactos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  telefono text,
  contacto_extra text,
  es_cliente boolean not null default true,
  es_proveedor boolean not null default false,
  notas text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table plataformas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  uso text not null default 'ambas' check (uso in ('compra', 'venta', 'ambas')),
  activa boolean not null default true,
  creado_en timestamptz not null default now()
);

insert into plataformas (nombre, uso) values
  ('Ticketmaster', 'compra'),
  ('Ticketmaster Rayados', 'compra'),
  ('Superboletos', 'compra'),
  ('Boletomóvil', 'compra');

create table correos (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  creado_en timestamptz not null default now()
);

create table lineas (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,
  compania text,
  importe_cent bigint check (importe_cent >= 0),
  periodicidad_dias int not null default 30 check (periodicidad_dias > 0),
  ultima_recarga date,
  proxima_recarga date,
  estado text not null default 'activa' check (estado in ('activa', 'suspendida', 'baja')),
  creado_en timestamptz not null default now()
);

-- Nunca se guardan contraseñas ni códigos.
create table cuentas_plataforma (
  id uuid primary key default gen_random_uuid(),
  plataforma_id uuid not null references plataformas(id),
  correo_id uuid references correos(id),
  linea_id uuid references lineas(id),
  identificador text,
  estado text not null default 'activa' check (estado in ('activa', 'bloqueada', 'baja')),
  estado_codigos text not null default 'pendiente_prueba'
    check (estado_codigos in ('normal', 'intermitente', 'no_recibe', 'pendiente_prueba')),
  ultima_prueba date,
  creado_en timestamptz not null default now()
);

-- Solo los últimos cuatro dígitos; nada de datos bancarios sensibles.
create table tarjetas (
  id uuid primary key default gen_random_uuid(),
  banco text not null,
  alias text not null,
  ultimos_4 char(4) not null check (ultimos_4 ~ '^[0-9]{4}$'),
  dia_corte int check (dia_corte between 1 and 31),
  dia_limite int check (dia_limite between 1 and 31),
  limite_cent bigint check (limite_cent >= 0),
  creado_en timestamptz not null default now(),
  unique (banco, ultimos_4)
);

-- ---------------------------------------------------------------------------
-- Compras e inventario
-- ---------------------------------------------------------------------------

create sequence folio_compra_seq;
create sequence folio_venta_seq;

create table compras (
  id uuid primary key default gen_random_uuid(),
  folio_interno text not null unique default ('C-' || lpad(nextval('folio_compra_seq')::text, 5, '0')),
  folio_externo text,
  funcion_id uuid not null references funciones(id),
  plataforma_id uuid references plataformas(id),
  contacto_id uuid references contactos(id),
  cuenta_id uuid references cuentas_plataforma(id),
  tarjeta_id uuid references tarjetas(id),
  fecha_real date not null,
  fecha_captura timestamptz not null default now(),
  fecha_estadistica date generated always as (greatest(fecha_real, date '2027-01-01')) stored,
  es_apertura boolean generated always as (fecha_real < date '2027-01-01') stored,
  costo_total_cent bigint not null check (costo_total_cent >= 0),
  gastos_directos_cent bigint not null default 0 check (gastos_directos_cent >= 0),
  -- Detalle de asientos para generar boletos: {seccion, fila, asiento_desde, asiento_hasta} o {seccion, fila, cantidad}
  detalle jsonb not null,
  estado text not null default 'confirmada' check (estado in ('borrador', 'confirmada', 'anulada')),
  notas text,
  creado_por uuid,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  check (plataforma_id is not null or contacto_id is not null)
);
create unique index compras_folio_externo_unico on compras (plataforma_id, folio_externo)
  where folio_externo is not null and estado <> 'anulada';

create table boletos (
  id uuid primary key default gen_random_uuid(),
  compra_id uuid not null references compras(id),
  funcion_id uuid not null references funciones(id),
  seccion text,
  fila text,
  asiento text,
  costo_cent bigint not null check (costo_cent >= 0),
  estado text not null default 'disponible'
    check (estado in ('disponible', 'apartado', 'vendido', 'cancelado', 'no_vendido')),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
-- Un asiento numerado no puede existir dos veces en la misma función (salvo cancelado).
create unique index boletos_asiento_unico on boletos (funcion_id, seccion, fila, asiento)
  where asiento is not null and estado <> 'cancelado';
create index boletos_funcion_estado on boletos (funcion_id, estado);

create table boleto_movimientos (
  id bigint generated always as identity primary key,
  boleto_id uuid not null references boletos(id),
  estado_anterior text,
  estado_nuevo text not null,
  referencia text,
  creado_en timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Ventas
-- ---------------------------------------------------------------------------

create table ventas (
  id uuid primary key default gen_random_uuid(),
  folio_interno text not null unique default ('V-' || lpad(nextval('folio_venta_seq')::text, 5, '0')),
  folio_externo text,
  funcion_id uuid not null references funciones(id),
  canal text not null check (canal in ('directa', 'plataforma')),
  contacto_id uuid references contactos(id),
  plataforma_id uuid references plataformas(id),
  fecha_real date not null,
  fecha_captura timestamptz not null default now(),
  fecha_estadistica date generated always as (greatest(fecha_real, date '2027-01-01')) stored,
  es_apertura boolean generated always as (fecha_real < date '2027-01-01') stored,
  total_neto_cent bigint not null check (total_neto_cent >= 0),
  estado text not null default 'confirmada'
    check (estado in ('borrador', 'por_conseguir', 'confirmada', 'anulada')),
  estado_entrega text not null default 'pendiente'
    check (estado_entrega in ('pendiente', 'parcial', 'entregada')),
  vence_cobro date,
  notas text,
  creado_por uuid,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  check (contacto_id is not null or plataforma_id is not null)
);

-- Lo prometido en una venta por conseguir.
create table venta_compromisos (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references ventas(id),
  zona text not null,
  cantidad int not null check (cantidad > 0),
  precio_unitario_cent bigint not null check (precio_unitario_cent >= 0),
  fecha_compromiso date,
  creado_en timestamptz not null default now()
);

create table venta_boletos (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references ventas(id),
  boleto_id uuid not null references boletos(id),
  compromiso_id uuid references venta_compromisos(id),
  precio_asignado_cent bigint not null check (precio_asignado_cent >= 0),
  entregado boolean not null default false,
  activo boolean not null default true,
  creado_en timestamptz not null default now()
);
-- Prevención de doble venta: un boleto solo puede tener una asignación activa.
create unique index venta_boletos_un_activo on venta_boletos (boleto_id) where activo;

create table pagos (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references ventas(id),
  fecha date not null,
  monto_cent bigint not null check (monto_cent > 0),
  metodo text not null default 'efectivo',
  anulado boolean not null default false,
  creado_en timestamptz not null default now()
);

create table apartados (
  id uuid primary key default gen_random_uuid(),
  boleto_id uuid not null references boletos(id),
  contacto_id uuid references contactos(id),
  inicio timestamptz not null default now(),
  vence_en timestamptz,               -- null = indefinido
  estado text not null default 'activo'
    check (estado in ('activo', 'en_revision', 'confirmado', 'liberado')),
  venta_id uuid references ventas(id),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create unique index apartados_un_vigente on apartados (boleto_id) where estado in ('activo', 'en_revision');

-- ---------------------------------------------------------------------------
-- Gastos, ajustes y auditoría
-- ---------------------------------------------------------------------------

create table gastos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('recarga', 'administrativo', 'otro', 'perdida')),
  descripcion text,
  funcion_id uuid references funciones(id),
  linea_id uuid references lineas(id),
  fecha_real date not null,
  fecha_estadistica date generated always as (greatest(fecha_real, date '2027-01-01')) stored,
  monto_cent bigint not null check (monto_cent > 0),
  estado text not null default 'confirmado' check (estado in ('confirmado', 'anulado')),
  creado_en timestamptz not null default now()
);
-- Una recarga de una línea en una fecha solo se registra una vez.
create unique index gastos_recarga_unica on gastos (linea_id, fecha_real)
  where tipo = 'recarga' and estado = 'confirmado';

create table ajustes (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('anulacion', 'perdida', 'ajuste_costo', 'cambio_asiento', 'sustitucion')),
  tabla text not null,
  registro_id uuid not null,
  monto_cent bigint,
  motivo text not null,
  creado_en timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  usuario uuid,
  tabla text not null,
  registro text,
  accion text not null,
  antes jsonb,
  despues jsonb,
  creado_en timestamptz not null default now()
);

create or replace function auditar() returns trigger
language plpgsql security definer as $$
declare
  -- Supabase guarda el usuario en request.jwt.claims (json); versiones anteriores, en request.jwt.claim.sub.
  v_usuario uuid := coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
    nullif(current_setting('request.jwt.claim.sub', true), '')
  )::uuid;
begin
  insert into audit_log (usuario, tabla, registro, accion, antes, despues)
  values (
    v_usuario, tg_table_name,
    coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> 'id', null),
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['compras', 'boletos', 'ventas', 'venta_boletos', 'venta_compromisos',
                           'pagos', 'apartados', 'gastos', 'ajustes', 'tarjetas', 'cuentas_plataforma'] loop
    execute format('create trigger auditar_%1$s after insert or update or delete on %1$I
                    for each row execute function auditar()', t);
  end loop;
  foreach t in array array['recintos', 'eventos', 'funciones', 'contactos', 'compras', 'boletos',
                           'ventas', 'apartados'] loop
    execute format('create trigger tocar_%1$s before update on %1$I
                    for each row execute function tocar_actualizado()', t);
  end loop;
end $$;

-- Las operaciones financieras no se borran: se anulan.
create or replace function prohibir_borrado() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'compras' and old.estado = 'borrador' then
    return old;
  end if;
  if tg_table_name = 'ventas' and old.estado = 'borrador' then
    return old;
  end if;
  raise exception 'No se borran operaciones financieras de %: anúlalas', tg_table_name
    using errcode = 'P0001';
end $$;

do $$
declare t text;
begin
  foreach t in array array['compras', 'boletos', 'ventas', 'venta_boletos', 'pagos', 'gastos', 'ajustes'] loop
    execute format('create trigger no_borrar_%1$s before delete on %1$I
                    for each row execute function prohibir_borrado()', t);
  end loop;
end $$;

-- Historial de estados de cada boleto y memoria de secciones/filas por recinto.
create or replace function registrar_movimiento_boleto() returns trigger
language plpgsql as $$
declare v_recinto uuid;
begin
  if tg_op = 'INSERT' then
    insert into boleto_movimientos (boleto_id, estado_anterior, estado_nuevo, referencia)
    values (new.id, null, new.estado, 'compra ' || new.compra_id);

    select e.recinto_id into v_recinto
    from funciones f join eventos e on e.id = f.evento_id where f.id = new.funcion_id;
    if new.seccion is not null then
      insert into secciones_recinto (recinto_id, seccion) values (v_recinto, new.seccion)
      on conflict (recinto_id, seccion) do update set usos = secciones_recinto.usos + 1;
      if new.fila is not null then
        insert into filas_recinto (recinto_id, seccion, fila) values (v_recinto, new.seccion, new.fila)
        on conflict (recinto_id, seccion, fila) do update set usos = filas_recinto.usos + 1;
      end if;
    end if;
  elsif new.estado is distinct from old.estado then
    insert into boleto_movimientos (boleto_id, estado_anterior, estado_nuevo, referencia)
    values (new.id, old.estado, new.estado, current_setting('app.referencia', true));
  end if;
  return new;
end $$;

create trigger movimiento_boleto after insert or update on boletos
  for each row execute function registrar_movimiento_boleto();
