"use client";

import { useEffect, useMemo, useState } from "react";
import { consulta, db, rpc } from "@/lib/datos";
import { hoyMty } from "@/lib/fechas";
import { aCentavos, formatoMXN } from "@/lib/finanzas";
import { Aviso, Campo, claseInput } from "./ui";

export type VentaEditable = {
  id: string; folio_interno: string; canal: "directa" | "plataforma"; estado: string;
  total_neto_cent: number; fecha_real: string; folio_externo: string | null; vence_cobro: string | null;
  contacto_id: string | null; comprador_nombre: string | null; comprador_correo: string | null; comprador_telefono: string | null;
  funcion_id: string;
  boletos: { boleto_id: string; seccion: string | null; fila: string | null; asiento: string | null }[];
};

type Disponible = { id: string; seccion: string | null; fila: string | null; asiento: string | null; estado: string; costo_cent: number };

const zona = (b: { seccion: string | null; fila: string | null }) =>
  [b.seccion, b.fila && `fila ${b.fila}`].filter(Boolean).join(" · ") || "General";
const porAsiento = (a: { asiento: string | null }, b: { asiento: string | null }) => Number(a.asiento) - Number(b.asiento);

/** Panel para corregir una venta: precio, fecha, orden, comprador o cliente, cambiar boletos; o anularla. */
export function EditarVenta({ v, onListo, onCancelar }: { v: VentaEditable; onListo: () => void; onCancelar: () => void }) {
  const [total, setTotal] = useState((v.total_neto_cent / 100).toFixed(2));
  const [fecha, setFecha] = useState(v.fecha_real);
  const [folio, setFolio] = useState(v.folio_externo ?? "");
  const [nombre, setNombre] = useState(v.comprador_nombre ?? "");
  const [correo, setCorreo] = useState(v.comprador_correo ?? "");
  const [telefono, setTelefono] = useState(v.comprador_telefono ?? "");
  const [contactoId, setContactoId] = useState(v.contacto_id ?? "");
  const [vence, setVence] = useState(v.vence_cobro ?? "");
  const [contactos, setContactos] = useState<{ id: string; nombre: string }[]>([]);
  const [quitar, setQuitar] = useState<Set<string>>(new Set());
  const [agregar, setAgregar] = useState<Set<string>>(new Set());
  const [disponibles, setDisponibles] = useState<Disponible[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (v.canal === "directa") {
      consulta(db().from("contactos").select("id, nombre").eq("es_cliente", true).order("nombre")).then(setContactos).catch(() => {});
    }
  }, [v.canal]);

  async function verDisponibles() {
    try {
      setDisponibles(await consulta(db().from("v_inventario").select("id, seccion, fila, asiento, estado, costo_cent")
        .eq("funcion_id", v.funcion_id).in("estado", ["disponible", "apartado"])) as Disponible[]);
    } catch (e) { setError((e as Error).message); }
  }

  const cambianBoletos = quitar.size > 0 || agregar.size > 0;
  const quedan = v.boletos.length - quitar.size + agregar.size;
  const precioPorBoleto = useMemo(() => {
    try { return Math.round(aCentavos(total) / Math.max(quedan, 1)); } catch { return null; }
  }, [total, quedan]);

  function alternar(conjunto: Set<string>, poner: (s: Set<string>) => void, id: string) {
    const s = new Set(conjunto);
    if (s.has(id)) s.delete(id); else s.add(id);
    poner(s);
  }

  async function guardar() {
    setError(null);
    let totalCent: number;
    try { totalCent = aCentavos(total); } catch { setError("Revisa el total."); return; }
    if (quedan === 0) { setError("La venta se quedaría sin boletos. Si ya no va, anúlala."); return; }
    if (totalCent !== v.total_neto_cent && !window.confirm(`El total pasa de ${formatoMXN(v.total_neto_cent)} a ${formatoMXN(totalCent)}. ¿Continuar?`)) return;
    setGuardando(true);
    try {
      const datos: Record<string, unknown> = { fecha_real: fecha, folio_externo: folio };
      if (v.canal === "plataforma") Object.assign(datos, { comprador_nombre: nombre, comprador_correo: correo, comprador_telefono: telefono });
      else Object.assign(datos, { contacto_id: contactoId || null, vence_cobro: vence || null });
      if (!cambianBoletos) datos.total_neto_cent = totalCent;
      await rpc("editar_venta", { p_venta_id: v.id, p: datos });
      if (cambianBoletos) {
        await rpc("cambiar_boletos_venta", {
          p_venta_id: v.id, p_quitar: [...quitar], p_agregar: [...agregar], p_total_neto_cent: totalCent, p_motivo: null,
        });
      }
      onListo();
    } catch (e) { setError((e as Error).message); setGuardando(false); }
  }

  async function anular() {
    const motivo = window.prompt(`¿Por qué anulas la venta ${v.folio_interno}? Sus boletos vuelven a estar disponibles y sale de tus ventas. Queda en el historial.`);
    if (!motivo?.trim()) return;
    try { await rpc("anular_venta", { p_venta_id: v.id, p_motivo: motivo.trim() }); onListo(); }
    catch (e) { setError((e as Error).message); }
  }

  const zonasActuales = [...new Set(v.boletos.map(zona))];
  const zonasDisp = disponibles ? [...new Set(disponibles.map(zona))] : [];

  return (
    <div className="flex flex-col gap-2.5 rounded-xl bg-[#F4F3EF] p-2.5">
      <span className="text-[13px] font-semibold">Corregir venta {v.folio_interno}</span>

      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Total" id={`vt-${v.id}`}>
          <input id={`vt-${v.id}`} inputMode="decimal" className={`${claseInput} num font-semibold`} value={total} onChange={(e) => setTotal(e.target.value)} />
        </Campo>
        <Campo etiqueta="Fecha de venta" id={`vf-${v.id}`}>
          <input id={`vf-${v.id}`} type="date" className={`${claseInput} campo-fecha`} value={fecha} max={hoyMty()} onChange={(e) => setFecha(e.target.value)} />
        </Campo>
      </div>
      <Campo etiqueta={v.canal === "plataforma" ? "Orden de venta" : "Folio externo"} id={`vo-${v.id}`}>
        <input id={`vo-${v.id}`} className={claseInput} value={folio} onChange={(e) => setFolio(e.target.value)} />
      </Campo>

      {v.canal === "plataforma" ? (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-[#5C6066]">Comprador</span>
          <input aria-label="Nombre del comprador" placeholder="Nombre" className={claseInput} value={nombre} onChange={(e) => setNombre(e.target.value)} />
          <input aria-label="Correo del comprador" placeholder="Correo" type="email" inputMode="email" autoCapitalize="none" className={claseInput} value={correo} onChange={(e) => setCorreo(e.target.value)} />
          <input aria-label="Teléfono del comprador" placeholder="Teléfono" type="tel" inputMode="tel" className={claseInput} value={telefono} onChange={(e) => setTelefono(e.target.value)} />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Campo etiqueta="Cliente" id={`vc-${v.id}`}>
            <select id={`vc-${v.id}`} className={claseInput} value={contactoId} onChange={(e) => setContactoId(e.target.value)}>
              {contactos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </Campo>
          <Campo etiqueta="Saldo vence" id={`vv-${v.id}`}>
            <input id={`vv-${v.id}`} type="date" className={`${claseInput} campo-fecha`} value={vence} onChange={(e) => setVence(e.target.value)} />
          </Campo>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-[#5C6066]">Boletos de esta venta · toca para quitar</span>
        {zonasActuales.map((z) => (
          <div key={z} className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-xs text-[#5C6066]">{z}</span>
            {v.boletos.filter((b) => zona(b) === z).sort(porAsiento).map((b) => (
              <button key={b.boleto_id} type="button" onClick={() => alternar(quitar, setQuitar, b.boleto_id)} aria-pressed={quitar.has(b.boleto_id)}
                aria-label={`Asiento ${b.asiento ?? ""}${quitar.has(b.boleto_id) ? ", se quita" : ""}`}
                className={`min-h-9 min-w-9 rounded-lg px-2 text-[13px] font-semibold ${quitar.has(b.boleto_id) ? "bg-[#FDECEC] text-[#8A1C1C] line-through" : "bg-[#0B6B50] text-white"}`}>
                {b.asiento ?? "·"}
              </button>
            ))}
          </div>
        ))}
        {disponibles === null ? (
          <button type="button" onClick={verDisponibles} className="min-h-9 self-start text-xs font-semibold text-[#0B6B50]">+ Agregar o cambiar por otros boletos</button>
        ) : (
          <>
            <span className="mt-1 text-xs font-semibold text-[#5C6066]">Disponibles · toca para agregar</span>
            {disponibles.length === 0 && <span className="text-xs text-[#5C6066]">No hay boletos disponibles en esta función.</span>}
            {zonasDisp.map((z) => (
              <div key={z} className="flex flex-wrap items-center gap-1">
                <span className="mr-1 text-xs text-[#5C6066]">{z}</span>
                {disponibles.filter((b) => zona(b) === z).sort(porAsiento).map((b) => (
                  <button key={b.id} type="button" onClick={() => alternar(agregar, setAgregar, b.id)} aria-pressed={agregar.has(b.id)}
                    className={`min-h-9 min-w-9 rounded-lg px-2 text-[13px] font-semibold ${agregar.has(b.id) ? "bg-[#0B6B50] text-white" : b.estado === "apartado" ? "border border-dashed border-[#C2570C] bg-[#FFF4E8] text-[#8A3E06]" : "border border-[#DAD8D1] bg-white"}`}>
                    {b.asiento ?? "·"}
                  </button>
                ))}
              </div>
            ))}
          </>
        )}
        {cambianBoletos && (
          <Aviso tono="alerta">
            Quedan {quedan} {quedan === 1 ? "boleto" : "boletos"}. Ajusta el total si cambió el precio
            {precioPorBoleto != null && quedan > 0 ? ` (hoy serían ${formatoMXN(precioPorBoleto)} por boleto)` : ""}.
          </Aviso>
        )}
      </div>

      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCancelar} className="min-h-11 rounded-xl border border-[#DAD8D1] bg-white text-sm">Cancelar</button>
        <button type="button" onClick={guardar} disabled={guardando} className="min-h-11 rounded-xl bg-[#0B6B50] text-sm font-semibold text-white disabled:opacity-50">Guardar cambios</button>
      </div>
      <button type="button" onClick={anular} className="min-h-10 text-[13px] font-semibold text-[#8A1C1C]">Anular esta venta</button>
    </div>
  );
}
