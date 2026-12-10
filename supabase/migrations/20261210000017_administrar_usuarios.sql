-- Don Boletero · Administración de usuarios: aprobar, cambiar rol y desactivar.
-- Solo el administrador. Nadie puede cambiarse a sí mismo y siempre queda al menos
-- un administrador activo.

create or replace function listar_usuarios()
returns table (usuario_id uuid, nombre text, correo text, rol text, activo boolean,
               creado_en timestamptz, ultimo_acceso timestamptz)
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if rol_actual() is distinct from 'administrador' then
    raise exception 'Solo el administrador puede ver los usuarios';
  end if;
  return query
    select p.usuario_id, p.nombre, u.email::text, p.rol, p.activo, p.creado_en, u.last_sign_in_at
    from perfiles p left join auth.users u on u.id = p.usuario_id
    order by p.activo, p.creado_en;
end $$;

create or replace function actualizar_usuario(p_usuario uuid, p_rol text, p_activo boolean)
returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if rol_actual() is distinct from 'administrador' then
    raise exception 'Solo el administrador puede cambiar usuarios';
  end if;
  if p_usuario = auth.uid() then
    raise exception 'No puedes cambiar tu propio rol ni desactivarte';
  end if;
  if p_rol not in ('administrador', 'compras', 'ventas', 'finanzas', 'consulta') then
    raise exception 'Rol no válido';
  end if;
  perform 1 from perfiles where usuario_id = p_usuario for update;
  if not found then raise exception 'Usuario no encontrado'; end if;

  update perfiles set rol = p_rol, activo = p_activo where usuario_id = p_usuario;

  if not exists (select 1 from perfiles where rol = 'administrador' and activo) then
    raise exception 'Debe quedar al menos un administrador activo';
  end if;
end $$;

revoke execute on function listar_usuarios() from public, anon;
revoke execute on function actualizar_usuario(uuid, text, boolean) from public, anon;
grant execute on function listar_usuarios() to authenticated;
grant execute on function actualizar_usuario(uuid, text, boolean) to authenticated;
