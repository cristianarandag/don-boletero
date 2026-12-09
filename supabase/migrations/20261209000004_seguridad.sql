-- Don Boletero · Roles y permisos (Row Level Security)
-- Los permisos se aplican en la base de datos, no solo en las pantallas.

create or replace function rol_actual() returns text
language sql stable security definer set search_path = public as $$
  select rol from perfiles where usuario_id = auth.uid()
$$;

-- Los triggers internos escriben historial aunque el usuario no tenga acceso directo a esas tablas.
alter function auditar() security definer set search_path = public;
alter function registrar_movimiento_boleto() security definer set search_path = public, extensions;

do $$
declare
  r record;
begin
  for r in
    select * from (values
      -- tabla, roles que pueden crear y modificar
      ('recintos',            array['administrador', 'compras', 'ventas']),
      ('secciones_recinto',   array['administrador', 'compras', 'ventas']),
      ('filas_recinto',       array['administrador', 'compras', 'ventas']),
      ('eventos',             array['administrador', 'compras', 'ventas']),
      ('funciones',           array['administrador', 'compras', 'ventas']),
      ('contactos',           array['administrador', 'compras', 'ventas', 'finanzas']),
      ('plataformas',         array['administrador', 'compras']),
      ('correos',             array['administrador', 'compras']),
      ('lineas',              array['administrador', 'compras', 'finanzas']),
      ('cuentas_plataforma',  array['administrador', 'compras']),
      ('tarjetas',            array['administrador', 'compras', 'finanzas']),
      ('compras',             array['administrador', 'compras']),
      ('boletos',             array['administrador', 'compras', 'ventas']),
      ('boleto_movimientos',  array['administrador']),
      ('ventas',              array['administrador', 'ventas']),
      ('venta_compromisos',   array['administrador', 'ventas']),
      ('venta_boletos',       array['administrador', 'ventas']),
      ('pagos',               array['administrador', 'ventas', 'finanzas']),
      ('apartados',           array['administrador', 'ventas']),
      ('gastos',              array['administrador', 'finanzas', 'compras']),
      ('ajustes',             array['administrador', 'compras', 'ventas', 'finanzas'])
    ) as t(tabla, roles)
  loop
    execute format('alter table %I enable row level security', r.tabla);
    execute format('create policy leer_%1$s on %1$I for select to authenticated using (rol_actual() is not null)', r.tabla);
    execute format('create policy crear_%1$s on %1$I for insert to authenticated with check (rol_actual() = any(%2$L::text[]))',
                   r.tabla, r.roles);
    execute format('create policy modificar_%1$s on %1$I for update to authenticated using (rol_actual() = any(%2$L::text[])) with check (rol_actual() = any(%2$L::text[]))',
                   r.tabla, r.roles);
    execute format('create policy borrar_%1$s on %1$I for delete to authenticated using (rol_actual() = ''administrador'')', r.tabla);
  end loop;
end $$;

alter table perfiles enable row level security;
create policy leer_perfil on perfiles for select to authenticated
  using (usuario_id = auth.uid() or rol_actual() = 'administrador');
create policy administrar_perfiles on perfiles for all to authenticated
  using (rol_actual() = 'administrador') with check (rol_actual() = 'administrador');

alter table audit_log enable row level security;
create policy leer_auditoria on audit_log for select to authenticated
  using (rol_actual() = 'administrador');

-- El primer usuario que se registra queda como administrador; los demás, como consulta.
create or replace function crear_perfil_nuevo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into perfiles (usuario_id, nombre, rol)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'nombre', new.email),
          case when exists (select 1 from perfiles) then 'consulta' else 'administrador' end);
  return new;
end $$;

create trigger crear_perfil after insert on auth.users
  for each row execute function crear_perfil_nuevo_usuario();
