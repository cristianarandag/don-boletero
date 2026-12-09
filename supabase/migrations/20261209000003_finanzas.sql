-- Don Boletero · Motor financiero (criterio de recuperación de inversión)
-- Resultado global = Ventas − Inversión − Gastos.
-- El costo de un boleto cuenta una sola vez, al comprarlo; nunca se resta otra vez al venderlo.

-- Cada movimiento que afecta el resultado, con su fecha real y su fecha estadística.
create or replace view v_movimientos with (security_invoker = true) as
  -- Inversión: compras confirmadas (con sus gastos directos).
  select 'inversion'::text as tipo, c.id as origen_id, c.funcion_id,
         c.fecha_real, c.fecha_estadistica,
         c.costo_total_cent + c.gastos_directos_cent as monto_cent
  from compras c
  where c.estado = 'confirmada'
  union all
  -- Ventas: solo boletos asignados de ventas confirmadas o por conseguir.
  select 'venta', v.id, v.funcion_id, v.fecha_real, v.fecha_estadistica, vb.precio_asignado_cent
  from venta_boletos vb
  join ventas v on v.id = vb.venta_id
  where vb.activo and v.estado in ('confirmada', 'por_conseguir')
  union all
  -- Gastos operativos y pérdidas.
  select 'gasto', g.id, g.funcion_id, g.fecha_real, g.fecha_estadistica, g.monto_cent
  from gastos g
  where g.estado = 'confirmado';

create or replace function totales_periodo(p_desde date, p_hasta date, p_por_fecha_real boolean default false)
returns table (inversion_cent bigint, ventas_cent bigint, gastos_cent bigint)
language sql stable as $$
  select
    coalesce(sum(monto_cent) filter (where tipo = 'inversion'), 0)::bigint,
    coalesce(sum(monto_cent) filter (where tipo = 'venta'), 0)::bigint,
    coalesce(sum(monto_cent) filter (where tipo = 'gasto'), 0)::bigint
  from v_movimientos
  where (case when p_por_fecha_real then fecha_real else fecha_estadistica end) between p_desde and p_hasta
$$;

-- Indicadores principales de un periodo. Recuperación y margen son null cuando no aplican.
create or replace function resumen_financiero(p_desde date, p_hasta date, p_por_fecha_real boolean default false)
returns table (
  inversion_cent bigint,
  ventas_cent bigint,
  gastos_cent bigint,
  resultado_cent bigint,
  recuperacion_pct numeric,
  margen_pct numeric,
  dias int,
  promedio_diario_cent numeric
)
language sql stable as $$
  select t.inversion_cent, t.ventas_cent, t.gastos_cent,
         t.ventas_cent - t.inversion_cent - t.gastos_cent,
         case when t.inversion_cent = 0 then null
              else round(t.ventas_cent * 100.0 / t.inversion_cent, 2) end,
         case when t.ventas_cent = 0 then null
              else round((t.ventas_cent - t.inversion_cent - t.gastos_cent) * 100.0 / t.ventas_cent, 2) end,
         (p_hasta - p_desde + 1),
         round((t.ventas_cent - t.inversion_cent - t.gastos_cent)::numeric / (p_hasta - p_desde + 1), 2)
  from totales_periodo(p_desde, p_hasta, p_por_fecha_real) t
$$;

-- Resultado de cada día, acumulado y promedio diario acumulado desde p_desde.
create or replace function serie_diaria(p_desde date, p_hasta date, p_por_fecha_real boolean default false)
returns table (
  fecha date,
  inversion_cent bigint,
  ventas_cent bigint,
  gastos_cent bigint,
  resultado_dia_cent bigint,
  resultado_acumulado_cent bigint,
  promedio_diario_cent numeric
)
language sql stable as $$
  with dias as (
    select d::date as fecha from generate_series(p_desde, p_hasta, interval '1 day') d
  ),
  por_dia as (
    select d.fecha,
           coalesce(sum(m.monto_cent) filter (where m.tipo = 'inversion'), 0)::bigint as inversion_cent,
           coalesce(sum(m.monto_cent) filter (where m.tipo = 'venta'), 0)::bigint as ventas_cent,
           coalesce(sum(m.monto_cent) filter (where m.tipo = 'gasto'), 0)::bigint as gastos_cent
    from dias d
    left join v_movimientos m
      on (case when p_por_fecha_real then m.fecha_real else m.fecha_estadistica end) = d.fecha
    group by d.fecha
  )
  select fecha, inversion_cent, ventas_cent, gastos_cent,
         ventas_cent - inversion_cent - gastos_cent,
         (sum(ventas_cent - inversion_cent - gastos_cent) over w)::bigint,
         round(sum(ventas_cent - inversion_cent - gastos_cent) over w / (fecha - p_desde + 1), 2)
  from por_dia
  window w as (order by fecha)
  order by fecha
$$;

-- Margen realizado: ventas del periodo − costo de esos boletos − gastos del periodo.
create or replace function margen_realizado(p_desde date, p_hasta date) returns bigint
language sql stable as $$
  select
    coalesce((select sum(vb.precio_asignado_cent - b.costo_cent)
              from venta_boletos vb
              join ventas v on v.id = vb.venta_id
              join boletos b on b.id = vb.boleto_id
              where vb.activo and v.estado in ('confirmada', 'por_conseguir')
                and v.fecha_estadistica between p_desde and p_hasta), 0)::bigint
    - coalesce((select sum(monto_cent) from gastos
                where estado = 'confirmado' and fecha_estadistica between p_desde and p_hasta), 0)::bigint
$$;

-- Costo del inventario que sigue sin venderse (se muestra aparte; ya está en la inversión).
create or replace function costo_inventario_sin_vender() returns bigint
language sql stable as $$
  select coalesce(sum(b.costo_cent), 0)::bigint
  from boletos b join compras c on c.id = b.compra_id
  where c.estado = 'confirmada' and b.estado in ('disponible', 'apartado', 'no_vendido')
$$;

-- Vendido por conseguir: compromisos que aún no tienen boletos (fuera del resultado).
create or replace view v_por_conseguir with (security_invoker = true) as
  select v.id as venta_id, v.folio_interno, v.funcion_id, k.id as compromiso_id, k.zona,
         k.cantidad,
         count(vb.id) filter (where vb.activo)::int as asignados,
         (k.cantidad - count(vb.id) filter (where vb.activo))::int as faltan,
         k.precio_unitario_cent,
         ((k.cantidad - count(vb.id) filter (where vb.activo)) * k.precio_unitario_cent)::bigint as monto_pendiente_cent,
         k.fecha_compromiso
  from ventas v
  join venta_compromisos k on k.venta_id = v.id
  left join venta_boletos vb on vb.compromiso_id = k.id
  where v.estado = 'por_conseguir'
  group by v.id, k.id
  having k.cantidad > count(vb.id) filter (where vb.activo);

-- Cuentas por cobrar: separa lo vendido de lo cobrado.
create or replace view v_cuentas_por_cobrar with (security_invoker = true) as
  select v.id as venta_id, v.folio_interno, v.contacto_id, v.funcion_id, v.fecha_real,
         v.total_neto_cent,
         coalesce(sum(p.monto_cent) filter (where not p.anulado), 0)::bigint as cobrado_cent,
         (v.total_neto_cent - coalesce(sum(p.monto_cent) filter (where not p.anulado), 0))::bigint as saldo_cent,
         v.vence_cobro,
         greatest(0, hoy_mty() - v.vence_cobro) as dias_atraso
  from ventas v
  left join pagos p on p.venta_id = v.id
  where v.estado in ('confirmada', 'por_conseguir')
  group by v.id
  having v.total_neto_cent > coalesce(sum(p.monto_cent) filter (where not p.anulado), 0);

-- Ventas con boletos pendientes de entregar.
create or replace view v_por_entregar with (security_invoker = true) as
  select v.id as venta_id, v.folio_interno, v.funcion_id, f.fecha_hora as fecha_evento,
         v.contacto_id, v.plataforma_id, v.estado_entrega,
         count(*) filter (where not vb.entregado)::int as boletos_por_entregar,
         count(*)::int as boletos_total
  from ventas v
  join venta_boletos vb on vb.venta_id = v.id and vb.activo
  join funciones f on f.id = v.funcion_id
  where v.estado in ('confirmada', 'por_conseguir')
  group by v.id, f.fecha_hora
  having count(*) filter (where not vb.entregado) > 0;

-- Inventario con datos del evento, para búsquedas y filtros.
create or replace view v_inventario with (security_invoker = true) as
  select b.id, b.estado, b.seccion, b.fila, b.asiento, b.costo_cent,
         b.funcion_id, f.fecha_hora, e.id as evento_id, e.nombre as evento, r.nombre as recinto,
         c.id as compra_id, c.folio_interno as compra_folio, c.cuenta_id, c.plataforma_id
  from boletos b
  join compras c on c.id = b.compra_id
  join funciones f on f.id = b.funcion_id
  join eventos e on e.id = f.evento_id
  join recintos r on r.id = e.recinto_id;

-- Búsqueda tolerante de eventos ("bad bunny mty" → "Bad Bunny Monterrey").
create or replace function buscar_eventos(p_texto text, p_limite int default 8)
returns table (evento_id uuid, nombre text, recinto text, similitud real)
language sql stable as $$
  with q as (
    select normalizar(p_texto) as t,
           -- abreviaturas comunes de ciudades
           replace(replace(replace(normalizar(p_texto), 'mty', 'monterrey'), 'cdmx', 'ciudad de mexico'), 'gdl', 'guadalajara') as t2
  )
  select e.id, e.nombre, r.nombre,
         greatest(extensions.similarity(e.busqueda, q.t), extensions.similarity(e.busqueda, q.t2),
                  coalesce((select max(extensions.similarity(normalizar(a), q.t)) from unnest(e.alias) a), 0))
  from eventos e join recintos r on r.id = e.recinto_id, q
  where extensions.similarity(e.busqueda, q.t) > 0.15
     or extensions.similarity(e.busqueda, q.t2) > 0.15
     or e.busqueda like '%' || q.t || '%'
     or exists (select 1 from unnest(e.alias) a where normalizar(a) like '%' || q.t || '%')
  order by 4 desc
  limit p_limite
$$;
