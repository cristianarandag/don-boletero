"use client";

import { useEffect, useState } from "react";
import { activarAvisos, apagarAvisos, estadoAvisos, probarAvisos, type EstadoAvisos } from "@/lib/avisos";
import { Aviso, Tarjeta } from "./ui";

const QUE_AVISA: Record<string, string> = {
  administrador: "apartados por vencer o vencidos, cobros pendientes, recargas de líneas y pagos de tarjeta",
  ventas: "apartados por vencer o vencidos y cobros pendientes",
  finanzas: "cobros pendientes, recargas de líneas y pagos de tarjeta",
  compras: "",
  consulta: "",
};

export function TarjetaAvisos({ rol }: { rol: string }) {
  const [estado, setEstado] = useState<EstadoAvisos | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ tono: "bien" | "error"; texto: string } | null>(null);

  useEffect(() => { estadoAvisos().then(setEstado).catch(() => setEstado("sin_soporte")); }, []);
  const que = QUE_AVISA[rol] ?? "";

  async function hacer(f: () => Promise<string | void>) {
    setOcupado(true); setMsg(null);
    try { const t = await f(); if (t) setMsg({ tono: "bien", texto: t }); }
    catch (e) { setMsg({ tono: "error", texto: (e as Error).message }); }
    setEstado(await estadoAvisos().catch(() => "sin_soporte" as const));
    setOcupado(false);
  }

  if (!estado) return null;
  return (
    <Tarjeta className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">Notificaciones</span>
        {estado === "activos" && <span className="rounded-full bg-[#E6F4EE] px-2.5 py-1 text-xs font-semibold text-[#084D3A]">Activas</span>}
      </div>
      <span className="text-[13px] leading-relaxed text-[#5C6066]">
        {que ? `Te avisa en este dispositivo de ${que}.` : "Con tu rol no hay avisos por ahora."}
        {" "}Los de apartados llegan al momento; el resumen de cobros, recargas y tarjetas, una vez al día desde las 9.
      </span>
      {estado === "instalar" && (
        <Aviso tono="alerta">En el iPhone los avisos solo funcionan con la app agregada a la pantalla de inicio. Ábrela desde Safari, toca Compartir › Agregar a pantalla de inicio y entra desde el ícono.</Aviso>
      )}
      {estado === "sin_soporte" && <Aviso tono="alerta">Este navegador no recibe notificaciones. En iPhone se necesita iOS 16.4 o más nuevo.</Aviso>}
      {estado === "bloqueados" && <Aviso tono="alerta">Las notificaciones están bloqueadas. Actívalas en Ajustes › Notificaciones › Don Boletero (o en los permisos del navegador).</Aviso>}
      {msg && <Aviso tono={msg.tono}>{msg.texto}</Aviso>}
      {estado === "apagados" && que && (
        <button disabled={ocupado} onClick={() => hacer(async () => { await activarAvisos(); return "Listo, este dispositivo recibirá avisos."; })}
          className="min-h-12 rounded-xl bg-[#0B6B50] text-[15px] font-semibold text-white disabled:opacity-50">
          {ocupado ? "Activando…" : "Activar avisos"}
        </button>
      )}
      {estado === "activos" && (
        <div className="flex gap-2">
          <button disabled={ocupado} onClick={() => hacer(probarAvisos)}
            className="min-h-11 flex-1 rounded-xl bg-[#16181B] text-[15px] font-semibold text-white disabled:opacity-50">Probar</button>
          <button disabled={ocupado} onClick={() => hacer(async () => { await apagarAvisos(); return "Avisos apagados en este dispositivo."; })}
            className="min-h-11 flex-1 rounded-xl border border-[#DAD8D1] bg-white text-[15px] font-semibold">Apagar</button>
        </div>
      )}
    </Tarjeta>
  );
}
