"use client";

import { useEffect, useState } from "react";
import { consulta, db, rpc, type Funcion } from "@/lib/datos";
import { fechaCorta, hoyMty } from "@/lib/fechas";
import { aCentavos, formatoMXN } from "@/lib/finanzas";
import { SelectorEvento } from "@/components/SelectorEvento";
import { Aviso, BotonPrincipal, Campo, Cargando, Monto, Pantalla, Segmentado, Tarjeta, claseInput } from "@/components/ui";

type Gasto = {
  id: string; tipo: string; descripcion: string | null; fecha_real: string; monto_cent: number; estado: string;
  funciones: { fecha_hora: string; eventos: { nombre: string } } | null; lineas: { numero: string } | null;
};

const TIPOS: Record<string, string> = { administrativo: "Administrativo", otro: "Otro", recarga: "Recarga", perdida: "Pérdida" };

export default function Gastos() {
  const [tipo, setTipo] = useState<"administrativo" | "otro">("administrativo");
  const [descripcion, setDescripcion] = useState("");
  const [monto, setMonto] = useState("");
  const [fecha, setFecha] = useState(hoyMty());
  const [conEvento, setConEvento] = useState(false);
  const [funcion, setFuncion] = useState<Funcion | null>(null);
  const [gastos, setGastos] = useState<Gasto[] | null>(null);
  const [verAnulados, setVerAnulados] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    setGastos(null);
    let q = db().from("gastos").select("id, tipo, descripcion, fecha_real, monto_cent, estado, funciones(fecha_hora, eventos(nombre)), lineas(numero)")
      .order("fecha_real", { ascending: false }).order("creado_en", { ascending: false }).limit(300);
    if (!verAnulados) q = q.eq("estado", "confirmado");
    consulta(q).then((g) => setGastos(g as unknown as Gasto[])).catch((e) => setError(e.message));
  }, [version, verAnulados]);

  async function guardar() {
    setError(null); setAviso(null);
    let montoCent: number;
    try { montoCent = aCentavos(monto); } catch { setError("Escribe el monto."); return; }
    if (montoCent <= 0) { setError("El monto debe ser mayor a cero."); return; }
    if (!descripcion.trim()) { setError("Escribe en qué se gastó."); return; }
    if (conEvento && !funcion) { setError("Elige el evento o quita la opción."); return; }
    setGuardando(true);
    try {
      await rpc("registrar_gasto", { p: { tipo, descripcion, monto_cent: montoCent, fecha_real: fecha, funcion_id: conEvento ? funcion?.id : undefined } });
      setAviso(`Gasto de ${formatoMXN(montoCent)} registrado.`);
      setDescripcion(""); setMonto(""); setVersion((v) => v + 1);
    } catch (e) { setError((e as Error).message); }
    setGuardando(false);
  }

  async function anular(g: Gasto) {
    const motivo = window.prompt(`¿Por qué anulas el gasto de ${formatoMXN(g.monto_cent)}? Deja de restar en tu resultado y queda en el historial.`);
    if (!motivo?.trim()) return;
    try { await rpc("anular_gasto", { p_gasto_id: g.id, p_motivo: motivo.trim() }); setVersion((v) => v + 1); }
    catch (e) { setError((e as Error).message); }
  }

  const vigentes = (gastos ?? []).filter((g) => g.estado === "confirmado");
  const totalMes = vigentes.filter((g) => g.fecha_real.slice(0, 7) === hoyMty().slice(0, 7)).reduce((s, g) => s + g.monto_cent, 0);

  return (
    <Pantalla titulo="Gastos" cerrarA="/mas">
      <Tarjeta className="flex flex-col gap-3">
        <span className="text-sm font-semibold">Registrar gasto</span>
        <Segmentado etiquetaAccesible="Tipo de gasto" opciones={[{ valor: "administrativo", texto: "Administrativo" }, { valor: "otro", texto: "Otro" }]} valor={tipo} onCambio={setTipo} />
        <Campo etiqueta="En qué se gastó" id="g-desc">
          <input id="g-desc" className={claseInput} placeholder="Ej. envío de boletos, papelería" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
        </Campo>
        <div className="grid grid-cols-2 gap-2">
          <Campo etiqueta="Monto" id="g-monto">
            <input id="g-monto" inputMode="decimal" placeholder="$0.00" className={`${claseInput} num font-semibold`} value={monto} onChange={(e) => setMonto(e.target.value)} />
          </Campo>
          <Campo etiqueta="Fecha" id="g-fecha">
            <input id="g-fecha" type="date" className={`${claseInput} campo-fecha`} value={fecha} max={hoyMty()} onChange={(e) => setFecha(e.target.value)} />
          </Campo>
        </div>
        <label className="flex min-h-8 items-center gap-2.5 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={conEvento} onChange={(e) => setConEvento(e.target.checked)} /> Es de un evento en particular
        </label>
        {conEvento && <SelectorEvento valor={funcion} onCambio={setFuncion} />}
        <span className="text-[11px] text-[#5C6066]">Las comisiones de plataforma no se capturan aquí: ya van descontadas en el precio neto de la venta. Las recargas se registran en Líneas.</span>
        {error && <Aviso tono="error">{error}</Aviso>}
        {aviso && <Aviso tono="bien">{aviso}</Aviso>}
        <BotonPrincipal onClick={guardar} disabled={guardando}>{guardando ? "Guardando…" : "Guardar gasto"}</BotonPrincipal>
      </Tarjeta>

      <div className="flex items-baseline justify-between">
        <span className="text-sm font-semibold">Este mes: <Monto cent={totalMes} /></span>
        <label className="flex items-center gap-1.5 text-xs text-[#5C6066]">
          <input type="checkbox" checked={verAnulados} onChange={(e) => setVerAnulados(e.target.checked)} /> Ver anulados
        </label>
      </div>
      {!gastos && <Cargando />}
      {gastos && gastos.length === 0 && <Aviso>Sin gastos registrados.</Aviso>}
      {gastos && gastos.length > 0 && (
        <Tarjeta className="flex flex-col py-1">
          {gastos.map((g) => (
            <div key={g.id} className={`flex items-center gap-2.5 border-b border-[#EEECE6] py-2.5 last:border-0 ${g.estado === "anulado" ? "opacity-50" : ""}`}>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className={`truncate text-sm font-semibold ${g.estado === "anulado" ? "line-through" : ""}`}>{g.descripcion ?? TIPOS[g.tipo]}</span>
                <span className="truncate text-xs text-[#5C6066]">
                  {[TIPOS[g.tipo], fechaCorta(`${g.fecha_real}T12:00:00Z`), g.funciones?.eventos.nombre, g.lineas && `línea ${g.lineas.numero}`, g.estado === "anulado" && "anulado"].filter(Boolean).join(" · ")}
                </span>
              </span>
              <Monto cent={g.monto_cent} className="text-sm font-semibold" />
              {g.estado === "confirmado" && (
                <button onClick={() => anular(g)} aria-label={`Anular gasto ${g.descripcion ?? ""}`} className="flex h-9 w-9 items-center justify-center rounded-full text-[#8A1C1C]">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              )}
            </div>
          ))}
        </Tarjeta>
      )}
    </Pantalla>
  );
}
