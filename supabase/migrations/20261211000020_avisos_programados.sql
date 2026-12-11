-- Don Boletero · Corrida automática de avisos cada hora.
-- Ningún secreto vive en el repositorio ni pasa por fuera de Supabase:
--  · el secreto de la tarea se genera aquí al azar y se guarda en Vault;
--  · las llaves VAPID las genera la función "avisos" la primera vez y las guarda en Vault.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'avisos_cron') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'avisos_cron');
  end if;
end $$;

-- Lo que necesita la función "avisos" (solo service_role).
create or replace function config_avisos() returns jsonb
language sql stable security definer set search_path = public, vault as $$
  select coalesce(jsonb_object_agg(name, decrypted_secret), '{}') from vault.decrypted_secrets
  where name in ('avisos_vapid_publica', 'avisos_vapid_privada', 'avisos_cron')
$$;

-- La función guarda sus llaves VAPID una sola vez.
create or replace function guardar_llaves_avisos(p_publica text, p_privada text) returns void
language plpgsql security definer set search_path = public, vault as $$
begin
  if exists (select 1 from vault.secrets where name = 'avisos_vapid_privada') then return; end if;
  perform vault.create_secret(p_publica, 'avisos_vapid_publica');
  perform vault.create_secret(p_privada, 'avisos_vapid_privada');
end $$;

-- La app necesita la llave pública para suscribir el dispositivo.
create or replace function llave_publica_avisos() returns text
language sql stable security definer set search_path = public, vault as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'avisos_vapid_publica'
$$;

revoke execute on function config_avisos(), guardar_llaves_avisos(text, text), llave_publica_avisos() from public, anon, authenticated;
grant execute on function config_avisos(), guardar_llaves_avisos(text, text) to service_role;
grant execute on function llave_publica_avisos() to authenticated;

-- Minuto 7 de cada hora: llama a la función con el secreto.
select cron.schedule('avisos-don-boletero', '7 * * * *', $cron$
  select net.http_post(
    url := 'https://zrdserhjzuqaiqkgwavy.supabase.co/functions/v1/avisos',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'avisos_cron')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000)
$cron$);
