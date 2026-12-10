"use client";

import { useEffect, useState } from "react";
import { consulta, db, rpc } from "@/lib/datos";
import { fechaCorta, hoyMty } from "@/lib/fechas";
import { aCentavos, formatoMXN } from "@/lib/finanzas";
import { Aviso, Campo, Cargando, Monto, Pantalla, Tarjeta, claseInput } from "@/components/ui";

type Linea = {
  id: string; numero: string; compania: string | null; importe_cent: number | null; periodicidad_dias: number;
  ultima_recarga: string | null; proxima_recarga: string | null; estado: string;
  cuentas_plataforma: { plataformas: { nombre: string }; correos: { email: string } | null }[];
};

const corta = (f: string) => fechaCorta(`${f}T12:00:00Z`);
const diasA = (f: string) => Math.round((Date.parse(`${f}T00:00:00Z`) - Date.parse(`${hoyMty()}T00:00:00Z`)) / 86_400_000);

export default function Lineas() {
  const [lineas, setLineas] = useState<Linea[] | null>(null);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [editando, setEditando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    consulta(db().from("lineas").select("id, numero, compania, importe_cent, periodicidad_dias, ultima_recarga, proxima_recarga, estado, cuentas_plataforma(plataformas(nombre), correos(email))")
      .order("proxima_recarga", { nullsFirst: false }))
      .then((l) => setLineas(l as unknown as Linea[])).catch((e) => setError(e.message));
  }, [version]);

  async function recargar(ls: Linea[]) {
    setError(null); setAviso(null);
    let hechas = 0, total = 0;
    for (const l of ls) {
      let monto = l.importe_cent;
      if (!monto) {
        const t = window.prompt(`¿De cuánto fue la recarga de ${l.numero}?`);
        if (!t) continue;
        try { monto = aCentavos(t); } catch { setError(`Monto inválido para ${l.numero}.`); continue; }
      }
      try { await rpc("registrar_recarga", { p_linea_id: l.id, p_monto_cent: monto, p_fecha: hoyMty() }); hechas++; total += monto; }
      catch (e) {
        const m = (e as Error).message;
        setError(m.includes("gastos_recarga_unica") ? `${l.numero} ya tiene una recarga registrada hoy.` : m);
      }
    }
    if (hechas) setAviso(`${hechas} ${hechas === 1 ? "recarga registrada" : "recargas registradas"} por ${formatoMXN(total)}. Cuentan como gasto una sola vez.`);
    setMarcadas(new Set()); setVersion((v) => v + 1);
  }

  async function nueva() {
    const numero = window.prompt("Número de la línea (10 dígitos)");
    if (!numero?.trim()) return;
    try {
      const l = await consulta(db().from("lineas").insert({ numero: numero.replace(/\D/g, "") }).select("id").single()) as { id: string };
      setEditando(l.id); setVersion((v) => v + 1);
    } catch (e) { setError((e as Error).message.includes("duplicate") ? "Esa línea ya está registrada." : (e as Error).message); }
  }

  const activas = (lineas ?? []).filter((l) => l.estado === "activa");
  const seleccion = activas.filter((l) => marcadas.has(l.id));

  return (
    <Pantalla titulo="Líneas" cerrarA="/mas">
      <span className="text-xs text-[#5C6066]">Ordenadas por la próxima recarga. Marca varias para recargarlas de una vez.</span>
      {error && <Aviso tono="error">{error}</Aviso>}
      {aviso && <Aviso tono="bien">{aviso}</Aviso>}
      {!lineas && !error && <Cargando />}
      {lineas?.length === 0 && <Aviso>No tienes líneas registradas.</Aviso>}
      {lineas?.map((l) => {
        const d = l.proxima_recarga ? diasA(l.proxima_recarga) : null;
        return (
          <Tarjeta key={l.id} className={`flex flex-col gap-2 ${l.estado !== "activa" ? "opacity-60" : ""}`}>
            <div className="flex items-start gap-2.5">
              {l.estado === "activa" && (
                <input type="checkbox" aria-label={`Marcar ${l.numero}`} className="mt-1 h-5 w-5" checked={marcadas.has(l.id)}
                  onChange={() => { const s = new Set(marcadas); if (s.has(l.id)) s.delete(l.id); else s.add(l.id); setMarcadas(s); }} />
              )}
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[15px] font-semibold">{l.numero}</span>
                <span className="text-xs text-[#5C6066]">
                  {[l.compania, l.importe_cent ? `${formatoMXN(l.importe_cent)} cada ${l.periodicidad_dias} días` : `cada ${l.periodicidad_dias} días`, l.estado !== "activa" && l.estado].filter(Boolean).join(" · ")}
                </span>
                {l.cuentas_plataforma.length > 0 && (
                  <span className="truncate text-[11px] text-[#5C6066]">{l.cuentas_plataforma.map((c) => `${c.plataformas.nombre}${c.correos ? ` (${c.correos.email})` : ""}`).join(", ")}</span>
                )}
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                {l.proxima_recarga ? (
                  <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${d! < 0 ? "bg-[#FDECEC] text-[#8A1C1C]" : d! <= 2 ? "bg-[#FFF4E8] text-[#8A3E06]" : "bg-[#EEECE6] text-[#5C6066]"}`}>
                    {d! < 0 ? `Vencida ${corta(l.proxima_recarga)}` : d === 0 ? "Recargar hoy" : `Recargar ${corta(l.proxima_recarga)}`}
                  </span>
                ) : <span className="text-[11px] text-[#5C6066]">Sin recargas</span>}
                {l.estado === "activa" && <button onClick={() => recargar([l])} className="rounded-md bg-[#0B6B50] px-2 py-1 text-xs font-semibold text-white">Recargar</button>}
              </span>
            </div>
            {editando === l.id ? <EditarLinea l={l} onListo={() => { setEditando(null); setVersion((v) => v + 1); }} onCancelar={() => setEditando(null)} />
              : <button onClick={() => setEditando(l.id)} className="min-h-8 self-start text-xs font-semibold text-[#0B6B50]">Editar</button>}
          </Tarjeta>
        );
      })}
      {seleccion.length > 0 && (
        <button onClick={() => recargar(seleccion)} className="min-h-12 rounded-2xl bg-[#0B6B50] text-[15px] font-bold text-white">
          Recargar {seleccion.length} {seleccion.length === 1 ? "línea" : "líneas"} · <Monto cent={seleccion.reduce((s, l) => s + (l.importe_cent ?? 0), 0)} />
        </button>
      )}
      <button onClick={nueva} className="min-h-12 rounded-2xl border border-[#DAD8D1] bg-white text-[15px] font-semibold">+ Agregar línea</button>
    </Pantalla>
  );
}

function EditarLinea({ l, onListo, onCancelar }: { l: Linea; onListo: () => void; onCancelar: () => void }) {
  const [compania, setCompania] = useState(l.compania ?? "");
  const [importe, setImporte] = useState(l.importe_cent ? (l.importe_cent / 100).toFixed(2) : "");
  const [periodo, setPeriodo] = useState(String(l.periodicidad_dias));
  const [proxima, setProxima] = useState(l.proxima_recarga ?? "");
  const [estado, setEstado] = useState(l.estado);
  const [error, setError] = useState<string | null>(null);
  async function guardar() {
    let imp: number | null = null;
    try { imp = importe.trim() ? aCentavos(importe) : null; } catch { setError("Revisa el importe."); return; }
    const p = Number(periodo);
    if (!p || p < 1) { setError("La periodicidad debe ser de al menos 1 día."); return; }
    try {
      await consulta(db().from("lineas").update({ compania: compania.trim() || null, importe_cent: imp, periodicidad_dias: p, proxima_recarga: proxima || null, estado }).eq("id", l.id).select("id"));
      onListo();
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-[#F4F3EF] p-2.5">
      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Compañía" id={`lc-${l.id}`}><input id={`lc-${l.id}`} placeholder="Telcel, AT&T…" className={claseInput} value={compania} onChange={(e) => setCompania(e.target.value)} /></Campo>
        <Campo etiqueta="Importe" id={`li-${l.id}`}><input id={`li-${l.id}`} inputMode="decimal" className={claseInput} value={importe} onChange={(e) => setImporte(e.target.value)} /></Campo>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Cada cuántos días" id={`lp-${l.id}`}><input id={`lp-${l.id}`} inputMode="numeric" className={claseInput} value={periodo} onChange={(e) => setPeriodo(e.target.value.replace(/\D/g, ""))} /></Campo>
        <Campo etiqueta="Próxima recarga" id={`lx-${l.id}`}><input id={`lx-${l.id}`} type="date" className={`${claseInput} campo-fecha`} value={proxima} onChange={(e) => setProxima(e.target.value)} /></Campo>
      </div>
      <Campo etiqueta="Estado" id={`le-${l.id}`}>
        <select id={`le-${l.id}`} className={claseInput} value={estado} onChange={(e) => setEstado(e.target.value)}>
          <option value="activa">Activa</option><option value="suspendida">Suspendida</option><option value="baja">Dada de baja</option>
        </select>
      </Campo>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="grid grid-cols-2 gap-2">
        <button onClick={onCancelar} className="min-h-11 rounded-xl border border-[#DAD8D1] bg-white text-sm">Cancelar</button>
        <button onClick={guardar} className="min-h-11 rounded-xl bg-[#0B6B50] text-sm font-semibold text-white">Guardar</button>
      </div>
    </div>
  );
}
