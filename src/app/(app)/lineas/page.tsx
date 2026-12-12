"use client";

import { useEffect, useState } from "react";
import { consulta, db, rpc } from "@/lib/datos";
import { fechaCorta, hoyMty } from "@/lib/fechas";
import { aCentavos, formatoMXN } from "@/lib/finanzas";
import { Aviso, Campo, Cargando, Monto, Pantalla, Tarjeta, claseInput } from "@/components/ui";

type Linea = {
  id: string; numero: string; compania: string | null; importe_cent: number | null; periodicidad_dias: number;
  ultima_recarga: string | null; proxima_recarga: string | null; estado: string;
  cuentas_plataforma: { id: string; plataforma_id: string; plataformas: { nombre: string }; correos: { email: string } | null }[];
};
type CuentaLibre = { id: string; plataforma_id: string; linea_id: string | null; plataformas: { nombre: string }; correos: { email: string } | null };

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
    consulta(db().from("lineas").select("id, numero, compania, importe_cent, periodicidad_dias, ultima_recarga, proxima_recarga, estado, cuentas_plataforma(id, plataforma_id, plataformas(nombre), correos(email))")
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
              : <button onClick={() => setEditando(l.id)} className="min-h-10 self-start rounded-lg border border-[#DAD8D1] px-3 text-xs font-semibold text-[#0B6B50]">Editar línea</button>}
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
  const [numero, setNumero] = useState(l.numero);
  const [compania, setCompania] = useState(l.compania ?? "");
  const [importe, setImporte] = useState(l.importe_cent ? (l.importe_cent / 100).toFixed(2) : "");
  const [periodo, setPeriodo] = useState(String(l.periodicidad_dias));
  const [ultima, setUltima] = useState(l.ultima_recarga ?? "");
  const [proxima, setProxima] = useState(l.proxima_recarga ?? "");
  const [estado, setEstado] = useState(l.estado);
  const [quitar, setQuitar] = useState<Set<string>>(new Set());
  const [ligar, setLigar] = useState<CuentaLibre[]>([]);
  const [cuentas, setCuentas] = useState<CuentaLibre[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    consulta(db().from("cuentas_plataforma").select("id, plataforma_id, linea_id, plataformas(nombre), correos(email)").eq("estado", "activa"))
      .then((c) => setCuentas(c as unknown as CuentaLibre[])).catch(() => {});
  }, []);

  // Plataformas donde esta línea ya está (o quedará) ligada: ahí no puede ir en otra cuenta.
  const plataformasUsadas = new Set([
    ...l.cuentas_plataforma.filter((c) => !quitar.has(c.id)).map((c) => c.plataforma_id),
    ...ligar.map((c) => c.plataforma_id),
  ]);
  const disponibles = cuentas
    .filter((c) => c.linea_id !== l.id && !ligar.some((x) => x.id === c.id) && !plataformasUsadas.has(c.plataforma_id))
    .sort((a, b) => Number(!!a.linea_id) - Number(!!b.linea_id) || (a.correos?.email ?? "").localeCompare(b.correos?.email ?? ""));

  // Si cambia la última recarga, se sugiere la próxima según la periodicidad.
  function cambiarUltima(f: string) {
    setUltima(f);
    const p = Number(periodo);
    if (f && p > 0) {
      const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + p);
      setProxima(d.toISOString().slice(0, 10));
    }
  }

  async function guardar() {
    setError(null);
    const limpio = numero.replace(/\D/g, "");
    if (limpio.length !== 10) { setError("El número debe tener 10 dígitos."); return; }
    let imp: number | null = null;
    try { imp = importe.trim() ? aCentavos(importe) : null; } catch { setError("Revisa el importe."); return; }
    const p = Number(periodo);
    if (!p || p < 1) { setError("La periodicidad debe ser de al menos 1 día."); return; }
    if (ultima && proxima && proxima < ultima) { setError("La próxima recarga no puede ser antes de la última."); return; }
    setGuardando(true);
    try {
      await consulta(db().from("lineas").update({
        numero: limpio, compania: compania.trim() || null, importe_cent: imp, periodicidad_dias: p,
        ultima_recarga: ultima || null, proxima_recarga: proxima || null, estado,
      }).eq("id", l.id).select("id"));
      for (const id of quitar) await consulta(db().from("cuentas_plataforma").update({ linea_id: null }).eq("id", id).select("id"));
      for (const c of ligar) await consulta(db().from("cuentas_plataforma").update({ linea_id: l.id }).eq("id", c.id).select("id"));
      onListo();
    } catch (e) {
      const m = (e as Error).message;
      setError(/duplicate|lineas_numero_key/.test(m) ? "Ese número ya está registrado en otra línea." : m);
    }
    setGuardando(false);
  }

  const etiqueta = (c: { plataformas: { nombre: string }; correos: { email: string } | null }) => `${c.plataformas.nombre}${c.correos ? ` · ${c.correos.email}` : ""}`;

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-[#F4F3EF] p-2.5">
      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Número" id={`ln-${l.id}`}><input id={`ln-${l.id}`} type="tel" inputMode="numeric" className={claseInput} value={numero} onChange={(e) => setNumero(e.target.value)} /></Campo>
        <Campo etiqueta="Compañía" id={`lc-${l.id}`}><input id={`lc-${l.id}`} placeholder="Telcel, AT&T…" className={claseInput} value={compania} onChange={(e) => setCompania(e.target.value)} /></Campo>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Importe" id={`li-${l.id}`}><input id={`li-${l.id}`} inputMode="decimal" className={claseInput} value={importe} onChange={(e) => setImporte(e.target.value)} /></Campo>
        <Campo etiqueta="Cada cuántos días" id={`lp-${l.id}`}><input id={`lp-${l.id}`} inputMode="numeric" className={claseInput} value={periodo} onChange={(e) => setPeriodo(e.target.value.replace(/\D/g, ""))} /></Campo>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Última recarga" id={`lu-${l.id}`}><input id={`lu-${l.id}`} type="date" className={`${claseInput} campo-fecha`} value={ultima} onChange={(e) => cambiarUltima(e.target.value)} /></Campo>
        <Campo etiqueta="Próxima recarga" id={`lx-${l.id}`}><input id={`lx-${l.id}`} type="date" className={`${claseInput} campo-fecha`} value={proxima} onChange={(e) => setProxima(e.target.value)} /></Campo>
      </div>
      <Campo etiqueta="Estado" id={`le-${l.id}`}>
        <select id={`le-${l.id}`} className={claseInput} value={estado} onChange={(e) => setEstado(e.target.value)}>
          <option value="activa">Activa</option><option value="suspendida">Suspendida</option><option value="baja">Dada de baja</option>
        </select>
      </Campo>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-[#5C6066]">Cuentas que usan este teléfono</span>
        {l.cuentas_plataforma.length === 0 && ligar.length === 0 && <span className="text-xs text-[#5C6066]">Ninguna todavía.</span>}
        {l.cuentas_plataforma.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5">
            <span className={`min-w-0 truncate text-xs ${quitar.has(c.id) ? "text-[#8A1C1C] line-through" : ""}`}>{etiqueta(c)}</span>
            <button type="button" onClick={() => { const s2 = new Set(quitar); if (s2.has(c.id)) s2.delete(c.id); else s2.add(c.id); setQuitar(s2); }}
              className="shrink-0 text-xs font-semibold text-[#8A1C1C]">{quitar.has(c.id) ? "Deshacer" : "Quitar"}</button>
          </div>
        ))}
        {ligar.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5">
            <span className="min-w-0 truncate text-xs text-[#0B6B50]">+ {etiqueta(c)}{c.linea_id ? " (cambia de teléfono)" : ""}</span>
            <button type="button" onClick={() => setLigar(ligar.filter((x) => x.id !== c.id))} className="shrink-0 text-xs font-semibold text-[#5C6066]">Quitar</button>
          </div>
        ))}
        {disponibles.length > 0 && (
          <select aria-label="Ligar a una cuenta" className={claseInput} value="" onChange={(e) => {
            const c = disponibles.find((x) => x.id === e.target.value);
            if (c) setLigar([...ligar, c]);
          }}>
            <option value="">+ Ligar a una cuenta…</option>
            {disponibles.map((c) => <option key={c.id} value={c.id}>{etiqueta(c)}{c.linea_id ? " · ya tiene otro tel." : " · sin tel."}</option>)}
          </select>
        )}
        <span className="text-[11px] text-[#5C6066]">Un teléfono puede estar en varias plataformas, pero solo en una cuenta de cada plataforma.</span>
      </div>

      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="grid grid-cols-2 gap-2">
        <button onClick={onCancelar} className="min-h-11 rounded-xl border border-[#DAD8D1] bg-white text-sm">Cancelar</button>
        <button onClick={guardar} disabled={guardando} className="min-h-11 rounded-xl bg-[#0B6B50] text-sm font-semibold text-white disabled:opacity-50">{guardando ? "Guardando…" : "Guardar"}</button>
      </div>
    </div>
  );
}
