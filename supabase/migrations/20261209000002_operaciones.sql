-- Don Boletero · Operaciones transaccionales (Fase 1)
-- Cada función corre en una sola transacción: si algo falla, no se guarda nada.

-- ---------------------------------------------------------------------------
-- Compras
-- ---------------------------------------------------------------------------

-- Reparte un total entre n partes; las primeras (total mod n) reciben un centavo más.
create or replace function prorratear(p_total bigint, p_n int, p_i int) returns bigint
language sql immutable as $$
  select (p_total / p_n) + case when p_i <= (p_total % p_n) then 1 else 0 end
$$;

create or replace function generar_boletos(p_compra_id uuid) returns int
language plpgsql as $$
declare
  c compras%rowtype;
  v_asientos text[];
  v_n int;
  v_total bigint;
begin
  select * into c from compras where id = p_compra_id for update;
  if c.estado <> 'confirmada' then
    raise exception 'La compra % no está confirmada', c.folio_interno;
  end if;
  if exists (select 1 from boletos where compra_id = p_compra_id) then
    raise exception 'La compra % ya tiene boletos', c.folio_interno;
  end if;

  if c.detalle ? 'asientos' then
    select array_agg(x) into v_asientos from jsonb_array_elements_text(c.detalle -> 'asientos') x;
    v_n := coalesce(array_length(v_asientos, 1), 0);
  else
    v_n := (c.detalle ->> 'cantidad')::int;
  end if;
  if v_n is null or v_n < 1 then
    raise exception 'La compra debe tener al menos un boleto';
  end if;

  v_total := c.costo_total_cent + c.gastos_directos_cent;

  insert into boletos (compra_id, funcion_id, seccion, fila, asiento, costo_cent)
  select c.id, c.funcion_id, c.detalle ->> 'seccion', c.detalle ->> 'fila',
         case when v_asientos is null then null else v_asientos[i] end,
         prorratear(v_total, v_n, i)
  from generate_series(1, v_n) i;

  return v_n;
end $$;

-- p: {funcion_id, plataforma_id | contacto_id, cuenta_id?, tarjeta_id?, fecha_real, folio_externo?,
--     costo_total_cent | costo_unitario_cent, gastos_directos_cent?, seccion?, fila?,
--     asiento_desde + asiento_hasta | asientos[] | cantidad, estado? ('confirmada' | 'borrador'), notas?}
create or replace function registrar_compra(p jsonb) returns uuid
language plpgsql as $$
declare
  v_asientos jsonb;
  v_n int;
  v_total bigint;
  v_id uuid;
  v_estado text := coalesce(p ->> 'estado', 'confirmada');
begin
  if p ? 'asientos' then
    v_asientos := p -> 'asientos';
  elsif p ? 'asiento_desde' then
    if (p ->> 'asiento_hasta')::int < (p ->> 'asiento_desde')::int then
      raise exception 'El rango de asientos está invertido';
    end if;
    select jsonb_agg(g::text order by g) into v_asientos
    from generate_series((p ->> 'asiento_desde')::int, (p ->> 'asiento_hasta')::int) g;
  end if;
  v_n := coalesce(jsonb_array_length(v_asientos), (p ->> 'cantidad')::int);
  if v_n is null or v_n < 1 then
    raise exception 'Indica asientos o una cantidad de boletos';
  end if;

  v_total := coalesce((p ->> 'costo_total_cent')::bigint, (p ->> 'costo_unitario_cent')::bigint * v_n);
  if v_total is null then
    raise exception 'Indica el costo total o el costo por boleto';
  end if;

  insert into compras (funcion_id, plataforma_id, contacto_id, cuenta_id, tarjeta_id, fecha_real,
                       folio_externo, costo_total_cent, gastos_directos_cent, detalle, estado, notas)
  values ((p ->> 'funcion_id')::uuid, (p ->> 'plataforma_id')::uuid, (p ->> 'contacto_id')::uuid,
          (p ->> 'cuenta_id')::uuid, (p ->> 'tarjeta_id')::uuid,
          coalesce((p ->> 'fecha_real')::date, hoy_mty()), p ->> 'folio_externo',
          v_total, coalesce((p ->> 'gastos_directos_cent')::bigint, 0),
          jsonb_strip_nulls(jsonb_build_object(
            'seccion', p ->> 'seccion', 'fila', p ->> 'fila',
            'asientos', v_asientos,
            'cantidad', case when v_asientos is null then v_n end)),
          v_estado, p ->> 'notas')
  returning id into v_id;

  if v_estado = 'confirmada' then
    perform generar_boletos(v_id);
  end if;
  return v_id;
end $$;

create or replace function confirmar_compra(p_compra_id uuid) returns void
language plpgsql as $$
begin
  update compras set estado = 'confirmada' where id = p_compra_id and estado = 'borrador';
  if not found then
    raise exception 'Solo se confirman compras en borrador';
  end if;
  perform generar_boletos(p_compra_id);
end $$;

-- Reversa total de una compra: sale de la inversión y sus boletos pasan a cancelado.
create or replace function anular_compra(p_compra_id uuid, p_motivo text) returns void
language plpgsql as $$
begin
  perform 1 from compras where id = p_compra_id and estado = 'confirmada' for update;
  if not found then
    raise exception 'Solo se anulan compras confirmadas';
  end if;
  if exists (select 1 from boletos where compra_id = p_compra_id and estado in ('vendido', 'apartado')) then
    raise exception 'La compra tiene boletos vendidos o apartados: anula primero esas operaciones';
  end if;
  perform set_config('app.referencia', 'anulación de compra', true);
  update boletos set estado = 'cancelado' where compra_id = p_compra_id;
  update compras set estado = 'anulada' where id = p_compra_id;
  insert into ajustes (tipo, tabla, registro_id, motivo) values ('anulacion', 'compras', p_compra_id, p_motivo);
end $$;

-- ---------------------------------------------------------------------------
-- Ventas
-- ---------------------------------------------------------------------------

-- Bloquea los boletos y comprueba que se pueden vender. Devuelve cuántos son.
create or replace function bloquear_boletos_para_venta(p_boleto_ids uuid[], p_funcion_id uuid) returns int
language plpgsql as $$
declare
  v_n int := coalesce(array_length(p_boleto_ids, 1), 0);
  v_ok int;
begin
  if v_n = 0 then
    raise exception 'Selecciona al menos un boleto';
  end if;
  if (select count(distinct x) from unnest(p_boleto_ids) x) <> v_n then
    raise exception 'Hay boletos repetidos en la selección';
  end if;
  perform 1 from boletos where id = any(p_boleto_ids) order by id for update;
  select count(*) into v_ok from boletos
  where id = any(p_boleto_ids) and funcion_id = p_funcion_id and estado in ('disponible', 'apartado');
  if v_ok <> v_n then
    raise exception 'Uno o más boletos ya no están disponibles' using errcode = 'P0002';
  end if;
  return v_n;
end $$;

create or replace function marcar_vendidos(p_venta_id uuid, p_boleto_ids uuid[]) returns void
language plpgsql as $$
begin
  perform set_config('app.referencia', 'venta ' || p_venta_id, true);
  update apartados set estado = 'confirmado', venta_id = p_venta_id
  where boleto_id = any(p_boleto_ids) and estado in ('activo', 'en_revision');
  update boletos set estado = 'vendido' where id = any(p_boleto_ids);
end $$;

-- p: {funcion_id, canal, contacto_id | plataforma_id, fecha_real?, folio_externo?, boleto_ids[],
--     total_neto_cent | precio_unitario_cent, pago ('completo' | 'credito' | 'abono'),
--     abono_cent?, vence_cobro?, estado_entrega?, estado? ('confirmada' | 'borrador')}
create or replace function registrar_venta(p jsonb) returns uuid
language plpgsql as $$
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
                      total_neto_cent, estado, estado_entrega, vence_cobro, notas)
  values ((p ->> 'funcion_id')::uuid, coalesce(p ->> 'canal', 'directa'),
          (p ->> 'contacto_id')::uuid, (p ->> 'plataforma_id')::uuid, v_fecha, p ->> 'folio_externo',
          v_total, v_estado, coalesce(p ->> 'estado_entrega', 'pendiente'),
          (p ->> 'vence_cobro')::date, p ->> 'notas')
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

-- p: {funcion_id, canal, contacto_id | plataforma_id, fecha_real?, folio_externo?, vence_cobro?,
--     compromisos: [{zona, cantidad, precio_unitario_cent, fecha_compromiso?}]}
create or replace function registrar_venta_por_conseguir(p jsonb) returns uuid
language plpgsql as $$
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
                      total_neto_cent, estado, vence_cobro, notas)
  values ((p ->> 'funcion_id')::uuid, coalesce(p ->> 'canal', 'directa'),
          (p ->> 'contacto_id')::uuid, (p ->> 'plataforma_id')::uuid,
          coalesce((p ->> 'fecha_real')::date, hoy_mty()), p ->> 'folio_externo',
          v_total, 'por_conseguir', (p ->> 'vence_cobro')::date, p ->> 'notas')
  returning id into v_id;

  insert into venta_compromisos (venta_id, zona, cantidad, precio_unitario_cent, fecha_compromiso)
  select v_id, c ->> 'zona', (c ->> 'cantidad')::int, (c ->> 'precio_unitario_cent')::bigint,
         (c ->> 'fecha_compromiso')::date
  from jsonb_array_elements(p -> 'compromisos') c;
  return v_id;
end $$;

-- Vincula boletos adquiridos a un compromiso. Se permiten asignaciones parciales.
create or replace function asignar_boletos(p_compromiso_id uuid, p_boleto_ids uuid[]) returns void
language plpgsql as $$
declare
  k venta_compromisos%rowtype;
  v ventas%rowtype;
  v_n int;
  v_asignados int;
begin
  select * into k from venta_compromisos where id = p_compromiso_id;
  select * into v from ventas where id = k.venta_id for update;
  if v.estado not in ('por_conseguir', 'confirmada') then
    raise exception 'La venta % no admite asignaciones', v.folio_interno;
  end if;

  v_n := bloquear_boletos_para_venta(p_boleto_ids, v.funcion_id);
  select count(*) into v_asignados from venta_boletos where compromiso_id = k.id and activo;
  if v_asignados + v_n > k.cantidad then
    raise exception 'El compromiso es de % boletos y ya tiene %', k.cantidad, v_asignados;
  end if;

  insert into venta_boletos (venta_id, boleto_id, compromiso_id, precio_asignado_cent)
  select v.id, b, k.id, k.precio_unitario_cent from unnest(p_boleto_ids) b;

  perform marcar_vendidos(v.id, p_boleto_ids);

  -- Cuando todos los compromisos están cubiertos, la venta queda confirmada.
  if not exists (
    select 1 from venta_compromisos c
    where c.venta_id = v.id
      and c.cantidad > (select count(*) from venta_boletos vb where vb.compromiso_id = c.id and vb.activo)
  ) then
    update ventas set estado = 'confirmada' where id = v.id;
  end if;
end $$;

create or replace function registrar_pago(p_venta_id uuid, p_monto_cent bigint, p_fecha date default null,
                                          p_metodo text default 'efectivo') returns uuid
language plpgsql as $$
declare
  v ventas%rowtype;
  v_cobrado bigint;
  v_id uuid;
begin
  select * into v from ventas where id = p_venta_id for update;
  if v.estado in ('anulada', 'borrador') then
    raise exception 'No se registran pagos en una venta %', v.estado;
  end if;
  if p_monto_cent is null or p_monto_cent <= 0 then
    raise exception 'El pago debe ser mayor a cero';
  end if;
  select coalesce(sum(monto_cent), 0) into v_cobrado from pagos where venta_id = v.id and not anulado;
  if v_cobrado + p_monto_cent > v.total_neto_cent then
    raise exception 'El pago excede el saldo pendiente de %', v.total_neto_cent - v_cobrado
      using errcode = 'P0003';
  end if;
  insert into pagos (venta_id, fecha, monto_cent, metodo)
  values (v.id, coalesce(p_fecha, hoy_mty()), p_monto_cent, p_metodo)
  returning id into v_id;
  return v_id;
end $$;

-- Reversa total de una venta: sale de las ventas y sus boletos vuelven a disponible.
create or replace function anular_venta(p_venta_id uuid, p_motivo text) returns void
language plpgsql as $$
declare v_ids uuid[];
begin
  perform 1 from ventas where id = p_venta_id and estado in ('confirmada', 'por_conseguir') for update;
  if not found then
    raise exception 'Solo se anulan ventas confirmadas o por conseguir';
  end if;
  select array_agg(boleto_id) into v_ids from venta_boletos where venta_id = p_venta_id and activo;
  update venta_boletos set activo = false where venta_id = p_venta_id and activo;
  perform set_config('app.referencia', 'anulación de venta ' || p_venta_id, true);
  update boletos set estado = 'disponible' where id = any(coalesce(v_ids, '{}')) and estado = 'vendido';
  update pagos set anulado = true where venta_id = p_venta_id and not anulado;
  update ventas set estado = 'anulada' where id = p_venta_id;
  insert into ajustes (tipo, tabla, registro_id, motivo) values ('anulacion', 'ventas', p_venta_id, p_motivo);
end $$;

-- Reversa parcial: la operación se conserva y lo no recuperado se registra como pérdida.
create or replace function registrar_perdida(p_tabla text, p_registro_id uuid, p_monto_cent bigint,
                                             p_fecha date, p_motivo text) returns uuid
language plpgsql as $$
declare v_id uuid;
begin
  insert into gastos (tipo, descripcion, fecha_real, monto_cent)
  values ('perdida', p_motivo, coalesce(p_fecha, hoy_mty()), p_monto_cent)
  returning id into v_id;
  insert into ajustes (tipo, tabla, registro_id, monto_cent, motivo)
  values ('perdida', p_tabla, p_registro_id, p_monto_cent, p_motivo);
  return v_id;
end $$;

-- Marca boletos como entregados (todos si p_boleto_ids es null) y actualiza el estado de la venta.
create or replace function marcar_entrega(p_venta_id uuid, p_boleto_ids uuid[] default null) returns text
language plpgsql as $$
declare
  v_total int;
  v_entregados int;
  v_estado text;
begin
  update venta_boletos set entregado = true
  where venta_id = p_venta_id and activo and (p_boleto_ids is null or boleto_id = any(p_boleto_ids));
  select count(*), count(*) filter (where entregado) into v_total, v_entregados
  from venta_boletos where venta_id = p_venta_id and activo;
  v_estado := case when v_entregados = 0 then 'pendiente'
                   when v_entregados < v_total then 'parcial' else 'entregada' end;
  update ventas set estado_entrega = v_estado where id = p_venta_id;
  return v_estado;
end $$;

-- ---------------------------------------------------------------------------
-- Apartados
-- ---------------------------------------------------------------------------

create or replace function apartar(p_boleto_ids uuid[], p_minutos int default null,
                                   p_contacto_id uuid default null, p_ahora timestamptz default now())
returns void
language plpgsql as $$
declare v_n int := coalesce(array_length(p_boleto_ids, 1), 0);
begin
  perform 1 from boletos where id = any(p_boleto_ids) order by id for update;
  if (select count(*) from boletos where id = any(p_boleto_ids) and estado = 'disponible') <> v_n then
    raise exception 'Solo se apartan boletos disponibles';
  end if;
  insert into apartados (boleto_id, contacto_id, inicio, vence_en)
  select b, p_contacto_id, p_ahora,
         case when p_minutos is null then null else p_ahora + make_interval(mins => p_minutos) end
  from unnest(p_boleto_ids) b;
  perform set_config('app.referencia', 'apartado', true);
  update boletos set estado = 'apartado' where id = any(p_boleto_ids);
end $$;

-- Los apartados vencidos pasan a revisión. Nunca se liberan solos.
create or replace function revisar_apartados(p_ahora timestamptz default now()) returns int
language plpgsql as $$
declare v_n int;
begin
  update apartados set estado = 'en_revision'
  where estado = 'activo' and vence_en is not null and vence_en <= p_ahora;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create or replace function extender_apartado(p_apartado_id uuid, p_minutos int default null,
                                             p_ahora timestamptz default now()) returns void
language plpgsql as $$
begin
  update apartados
  set estado = 'activo',
      vence_en = case when p_minutos is null then null else p_ahora + make_interval(mins => p_minutos) end
  where id = p_apartado_id and estado in ('activo', 'en_revision');
  if not found then
    raise exception 'El apartado ya no está vigente';
  end if;
end $$;

create or replace function liberar_apartado(p_apartado_id uuid) returns void
language plpgsql as $$
declare v_boleto uuid;
begin
  update apartados set estado = 'liberado'
  where id = p_apartado_id and estado in ('activo', 'en_revision')
  returning boleto_id into v_boleto;
  if v_boleto is null then
    raise exception 'El apartado ya no está vigente';
  end if;
  perform set_config('app.referencia', 'apartado liberado', true);
  update boletos set estado = 'disponible' where id = v_boleto and estado = 'apartado';
end $$;

-- ---------------------------------------------------------------------------
-- Inventario al terminar un evento
-- ---------------------------------------------------------------------------

create or replace function cerrar_funcion(p_funcion_id uuid) returns int
language plpgsql as $$
declare v_n int;
begin
  update funciones set estado = 'realizada' where id = p_funcion_id;
  perform set_config('app.referencia', 'evento realizado', true);
  update boletos set estado = 'no_vendido' where funcion_id = p_funcion_id and estado = 'disponible';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- Recargas (cuenta como gasto una sola vez)
-- ---------------------------------------------------------------------------

create or replace function registrar_recarga(p_linea_id uuid, p_monto_cent bigint, p_fecha date default null)
returns uuid
language plpgsql as $$
declare
  v_fecha date := coalesce(p_fecha, hoy_mty());
  v_id uuid;
begin
  insert into gastos (tipo, descripcion, linea_id, fecha_real, monto_cent)
  values ('recarga', 'Recarga de línea', p_linea_id, v_fecha, p_monto_cent)
  returning id into v_id;
  update lineas
  set ultima_recarga = v_fecha, proxima_recarga = v_fecha + periodicidad_dias, importe_cent = p_monto_cent
  where id = p_linea_id;
  return v_id;
end $$;
