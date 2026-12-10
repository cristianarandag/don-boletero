-- Don Boletero · Endurecimiento de seguridad (recomendaciones del asesor de Supabase)

-- 1. Todas las funciones con search_path fijo.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as firma
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
  loop
    execute format('alter function %s set search_path = public, extensions', f.firma);
  end loop;
end $$;

-- 2. Nadie sin sesión puede ejecutar funciones; los usuarios con sesión sí (las tablas siguen protegidas por RLS).
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;

-- 3. Las funciones de trigger no se llaman directamente.
revoke execute on function auditar(), registrar_movimiento_boleto(), crear_perfil_nuevo_usuario(),
  prohibir_borrado(), tocar_actualizado() from authenticated;
