-- Don Boletero · Importar compras desde Excel.
-- p_aplicar = false: solo revisa (vista previa), no escribe nada.
-- p_aplicar = true: registra cada fila válida; las duplicadas o con error se saltan.
-- Duplicados: mismo folio externo en la misma plataforma, o asientos ya registrados en
-- la misma función (en la base o en otra fila del mismo archivo).
-- Eventos, recintos y funciones que no existan se crean; la plataforma debe existir.

create or replace function importar_compras(p_filas jsonb, p_aplicar boolean)
returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  f jsonb;
  i int := 0;
  res jsonb := '[]';
  vistos_folio text[] := '{}';
  vistos_asiento text[] := '{}';
  v_plataforma uuid; v_recinto uuid; v_evento uuid; v_funcion uuid; v_correo uuid; v_cuenta uuid;
  v_fecha_hora timestamptz; v_fecha_compra date; v_costo bigint; v_asientos jsonb; v_n int;
  v_llave_funcion text; v_llaves text[]; v_choque text; v_crear text[]; v_id uuid; v_folio_int text;
  v_email text;
begin
  if rol_actual() is null or rol_actual() not in ('administrador', 'compras') then
    raise exception 'Tu usuario no tiene permiso para importar compras';
  end if;
  if jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) > 2000 then
    raise exception 'El archivo debe tener entre 1 y 2000 filas';
  end if;

  for f in select * from jsonb_array_elements(p_filas) loop
    i := i + 1;
    v_plataforma := null; v_recinto := null; v_evento := null; v_funcion := null;
    v_correo := null; v_cuenta := null; v_crear := '{}'; v_choque := null;
    begin
      -- Datos obligatorios y formatos
      if coalesce(trim(f ->> 'evento'), '') = '' then raise exception 'Falta el evento'; end if;
      if coalesce(trim(f ->> 'recinto'), '') = '' then raise exception 'Falta el recinto'; end if;
      if coalesce(trim(f ->> 'plataforma'), '') = '' then raise exception 'Falta la plataforma'; end if;
      begin
        v_fecha_hora := ((f ->> 'fecha_funcion')::timestamp) at time zone 'America/Monterrey';
      exception when others then raise exception 'Fecha del evento no válida'; end;
      if v_fecha_hora is null then raise exception 'Falta la fecha del evento'; end if;
      begin
        v_fecha_compra := (f ->> 'fecha_compra')::date;
      exception when others then raise exception 'Fecha de compra no válida'; end;
      if v_fecha_compra is null then raise exception 'Falta la fecha de compra'; end if;
      if v_fecha_compra > hoy_mty() then raise exception 'La fecha de compra está en el futuro'; end if;
      begin
        v_costo := (f ->> 'costo_total_cent')::bigint;
      exception when others then raise exception 'Costo no válido'; end;
      if v_costo is null or v_costo < 0 then raise exception 'Falta el costo total'; end if;

      v_asientos := case when jsonb_typeof(f -> 'asientos') = 'array' and jsonb_array_length(f -> 'asientos') > 0
                         then f -> 'asientos' end;
      v_n := coalesce(jsonb_array_length(v_asientos), (f ->> 'cantidad')::int);
      if v_n is null or v_n < 1 then raise exception 'Indica los asientos o la cantidad'; end if;
      if v_n > 500 then raise exception 'Demasiados boletos en una fila'; end if;

      -- Catálogos
      select id into v_plataforma from plataformas
        where normalizar(nombre) = normalizar(f ->> 'plataforma') and uso in ('compra', 'ambas') limit 1;
      if v_plataforma is null then
        raise exception 'La plataforma "%" no existe como plataforma de compra; agrégala primero', f ->> 'plataforma';
      end if;

      select id into v_recinto from recintos
        where normalizar(nombre) = normalizar(f ->> 'recinto')
           or normalizar(f ->> 'recinto') = any (select normalizar(a) from unnest(alias) a)
        order by creado_en limit 1;
      if v_recinto is null then
        v_crear := v_crear || format('recinto %s', trim(f ->> 'recinto'));
        if p_aplicar then
          insert into recintos (nombre) values (trim(f ->> 'recinto')) returning id into v_recinto;
        end if;
      end if;

      if v_recinto is not null then
        select id into v_evento from eventos
          where recinto_id = v_recinto
            and (normalizar(nombre) = normalizar(f ->> 'evento')
                 or normalizar(f ->> 'evento') = any (select normalizar(a) from unnest(alias) a))
          order by creado_en limit 1;
      end if;
      if v_evento is null then
        v_crear := v_crear || format('evento %s', trim(f ->> 'evento'));
        if p_aplicar then
          insert into eventos (nombre, recinto_id) values (trim(f ->> 'evento'), v_recinto) returning id into v_evento;
        end if;
      end if;

      if v_evento is not null then
        select id into v_funcion from funciones where evento_id = v_evento and fecha_hora = v_fecha_hora;
      end if;
      if v_funcion is null then
        v_crear := v_crear || format('función del %s', to_char(v_fecha_hora at time zone 'America/Monterrey', 'DD/MM/YYYY HH24:MI'));
        if p_aplicar then
          insert into funciones (evento_id, fecha_hora) values (v_evento, v_fecha_hora) returning id into v_funcion;
        end if;
      end if;

      -- Duplicados: folio externo
      if nullif(trim(f ->> 'folio'), '') is not null then
        if exists (select 1 from compras where plataforma_id = v_plataforma and folio_externo = trim(f ->> 'folio')
                   and estado <> 'anulada') then
          v_choque := format('El folio %s ya está registrado en esta plataforma', trim(f ->> 'folio'));
        elsif (v_plataforma::text || '|' || trim(f ->> 'folio')) = any (vistos_folio) then
          v_choque := format('El folio %s se repite en el archivo', trim(f ->> 'folio'));
        end if;
      end if;

      -- Duplicados: asientos
      v_llave_funcion := normalizar(f ->> 'evento') || '|' || normalizar(f ->> 'recinto') || '|' || v_fecha_hora::text;
      v_llaves := '{}';
      if v_choque is null and v_asientos is not null then
        select array_agg(v_llave_funcion || '|' || coalesce(f ->> 'seccion', '') || '|' || coalesce(f ->> 'fila', '') || '|' || a)
          into v_llaves from jsonb_array_elements_text(v_asientos) a;
        if v_funcion is not null then
          select string_agg(b.asiento, ', ' order by b.asiento) into v_choque from boletos b
            where b.funcion_id = v_funcion and b.estado <> 'cancelado'
              and b.seccion is not distinct from nullif(trim(f ->> 'seccion'), '')
              and b.fila is not distinct from nullif(trim(f ->> 'fila'), '')
              and b.asiento in (select jsonb_array_elements_text(v_asientos));
          if v_choque is not null then v_choque := format('Asientos ya registrados: %s', v_choque); end if;
        end if;
        if v_choque is null and v_llaves && vistos_asiento then
          v_choque := 'Asientos repetidos en otra fila del archivo';
        end if;
      end if;

      if v_choque is not null then
        res := res || jsonb_build_object('fila', i, 'estado', 'duplicada', 'mensaje', v_choque);
        -- Lo creado para esta fila (recinto/evento/función) se queda: no estorba y es lo que el usuario capturó.
        continue;
      end if;

      if nullif(trim(f ->> 'folio'), '') is not null then
        vistos_folio := vistos_folio || (v_plataforma::text || '|' || trim(f ->> 'folio'));
      end if;
      vistos_asiento := vistos_asiento || v_llaves;

      if p_aplicar then
        v_email := lower(nullif(trim(f ->> 'correo'), ''));
        if v_email is not null then
          if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Correo no válido: %', v_email; end if;
          insert into correos (email) values (v_email) on conflict (email) do nothing;
          select id into v_correo from correos where email = v_email;
          select id into v_cuenta from cuentas_plataforma
            where plataforma_id = v_plataforma and correo_id = v_correo order by creado_en limit 1;
          if v_cuenta is null then
            insert into cuentas_plataforma (plataforma_id, correo_id) values (v_plataforma, v_correo) returning id into v_cuenta;
          end if;
        end if;

        v_id := registrar_compra(jsonb_strip_nulls(jsonb_build_object(
          'funcion_id', v_funcion, 'plataforma_id', v_plataforma, 'cuenta_id', v_cuenta,
          'fecha_real', v_fecha_compra, 'folio_externo', nullif(trim(f ->> 'folio'), ''),
          'seccion', nullif(trim(f ->> 'seccion'), ''), 'fila', nullif(trim(f ->> 'fila'), ''),
          'asientos', v_asientos, 'cantidad', case when v_asientos is null then v_n end,
          'costo_total_cent', v_costo, 'notas', nullif(trim(f ->> 'notas'), ''))));
        select folio_interno into v_folio_int from compras where id = v_id;
        res := res || jsonb_build_object('fila', i, 'estado', 'importada', 'folio', v_folio_int,
                                         'mensaje', case when cardinality(v_crear) > 0 then 'Se creó ' || array_to_string(v_crear, ', ') end);
      else
        res := res || jsonb_build_object('fila', i, 'estado', 'nueva', 'boletos', v_n,
                                         'mensaje', case when cardinality(v_crear) > 0 then 'Se creará ' || array_to_string(v_crear, ', ') end);
      end if;
    exception when others then
      res := res || jsonb_build_object('fila', i, 'estado', 'error', 'mensaje', sqlerrm);
    end;
  end loop;
  return res;
end $$;

revoke execute on function importar_compras(jsonb, boolean) from public, anon;
grant execute on function importar_compras(jsonb, boolean) to authenticated;
