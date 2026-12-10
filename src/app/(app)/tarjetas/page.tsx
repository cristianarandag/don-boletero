"use client";

import { useEffect, useState } from "react";
import { consulta, db } from "@/lib/datos";
import { diasHasta, fechaCorta, hoyMty } from "@/lib/fechas";
import { aCentavos, formatoMXN } from "@/lib/finanzas";
import { periodos, type Periodo } from "@/lib/tarjetas";
import { Aviso, Campo, Cargando, Monto, Pantalla, Tarjeta, claseInput } from "@/components/ui";

type TarjetaFila = { id: string; banco: string; alias: string; ultimos_4: string; dia_corte: number | null; dia_limite: number | null; limite_cent: number | null };
type CompraT = { tarjeta_id: string; fecha_real: string; costo_total_cent: number; gastos_directos_cent: number };
type Pago = { tarjeta_id: string; fecha_corte: string; monto_cent: number; pagado_en: string };

const corta = (f: string) => fechaCorta(`${f}T12:00:00Z`);

export default function Tarjetas() {
  const [tarjetas, setTarjetas] = useState<TarjetaFila[] | null>(null);
  const [compras, setCompras] = useState<CompraT[]>([]);
  const [pagos, setPagos] = useState<Pago[]>([]);
  const [editando, setEditando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    (async () => {
      try {
        setTarjetas(await consulta(db().from("tarjetas").select("id, banco, alias, ultimos_4, dia_corte, dia_limite, limite_cent").order("alias")) as TarjetaFila[]);
        setCompras(await consulta(db().from("compras").select("tarjeta_id, fecha_real, costo_total_cent, gastos_directos_cent")
          .not("tarjeta_id", "is", null).eq("estado", "confirmada")) as CompraT[]);
        setPagos(await consulta(db().from("tarjeta_pagos").select("tarjeta_id, fecha_corte, monto_cent, pagado_en")) as Pago[]);
      } catch (e) { setError((e as Error).message); }
    })();
  }, [version]);

  async function marcarPagado(t: TarjetaFila, p: Periodo) {
    const texto = window.prompt(`¿Cuánto pagaste de la ${t.alias} (corte ${corta(p.corte)})? Compras del periodo: ${formatoMXN(p.totalCent)}. El pago no cuenta como gasto: esas compras ya están en tu inversión.`, (p.totalCent / 100).toFixed(2));
    if (texto === null) return;
    try {
      await consulta(db().from("tarjeta_pagos").insert({ tarjeta_id: t.id, fecha_corte: p.corte, monto_cent: aCentavos(texto), pagado_en: hoyMty() }).select("id"));
      setVersion((v) => v + 1);
    } catch (e) { setError((e as Error).message); }
  }

  async function nueva() {
    const alias = window.prompt("Alias de la tarjeta (ej. BBVA oro)");
    if (!alias?.trim()) return;
    const banco = window.prompt("Banco") ?? "";
    const ultimos = window.prompt("Últimos 4 dígitos") ?? "";
    if (!/^\d{4}$/.test(ultimos)) { setError("Los últimos 4 dígitos deben ser 4 números."); return; }
    try {
      const t = await consulta(db().from("tarjetas").insert({ alias: alias.trim(), banco: banco.trim() || alias.trim(), ultimos_4: ultimos }).select("id").single()) as { id: string };
      setEditando(t.id); setVersion((v) => v + 1);
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <Pantalla titulo="Tarjetas" cerrarA="/mas">
      <Aviso>Pagar la tarjeta no es un gasto: cada compra ya cuenta en tu inversión el día que la hiciste. Aquí solo llevas el control de qué debes y cuándo.</Aviso>
      {error && <Aviso tono="error">{error}</Aviso>}
      {!tarjetas && !error && <Cargando />}
      {tarjetas?.length === 0 && <Aviso>No tienes tarjetas registradas.</Aviso>}
      {tarjetas?.map((t) => {
        const suyas = compras.filter((c) => c.tarjeta_id === t.id).map((c) => ({ fecha_real: c.fecha_real, total_cent: c.costo_total_cent + c.gastos_directos_cent }));
        const ps = periodos(suyas, t.dia_corte, t.dia_limite);
        const pagadoDe = (p: Periodo) => pagos.find((x) => x.tarjeta_id === t.id && x.fecha_corte === p.corte);
        const pendienteCent = ps.filter((p) => !pagadoDe(p)).reduce((s, p) => s + p.totalCent, 0);
        return (
          <Tarjeta key={t.id} className="flex flex-col gap-2.5">
            <div className="flex items-start justify-between gap-2">
              <span className="flex flex-col gap-0.5">
                <span className="text-[15px] font-semibold">{t.alias} ·· {t.ultimos_4}</span>
                <span className="text-xs text-[#5C6066]">
                  {t.banco}{t.dia_corte ? ` · corte día ${t.dia_corte}` : " · sin día de corte"}{t.dia_limite ? ` · paga día ${t.dia_limite}` : ""}
                </span>
              </span>
              <span className="flex flex-col items-end gap-0.5 text-xs text-[#5C6066]">
                <span>Por pagar</span>
                <Monto cent={pendienteCent} className="text-sm font-bold text-[#16181B]" />
              </span>
            </div>
            {t.limite_cent ? (
              <div className="flex flex-col gap-1">
                <div className="h-2 overflow-hidden rounded-full bg-[#EEECE6]" aria-hidden="true">
                  <div className={pendienteCent > t.limite_cent * 0.8 ? "h-full bg-[#C2570C]" : "h-full bg-[#0B6B50]"} style={{ width: `${Math.min(100, (pendienteCent / t.limite_cent) * 100)}%` }} />
                </div>
                <span className="text-[11px] text-[#5C6066]">Usado <Monto cent={pendienteCent} /> de <Monto cent={t.limite_cent} /></span>
              </div>
            ) : null}

            {!t.dia_corte && <Aviso tono="alerta">Configura el día de corte y de pago para calcular tus fechas.</Aviso>}
            {ps.slice(0, 4).map((p) => {
              const pagado = pagadoDe(p);
              const abierto = p.corte >= hoyMty();
              const dias = p.pago ? diasHasta(`${p.pago}T12:00:00`) : null;
              return (
                <div key={p.corte} className="flex items-center justify-between gap-2 border-t border-[#EEECE6] pt-2">
                  <span className="flex flex-col gap-0.5">
                    <span className="text-[13px] font-semibold">Corte {corta(p.corte)}{abierto ? " · en curso" : ""}</span>
                    <span className="text-xs text-[#5C6066]">
                      {p.compras} {p.compras === 1 ? "compra" : "compras"}{p.pago ? ` · paga a más tardar ${corta(p.pago)}` : ""}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <Monto cent={p.totalCent} className="text-sm font-semibold" />
                    {pagado ? (
                      <span className="rounded-md bg-[#E6F4EE] px-1.5 py-0.5 text-[11px] font-semibold text-[#084D3A]">Pagado {corta(pagado.pagado_en)}</span>
                    ) : abierto ? (
                      <span className="text-[11px] text-[#5C6066]">Aún no corta</span>
                    ) : (
                      <button onClick={() => marcarPagado(t, p)} className={`rounded-md px-2 py-1 text-[11px] font-semibold ${dias != null && dias < 0 ? "bg-[#FDECEC] text-[#8A1C1C]" : dias != null && dias <= 7 ? "bg-[#FFF4E8] text-[#8A3E06]" : "bg-[#EEECE6] text-[#16181B]"}`}>
                        {dias != null && dias < 0 ? "Vencido · marcar pagado" : dias != null ? `Vence en ${dias} d · marcar pagado` : "Marcar pagado"}
                      </button>
                    )}
                  </span>
                </div>
              );
            })}

            {editando === t.id ? <EditarTarjeta t={t} onListo={() => { setEditando(null); setVersion((v) => v + 1); }} onCancelar={() => setEditando(null)} />
              : <button onClick={() => setEditando(t.id)} className="min-h-9 self-start text-xs font-semibold text-[#0B6B50]">Editar corte, pago y límite</button>}
          </Tarjeta>
        );
      })}
      <button onClick={nueva} className="min-h-12 rounded-2xl border border-[#DAD8D1] bg-white text-[15px] font-semibold">+ Agregar tarjeta</button>
    </Pantalla>
  );
}

function EditarTarjeta({ t, onListo, onCancelar }: { t: TarjetaFila; onListo: () => void; onCancelar: () => void }) {
  const [alias, setAlias] = useState(t.alias);
  const [corte, setCorte] = useState(t.dia_corte?.toString() ?? "");
  const [limite, setLimite] = useState(t.dia_limite?.toString() ?? "");
  const [credito, setCredito] = useState(t.limite_cent ? (t.limite_cent / 100).toFixed(2) : "");
  const [error, setError] = useState<string | null>(null);
  async function guardar() {
    const dc = corte ? Number(corte) : null, dl = limite ? Number(limite) : null;
    if ((dc != null && (dc < 1 || dc > 31)) || (dl != null && (dl < 1 || dl > 31))) { setError("Los días van del 1 al 31."); return; }
    let lc: number | null = null;
    try { lc = credito.trim() ? aCentavos(credito) : null; } catch { setError("Revisa el límite de crédito."); return; }
    try {
      await consulta(db().from("tarjetas").update({ alias: alias.trim() || t.alias, dia_corte: dc, dia_limite: dl, limite_cent: lc }).eq("id", t.id).select("id"));
      onListo();
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-[#F4F3EF] p-2.5">
      <Campo etiqueta="Alias" id={`ta-${t.id}`}><input id={`ta-${t.id}`} className={claseInput} value={alias} onChange={(e) => setAlias(e.target.value)} /></Campo>
      <div className="grid grid-cols-3 gap-2">
        <Campo etiqueta="Día de corte" id={`tc-${t.id}`}><input id={`tc-${t.id}`} inputMode="numeric" className={claseInput} value={corte} onChange={(e) => setCorte(e.target.value.replace(/\D/g, ""))} /></Campo>
        <Campo etiqueta="Día de pago" id={`tp-${t.id}`}><input id={`tp-${t.id}`} inputMode="numeric" className={claseInput} value={limite} onChange={(e) => setLimite(e.target.value.replace(/\D/g, ""))} /></Campo>
        <Campo etiqueta="Límite" id={`tl-${t.id}`}><input id={`tl-${t.id}`} inputMode="decimal" placeholder="Opcional" className={claseInput} value={credito} onChange={(e) => setCredito(e.target.value)} /></Campo>
      </div>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="grid grid-cols-2 gap-2">
        <button onClick={onCancelar} className="min-h-11 rounded-xl border border-[#DAD8D1] bg-white text-sm">Cancelar</button>
        <button onClick={guardar} className="min-h-11 rounded-xl bg-[#0B6B50] text-sm font-semibold text-white">Guardar</button>
      </div>
    </div>
  );
}
