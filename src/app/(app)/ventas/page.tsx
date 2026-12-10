"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { consulta, db, rpc } from "@/lib/datos";
import { diasHasta, fechaCorta, fechaHoraCorta, hoyMty } from "@/lib/fechas";
import { aCentavos } from "@/lib/finanzas";
import { Aviso, Cargando, Monto, Pantalla, Tarjeta } from "@/components/ui";

type Pestaña = "entregar" | "cobrar" | "apartados" | "conseguir";

type VentaDetalle = {
  id: string; folio_interno: string; folio_externo: string | null; total_neto_cent: number; fecha_real: string;
  comprador_nombre: string | null; comprador_correo: string | null; comprador_telefono: string | null;
  contactos: { nombre: string } | null; plataformas: { nombre: string } | null;
  funciones: { id: string; fecha_hora: string; eventos: { nombre: string } };
  venta_boletos: { boleto_id: string; entregado: boolean; activo: boolean; boletos: { seccion: string | null; fila: string | null; asiento: string | null } }[];
};

const SELECT_VENTA = "id, folio_interno, folio_externo, comprador_nombre, comprador_correo, comprador_telefono, total_neto_cent, fecha_real, contactos(nombre), plataformas(nombre), funciones(id, fecha_hora, eventos(nombre)), venta_boletos(boleto_id, entregado, activo, boletos(seccion, fila, asiento))";

export default function Ventas() {
  const [tab, setTab] = useState<Pestaña>("entregar");
  const [conteos, setConteos] = useState<Record<Pestaña, number>>({ entregar: 0, cobrar: 0, apartados: 0, conseguir: 0 });
  const [version, setVersion] = useState(0);
  const recargar = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab") as Pestaña | null;
    if (t) setTab(t);
  }, []);

  useEffect(() => {
    (async () => {
      const [e, c, a, p] = await Promise.all([
        db().from("v_por_entregar").select("venta_id", { count: "exact", head: true }),
        db().from("v_cuentas_por_cobrar").select("venta_id", { count: "exact", head: true }),
        db().from("apartados").select("id", { count: "exact", head: true }).in("estado", ["activo", "en_revision"]),
        db().from("v_por_conseguir").select("compromiso_id", { count: "exact", head: true }),
      ]);
      setConteos({ entregar: e.count ?? 0, cobrar: c.count ?? 0, apartados: a.count ?? 0, conseguir: p.count ?? 0 });
    })();
  }, [version]);

  const pestañas: { id: Pestaña; texto: string }[] = [
    { id: "entregar", texto: "Por entregar" }, { id: "cobrar", texto: "Por cobrar" },
    { id: "apartados", texto: "Apartados" }, { id: "conseguir", texto: "Por conseguir" },
  ];

  return (
    <Pantalla titulo="Ventas">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist">
        {pestañas.map((p) => (
          <button key={p.id} role="tab" aria-selected={tab === p.id} onClick={() => setTab(p.id)}
            className={`min-h-10 shrink-0 rounded-full px-3.5 text-sm ${tab === p.id ? "bg-[#16181B] font-semibold text-white" : "border border-[#DAD8D1] bg-white"}`}>
            {p.texto} · {conteos[p.id]}
          </button>
        ))}
      </div>
      {tab === "entregar" && <PorEntregar version={version} recargar={recargar} />}
      {tab === "cobrar" && <PorCobrar version={version} recargar={recargar} />}
      {tab === "apartados" && <Apartados version={version} recargar={recargar} />}
      {tab === "conseguir" && <PorConseguir version={version} recargar={recargar} />}
    </Pantalla>
  );
}

/** Cliente directo, o plataforma con su orden y el comprador (nombre y correo o teléfono). */
function quien(v: VentaDetalle) {
  if (v.contactos) return v.contactos.nombre;
  return [v.plataformas?.nombre, v.folio_externo && `orden ${v.folio_externo}`, v.comprador_nombre,
    v.comprador_telefono ?? v.comprador_correo].filter(Boolean).join(" · ");
}

function lugar(b: { seccion: string | null; fila: string | null; asiento: string | null }) {
  return [b.seccion, b.fila && `fila ${b.fila}`, b.asiento && `asiento ${b.asiento}`].filter(Boolean).join(" · ") || "General";
}

function useCarga<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setDatos(null); fn().then(setDatos).catch((e) => setError(e.message)); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return { datos, error, setError };
}

function PorEntregar({ version, recargar }: { version: number; recargar: () => void }) {
  const { datos, error, setError } = useCarga(async () => {
    const ids = (await consulta(db().from("v_por_entregar").select("venta_id, fecha_evento").order("fecha_evento"))).map((r) => r.venta_id);
    if (ids.length === 0) return [];
    const ventas = await consulta(db().from("ventas").select(SELECT_VENTA).in("id", ids)) as unknown as VentaDetalle[];
    return ventas.sort((a, b) => a.funciones.fecha_hora.localeCompare(b.funciones.fecha_hora));
  }, [version]);
  const [parcial, setParcial] = useState<{ venta: string; ids: Set<string> } | null>(null);

  async function marcar(ventaId: string, ids?: string[]) {
    try { await rpc("marcar_entrega", { p_venta_id: ventaId, p_boleto_ids: ids ?? null }); setParcial(null); recargar(); }
    catch (e) { setError((e as Error).message); }
  }

  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!datos) return <Cargando />;
  if (datos.length === 0) return <Aviso>No hay ventas pendientes de entrega.</Aviso>;
  return (
    <>
      <span className="text-xs text-[#5C6066]">Ordenadas por fecha del evento, la más próxima primero.</span>
      {datos.map((v) => {
        const activos = v.venta_boletos.filter((b) => b.activo);
        const faltan = activos.filter((b) => !b.entregado);
        const dias = diasHasta(v.funciones.fecha_hora);
        return (
          <Tarjeta key={v.id} className="flex flex-col gap-2.5">
            <div className="flex items-start justify-between gap-2">
              <span className="flex flex-col gap-0.5">
                <span className="text-[15px] font-semibold">{v.funciones.eventos.nombre}</span>
                <span className="text-xs text-[#5C6066]">{faltan.length} de {activos.length} por entregar · {v.folio_interno}</span>
              </span>
              <span className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold ${dias <= 3 ? "bg-[#FFF4E8] text-[#8A3E06]" : "bg-[#EEECE6] text-[#5C6066]"}`}>
                {dias < 0 ? "Evento pasado" : dias === 0 ? "Evento hoy" : `Evento en ${dias} ${dias === 1 ? "día" : "días"}`}
              </span>
            </div>
            <div className="flex justify-between text-xs text-[#5C6066]"><span>{quien(v)} · {fechaCorta(`${v.fecha_real}T12:00:00Z`)}</span><Monto cent={v.total_neto_cent} /></div>
            {parcial?.venta === v.id && (
              <div className="flex flex-col gap-1">
                {faltan.map((b) => (
                  <label key={b.boleto_id} className="flex min-h-10 items-center gap-2.5 text-sm">
                    <input type="checkbox" className="h-5 w-5" checked={parcial.ids.has(b.boleto_id)} onChange={() => {
                      const ids = new Set(parcial.ids); if (ids.has(b.boleto_id)) ids.delete(b.boleto_id); else ids.add(b.boleto_id);
                      setParcial({ venta: v.id, ids });
                    }} />
                    {lugar(b.boletos)}
                  </label>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              {parcial?.venta === v.id ? (
                <>
                  <button onClick={() => marcar(v.id, [...parcial.ids])} disabled={parcial.ids.size === 0} className="min-h-11 rounded-[10px] bg-[#0B6B50] text-sm font-semibold text-white disabled:opacity-40">Entregar {parcial.ids.size}</button>
                  <button onClick={() => setParcial(null)} className="min-h-11 rounded-[10px] border border-[#DAD8D1] text-sm">Cancelar</button>
                </>
              ) : (
                <>
                  <button onClick={() => marcar(v.id)} className="min-h-11 rounded-[10px] bg-[#0B6B50] text-sm font-semibold text-white">{faltan.length < activos.length ? `Entregar los ${faltan.length} restantes` : "Marcar entregados"}</button>
                  <button onClick={() => setParcial({ venta: v.id, ids: new Set() })} className="min-h-11 rounded-[10px] border border-[#DAD8D1] text-sm">Entrega parcial</button>
                </>
              )}
            </div>
          </Tarjeta>
        );
      })}
    </>
  );
}

function PorCobrar({ version, recargar }: { version: number; recargar: () => void }) {
  const { datos, error, setError } = useCarga(async () => {
    const filas = await consulta(db().from("v_cuentas_por_cobrar").select("venta_id, folio_interno, total_neto_cent, cobrado_cent, saldo_cent, vence_cobro, dias_atraso"));
    if (filas.length === 0) return [];
    const ventas = await consulta(db().from("ventas").select(SELECT_VENTA).in("id", filas.map((f) => f.venta_id))) as unknown as VentaDetalle[];
    const porId = new Map(ventas.map((v) => [v.id, v]));
    return filas.map((f) => ({ ...f, venta: porId.get(f.venta_id)! })).sort((a, b) => (b.dias_atraso ?? 0) - (a.dias_atraso ?? 0));
  }, [version]);

  async function abonar(ventaId: string, saldo: number) {
    const texto = window.prompt(`¿Cuánto te pagaron? Saldo: $${(saldo / 100).toLocaleString("es-MX")}`);
    if (!texto) return;
    try { await rpc("registrar_pago", { p_venta_id: ventaId, p_monto_cent: aCentavos(texto), p_fecha: hoyMty() }); recargar(); }
    catch (e) { setError((e as Error).message); }
  }

  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!datos) return <Cargando />;
  if (datos.length === 0) return <Aviso>No hay saldos pendientes de cobro.</Aviso>;
  return (
    <>
      <span className="text-xs text-[#5C6066]">Total por cobrar: <Monto cent={datos.reduce((s, d) => s + d.saldo_cent, 0)} className="font-semibold text-[#16181B]" /></span>
      {datos.map((d) => (
        <Tarjeta key={d.venta_id} className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-2">
            <span className="flex flex-col gap-0.5">
              <span className="text-[15px] font-semibold">{quien(d.venta)}</span>
              <span className="text-xs text-[#5C6066]">{d.venta.funciones.eventos.nombre} · {d.folio_interno}</span>
            </span>
            {(d.dias_atraso ?? 0) > 0 && <span className="rounded-md bg-[#FDECEC] px-2 py-1 text-[11px] font-semibold text-[#8A1C1C]">{d.dias_atraso} días de atraso</span>}
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs text-[#5C6066]">
            <span className="flex flex-col">Total<Monto cent={d.total_neto_cent} className="text-sm font-semibold text-[#16181B]" /></span>
            <span className="flex flex-col">Cobrado<Monto cent={d.cobrado_cent} className="text-sm font-semibold text-[#16181B]" /></span>
            <span className="flex flex-col">Saldo<Monto cent={d.saldo_cent} className="text-sm font-bold text-[#16181B]" /></span>
          </div>
          {d.vence_cobro && <span className="text-xs text-[#5C6066]">Vence el {fechaCorta(`${d.vence_cobro}T12:00:00Z`)}</span>}
          <button onClick={() => abonar(d.venta_id, d.saldo_cent)} className="min-h-11 rounded-[10px] bg-[#0B6B50] text-sm font-semibold text-white">Registrar pago</button>
        </Tarjeta>
      ))}
    </>
  );
}

type Apartado = {
  id: string; estado: "activo" | "en_revision"; vence_en: string | null; contactos: { nombre: string } | null;
  boletos: { seccion: string | null; fila: string | null; asiento: string | null; funciones: { fecha_hora: string; eventos: { nombre: string } } };
};

function Apartados({ version, recargar }: { version: number; recargar: () => void }) {
  const { datos, error, setError } = useCarga(async () => {
    await rpc("revisar_apartados").catch(() => 0);
    return await consulta(db().from("apartados")
      .select("id, estado, vence_en, contactos(nombre), boletos(seccion, fila, asiento, funciones(fecha_hora, eventos(nombre)))")
      .in("estado", ["activo", "en_revision"]).order("vence_en", { nullsFirst: false })) as unknown as Apartado[];
  }, [version]);

  async function accion(fn: string, args: Record<string, unknown>) {
    try { await rpc(fn, args); recargar(); } catch (e) { setError((e as Error).message); }
  }

  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!datos) return <Cargando />;
  if (datos.length === 0) return <Aviso>No hay apartados vigentes.</Aviso>;
  return (
    <>
      <span className="text-xs text-[#5C6066]">Al vencer pasan a revisión; ninguno se libera solo.</span>
      {datos.map((a) => (
        <Tarjeta key={a.id} className={`flex flex-col gap-2 ${a.estado === "en_revision" ? "ring-2 ring-[#C2570C]" : ""}`}>
          <div className="flex items-start justify-between gap-2">
            <span className="flex flex-col gap-0.5">
              <span className="text-[15px] font-semibold">{a.boletos.funciones.eventos.nombre}</span>
              <span className="text-xs text-[#5C6066]">{lugar(a.boletos)}{a.contactos ? ` · ${a.contactos.nombre}` : ""}</span>
            </span>
            <span className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold ${a.estado === "en_revision" ? "bg-[#FFF4E8] text-[#8A3E06]" : "bg-[#EEECE6] text-[#5C6066]"}`}>
              {a.estado === "en_revision" ? "Vencido · revisar" : a.vence_en ? `Vence ${fechaHoraCorta(a.vence_en)}` : "Sin límite"}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Link href="/venta" className="flex min-h-11 items-center justify-center rounded-[10px] bg-[#0B6B50] text-sm font-semibold text-white">Vender</Link>
            <button onClick={() => accion("extender_apartado", { p_apartado_id: a.id, p_minutos: 30 })} className="min-h-11 rounded-[10px] border border-[#DAD8D1] text-sm">+30 min</button>
            <button onClick={() => accion("liberar_apartado", { p_apartado_id: a.id })} className="min-h-11 rounded-[10px] border border-[#DAD8D1] text-sm">Liberar</button>
          </div>
        </Tarjeta>
      ))}
      <span className="text-xs text-[#5C6066]">Para vender un apartado, elige el evento en Nueva venta y toca el asiento naranja en el mapa.</span>
    </>
  );
}

type Compromiso = { venta_id: string; folio_interno: string; funcion_id: string; compromiso_id: string; zona: string; cantidad: number; asignados: number; faltan: number; precio_unitario_cent: number; monto_pendiente_cent: number; fecha_compromiso: string | null };
type Disponible = { id: string; seccion: string | null; fila: string | null; asiento: string | null; costo_cent: number };

function PorConseguir({ version, recargar }: { version: number; recargar: () => void }) {
  const { datos, error, setError } = useCarga(async () => {
    const filas = await consulta(db().from("v_por_conseguir").select("*")) as Compromiso[];
    if (filas.length === 0) return [];
    const ventas = await consulta(db().from("ventas").select(SELECT_VENTA).in("id", filas.map((f) => f.venta_id))) as unknown as VentaDetalle[];
    const porId = new Map(ventas.map((v) => [v.id, v]));
    return filas.map((f) => ({ ...f, venta: porId.get(f.venta_id)! }));
  }, [version]);
  const [asignando, setAsignando] = useState<{ compromiso: Compromiso; disponibles: Disponible[]; elegidos: Set<string> } | null>(null);

  async function abrir(c: Compromiso) {
    const disponibles = await consulta(db().from("boletos").select("id, seccion, fila, asiento, costo_cent")
      .eq("funcion_id", c.funcion_id).eq("estado", "disponible").order("seccion").order("fila")) as Disponible[];
    setAsignando({ compromiso: c, disponibles, elegidos: new Set() });
  }

  async function asignar() {
    if (!asignando) return;
    try {
      await rpc("asignar_boletos", { p_compromiso_id: asignando.compromiso.compromiso_id, p_boleto_ids: [...asignando.elegidos] });
      setAsignando(null); recargar();
    } catch (e) { setError((e as Error).message); }
  }

  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!datos) return <Cargando />;
  if (datos.length === 0) return <Aviso>No hay ventas pendientes por conseguir.</Aviso>;
  return (
    <>
      <Aviso tono="alerta">Estas ventas todavía no suman al resultado: falta comprar y asignar los boletos.</Aviso>
      {datos.map((d) => (
        <Tarjeta key={d.compromiso_id} className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-2">
            <span className="flex flex-col gap-0.5">
              <span className="text-[15px] font-semibold">{d.venta.funciones.eventos.nombre}</span>
              <span className="text-xs text-[#5C6066]">{d.zona} · faltan {d.faltan} de {d.cantidad} · {quien(d.venta)}</span>
            </span>
            {d.fecha_compromiso && <span className="whitespace-nowrap rounded-md bg-[#EEECE6] px-2 py-1 text-[11px] font-semibold text-[#5C6066]">Entregar {fechaCorta(`${d.fecha_compromiso}T12:00:00Z`)}</span>}
          </div>
          <span className="text-xs text-[#5C6066]">Meta de compra: hasta <Monto cent={d.precio_unitario_cent} className="font-semibold text-[#16181B]" /> por boleto para no perder.</span>
          {asignando?.compromiso.compromiso_id === d.compromiso_id ? (
            <div className="flex flex-col gap-1.5">
              {asignando.disponibles.length === 0 && <Aviso>No hay boletos disponibles en esta función. Registra primero la compra.</Aviso>}
              {asignando.disponibles.map((b) => (
                <label key={b.id} className="flex min-h-10 items-center gap-2.5 text-sm">
                  <input type="checkbox" className="h-5 w-5" checked={asignando.elegidos.has(b.id)}
                    disabled={!asignando.elegidos.has(b.id) && asignando.elegidos.size >= d.faltan}
                    onChange={() => {
                      const e = new Set(asignando.elegidos); if (e.has(b.id)) e.delete(b.id); else e.add(b.id);
                      setAsignando({ ...asignando, elegidos: e });
                    }} />
                  <span className="flex-1">{lugar(b)}</span>
                  <Monto cent={b.costo_cent} className="text-xs text-[#5C6066]" />
                </label>
              ))}
              <div className="grid grid-cols-2 gap-2">
                <button onClick={asignar} disabled={asignando.elegidos.size === 0} className="min-h-11 rounded-[10px] bg-[#0B6B50] text-sm font-semibold text-white disabled:opacity-40">Asignar {asignando.elegidos.size}</button>
                <button onClick={() => setAsignando(null)} className="min-h-11 rounded-[10px] border border-[#DAD8D1] text-sm">Cancelar</button>
              </div>
            </div>
          ) : (
            <button onClick={() => abrir(d)} className="min-h-11 rounded-[10px] bg-[#0B6B50] text-sm font-semibold text-white">Asignar boletos</button>
          )}
        </Tarjeta>
      ))}
    </>
  );
}
