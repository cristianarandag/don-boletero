-- Don Boletero · Inventario por orden de compra: plataforma, cuenta (correo) y folios.
-- Solo agrega columnas al final de la vista: no borra nada.

create or replace view v_inventario with (security_invoker = true) as
  select b.id, b.estado, b.seccion, b.fila, b.asiento, b.costo_cent,
         b.funcion_id, f.fecha_hora, e.id as evento_id, e.nombre as evento, r.nombre as recinto,
         c.id as compra_id, c.folio_interno as compra_folio, c.cuenta_id, c.plataforma_id,
         p.nombre as plataforma, co.email as correo, c.folio_externo, c.fecha_real as fecha_compra,
         ct.nombre as proveedor
  from boletos b
  join compras c on c.id = b.compra_id
  join funciones f on f.id = b.funcion_id
  join eventos e on e.id = f.evento_id
  join recintos r on r.id = e.recinto_id
  left join plataformas p on p.id = c.plataforma_id
  left join cuentas_plataforma cp on cp.id = c.cuenta_id
  left join correos co on co.id = cp.correo_id
  left join contactos ct on ct.id = c.contacto_id;

-- Eventos que ya pasaron y todavía tienen boletos disponibles (para confirmar la merma a mano).
create or replace view v_funciones_por_cerrar with (security_invoker = true) as
  select f.id as funcion_id, e.nombre as evento, f.fecha_hora,
         count(b.id)::int as disponibles, coalesce(sum(b.costo_cent), 0)::bigint as costo_cent
  from funciones f
  join eventos e on e.id = f.evento_id
  join boletos b on b.funcion_id = f.id and b.estado = 'disponible'
  where f.fecha_hora < now() and f.estado <> 'realizada'
  group by f.id, e.nombre, f.fecha_hora;
