-- Don Boletero · Fase 2: gastos y contactos.

-- Anula un gasto: sale del resultado, queda en el historial con su motivo.
create or replace function anular_gasto(p_gasto_id uuid, p_motivo text) returns void
language plpgsql set search_path = public, extensions as $$
begin
  update gastos set estado = 'anulado' where id = p_gasto_id and estado = 'confirmado';
  if not found then
    raise exception 'Solo se anulan gastos vigentes';
  end if;
  insert into ajustes (tipo, tabla, registro_id, motivo) values ('anulacion', 'gastos', p_gasto_id, p_motivo);
end $$;

-- Registra un gasto operativo (recargas tienen su propia función).
create or replace function registrar_gasto(p jsonb) returns uuid
language plpgsql set search_path = public, extensions as $$
declare v_id uuid;
begin
  if coalesce(p ->> 'tipo', '') not in ('administrativo', 'otro') then
    raise exception 'Tipo de gasto no válido';
  end if;
  if coalesce((p ->> 'monto_cent')::bigint, 0) <= 0 then
    raise exception 'El monto debe ser mayor a cero';
  end if;
  insert into gastos (tipo, descripcion, funcion_id, fecha_real, monto_cent)
  values (p ->> 'tipo', nullif(trim(p ->> 'descripcion'), ''), (p ->> 'funcion_id')::uuid,
          coalesce((p ->> 'fecha_real')::date, hoy_mty()), (p ->> 'monto_cent')::bigint)
  returning id into v_id;
  return v_id;
end $$;

-- Resumen por contacto: compras como proveedor, ventas como cliente y saldo pendiente.
create or replace view v_contactos_resumen with (security_invoker = true) as
  select c.id, c.nombre, c.telefono, c.contacto_extra, c.es_cliente, c.es_proveedor, c.notas,
         coalesce(co.n, 0)::int as compras, coalesce(co.total, 0)::bigint as compras_cent,
         coalesce(ve.n, 0)::int as ventas, coalesce(ve.total, 0)::bigint as ventas_cent,
         coalesce(sa.saldo, 0)::bigint as saldo_cent,
         greatest(co.ultima, ve.ultima) as ultima_operacion
  from contactos c
  left join (select contacto_id, count(*) as n, sum(costo_total_cent + gastos_directos_cent) as total, max(fecha_real) as ultima
             from compras where estado = 'confirmada' and contacto_id is not null group by contacto_id) co on co.contacto_id = c.id
  left join (select contacto_id, count(*) as n, sum(total_neto_cent) as total, max(fecha_real) as ultima
             from ventas where estado in ('confirmada', 'por_conseguir') and contacto_id is not null group by contacto_id) ve on ve.contacto_id = c.id
  left join (select contacto_id, sum(saldo_cent) as saldo from v_cuentas_por_cobrar where contacto_id is not null group by contacto_id) sa
         on sa.contacto_id = c.id;

revoke execute on function anular_gasto(uuid, text), registrar_gasto(jsonb) from public, anon;
grant execute on function anular_gasto(uuid, text), registrar_gasto(jsonb) to authenticated, service_role;
