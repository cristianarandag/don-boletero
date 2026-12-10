-- Don Boletero · Rentabilidad por evento (criterio de recuperación).
-- Resultado del evento = ventas de sus boletos − todo lo invertido en él − gastos ligados al evento.

create or replace view v_rentabilidad_evento with (security_invoker = true) as
  with inv as (
    select f.evento_id, sum(c.costo_total_cent + c.gastos_directos_cent) as inversion
    from compras c join funciones f on f.id = c.funcion_id
    where c.estado = 'confirmada' group by f.evento_id
  ), ven as (
    select f.evento_id, sum(vb.precio_asignado_cent) as ventas, sum(b.costo_cent) as costo_vendido, count(*) as vendidos
    from venta_boletos vb
    join ventas v on v.id = vb.venta_id
    join boletos b on b.id = vb.boleto_id
    join funciones f on f.id = v.funcion_id
    where vb.activo and v.estado in ('confirmada', 'por_conseguir')
    group by f.evento_id
  ), sin as (
    select f.evento_id, sum(b.costo_cent) as costo_sin_vender, count(*) as sin_vender
    from boletos b join compras c on c.id = b.compra_id join funciones f on f.id = b.funcion_id
    where c.estado = 'confirmada' and b.estado in ('disponible', 'apartado', 'no_vendido')
    group by f.evento_id
  ), gas as (
    select f.evento_id, sum(g.monto_cent) as gastos
    from gastos g join funciones f on f.id = g.funcion_id
    where g.estado = 'confirmado' group by f.evento_id
  )
  select e.id as evento_id, e.nombre as evento, r.nombre as recinto,
         (select min(fecha_hora) from funciones where evento_id = e.id) as primera_fecha,
         coalesce(inv.inversion, 0)::bigint as inversion_cent,
         coalesce(ven.ventas, 0)::bigint as ventas_cent,
         coalesce(ven.costo_vendido, 0)::bigint as costo_vendido_cent,
         coalesce(ven.vendidos, 0)::int as vendidos,
         coalesce(sin.costo_sin_vender, 0)::bigint as costo_sin_vender_cent,
         coalesce(sin.sin_vender, 0)::int as sin_vender,
         coalesce(gas.gastos, 0)::bigint as gastos_cent,
         (coalesce(ven.ventas, 0) - coalesce(inv.inversion, 0) - coalesce(gas.gastos, 0))::bigint as resultado_cent
  from eventos e
  join recintos r on r.id = e.recinto_id
  left join inv on inv.evento_id = e.id
  left join ven on ven.evento_id = e.id
  left join sin on sin.evento_id = e.id
  left join gas on gas.evento_id = e.id
  where inv.inversion is not null or ven.ventas is not null;
