-- Don Boletero · Cobro de cada venta.
--  · Las ventas sin boletos (por conseguir) ahora registran cómo se pagaron, igual que las
--    ventas con boletos. Antes no registraban ningún pago y caían todas en "Por cobrar".
--  · marcar_no_cobrada: anula los pagos de una venta (marcada como pagada por error) y la
--    regresa a "Por cobrar". Los pagos quedan en el historial como anulados.

create or replace function registrar_venta_por_conseguir(p jsonb) returns uuid
language plpgsql set search_path = public, extensions as $$
declare
  v_id uuid;
  v_total bigint;
  v_fecha date := coalesce((p ->> 'fecha_real')::date, hoy_mty());
  v_pago text := coalesce(p ->> 'pago', 'completo');
begin
  select sum((c ->> 'cantidad')::int * (c ->> 'precio_unitario_cent')::bigint) into v_total
  from jsonb_array_elements(p -> 'compromisos') c;
  if v_total is null then
    raise exception 'Indica al menos un compromiso con zona, cantidad y precio';
  end if;
  if v_pago not in ('completo', 'credito', 'abono') then
    raise exception 'Forma de pago no válida';
  end if;

  insert into ventas (funcion_id, canal, contacto_id, plataforma_id, fecha_real, folio_externo,
                      total_neto_cent, estado, vence_cobro, notas,
                      comprador_nombre, comprador_correo, comprador_telefono)
  values ((p ->> 'funcion_id')::uuid, coalesce(p ->> 'canal', 'directa'),
          (p ->> 'contacto_id')::uuid, (p ->> 'plataforma_id')::uuid,
          v_fecha, p ->> 'folio_externo',
          v_total, 'por_conseguir', (p ->> 'vence_cobro')::date, p ->> 'notas',
          nullif(trim(p ->> 'comprador_nombre'), ''), nullif(lower(trim(p ->> 'comprador_correo')), ''),
          nullif(trim(p ->> 'comprador_telefono'), ''))
  returning id into v_id;

  insert into venta_compromisos (venta_id, zona, cantidad, precio_unitario_cent, fecha_compromiso)
  select v_id, c ->> 'zona', (c ->> 'cantidad')::int, (c ->> 'precio_unitario_cent')::bigint,
         (c ->> 'fecha_compromiso')::date
  from jsonb_array_elements(p -> 'compromisos') c;

  if v_pago = 'completo' and v_total > 0 then
    insert into pagos (venta_id, fecha, monto_cent) values (v_id, v_fecha, v_total);
  elsif v_pago = 'abono' then
    perform registrar_pago(v_id, (p ->> 'abono_cent')::bigint, v_fecha);
  end if;
  return v_id;
end $$;

create or replace function marcar_no_cobrada(p_venta_id uuid) returns int
language plpgsql set search_path = public, extensions as $$
declare v_n int;
begin
  if not exists (select 1 from ventas where id = p_venta_id and estado <> 'anulada') then
    raise exception 'Venta no encontrada o anulada';
  end if;
  update pagos set anulado = true where venta_id = p_venta_id and not anulado;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke execute on function registrar_venta_por_conseguir(jsonb), marcar_no_cobrada(uuid) from public, anon;
grant execute on function registrar_venta_por_conseguir(jsonb), marcar_no_cobrada(uuid) to authenticated;
