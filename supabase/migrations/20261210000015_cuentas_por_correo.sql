-- Don Boletero · Cuentas agrupadas por correo (un correo, varias plataformas).
-- Solo agrega la columna correo_id al final de la vista.

create or replace view v_cuentas_resumen with (security_invoker = true) as
  select cp.id, cp.plataforma_id, p.nombre as plataforma, co.email as correo, cp.identificador,
         cp.linea_id, l.numero as linea, cp.estado, cp.estado_codigos, cp.ultima_prueba,
         count(b.id) filter (where b.estado = 'disponible')::int as disponibles,
         count(b.id) filter (where b.estado = 'apartado')::int as apartados,
         count(distinct c.id)::int as compras,
         cp.correo_id
  from cuentas_plataforma cp
  join plataformas p on p.id = cp.plataforma_id
  left join correos co on co.id = cp.correo_id
  left join lineas l on l.id = cp.linea_id
  left join compras c on c.cuenta_id = cp.id and c.estado = 'confirmada'
  left join boletos b on b.compra_id = c.id
  group by cp.id, p.nombre, co.email, l.numero;
