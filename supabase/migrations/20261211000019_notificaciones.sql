-- Don Boletero · Notificaciones push.
-- Cada dispositivo que activa avisos guarda su suscripción. Una tarea cada hora
-- (pg_cron → función "avisos") calcula los avisos pendientes y los manda una sola vez.

create table push_suscripciones (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  dispositivo text,
  creado_en timestamptz not null default now(),
  ultimo_envio timestamptz
);
alter table push_suscripciones enable row level security;
create policy propias on push_suscripciones for all to authenticated
  using (usuario_id = auth.uid()) with check (usuario_id = auth.uid() and rol_actual() is not null);

-- Registro de lo ya avisado, para no repetir.
create table avisos_enviados (
  clave text primary key,
  enviado_en timestamptz not null default now()
);
alter table avisos_enviados enable row level security;

-- Fechas de tarjeta (mismas reglas que src/lib/tarjetas.ts).
create or replace function fecha_del_mes(p_anio int, p_mes int, p_dia int) returns date
language sql immutable set search_path = public, extensions as $$
  select make_date(p_anio, p_mes, least(p_dia, extract(day from (make_date(p_anio, p_mes, 1) + interval '1 month - 1 day'))::int))
$$;

create or replace function corte_de(p_fecha date, p_dia_corte int) returns date
language sql immutable set search_path = public, extensions as $$
  select case when p_fecha <= fecha_del_mes(extract(year from p_fecha)::int, extract(month from p_fecha)::int, p_dia_corte)
              then fecha_del_mes(extract(year from p_fecha)::int, extract(month from p_fecha)::int, p_dia_corte)
              else fecha_del_mes(extract(year from p_fecha + interval '1 month')::int,
                                 extract(month from p_fecha + interval '1 month')::int, p_dia_corte) end
$$;

create or replace function pago_de(p_corte date, p_dia_limite int) returns date
language sql immutable set search_path = public, extensions as $$
  select case when p_dia_limite > extract(day from p_corte)
              then fecha_del_mes(extract(year from p_corte)::int, extract(month from p_corte)::int, p_dia_limite)
              else fecha_del_mes(extract(year from p_corte + interval '1 month')::int,
                                 extract(month from p_corte + interval '1 month')::int, p_dia_limite) end
$$;

-- Avisos que tocan ahora. Los apartados se revisan a toda hora (7 a 23);
-- el resumen de cobros, recargas y tarjetas sale una vez al día desde las 9.
create or replace function avisos_pendientes(p_ahora timestamptz default now())
returns table (clave text, titulo text, cuerpo text, url text, roles text[])
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hora int := extract(hour from p_ahora at time zone 'America/Monterrey');
  v_hoy date := (p_ahora at time zone 'America/Monterrey')::date;
begin
  perform revisar_apartados(p_ahora);

  if v_hora between 7 and 23 then
    -- Apartados que vencen en las próximas 2 horas
    return query
      select 'apartado-vence:' || a.vence_en::text || ':' || coalesce(a.contacto_id::text, '') || ':' || b.funcion_id,
             'Apartado por vencer',
             format('%s %s de %s%s vence%s a las %s', count(*), case when count(*) = 1 then 'boleto' else 'boletos' end,
                    min(e.nombre), coalesce(' para ' || min(c.nombre), ''), case when count(*) = 1 then '' else 'n' end,
                    to_char(a.vence_en at time zone 'America/Monterrey', 'HH24:MI')),
             '/inventario', array['administrador', 'ventas']
      from apartados a join boletos b on b.id = a.boleto_id
      join funciones f on f.id = b.funcion_id join eventos e on e.id = f.evento_id
      left join contactos c on c.id = a.contacto_id
      where a.estado = 'activo' and a.vence_en > p_ahora and a.vence_en <= p_ahora + interval '2 hours'
      group by a.vence_en, a.contacto_id, b.funcion_id;

    -- Apartados vencidos esperando decisión
    return query
      select 'apartado-revision:' || string_agg(a.id::text, ',' order by a.id),
             'Apartado vencido',
             format('%s %s de %s%s ya %s. Decide si lo extiendes o lo liberas.', count(*),
                    case when count(*) = 1 then 'boleto' else 'boletos' end, min(e.nombre),
                    coalesce(' de ' || min(c.nombre), ''), case when count(*) = 1 then 'venció' else 'vencieron' end),
             '/inventario', array['administrador', 'ventas']
      from apartados a join boletos b on b.id = a.boleto_id
      join funciones f on f.id = b.funcion_id join eventos e on e.id = f.evento_id
      left join contactos c on c.id = a.contacto_id
      where a.estado = 'en_revision'
      group by a.contacto_id, b.funcion_id;
  end if;

  if v_hora >= 9 and v_hora <= 21 then
    -- Cobros vencidos o que vencen hoy
    return query
      select 'cobros:' || v_hoy, 'Cobros pendientes',
             format('%s %s por cobrar ($%s)%s', count(*), case when count(*) = 1 then 'venta' else 'ventas' end,
                    to_char(sum(saldo_cent) / 100.0, 'FM999,999,990.00'),
                    case when count(*) filter (where vence_cobro < v_hoy) > 0
                         then format(', %s %s', count(*) filter (where vence_cobro < v_hoy),
                                     case when count(*) filter (where vence_cobro < v_hoy) = 1 then 'vencida' else 'vencidas' end)
                         else ' que vencen hoy' end),
             '/ventas', array['administrador', 'ventas', 'finanzas']
      from v_cuentas_por_cobrar where vence_cobro <= v_hoy
      having count(*) > 0;

    -- Recargas de línea en los próximos 2 días (o atrasadas)
    return query
      select 'recargas:' || v_hoy, 'Recargas de líneas',
             case when count(*) = 1 then format('La línea %s se recarga %s', min(numero),
                    case when min(proxima_recarga) < v_hoy then 'desde hace ' || (v_hoy - min(proxima_recarga)) || ' días'
                         when min(proxima_recarga) = v_hoy then 'hoy'
                         when min(proxima_recarga) = v_hoy + 1 then 'mañana'
                         else 'el ' || to_char(min(proxima_recarga), 'DD/MM') end)
                  else format('%s líneas por recargar; la primera %s', count(*),
                    case when min(proxima_recarga) <= v_hoy then 'es hoy o ya pasó' else 'el ' || to_char(min(proxima_recarga), 'DD/MM') end) end,
             '/lineas', array['administrador', 'finanzas']
      from lineas where estado = 'activa' and proxima_recarga is not null and proxima_recarga <= v_hoy + 2
      having count(*) > 0;

    -- Pagos de tarjeta sin registrar que vencen en 3 días o ya vencieron
    return query
      with periodos as (
        select t.id, t.alias, t.ultimos_4, corte_de(c.fecha_real, t.dia_corte) as corte, t.dia_limite,
               sum(c.costo_total_cent + c.gastos_directos_cent) as total
        from tarjetas t join compras c on c.tarjeta_id = t.id and c.estado = 'confirmada'
        where t.dia_corte is not null and t.dia_limite is not null
        group by t.id, t.alias, t.ultimos_4, corte_de(c.fecha_real, t.dia_corte), t.dia_limite
      )
      select 'tarjeta:' || p.id || ':' || p.corte || ':' || v_hoy, 'Pago de tarjeta',
             format('%s ·%s: $%s %s', p.alias, p.ultimos_4, to_char(p.total / 100.0, 'FM999,999,990.00'),
                    case when pago_de(p.corte, p.dia_limite) < v_hoy then 'venció el ' || to_char(pago_de(p.corte, p.dia_limite), 'DD/MM')
                         when pago_de(p.corte, p.dia_limite) = v_hoy then 'vence hoy'
                         when pago_de(p.corte, p.dia_limite) = v_hoy + 1 then 'vence mañana'
                         else 'vence el ' || to_char(pago_de(p.corte, p.dia_limite), 'DD/MM') end),
             '/tarjetas', array['administrador', 'finanzas']
      from periodos p
      where p.corte < v_hoy
        and pago_de(p.corte, p.dia_limite) <= v_hoy + 3
        and pago_de(p.corte, p.dia_limite) >= v_hoy - 10
        and not exists (select 1 from tarjeta_pagos tp where tp.tarjeta_id = p.id and tp.fecha_corte = p.corte)
        -- vencido: recordar cada 2 días; por vencer: una vez al día
        and (pago_de(p.corte, p.dia_limite) >= v_hoy or (v_hoy - pago_de(p.corte, p.dia_limite)) % 2 = 0);
  end if;
end $$;

-- A quién mandarle cada aviso: suscripciones de usuarios activos con alguno de los roles.
create or replace function suscripciones_para(p_roles text[])
returns setof push_suscripciones
language sql stable security definer set search_path = public as $$
  select s.* from push_suscripciones s join perfiles p on p.usuario_id = s.usuario_id
  where p.activo and p.rol = any (p_roles)
$$;

revoke execute on function avisos_pendientes(timestamptz), suscripciones_para(text[]) from public, anon, authenticated;
grant execute on function avisos_pendientes(timestamptz), suscripciones_para(text[]) to service_role;
revoke all on avisos_enviados from anon, authenticated;
grant all on avisos_enviados, push_suscripciones to service_role;
revoke execute on function fecha_del_mes(int,int,int), corte_de(date,int), pago_de(date,int) from public, anon;
grant execute on function fecha_del_mes(int,int,int), corte_de(date,int), pago_de(date,int) to authenticated, service_role;
