-- Don Boletero · Datos del comprador en ventas por plataforma (nombre y correo o teléfono).
-- En Boletomóvil el comprador se identifica por teléfono.

alter table ventas add column comprador_nombre text;
alter table ventas add column comprador_correo text;
alter table ventas add column comprador_telefono text;

create or replace function registrar_venta(p jsonb) returns uuid
language plpgsql set search_path = public, extensions as $$
declare
  v_ids uuid[];
  v_n int;
  v_total bigint;
  v_id uuid;
  v_fecha date := coalesce((p ->> 'fecha_real')::date, hoy_mty());
  v_pago text := coalesce(p ->> 'pago', 'completo');
  v_estado text := coalesce(p ->> 'estado', 'confirmada');
begin
  select array_agg(x::uuid) into v_ids from jsonb_array_elements_text(p -> 'boleto_ids') x;
  v_n := bloquear_boletos_para_venta(v_ids, (p ->> 'funcion_id')::uuid);

  v_total := coalesce((p ->> 'total_neto_cent')::bigint, (p ->> 'precio_unitario_cent')::bigint * v_n);
  if v_total is null then
    raise exception 'Indica el precio total o por boleto';
  end if;

  insert into ventas (funcion_id, canal, contacto_id, plataforma_id, fecha_real, folio_externo,
                      total_neto_cent, estado, estado_entrega, vence_cobro, notas,
                      comprador_nombre, comprador_correo, comprador_telefono)
  values ((p ->> 'funcion_id')::uuid, coalesce(p ->> 'canal', 'directa'),
          (p ->> 'contacto_id')::uuid, (p ->> 'plataforma_id')::uuid, v_fecha, p ->> 'folio_externo',
          v_total, v_estado, coalesce(p ->> 'estado_entrega', 'pendiente'),
          (p ->> 'vence_cobro')::date, p ->> 'notas',
          nullif(trim(p ->> 'comprador_nombre'), ''), nullif(lower(trim(p ->> 'comprador_correo')), ''),
          nullif(trim(p ->> 'comprador_telefono'), ''))
  returning id into v_id;

  if v_estado = 'borrador' then
    return v_id;  -- no aparta ni vende boletos hasta confirmarse
  end if;

  insert into venta_boletos (venta_id, boleto_id, precio_asignado_cent, entregado)
  select v_id, b, prorratear(v_total, v_n, i::int), coalesce(p ->> 'estado_entrega', 'pendiente') = 'entregada'
  from unnest(v_ids) with ordinality as t(b, i);

  perform marcar_vendidos(v_id, v_ids);

  if v_pago = 'completo' and v_total > 0 then
    insert into pagos (venta_id, fecha, monto_cent) values (v_id, v_fecha, v_total);
  elsif v_pago = 'abono' then
    perform registrar_pago(v_id, (p ->> 'abono_cent')::bigint, v_fecha);
  end if;
  return v_id;
end $$;

create or replace function registrar_venta_por_conseguir(p jsonb) returns uuid
language plpgsql set search_path = public, extensions as $$
declare
  v_id uuid;
  v_total bigint;
begin
  select sum((c ->> 'cantidad')::int * (c ->> 'precio_unitario_cent')::bigint) into v_total
  from jsonb_array_elements(p -> 'compromisos') c;
  if v_total is null then
    raise exception 'Indica al menos un compromiso con zona, cantidad y precio';
  end if;

  insert into ventas (funcion_id, canal, contacto_id, plataforma_id, fecha_real, folio_externo,
                      total_neto_cent, estado, vence_cobro, notas,
                      comprador_nombre, comprador_correo, comprador_telefono)
  values ((p ->> 'funcion_id')::uuid, coalesce(p ->> 'canal', 'directa'),
          (p ->> 'contacto_id')::uuid, (p ->> 'plataforma_id')::uuid,
          coalesce((p ->> 'fecha_real')::date, hoy_mty()), p ->> 'folio_externo',
          v_total, 'por_conseguir', (p ->> 'vence_cobro')::date, p ->> 'notas',
          nullif(trim(p ->> 'comprador_nombre'), ''), nullif(lower(trim(p ->> 'comprador_correo')), ''),
          nullif(trim(p ->> 'comprador_telefono'), ''))
  returning id into v_id;

  insert into venta_compromisos (venta_id, zona, cantidad, precio_unitario_cent, fecha_compromiso)
  select v_id, c ->> 'zona', (c ->> 'cantidad')::int, (c ->> 'precio_unitario_cent')::bigint,
         (c ->> 'fecha_compromiso')::date
  from jsonb_array_elements(p -> 'compromisos') c;
  return v_id;
end $$;
