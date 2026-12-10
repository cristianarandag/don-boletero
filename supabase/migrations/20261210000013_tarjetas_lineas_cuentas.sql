-- Don Boletero · Fase 2: tarjetas, líneas y cuentas.
-- Pagar una tarjeta NO es gasto ni inversión: la compra ya contó el día que se hizo.
-- Aquí solo se lleva el control de qué periodos ya se pagaron.

create table tarjeta_pagos (
  id uuid primary key default gen_random_uuid(),
  tarjeta_id uuid not null references tarjetas(id),
  fecha_corte date not null,
  monto_cent bigint not null check (monto_cent >= 0),
  pagado_en date not null,
  creado_en timestamptz not null default now(),
  unique (tarjeta_id, fecha_corte)
);

-- Historial de incidencias de recepción de códigos por cuenta.
create table cuenta_incidencias (
  id bigint generated always as identity primary key,
  cuenta_id uuid not null references cuentas_plataforma(id),
  estado_codigos text not null,
  nota text,
  fecha date not null default hoy_mty(),
  creado_en timestamptz not null default now()
);

create or replace function registrar_incidencia_cuenta() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.estado_codigos is distinct from old.estado_codigos or new.ultima_prueba is distinct from old.ultima_prueba then
    insert into cuenta_incidencias (cuenta_id, estado_codigos, fecha)
    values (new.id, new.estado_codigos, coalesce(new.ultima_prueba, hoy_mty()));
  end if;
  return new;
end $$;

create trigger incidencia_cuenta after update on cuentas_plataforma
  for each row execute function registrar_incidencia_cuenta();

do $$
declare r record;
begin
  for r in select * from (values
      ('tarjeta_pagos', array['administrador', 'finanzas', 'compras']),
      ('cuenta_incidencias', array['administrador', 'compras'])) as t(tabla, roles)
  loop
    execute format('alter table %I enable row level security', r.tabla);
    execute format('create policy leer_%1$s on %1$I for select to authenticated using (rol_actual() is not null)', r.tabla);
    execute format('create policy crear_%1$s on %1$I for insert to authenticated with check (rol_actual() = any(%2$L::text[]))', r.tabla, r.roles);
    execute format('create policy modificar_%1$s on %1$I for update to authenticated using (rol_actual() = any(%2$L::text[])) with check (rol_actual() = any(%2$L::text[]))', r.tabla, r.roles);
    execute format('create policy borrar_%1$s on %1$I for delete to authenticated using (rol_actual() = any(%2$L::text[]))', r.tabla, r.roles);
  end loop;
end $$;

-- Cuentas con su correo, línea y cuántos boletos tienen hoy.
create or replace view v_cuentas_resumen with (security_invoker = true) as
  select cp.id, cp.plataforma_id, p.nombre as plataforma, co.email as correo, cp.identificador,
         cp.linea_id, l.numero as linea, cp.estado, cp.estado_codigos, cp.ultima_prueba,
         count(b.id) filter (where b.estado = 'disponible')::int as disponibles,
         count(b.id) filter (where b.estado = 'apartado')::int as apartados,
         count(distinct c.id)::int as compras
  from cuentas_plataforma cp
  join plataformas p on p.id = cp.plataforma_id
  left join correos co on co.id = cp.correo_id
  left join lineas l on l.id = cp.linea_id
  left join compras c on c.cuenta_id = cp.id and c.estado = 'confirmada'
  left join boletos b on b.compra_id = c.id
  group by cp.id, p.nombre, co.email, l.numero;

revoke execute on function registrar_incidencia_cuenta() from public, anon, authenticated;
