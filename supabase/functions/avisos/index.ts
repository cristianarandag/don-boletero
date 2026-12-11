// Don Boletero · Envío de notificaciones push.
// La llama pg_cron cada hora (con el secreto "avisos_cron" de Vault) o un usuario de la app
// para preparar o probar sus avisos. Las llaves VAPID se generan aquí la primera vez y se guardan en Vault.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

let config: { cron: string } | null = null;
async function preparar() {
  if (config) return config;
  const { data, error } = await db.rpc("config_avisos");
  if (error) throw new Error(error.message);
  let c = (data ?? {}) as Record<string, string>;
  if (!c.avisos_vapid_privada) {
    const k = webpush.generateVAPIDKeys();
    const { error: e2 } = await db.rpc("guardar_llaves_avisos", { p_publica: k.publicKey, p_privada: k.privateKey });
    if (e2) throw new Error(e2.message);
    c = ((await db.rpc("config_avisos")).data ?? {}) as Record<string, string>;
  }
  webpush.setVapidDetails("mailto:avisos@donboletero.app", c.avisos_vapid_publica, c.avisos_vapid_privada);
  config = { cron: c.avisos_cron ?? "" };
  return config;
}
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Sub = { id: string; endpoint: string; p256dh: string; auth: string };
type Aviso = { clave: string; titulo: string; cuerpo: string; url: string; roles: string[] };

async function enviar(subs: Sub[], aviso: { titulo: string; cuerpo: string; url: string; clave: string }) {
  let ok = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title: aviso.titulo, body: aviso.cuerpo, url: aviso.url, tag: aviso.clave.split(":")[0] }),
        { TTL: 6 * 3600, urgency: "high" });
      ok++;
      await db.from("push_suscripciones").update({ ultimo_envio: new Date().toISOString() }).eq("id", s.id);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from("push_suscripciones").delete().eq("id", s.id); // el dispositivo ya no existe
      else console.error("push", code, (e as Error).message);
    }
  }));
  return ok;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });

  let cfg;
  try { cfg = await preparar(); } catch (e) { return json({ error: (e as Error).message }, 500); }

  // Corrida programada
  if (cfg.cron && req.headers.get("x-cron-secret") === cfg.cron) {
    const { data, error } = await db.rpc("avisos_pendientes");
    if (error) return json({ error: error.message }, 500);
    const avisos = (data ?? []) as Aviso[];
    const { data: ya } = await db.from("avisos_enviados").select("clave").in("clave", avisos.map((a) => a.clave).concat("-"));
    const enviados = new Set((ya ?? []).map((x) => x.clave));
    let total = 0;
    for (const a of avisos.filter((a) => !enviados.has(a.clave))) {
      const { data: subs } = await db.rpc("suscripciones_para", { p_roles: a.roles });
      if (subs?.length) total += await enviar(subs as Sub[], a);
      await db.from("avisos_enviados").insert({ clave: a.clave });
    }
    await db.from("avisos_enviados").delete().lt("enviado_en", new Date(Date.now() - 60 * 86_400_000).toISOString());
    return json({ avisos: avisos.length, enviados: total });
  }

  // Prueba desde la app: manda un aviso a los dispositivos del usuario que la pide.
  const token = req.headers.get("authorization")?.replace(/^Bearer /i, "");
  if (!token) return json({ error: "No autorizado" }, 401);
  const { data: u } = await db.auth.getUser(token);
  if (!u?.user) return json({ error: "No autorizado" }, 401);
  const { data: perfil } = await db.from("perfiles").select("activo").eq("usuario_id", u.user.id).maybeSingle();
  if (!perfil?.activo) return json({ error: "Tu usuario está pendiente de aprobación" }, 403);
  const cuerpo = await req.json().catch(() => ({}));
  if (cuerpo?.accion === "iniciar") return json({ listo: true }); // solo asegura que existan las llaves
  const { data: subs } = await db.from("push_suscripciones").select("id, endpoint, p256dh, auth").eq("usuario_id", u.user.id);
  if (!subs?.length) return json({ error: "Este usuario no tiene dispositivos con avisos activados" }, 400);
  const n = await enviar(subs as Sub[], { titulo: "Don Boletero", cuerpo: "Los avisos funcionan en este dispositivo.", url: "/mas", clave: "prueba" });
  return json({ enviados: n, dispositivos: subs.length });
});
