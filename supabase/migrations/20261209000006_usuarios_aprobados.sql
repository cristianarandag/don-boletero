-- Don Boletero · Solo los usuarios aprobados por el administrador ven datos.
-- El primer usuario queda activo como administrador; los siguientes esperan aprobación.

alter table perfiles add column activo boolean not null default false;

create or replace function rol_actual() returns text
language sql stable security definer set search_path = public as $$
  select rol from perfiles where usuario_id = auth.uid() and activo
$$;

create or replace function crear_perfil_nuevo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_primero boolean := not exists (select 1 from perfiles);
begin
  insert into perfiles (usuario_id, nombre, rol, activo)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'nombre', new.email),
          case when v_primero then 'administrador' else 'consulta' end, v_primero);
  return new;
end $$;

revoke execute on function crear_perfil_nuevo_usuario() from public, anon, authenticated;
