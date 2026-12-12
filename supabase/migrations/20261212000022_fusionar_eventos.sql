-- Don Boletero · Juntar dos eventos duplicados.
-- Las fechas del evento de origen pasan al de destino. Si los dos tienen la misma fecha y hora,
-- todo lo de esa función (compras, boletos, ventas, gastos) se mueve a la del destino.
-- El nombre del origen queda como alias del destino para que la búsqueda lo siga encontrando.

create or replace function fusionar_eventos(p_origen uuid, p_destino uuid)
returns int
language plpgsql security definer set search_path = public, extensions as $$
declare
  f record;
  v_dest_funcion uuid;
  v_movidas int := 0;
  v_nombre text;
begin
  if rol_actual() is null or rol_actual() not in ('administrador', 'compras', 'ventas') then
    raise exception 'Tu usuario no tiene permiso para juntar eventos';
  end if;
  if p_origen = p_destino then raise exception 'Elige dos eventos distintos'; end if;
  perform 1 from eventos where id in (p_origen, p_destino) for update;
  select nombre into v_nombre from eventos where id = p_origen;
  if v_nombre is null or not exists (select 1 from eventos where id = p_destino) then
    raise exception 'Evento no encontrado';
  end if;

  for f in select * from funciones where evento_id = p_origen loop
    select id into v_dest_funcion from funciones where evento_id = p_destino and fecha_hora = f.fecha_hora;
    if v_dest_funcion is null then
      update funciones set evento_id = p_destino where id = f.id;
    else
      begin
        update compras set funcion_id = v_dest_funcion where funcion_id = f.id;
        update boletos set funcion_id = v_dest_funcion where funcion_id = f.id;
        update ventas set funcion_id = v_dest_funcion where funcion_id = f.id;
        update gastos set funcion_id = v_dest_funcion where funcion_id = f.id;
      exception when unique_violation then
        raise exception 'Los dos eventos tienen los mismos asientos registrados el %. Revisa esas compras antes de juntarlos.',
          to_char(f.fecha_hora at time zone 'America/Monterrey', 'DD/MM/YYYY HH24:MI');
      end;
      delete from funciones where id = f.id;
    end if;
    v_movidas := v_movidas + 1;
  end loop;

  update eventos d set alias = coalesce((
      select array_agg(distinct a) from unnest(d.alias || o.alias || o.nombre) a
      where normalizar(a) <> normalizar(d.nombre)), '{}')
    from eventos o
    where d.id = p_destino and o.id = p_origen;
  delete from eventos where id = p_origen;
  return v_movidas;
end $$;

revoke execute on function fusionar_eventos(uuid, uuid) from public, anon;
grant execute on function fusionar_eventos(uuid, uuid) to authenticated;
