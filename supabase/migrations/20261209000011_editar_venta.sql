-- Don Boletero · Corregir ventas: datos, precio y boletos (quitar, agregar o cambiar).
-- El precio se vuelve a repartir al centavo entre los boletos activos y nunca puede quedar
-- por debajo de lo ya cobrado. Todo cambio de dinero o de boletos deja un ajuste auditable.

-- Reparte el total de una venta entre sus boletos activos.
create or replace function repartir_precio_venta(p_venta_id uuid, p_total bigint) returns void
language plpgsql set search_path = public, extensions as $$
declare v_n int;
begin
  select count(*) into v_n from venta_boletos where venta_id = p_venta_id and activo;
  if v_n = 0 then return; end if;
  with orden as (
    select vb.id, row_number() over (order by b.seccion nulls last, b.fila nulls last,
      case when b.asiento ~ '^[0-9]+$' then b.asiento::int end nulls last, b.asiento, vb.id) as i
    from venta_boletos vb join boletos b on b.id = vb.boleto_id
    where vb.venta_id = p_venta_id and vb.activo
  )
  update venta_boletos vb set precio_asignado_cent = prorratear(p_total, v_n, o.i::int)
  from orden o where vb.id = o.id;
end $$;

create or replace function validar_total_contra_cobrado(p_venta_id uuid, p_total bigint) returns void
language plpgsql set search_path = public, extensions as $$
declare v_cobrado bigint;
begin
  select coalesce(sum(monto_cent), 0) into v_cobrado from pagos where venta_id = p_venta_id and not anulado;
  if p_total < v_cobrado then
    raise exception 'El nuevo total (%) es menor a lo ya cobrado (%)', p_total, v_cobrado using errcode = 'P0003';
  end if;
end $$;

-- p: {folio_externo?, fecha_real?, notas?, vence_cobro?, contacto_id?, plataforma_id?,
--     comprador_nombre?, comprador_correo?, comprador_telefono?, total_neto_cent?, motivo?}
create or replace function editar_venta(p_venta_id uuid, p jsonb) returns void
language plpgsql set search_path = public, extensions as $$
declare
  v ventas%rowtype;
  v_total bigint;
begin
  select * into v from ventas where id = p_venta_id for update;
  if not found or v.estado = 'anulada' then
    raise exception 'Solo se corrigen ventas vigentes';
  end if;

  v_total := coalesce((p ->> 'total_neto_cent')::bigint, v.total_neto_cent);
  if v_total <> v.total_neto_cent then
    if v.estado = 'por_conseguir' and exists (select 1 from venta_compromisos where venta_id = v.id) then
      raise exception 'El precio de una venta por conseguir se corrige en su compromiso';
    end if;
    perform validar_total_contra_cobrado(v.id, v_total);
  end if;

  update ventas set
    folio_externo = case when p ? 'folio_externo' then nullif(trim(p ->> 'folio_externo'), '') else folio_externo end,
    fecha_real    = case when p ? 'fecha_real' then (p ->> 'fecha_real')::date else fecha_real end,
    notas         = case when p ? 'notas' then nullif(trim(p ->> 'notas'), '') else notas end,
    vence_cobro   = case when p ? 'vence_cobro' then (p ->> 'vence_cobro')::date else vence_cobro end,
    contacto_id   = case when p ? 'contacto_id' then (p ->> 'contacto_id')::uuid else contacto_id end,
    plataforma_id = case when p ? 'plataforma_id' then (p ->> 'plataforma_id')::uuid else plataforma_id end,
    comprador_nombre   = case when p ? 'comprador_nombre' then nullif(trim(p ->> 'comprador_nombre'), '') else comprador_nombre end,
    comprador_correo   = case when p ? 'comprador_correo' then nullif(lower(trim(p ->> 'comprador_correo')), '') else comprador_correo end,
    comprador_telefono = case when p ? 'comprador_telefono' then nullif(trim(p ->> 'comprador_telefono'), '') else comprador_telefono end,
    total_neto_cent = v_total
  where id = v.id;

  if v_total <> v.total_neto_cent then
    perform repartir_precio_venta(v.id, v_total);
    insert into ajustes (tipo, tabla, registro_id, monto_cent, motivo)
    values ('ajuste_costo', 'ventas', v.id, v_total - v.total_neto_cent,
            coalesce(nullif(p ->> 'motivo', ''), 'Corrección de precio de venta'));
  end if;
end $$;

-- Quita y/o agrega boletos a una venta y fija el nuevo total.
-- Los boletos quitados vuelven a disponible; los agregados deben estar disponibles o apartados.
create or replace function cambiar_boletos_venta(p_venta_id uuid, p_quitar uuid[], p_agregar uuid[],
                                                p_total_neto_cent bigint, p_motivo text default null) returns void
language plpgsql set search_path = public, extensions as $$
declare
  v ventas%rowtype;
  v_quitar uuid[] := coalesce(p_quitar, '{}');
  v_agregar uuid[] := coalesce(p_agregar, '{}');
  v_restantes int;
begin
  select * into v from ventas where id = p_venta_id for update;
  if not found or v.estado not in ('confirmada', 'por_conseguir') then
    raise exception 'Solo se cambian boletos de ventas vigentes';
  end if;
  if array_length(v_quitar, 1) is null and array_length(v_agregar, 1) is null then
    raise exception 'No hay boletos que quitar ni agregar';
  end if;
  if exists (select 1 from unnest(v_quitar) q
             where not exists (select 1 from venta_boletos vb where vb.venta_id = v.id and vb.boleto_id = q and vb.activo)) then
    raise exception 'Alguno de los boletos a quitar no pertenece a esta venta';
  end if;

  -- Quitar
  if array_length(v_quitar, 1) is not null then
    update venta_boletos set activo = false where venta_id = v.id and boleto_id = any(v_quitar) and activo;
    perform set_config('app.referencia', 'quitado de venta ' || v.id, true);
    update boletos set estado = 'disponible' where id = any(v_quitar) and estado = 'vendido';
  end if;

  -- Agregar
  if array_length(v_agregar, 1) is not null then
    perform bloquear_boletos_para_venta(v_agregar, v.funcion_id);
    insert into venta_boletos (venta_id, boleto_id, precio_asignado_cent)
    select v.id, b, 0 from unnest(v_agregar) b;
    perform marcar_vendidos(v.id, v_agregar);
  end if;

  select count(*) into v_restantes from venta_boletos where venta_id = v.id and activo;
  if v_restantes = 0 then
    raise exception 'La venta se quedaría sin boletos: mejor anúlala';
  end if;

  perform validar_total_contra_cobrado(v.id, p_total_neto_cent);
  update ventas set total_neto_cent = p_total_neto_cent,
         estado_entrega = case when exists (select 1 from venta_boletos where venta_id = v.id and activo and not entregado)
                               then case when exists (select 1 from venta_boletos where venta_id = v.id and activo and entregado) then 'parcial' else 'pendiente' end
                               else 'entregada' end
  where id = v.id;
  perform repartir_precio_venta(v.id, p_total_neto_cent);

  insert into ajustes (tipo, tabla, registro_id, monto_cent, motivo)
  values (case when array_length(v_quitar, 1) is not null and array_length(v_agregar, 1) is not null then 'sustitucion' else 'cambio_asiento' end,
          'ventas', v.id, p_total_neto_cent - v.total_neto_cent,
          coalesce(nullif(p_motivo, ''), format('Quitados %s, agregados %s boletos',
            coalesce(array_length(v_quitar, 1), 0), coalesce(array_length(v_agregar, 1), 0))));
end $$;

revoke execute on function repartir_precio_venta(uuid, bigint), validar_total_contra_cobrado(uuid, bigint),
  editar_venta(uuid, jsonb), cambiar_boletos_venta(uuid, uuid[], uuid[], bigint, text) from public, anon;
grant execute on function repartir_precio_venta(uuid, bigint), validar_total_contra_cobrado(uuid, bigint),
  editar_venta(uuid, jsonb), cambiar_boletos_venta(uuid, uuid[], uuid[], bigint, text) to authenticated, service_role;
