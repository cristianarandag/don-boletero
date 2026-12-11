-- Don Boletero · Auditoría avanzada.
--  · Cada cambio queda ligado a su operación (transacción): "registrar venta" toca ventas,
--    boletos, pagos… y se ve como una sola entrada.
--  · Se auditan también usuarios/roles, catálogos, líneas, pagos de tarjeta e incidencias.
--  · La bitácora no se puede editar ni borrar.
--  · bitacora() la entrega agrupada, con solo los campos que cambiaron.

alter table audit_log add column if not exists txid bigint default txid_current();
create index if not exists audit_log_creado_idx on audit_log (creado_en desc);
create index if not exists audit_log_txid_idx on audit_log (txid);
create index if not exists audit_log_registro_idx on audit_log (registro);

create or replace function auditar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_usuario uuid := coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
    nullif(current_setting('request.jwt.claim.sub', true), '')
  )::uuid;
  v_fila jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  -- Un UPDATE que no cambia nada (salvo la marca de actualizado) no se registra.
  if tg_op = 'UPDATE' and (to_jsonb(old) - 'actualizado_en') = (to_jsonb(new) - 'actualizado_en') then
    return new;
  end if;
  insert into audit_log (usuario, tabla, registro, accion, antes, despues)
  values (
    v_usuario, tg_table_name,
    coalesce(v_fila ->> 'id', v_fila ->> 'usuario_id'),
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['perfiles', 'recintos', 'eventos', 'funciones', 'contactos', 'plataformas',
                           'correos', 'lineas', 'tarjeta_pagos', 'cuenta_incidencias'] loop
    if not exists (select 1 from pg_trigger where tgname = 'auditar_' || t) then
      execute format('create trigger auditar_%1$s after insert or update or delete on %1$I
                      for each row execute function auditar()', t);
    end if;
  end loop;
end $$;

-- Bitácora inmutable
create or replace function bitacora_inmutable() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'La bitácora de auditoría no se puede modificar ni borrar';
end $$;
-- Escribir en audit_log ya está cerrado por RLS (no hay políticas de insert/update/delete).
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'bitacora_inmutable') then
    create trigger bitacora_inmutable before update or delete on audit_log
      for each row execute function bitacora_inmutable();
  end if;
end $$;

-- Consulta agrupada por operación (solo administrador).
-- p_buscar: texto libre (folio, nombre, asiento…); p_registro: id de una compra/venta y todo lo ligado a ella.
create or replace function bitacora(
  p_desde date default null, p_hasta date default null, p_usuario uuid default null,
  p_tablas text[] default null, p_buscar text default null, p_registro uuid default null,
  p_antes_de bigint default null, p_limite int default 40)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare v jsonb;
begin
  if rol_actual() is distinct from 'administrador' then
    raise exception 'Solo el administrador puede ver la auditoría';
  end if;

  with filas as (
    -- Una operación = misma transacción. creado_en (now()) también es igual dentro de una
    -- transacción y distingue el historial anterior, que recibió un mismo txid al crear la columna.
    select a.*, min(a.id) over (partition by a.txid, a.creado_en) as grupo,
           coalesce(a.despues, a.antes) as fila
    from audit_log a
    where (p_desde is null or a.creado_en >= (p_desde::timestamp at time zone 'America/Monterrey'))
      and (p_hasta is null or a.creado_en < ((p_hasta + 1)::timestamp at time zone 'America/Monterrey'))
  ),
  grupos as (
    select f.grupo, max(f.id) as ultimo, min(f.creado_en) as fecha, (array_agg(f.usuario) filter (where f.usuario is not null))[1] as usuario
    from filas f
    group by f.grupo
    having (p_usuario is null or bool_or(f.usuario = p_usuario))
       and (p_tablas is null or bool_or(f.tabla = any (p_tablas)))
       and (p_buscar is null or bool_or(coalesce(f.antes::text, '') || coalesce(f.despues::text, '') ilike '%' || p_buscar || '%'))
       and (p_registro is null or bool_or(f.registro = p_registro::text
                                          or f.fila ->> 'venta_id' = p_registro::text
                                          or f.fila ->> 'compra_id' = p_registro::text))
       and (p_antes_de is null or max(f.id) < p_antes_de)
    order by max(f.id) desc
    limit least(greatest(p_limite, 1), 200)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'grupo', g.grupo, 'ultimo', g.ultimo, 'fecha', g.fecha,
           'usuario', g.usuario, 'nombre', p.nombre,
           'cambios', (
             select jsonb_agg(jsonb_build_object(
                      'tabla', f.tabla, 'accion', f.accion, 'registro', f.registro,
                      'folio', coalesce(f.fila ->> 'folio_interno', vv.folio_interno, cc.folio_interno),
                      'nombre', coalesce(f.fila ->> 'nombre', f.fila ->> 'email', f.fila ->> 'numero', f.fila ->> 'alias'),
                      'campos', case when f.accion = 'UPDATE' then (
                          select jsonb_object_agg(k, jsonb_build_array(f.antes -> k, f.despues -> k))
                          from jsonb_object_keys(f.despues) k
                          where k not in ('actualizado_en', 'creado_en') and (f.antes -> k) is distinct from (f.despues -> k)) end,
                      'datos', case when f.accion <> 'UPDATE' then f.fila - 'creado_en' - 'actualizado_en' end
                    ) order by f.id)
             from filas f
             left join ventas vv on vv.id::text = f.fila ->> 'venta_id'
             left join compras cc on cc.id::text = f.fila ->> 'compra_id'
             where f.grupo = g.grupo)
         ) order by g.ultimo desc), '[]')
    into v
  from grupos g left join perfiles p on p.usuario_id = g.usuario;
  return v;
end $$;

grant execute on function bitacora(date, date, uuid, text[], text, uuid, bigint, int) to authenticated;
revoke execute on function bitacora(date, date, uuid, text[], text, uuid, bigint, int) from public, anon;
