-- Don Boletero · Fecha de entrega y deshacer una entrega marcada por error.

alter table venta_boletos add column if not exists entregado_en timestamptz;

create or replace function recalcular_entrega(p_venta_id uuid) returns text
language plpgsql set search_path = public, extensions as $$
declare v_total int; v_entregados int; v_estado text;
begin
  select count(*), count(*) filter (where entregado) into v_total, v_entregados
  from venta_boletos where venta_id = p_venta_id and activo;
  v_estado := case when v_entregados = 0 then 'pendiente'
                   when v_entregados < v_total then 'parcial' else 'entregada' end;
  update ventas set estado_entrega = v_estado where id = p_venta_id;
  return v_estado;
end $$;

create or replace function marcar_entrega(p_venta_id uuid, p_boleto_ids uuid[] default null) returns text
language plpgsql set search_path = public, extensions as $$
begin
  update venta_boletos set entregado = true, entregado_en = now()
  where venta_id = p_venta_id and activo and not entregado
    and (p_boleto_ids is null or boleto_id = any(p_boleto_ids));
  return recalcular_entrega(p_venta_id);
end $$;

-- Regresa boletos a "por entregar". Sin lista, todos los de la venta.
create or replace function deshacer_entrega(p_venta_id uuid, p_boleto_ids uuid[] default null) returns text
language plpgsql set search_path = public, extensions as $$
begin
  if not exists (select 1 from ventas where id = p_venta_id and estado <> 'anulada') then
    raise exception 'Venta no encontrada o anulada';
  end if;
  update venta_boletos set entregado = false, entregado_en = null
  where venta_id = p_venta_id and activo and entregado
    and (p_boleto_ids is null or boleto_id = any(p_boleto_ids));
  return recalcular_entrega(p_venta_id);
end $$;

revoke execute on function recalcular_entrega(uuid), marcar_entrega(uuid, uuid[]), deshacer_entrega(uuid, uuid[]) from public, anon;
grant execute on function recalcular_entrega(uuid), marcar_entrega(uuid, uuid[]), deshacer_entrega(uuid, uuid[]) to authenticated;
