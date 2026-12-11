"use client";

import { db } from "./datos";

/** Llave pública VAPID; la privada nunca sale de Supabase. Si aún no existe, la función la genera. */
async function llavePublica(): Promise<string> {
  const leer = async () => (await db().rpc("llave_publica_avisos")).data as string | null;
  let k = await leer();
  if (!k) {
    await db().functions.invoke("avisos", { body: { accion: "iniciar" } });
    k = await leer();
  }
  if (!k) throw new Error("El servidor de avisos no está listo. Intenta de nuevo en un momento.");
  return k;
}

export type EstadoAvisos = "sin_soporte" | "instalar" | "bloqueados" | "apagados" | "activos";

const esIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const instalada = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

function llave(base64: string): Uint8Array<ArrayBuffer> {
  const b = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function registro() {
  return (await navigator.serviceWorker.getRegistration("/")) ?? navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

export async function estadoAvisos(): Promise<EstadoAvisos> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return esIOS() && !instalada() ? "instalar" : "sin_soporte";
  }
  if (esIOS() && !instalada()) return "instalar";
  if (Notification.permission === "denied") return "bloqueados";
  const sub = await (await registro()).pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "activos" : "apagados";
}

export async function activarAvisos(): Promise<void> {
  const permiso = await Notification.requestPermission();
  if (permiso !== "granted") throw new Error("No diste permiso para avisos. Puedes activarlo en Ajustes › Notificaciones › Don Boletero.");
  const reg = await registro();
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: llave(await llavePublica()) });
  const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  const { error } = await db().from("push_suscripciones").upsert(
    { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, dispositivo: esIOS() ? "iPhone" : navigator.platform || "Navegador" },
    { onConflict: "endpoint" });
  if (error) throw new Error(`No se pudo guardar el dispositivo: ${error.message}`);
}

export async function apagarAvisos(): Promise<void> {
  const sub = await (await registro()).pushManager.getSubscription();
  if (!sub) return;
  await db().from("push_suscripciones").delete().eq("endpoint", sub.endpoint);
  await sub.unsubscribe();
}

export async function probarAvisos(): Promise<string> {
  const { data, error } = await db().functions.invoke("avisos", { body: {} });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const msg = ctx ? (await ctx.json().catch(() => null))?.error : null;
    throw new Error(msg ?? error.message);
  }
  return `Aviso de prueba enviado a ${data.enviados} de ${data.dispositivos} ${data.dispositivos === 1 ? "dispositivo" : "dispositivos"}.`;
}
