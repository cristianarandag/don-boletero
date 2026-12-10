"use client";

import { useEffect, useState } from "react";
import { consulta, db, rpc } from "@/lib/datos";
import { hoyMty } from "@/lib/fechas";
import { aCentavos, formatoMXN } from "@/lib/finanzas";
import { Aviso, Campo, claseInput } from "./ui";

type Compra = {
  folio_interno: string; folio_externo: string | null; cuenta_id: string | null; tarjeta_id: string | null;
  fecha_real: string; costo_total_cent: number; gastos_directos_cent: number; notas: string | null; plataforma_id: string | null;
};
type Cuenta = { id: string; identificador: string | null; correos: { email: string } | null };
type Tarjeta = { id: string; alias: string; ultimos_4: string };

const aTexto = (cent: number) => (cent / 100).toFixed(2);

/** Panel para corregir una compra: orden, cuenta, tarjeta, fecha, costo y notas; o anularla. */
export function EditarCompra({ compraId, onListo, onCancelar }: { compraId: string; onListo: () => void; onCancelar: () => void }) {
  const [c, setC] = useState<Compra | null>(null);
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [tarjetas, setTarjetas] = useState<Tarjeta[]>([]);
  const [folio, setFolio] = useState("");
  const [cuentaId, setCuentaId] = useState("");
  const [tarjetaId, setTarjetaId] = useState("");
  const [fecha, setFecha] = useState("");
  const [costo, setCosto] = useState("");
  const [gastos, setGastos] = useState("");
  const [notas, setNotas] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const compra = await consulta(db().from("compras")
          .select("folio_interno, folio_externo, cuenta_id, tarjeta_id, fecha_real, costo_total_cent, gastos_directos_cent, notas, plataforma_id")
          .eq("id", compraId).single()) as Compra;
        setC(compra);
        setFolio(compra.folio_externo ?? ""); setCuentaId(compra.cuenta_id ?? ""); setTarjetaId(compra.tarjeta_id ?? "");
        setFecha(compra.fecha_real); setCosto(aTexto(compra.costo_total_cent)); setGastos(aTexto(compra.gastos_directos_cent));
        setNotas(compra.notas ?? "");
        if (compra.plataforma_id) {
          setCuentas(await consulta(db().from("cuentas_plataforma").select("id, identificador, correos(email)")
            .eq("plataforma_id", compra.plataforma_id).order("creado_en")) as unknown as Cuenta[]);
        }
        setTarjetas(await consulta(db().from("tarjetas").select("id, alias, ultimos_4").order("alias")) as Tarjeta[]);
      } catch (e) { setError((e as Error).message); }
    })();
  }, [compraId]);

  async function guardar() {
    if (!c) return;
    setError(null);
    let costoCent: number, gastosCent: number;
    try { costoCent = aCentavos(costo); gastosCent = gastos.trim() ? aCentavos(gastos) : 0; }
    catch { setError("Revisa el costo y los gastos."); return; }
    const cambioCosto = costoCent !== c.costo_total_cent || gastosCent !== c.gastos_directos_cent;
    if (cambioCosto && !window.confirm(
      `El costo total pasa de ${formatoMXN(c.costo_total_cent + c.gastos_directos_cent)} a ${formatoMXN(costoCent + gastosCent)}. ` +
      "Se vuelve a repartir entre sus boletos y queda registrado el ajuste. ¿Continuar?")) return;
    setGuardando(true);
    try {
      await rpc("editar_compra", {
        p_compra_id: compraId,
        p: {
          folio_externo: folio, cuenta_id: cuentaId || null, tarjeta_id: tarjetaId || null,
          fecha_real: fecha, notas, costo_total_cent: costoCent, gastos_directos_cent: gastosCent,
        },
      });
      onListo();
    } catch (e) { setError((e as Error).message); setGuardando(false); }
  }

  async function anular() {
    if (!c) return;
    const motivo = window.prompt(`¿Por qué anulas la compra ${c.folio_interno}? Sale de la inversión y sus boletos pasan a cancelados. Queda en el historial.`);
    if (!motivo?.trim()) return;
    try { await rpc("anular_compra", { p_compra_id: compraId, p_motivo: motivo.trim() }); onListo(); }
    catch (e) { setError((e as Error).message); }
  }

  if (!c) return error ? <Aviso tono="error">{error}</Aviso> : null;

  return (
    <div className="flex flex-col gap-2.5 rounded-xl bg-[#F4F3EF] p-2.5">
      <span className="text-[13px] font-semibold">Corregir compra {c.folio_interno}</span>
      <Campo etiqueta="Orden / folio externo" id={`f-${compraId}`}>
        <input id={`f-${compraId}`} className={claseInput} value={folio} onChange={(e) => setFolio(e.target.value)} placeholder="Ej. 40-45406/MXC" autoCapitalize="characters" />
      </Campo>
      {c.plataforma_id && (
        <Campo etiqueta="Cuenta (correo)" id={`c-${compraId}`}>
          <select id={`c-${compraId}`} className={claseInput} value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
            <option value="">Sin cuenta</option>
            {cuentas.map((x) => <option key={x.id} value={x.id}>{x.correos?.email ?? x.identificador ?? "Cuenta"}</option>)}
          </select>
        </Campo>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Tarjeta" id={`t-${compraId}`}>
          <select id={`t-${compraId}`} className={claseInput} value={tarjetaId} onChange={(e) => setTarjetaId(e.target.value)}>
            <option value="">Sin tarjeta</option>
            {tarjetas.map((t) => <option key={t.id} value={t.id}>{t.alias} ·· {t.ultimos_4}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Fecha real" id={`d-${compraId}`}>
          <input id={`d-${compraId}`} type="date" className={`${claseInput} campo-fecha`} value={fecha} max={hoyMty()} onChange={(e) => setFecha(e.target.value)} />
        </Campo>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Costo total" id={`k-${compraId}`}>
          <input id={`k-${compraId}`} inputMode="decimal" className={`${claseInput} num`} value={costo} onChange={(e) => setCosto(e.target.value)} />
        </Campo>
        <Campo etiqueta="Gastos directos" id={`g-${compraId}`}>
          <input id={`g-${compraId}`} inputMode="decimal" className={`${claseInput} num`} value={gastos} onChange={(e) => setGastos(e.target.value)} />
        </Campo>
      </div>
      <Campo etiqueta="Notas" id={`n-${compraId}`}>
        <input id={`n-${compraId}`} className={claseInput} value={notas} onChange={(e) => setNotas(e.target.value)} />
      </Campo>
      <span className="text-[11px] text-[#5C6066]">Sección, fila y asientos no se editan aquí: si están mal, anula la compra y vuelve a capturarla.</span>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCancelar} className="min-h-11 rounded-xl border border-[#DAD8D1] bg-white text-sm">Cancelar</button>
        <button type="button" onClick={guardar} disabled={guardando} className="min-h-11 rounded-xl bg-[#0B6B50] text-sm font-semibold text-white disabled:opacity-50">Guardar cambios</button>
      </div>
      <button type="button" onClick={anular} className="min-h-10 text-[13px] font-semibold text-[#8A1C1C]">Anular esta compra</button>
    </div>
  );
}
