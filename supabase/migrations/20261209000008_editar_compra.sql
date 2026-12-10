-- Don Boletero · Corregir una compra ya registrada.
-- Se pueden cambiar folio externo, cuenta, tarjeta, fecha real, notas y el costo.
-- Si cambia el costo, se vuelve a repartir entre sus boletos (cuadrando al centavo) y queda un ajuste auditable.

create or replace function editar_compra(p_compra_id uuid, p jsonb) returns void
language plpgsql set search_path = public, extensions as $$
declare
  c compras%rowtype;
  v_total_nuevo bigint;
  v_total_viejo bigint;
  v_n int;
begin
  select * into c from compras where id = p_compra_id for update;
  if not found or c.estado = 'anulada' then
    raise exception 'Solo se corrigen compras vigentes';
  end if;

  update compras set
    folio_externo = case when p ? 'folio_externo' then nullif(trim(p ->> 'folio_externo'), '') else folio_externo end,
    cuenta_id     = case when p ? 'cuenta_id' then (p ->> 'cuenta_id')::uuid else cuenta_id end,
    tarjeta_id    = case when p ? 'tarjeta_id' then (p ->> 'tarjeta_id')::uuid else tarjeta_id end,
    fecha_real    = case when p ? 'fecha_real' then (p ->> 'fecha_real')::date else fecha_real end,
    notas         = case when p ? 'notas' then nullif(trim(p ->> 'notas'), '') else notas end,
    costo_total_cent     = coalesce((p ->> 'costo_total_cent')::bigint, costo_total_cent),
    gastos_directos_cent = coalesce((p ->> 'gastos_directos_cent')::bigint, gastos_directos_cent)
  where id = p_compra_id
  returning costo_total_cent + gastos_directos_cent into v_total_nuevo;

  v_total_viejo := c.costo_total_cent + c.gastos_directos_cent;
  if v_total_nuevo <> v_total_viejo and c.estado = 'confirmada' then
    select count(*) into v_n from boletos where compra_id = p_compra_id;
    with orden as (
      select id, row_number() over (order by
        case when asiento ~ '^[0-9]+$' then asiento::int end nulls last, asiento, creado_en, id) as i
      from boletos where compra_id = p_compra_id
    )
    update boletos b set costo_cent = prorratear(v_total_nuevo, v_n, o.i::int)
    from orden o where b.id = o.id;

    insert into ajustes (tipo, tabla, registro_id, monto_cent, motivo)
    values ('ajuste_costo', 'compras', p_compra_id, v_total_nuevo - v_total_viejo,
            coalesce(nullif(p ->> 'motivo', ''), 'Corrección de costo'));
  end if;
end $$;

revoke execute on function editar_compra(uuid, jsonb) from public, anon;
grant execute on function editar_compra(uuid, jsonb) to authenticated, service_role;
