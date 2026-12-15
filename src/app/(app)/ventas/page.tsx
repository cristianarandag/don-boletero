"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { consulta, db, rpc } from "@/lib/datos";
import { diasHasta, fechaCorta, fechaHoraCorta, hoyMty } from "@/lib/fechas";
import { aCentavos, formatoMXN } from "@/lib/finanzas";
import { Aviso, Cargando, Monto, Pantalla, Tarjeta, claseInput } from "@/components/ui";
import { EditarVenta } from "@/components/EditarVenta";
import { useRol } from "@/lib/rol";

type Pestaña = "entregar" | "entregadas" | "cobrar" | "apartados" | "conseguir" | "todas";

type CompraOrigen = {
  id: string; folio_interno: string; folio_externo: string | null;
  plataformas: { nombre: string } | null; contactos: { nombre: string } | null;
  cuentas_plataforma: { identificador: string | null; correos: { email: string } | null } | null;
};

type VentaBoleto = {
  boleto_id: string; entregado: boolean; entregado_en: string | null; activo: boolean; precio_asignado_cent: number;
  boletos: { seccion: string | null; fila: string | null; asiento: string | null; costo_cent: number; compras: CompraOrigen };
};

type VentaDetalle = {
  id: string; folio_interno: string; folio_externo: string | null; total_neto_cent: number; fecha_real: string;
  canal: "directa" | "plataforma"; estado: string; estado_entrega: string;
  contacto_id: string | null; vence_cobro: string | null;
  comprador_nombre: string | null; comprador_correo: string | null; comprador_telefono: string | null;
  contactos: { nombre: string; telefono: string | null } | null; plataformas: { nombre: string } | null;
  funciones: { id: string; fecha_hora: string; eventos: { nombre: string }; };
  venta_boletos: VentaBoleto[];
  pagos: { monto_cent: number; anulado: boolean; fecha: string }[];
};

const SELECT_VENTA =
  "id, folio_interno, folio_externo, canal, estado, estado_entrega, contacto_id, vence_cobro, comprador_nombre, comprador_correo, comprador_telefono, total_neto_cent, fecha_real, " +
  "contactos(nombre, telefono), plataformas(nombre), funciones(id, fecha_hora, eventos(nombre)), pagos(monto_cent, anulado, fecha), " +
  "venta_boletos(boleto_id, entregado, entregado_en, activo, precio_asignado_cent, boletos(seccion, fila, asiento, costo_cent, " +
  "compras(id, folio_interno, folio_externo, plataformas(nombre), contactos(nombre), cuentas_plataforma(identificador, correos(email)))))";

const normal = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** ¿Alguno de los campos contiene el texto buscado? (sin importar acentos ni mayúsculas) */
function coincide(texto: string, ...campos: (string | null | undefined)[]) {
  const t = normal(texto.trim());
  if (!t) return true;
  return normal(campos.filter(Boolean).join(" ")).includes(t);
}

function coincideVenta(texto: string, v: VentaDetalle) {
  return coincide(texto, v.funciones.eventos.nombre, v.folio_interno, v.folio_externo, v.comprador_nombre, v.comprador_correo,
    v.comprador_telefono, v.contactos?.nombre, v.contactos?.telefono, v.plataformas?.nombre,
    ...v.venta_boletos.flatMap((vb) => [vb.boletos.seccion, vb.boletos.compras.folio_interno, vb.boletos.compras.folio_externo,
      vb.boletos.compras.cuentas_plataforma?.correos?.email]));
}

export default function Ventas() {
  const [tab, setTab] = useState<Pestaña>("entregar");
  const [conteos, setConteos] = useState<Record<Pestaña, number>>({ entregar: 0, entregadas: 0, cobrar: 0, apartados: 0, conseguir: 0, todas: 0 });
  const [version, setVersion] = useState(0);
  const [texto, setTexto] = useState("");
  const recargar = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab") as Pestaña | null;
    if (t) setTab(t);
  }, []);

  useEffect(() => {
    (async () => {
      const [e, c, a, p, t, en] = await Promise.all([
        db().from("v_por_entregar").select("venta_id", { count: "exact", head: true }),
        db().from("v_cuentas_por_cobrar").select("venta_id", { count: "exact", head: true }),
        db().from("apartados").select("id", { count: "exact", head: true }).in("estado", ["activo", "en_revision"]),
        db().from("v_por_conseguir").select("compromiso_id", { count: "exact", head: true }),
        db().from("ventas").select("id", { count: "exact", head: true }).in("estado", ["confirmada", "por_conseguir"]),
        db().from("ventas").select("id", { count: "exact", head: true }).eq("estado", "confirmada").eq("estado_entrega", "entregada"),
      ]);
      setConteos({ entregar: e.count ?? 0, entregadas: en.count ?? 0, cobrar: c.count ?? 0, apartados: a.count ?? 0, conseguir: p.count ?? 0, todas: t.count ?? 0 });
    })();
  }, [version]);

  const pestañas: { id: Pestaña; texto: string }[] = [
    { id: "entregar", texto: "Por entregar" }, { id: "entregadas", texto: "Entregadas" }, { id: "cobrar", texto: "Por cobrar" },
    { id: "apartados", texto: "Apartados" }, { id: "conseguir", texto: "Por conseguir" }, { id: "todas", texto: "Todas" },
  ];

  return (
    <Pantalla titulo="Ventas">
      <input aria-label="Buscar ventas" placeholder="Busca evento, comprador, orden o correo" className={claseInput} value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist">
        {pestañas.map((p) => (
          <button key={p.id} role="tab" aria-selected={tab === p.id} onClick={() => setTab(p.id)}
            className={`min-h-10 shrink-0 rounded-full px-3.5 text-sm ${tab === p.id ? "border border-[#B3262B] bg-[#FBECEC] font-semibold text-[#A3232A]" : "border border-[#DDD7CB] bg-white"}`}>
            {p.texto} · {conteos[p.id]}
          </button>
        ))}
      </div>
      {tab === "entregar" && <PorEntregar version={version} recargar={recargar} texto={texto} />}
      {tab === "entregadas" && <Entregadas version={version} recargar={recargar} texto={texto} />}
      {tab === "cobrar" && <PorCobrar version={version} recargar={recargar} texto={texto} />}
      {tab === "apartados" && <Apartados version={version} recargar={recargar} texto={texto} />}
      {tab === "conseguir" && <PorConseguir version={version} recargar={recargar} texto={texto} />}
      {tab === "todas" && <Todas version={version} recargar={recargar} texto={texto} />}
    </Pantalla>
  );
}

/** Resumen corto de quién compró. */
function quien(v: VentaDetalle) {
  if (v.contactos) return v.contactos.nombre;
  return [v.plataformas?.nombre, v.comprador_nombre].filter(Boolean).join(" · ");
}

function lugar(b: { seccion: string | null; fila: string | null; asiento: string | null }) {
  return [b.seccion, b.fila && `fila ${b.fila}`, b.asiento && `asiento ${b.asiento}`].filter(Boolean).join(" · ") || "General";
}

const zona = (b: { seccion: string | null; fila: string | null }) =>
  [b.seccion, b.fila && `fila ${b.fila}`].filter(Boolean).join(" · ") || "General";

function useCarga<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setDatos(null); fn().then(setDatos).catch((e) => setError(e.message)); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return { datos, error, setError };
}

async function cargarVentas(ids: string[]) {
  if (ids.length === 0) return [];
  const ventas = await consulta(db().from("ventas").select(SELECT_VENTA).in("id", ids)) as unknown as VentaDetalle[];
  return ventas.sort((a, b) => a.funciones.fecha_hora.localeCompare(b.funciones.fecha_hora));
}

function Fila2({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 text-[13px]">
      <span className="shrink-0 text-[#6B6559]">{etiqueta}</span>
      <span className="min-w-0 break-words text-right font-medium">{children}</span>
    </div>
  );
}

/** Pastilla de cobro: pagada (verde), abonada (mostaza) o sin pagar (rojo). */
function EstadoCobro({ saldo, cobrado }: { saldo: number; cobrado: number }) {
  if (saldo <= 0) return <span className="rounded-md bg-[#EAF3EE] px-1.5 py-0.5 text-[11px] font-semibold text-[#2F6B45]">Pagada</span>;
  if (cobrado > 0) return <span className="rounded-md bg-[#FBF1DE] px-1.5 py-0.5 text-[11px] font-semibold text-[#8A5A0B]">Abonada</span>;
  return <span className="rounded-md bg-[#FBECEC] px-1.5 py-0.5 text-[11px] font-semibold text-[#A3232A]">Sin pagar</span>;
}

/** Marcar pagada (o registrar un abono) y, si fue por error, regresarla a "por cobrar". */
function AccionesCobro({ v, saldo, cobrado, recargar }: { v: VentaDetalle; saldo: number; cobrado: number; recargar: () => void }) {
  const [abono, setAbono] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  if (v.estado === "anulada") return null;

  async function hacer(f: () => Promise<unknown>) {
    setError(null); setOcupado(true);
    try { await f(); setAbono(null); recargar(); } catch (e) { setError((e as Error).message); }
    setOcupado(false);
  }
  const pagar = (cent: number) => hacer(() => rpc("registrar_pago", { p_venta_id: v.id, p_monto_cent: cent, p_fecha: hoyMty() }));

  return (
    <div className="flex flex-col gap-2">
      {saldo > 0 ? (
        abono === null ? (
          <div className="grid grid-cols-2 gap-2">
            <button disabled={ocupado} onClick={() => pagar(saldo)} className="min-h-11 rounded-[10px] bg-[#2F6B45] text-sm font-semibold text-white disabled:opacity-50">Marcar pagada</button>
            <button disabled={ocupado} onClick={() => setAbono("")} className="min-h-11 rounded-[10px] border border-[#DDD7CB] text-sm">Registrar abono</button>
          </div>
        ) : (
          <div className="grid grid-cols-[1fr_auto_auto] gap-2">
            <input aria-label="Monto del abono" placeholder={`Hasta ${formatoMXN(saldo)}`} inputMode="decimal" autoFocus className={`${claseInput} num`} value={abono} onChange={(e) => setAbono(e.target.value)} />
            <button disabled={ocupado} onClick={() => { let c: number; try { c = aCentavos(abono); } catch { return setError("Escribe el monto."); } pagar(c); }}
              className="min-h-12 rounded-xl bg-[#2F6B45] px-4 text-sm font-semibold text-white disabled:opacity-50">Abonar</button>
            <button onClick={() => setAbono(null)} className="min-h-12 rounded-xl border border-[#DDD7CB] px-3 text-sm">✕</button>
          </div>
        )
      ) : null}
      {cobrado > 0 && (
        <button disabled={ocupado} onClick={() => {
          if (window.confirm(`¿Marcar ${v.folio_interno} como no pagada? Lo cobrado (${formatoMXN(cobrado)}) se anula y la venta regresa a Por cobrar.`)) {
            hacer(() => rpc("marcar_no_cobrada", { p_venta_id: v.id }));
          }
        }} className="min-h-9 self-start text-xs font-semibold text-[#A3232A]">{saldo > 0 ? "Quitar los abonos" : "Marcar como no pagada"}</button>
      )}
      {error && <Aviso tono="error">{error}</Aviso>}
    </div>
  );
}

/** Tarjeta de venta: resumen siempre visible; al tocarla muestra comprador y de qué orden de compra sale cada boleto. */
function TarjetaVenta({ v, acciones, extra, recargar, cobroAfuera }: { v: VentaDetalle; acciones?: React.ReactNode; extra?: React.ReactNode; recargar: () => void; cobroAfuera?: boolean }) {
  const esAdmin = useRol() === "administrador";
  const [abierta, setAbierta] = useState(false);
  const [editando, setEditando] = useState(false);
  const activos = v.venta_boletos.filter((b) => b.activo);
  const faltan = activos.filter((b) => !b.entregado).length;
  const dias = diasHasta(v.funciones.fecha_hora);

  // Boletos agrupados por la orden de compra de donde salen (para saber desde qué cuenta enviarlos).
  const porOrden = new Map<string, { compra: CompraOrigen; boletos: VentaBoleto[] }>();
  for (const vb of activos) {
    const c = vb.boletos.compras;
    if (!porOrden.has(c.id)) porOrden.set(c.id, { compra: c, boletos: [] });
    porOrden.get(c.id)!.boletos.push(vb);
  }
  const ganancia = activos.reduce((s, b) => s + b.precio_asignado_cent - b.boletos.costo_cent, 0);
  const cobrado = (v.pagos ?? []).filter((p) => !p.anulado).reduce((s, p) => s + p.monto_cent, 0);
  const saldo = v.total_neto_cent - cobrado;

  return (
    <Tarjeta className="flex flex-col gap-2.5">
      <button onClick={() => setAbierta(!abierta)} aria-expanded={abierta} className="flex flex-col gap-1.5 text-left">
        <div className="flex items-start justify-between gap-2">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[15px] font-semibold">{v.funciones.eventos.nombre}</span>
            <span className="truncate text-xs text-[#6B6559]">{quien(v)} · {activos.length} {activos.length === 1 ? "boleto" : "boletos"}</span>
          </span>
          <span className="flex shrink-0 items-start gap-1.5">
            <span className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold ${dias <= 3 && dias >= 0 ? "bg-[#FBF1DE] text-[#8A5A0B]" : "bg-[#F0ECE4] text-[#6B6559]"}`}>
              {dias < 0 ? "Evento pasado" : dias === 0 ? "Evento hoy" : `Evento en ${dias} ${dias === 1 ? "día" : "días"}`}
            </span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6B6559" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true" className={`mt-1 transition-transform ${abierta ? "rotate-180" : ""}`}><path d="M6 9l6 6 6-6" /></svg>
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-[#6B6559]">
          <span className="min-w-0 truncate">{v.folio_interno}{v.folio_externo ? ` · orden ${v.folio_externo}` : ""}{v.estado === "por_conseguir" ? " · sin boletos" : faltan > 0 ? ` · ${faltan} por entregar` : " · entregada"}</span>
          <span className="flex shrink-0 items-center gap-1.5">
            <EstadoCobro saldo={saldo} cobrado={cobrado} />
            <Monto cent={v.total_neto_cent} className="font-semibold text-[#1B1814]" />
          </span>
        </div>
      </button>

      {abierta && (
        <div className="flex flex-col gap-3 border-t border-[#F0ECE4] pt-2.5">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B6559]">Comprador</span>
            {v.contactos ? (
              <>
                <Fila2 etiqueta="Cliente">{v.contactos.nombre}</Fila2>
                {v.contactos.telefono && <Fila2 etiqueta="Teléfono"><a href={`tel:${v.contactos.telefono}`}>{v.contactos.telefono}</a></Fila2>}
              </>
            ) : (
              <>
                <Fila2 etiqueta="Plataforma">{v.plataformas?.nombre ?? "—"}</Fila2>
                <Fila2 etiqueta="Orden de venta">{v.folio_externo ?? "—"}</Fila2>
                <Fila2 etiqueta="Nombre">{v.comprador_nombre ?? "—"}</Fila2>
                {v.comprador_telefono && <Fila2 etiqueta="Teléfono"><a href={`tel:${v.comprador_telefono}`}>{v.comprador_telefono}</a></Fila2>}
                {v.comprador_correo && <Fila2 etiqueta="Correo"><a href={`mailto:${v.comprador_correo}`}>{v.comprador_correo}</a></Fila2>}
                {!v.comprador_telefono && !v.comprador_correo && <Fila2 etiqueta="Contacto">—</Fila2>}
              </>
            )}
            <Fila2 etiqueta="Vendida">{fechaCorta(`${v.fecha_real}T12:00:00Z`)}</Fila2>
            <Fila2 etiqueta="Evento">{fechaHoraCorta(v.funciones.fecha_hora)}</Fila2>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B6559]">Boletos y desde dónde enviarlos</span>
            {[...porOrden.values()].map(({ compra: c, boletos }) => (
              <div key={c.id} className="flex flex-col gap-1 rounded-xl bg-[#F7F5F0] p-2.5">
                <span className="text-[13px] font-semibold">{c.cuentas_plataforma?.correos?.email ?? c.contactos?.nombre ?? "Cuenta sin registrar"}</span>
                <span className="text-[11px] text-[#6B6559]">
                  {[c.plataformas?.nombre, c.folio_externo && `orden de compra ${c.folio_externo}`, c.folio_interno].filter(Boolean).join(" · ")}
                </span>
                {[...new Set(boletos.map((b) => zona(b.boletos)))].map((z) => (
                  <div key={z} className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-xs text-[#6B6559]">{z}</span>
                    {boletos.filter((b) => zona(b.boletos) === z).sort((a, b) => Number(a.boletos.asiento) - Number(b.boletos.asiento)).map((b) => (
                      <span key={b.boleto_id} title={b.entregado ? "entregado" : "por entregar"}
                        className={`min-w-8 rounded-md px-1.5 py-0.5 text-center text-xs font-semibold ${b.entregado ? "bg-[#F0ECE4] text-[#6B6559] line-through" : "bg-white text-[#1B1814] ring-1 ring-[#DDD7CB]"}`}>
                        {b.boletos.asiento ?? "·"}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            ))}
            <span className="text-[11px] text-[#6B6559]">Los asientos tachados ya se entregaron.</span>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B6559]">Números</span>
            <Fila2 etiqueta="Total"><Monto cent={v.total_neto_cent} /></Fila2>
            <Fila2 etiqueta="Cobrado"><Monto cent={cobrado} /></Fila2>
            {saldo > 0 && <Fila2 etiqueta="Te deben"><Monto cent={saldo} className="text-[#A3232A]" /></Fila2>}
            <Fila2 etiqueta="Ganancia de estos boletos"><Monto cent={ganancia} className={ganancia < 0 ? "text-[#8A1C1C]" : "text-[#2F6B45]"} /></Fila2>
          </div>
          {!cobroAfuera && <AccionesCobro v={v} saldo={saldo} cobrado={cobrado} recargar={recargar} />}
          {extra}
          {editando ? (
            <EditarVenta
              v={{
                id: v.id, folio_interno: v.folio_interno, canal: v.canal, estado: v.estado, total_neto_cent: v.total_neto_cent,
                fecha_real: v.fecha_real, folio_externo: v.folio_externo, vence_cobro: v.vence_cobro, contacto_id: v.contacto_id,
                comprador_nombre: v.comprador_nombre, comprador_correo: v.comprador_correo, comprador_telefono: v.comprador_telefono,
                funcion_id: v.funciones.id,
                boletos: activos.map((b) => ({ boleto_id: b.boleto_id, seccion: b.boletos.seccion, fila: b.boletos.fila, asiento: b.boletos.asiento })),
              }}
              onCancelar={() => setEditando(false)}
              onListo={() => { setEditando(false); recargar(); }}
            />
          ) : (
            <div className="flex gap-2">
              <button type="button" onClick={() => setEditando(true)} className="min-h-10 flex-1 rounded-[10px] border border-[#DDD7CB] text-sm font-semibold text-[#B3262B]">Editar o anular venta</button>
              {esAdmin && (
                <Link href={`/auditoria?registro=${v.id}&titulo=${encodeURIComponent(v.folio_interno)}&volver=/ventas`}
                  className="flex min-h-10 items-center rounded-[10px] border border-[#DDD7CB] px-3 text-sm font-semibold text-[#3D4045]">Historial</Link>
              )}
            </div>
          )}
        </div>
      )}
      {acciones}
    </Tarjeta>
  );
}

function PorEntregar({ version, recargar, texto }: { version: number; recargar: () => void; texto: string }) {
  const { datos, error, setError } = useCarga(async () => {
    const ids = (await consulta(db().from("v_por_entregar").select("venta_id"))).map((r) => r.venta_id);
    return cargarVentas(ids);
  }, [version]);
  const [parcial, setParcial] = useState<{ venta: string; ids: Set<string> } | null>(null);
  // Última entrega marcada, para poder deshacerla de inmediato.
  const [hecha, setHecha] = useState<{ venta: string; folio: string; ids: string[] } | null>(null);

  async function marcar(v: VentaDetalle, ids?: string[]) {
    const marcados = ids ?? v.venta_boletos.filter((b) => b.activo && !b.entregado).map((b) => b.boleto_id);
    try {
      await rpc("marcar_entrega", { p_venta_id: v.id, p_boleto_ids: ids ?? null });
      setParcial(null); setHecha({ venta: v.id, folio: v.folio_interno, ids: marcados }); recargar();
    } catch (e) { setError((e as Error).message); }
  }

  async function deshacer() {
    if (!hecha) return;
    try { await rpc("deshacer_entrega", { p_venta_id: hecha.venta, p_boleto_ids: hecha.ids }); setHecha(null); recargar(); }
    catch (e) { setError((e as Error).message); }
  }

  const avisoHecha = hecha && (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-[#EAF3EE] px-3 py-2.5 text-[13px] text-[#084D3A]">
      <span>{hecha.folio}: {hecha.ids.length} {hecha.ids.length === 1 ? "boleto entregado" : "boletos entregados"}. La ves en Entregadas.</span>
      <button onClick={deshacer} className="min-h-9 shrink-0 font-semibold text-[#B3262B]">Deshacer</button>
    </div>
  );

  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!datos) return <Cargando />;
  if (datos.length === 0) return <>{avisoHecha}<Aviso>No hay ventas pendientes de entrega.</Aviso></>;
  const lista = datos.filter((v) => coincideVenta(texto, v));
  return (
    <>
      {avisoHecha}
      <span className="text-xs text-[#6B6559]">Ordenadas por fecha del evento, la más próxima primero. Toca una venta para ver el comprador y desde qué cuenta enviar.</span>
      {lista.length === 0 && <Aviso>Ninguna venta coincide con la búsqueda.</Aviso>}
      {lista.map((v) => {
        const activos = v.venta_boletos.filter((b) => b.activo);
        const faltan = activos.filter((b) => !b.entregado);
        return (
          <TarjetaVenta key={v.id} v={v} recargar={recargar} acciones={
            <>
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
                    <button onClick={() => marcar(v, [...parcial.ids])} disabled={parcial.ids.size === 0} className="min-h-11 rounded-[10px] bg-[#B3262B] text-sm font-semibold text-white disabled:opacity-40">Entregar {parcial.ids.size}</button>
                    <button onClick={() => setParcial(null)} className="min-h-11 rounded-[10px] border border-[#DDD7CB] text-sm">Cancelar</button>
                  </>
                ) : (
                  <>
                    <button onClick={() => marcar(v)} className="min-h-11 rounded-[10px] bg-[#B3262B] text-sm font-semibold text-white">{faltan.length < activos.length ? `Entregar los ${faltan.length} restantes` : "Marcar entregados"}</button>
                    <button onClick={() => setParcial({ venta: v.id, ids: new Set() })} className="min-h-11 rounded-[10px] border border-[#DDD7CB] text-sm">Entrega parcial</button>
                  </>
                )}
              </div>
              {faltan.length < activos.length && parcial?.venta !== v.id && (
                <button onClick={async () => {
                  const ya = activos.filter((b) => b.entregado).map((b) => b.boleto_id);
                  if (!window.confirm(`¿Regresar los ${ya.length} ya entregados de ${v.folio_interno} a "por entregar"?`)) return;
                  try { await rpc("deshacer_entrega", { p_venta_id: v.id, p_boleto_ids: ya }); recargar(); } catch (e) { setError((e as Error).message); }
                }} className="min-h-9 self-start text-xs font-semibold text-[#B3262B]">Deshacer lo ya entregado</button>
              )}
            </>
          } />
        );
      })}
    </>
  );
}

function Entregadas({ version, recargar, texto }: { version: number; recargar: () => void; texto: string }) {
  const { datos, error, setError } = useCarga(async () => {
    const ventas = await consulta(db().from("ventas").select(SELECT_VENTA).eq("estado", "confirmada").eq("estado_entrega", "entregada")
      .order("fecha_real", { ascending: false }).limit(200)) as unknown as VentaDetalle[];
    // La entregada más reciente primero.
    const cuando = (v: VentaDetalle) => v.venta_boletos.reduce((m, b) => (b.entregado_en && b.entregado_en > m ? b.entregado_en : m), "");
    return ventas.sort((a, b) => cuando(b).localeCompare(cuando(a)) || b.fecha_real.localeCompare(a.fecha_real));
  }, [version]);
  const [parcial, setParcial] = useState<{ venta: string; ids: Set<string> } | null>(null);

  async function deshacer(v: VentaDetalle, ids?: string[]) {
    const n = ids?.length ?? v.venta_boletos.filter((b) => b.activo).length;
    if (!window.confirm(`¿Regresar ${n} ${n === 1 ? "boleto" : "boletos"} de ${v.folio_interno} a "por entregar"?`)) return;
    try { await rpc("deshacer_entrega", { p_venta_id: v.id, p_boleto_ids: ids ?? null }); setParcial(null); recargar(); }
    catch (e) { setError((e as Error).message); }
  }

  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!datos) return <Cargando />;
  if (datos.length === 0) return <Aviso>Todavía no hay ventas entregadas.</Aviso>;
  const lista = datos.filter((v) => coincideVenta(texto, v));
  return (
    <>
      <span className="text-xs text-[#6B6559]">La entregada más reciente primero. Si marcaste una por error, regrésala a por entregar.</span>
      {lista.length === 0 && <Aviso>Ninguna venta coincide con la búsqueda.</Aviso>}
      {lista.map((v) => {
        const activos = v.venta_boletos.filter((b) => b.activo);
        const ultima = activos.reduce((m, b) => (b.entregado_en && b.entregado_en > m ? b.entregado_en : m), "");
        return (
          <TarjetaVenta key={v.id} v={v} recargar={recargar} acciones={
            <>
              <span className="text-xs text-[#2F6B45]">{ultima ? `Entregada ${fechaHoraCorta(ultima)}` : "Entregada"}</span>
              {parcial?.venta === v.id && (
                <div className="flex flex-col gap-1">
                  {activos.map((b) => (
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
                    <button onClick={() => deshacer(v, [...parcial.ids])} disabled={parcial.ids.size === 0} className="min-h-11 rounded-[10px] border border-[#B3262B] text-sm font-semibold text-[#B3262B] disabled:opacity-40">Regresar {parcial.ids.size}</button>
                    <button onClick={() => setParcial(null)} className="min-h-11 rounded-[10px] border border-[#DDD7CB] text-sm">Cancelar</button>
                  </>
                ) : (
                  <>
                    <button onClick={() => deshacer(v)} className="min-h-11 rounded-[10px] border border-[#B3262B] text-sm font-semibold text-[#B3262B]">Deshacer entrega</button>
                    {activos.length > 1
                      ? <button onClick={() => setParcial({ venta: v.id, ids: new Set() })} className="min-h-11 rounded-[10px] border border-[#DDD7CB] text-sm">Solo algunos</button>
                      : <span />}
                  </>
                )}
              </div>
            </>
          } />
        );
      })}
    </>
  );
}

function Todas({ version, recargar, texto }: { version: number; recargar: () => void; texto: string }) {
  const { datos, error } = useCarga(async () => {
    const ventas = await consulta(db().from("ventas").select(SELECT_VENTA)
      .in("estado", ["confirmada", "por_conseguir"]).order("fecha_real", { ascending: false }).order("creado_en", { ascending: false }).limit(300)) as unknown as VentaDetalle[];
    return ventas;
  }, [version]);
  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!datos) return <Cargando />;
  if (datos.length === 0) return <Aviso>Todavía no hay ventas.</Aviso>;
  const lista = datos.filter((v) => coincideVenta(texto, v));
  return (
    <>
      <span className="text-xs text-[#6B6559]">Todas tus ventas, la más reciente primero.</span>
      {lista.length === 0 && <Aviso>Ninguna venta coincide con la búsqueda.</Aviso>}
      {lista.map((v) => <TarjetaVenta key={v.id} v={v} recargar={recargar} />)}
    </>
  );
}

function PorCobrar({ version, recargar, texto }: { version: number; recargar: () => void; texto: string }) {
  const { datos, error } = useCarga(async () => {
    const filas = await consulta(db().from("v_cuentas_por_cobrar").select("venta_id, folio_interno, total_neto_cent, cobrado_cent, saldo_cent, vence_cobro, dias_atraso"));
    if (filas.length === 0) return [];
    const ventas = await cargarVentas(filas.map((f) => f.venta_id));
    const porId = new Map(ventas.map((v) => [v.id, v]));
    return filas.map((f) => ({ ...f, venta: porId.get(f.venta_id)! })).sort((a, b) => (b.dias_atraso ?? 0) - (a.dias_atraso ?? 0));
  }, [version]);

  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!datos) return <Cargando />;
  if (datos.length === 0) return <Aviso>No hay saldos pendientes de cobro.</Aviso>;
  const lista = datos.filter((d) => coincideVenta(texto, d.venta));
  return (
    <>
      <span className="text-xs text-[#6B6559]">Ventas que todavía no te pagan completas. Total por cobrar: <Monto cent={datos.reduce((s, d) => s + d.saldo_cent, 0)} className="font-semibold text-[#1B1814]" /></span>
      {lista.length === 0 && <Aviso>Ninguna venta coincide con la búsqueda.</Aviso>}
      {lista.map((d) => (
        <TarjetaVenta key={d.venta_id} v={d.venta} recargar={recargar} cobroAfuera acciones={
          <>
            <div className="grid grid-cols-3 gap-2 text-xs text-[#6B6559]">
              <span className="flex flex-col">Total<Monto cent={d.total_neto_cent} className="text-sm font-semibold text-[#1B1814]" /></span>
              <span className="flex flex-col">Cobrado<Monto cent={d.cobrado_cent} className="text-sm font-semibold text-[#1B1814]" /></span>
              <span className="flex flex-col">Saldo<Monto cent={d.saldo_cent} className="text-sm font-bold text-[#1B1814]" /></span>
            </div>
            {(d.dias_atraso ?? 0) > 0 && <span className="text-xs font-semibold text-[#8A1C1C]">{d.dias_atraso} días de atraso</span>}
            {d.vence_cobro && <span className="text-xs text-[#6B6559]">Vence el {fechaCorta(`${d.vence_cobro}T12:00:00Z`)}</span>}
            <AccionesCobro v={d.venta} saldo={d.saldo_cent} cobrado={d.cobrado_cent} recargar={recargar} />
          </>
        } />
      ))}
    </>
  );
}

type Apartado = {
  id: string; estado: "activo" | "en_revision"; vence_en: string | null; contactos: { nombre: string } | null;
  boletos: { seccion: string | null; fila: string | null; asiento: string | null; funciones: { fecha_hora: string; eventos: { nombre: string } } };
};

function Apartados({ version, recargar, texto }: { version: number; recargar: () => void; texto: string }) {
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
  const lista = datos.filter((a) => coincide(texto, a.boletos.funciones.eventos.nombre, a.contactos?.nombre, a.boletos.seccion, a.boletos.fila, a.boletos.asiento));
  return (
    <>
      <span className="text-xs text-[#6B6559]">Al vencer pasan a revisión; ninguno se libera solo.</span>
      {lista.length === 0 && <Aviso>Ningún apartado coincide con la búsqueda.</Aviso>}
      {lista.map((a) => (
        <Tarjeta key={a.id} className={`flex flex-col gap-2 ${a.estado === "en_revision" ? "ring-2 ring-[#E3A73B]" : ""}`}>
          <div className="flex items-start justify-between gap-2">
            <span className="flex flex-col gap-0.5">
              <span className="text-[15px] font-semibold">{a.boletos.funciones.eventos.nombre}</span>
              <span className="text-xs text-[#6B6559]">{lugar(a.boletos)}{a.contactos ? ` · ${a.contactos.nombre}` : ""}</span>
            </span>
            <span className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold ${a.estado === "en_revision" ? "bg-[#FBF1DE] text-[#8A5A0B]" : "bg-[#F0ECE4] text-[#6B6559]"}`}>
              {a.estado === "en_revision" ? "Vencido · revisar" : a.vence_en ? `Vence ${fechaHoraCorta(a.vence_en)}` : "Sin límite"}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Link href="/venta" className="flex min-h-11 items-center justify-center rounded-[10px] bg-[#B3262B] text-sm font-semibold text-white">Vender</Link>
            <button onClick={() => accion("extender_apartado", { p_apartado_id: a.id, p_minutos: 30 })} className="min-h-11 rounded-[10px] border border-[#DDD7CB] text-sm">+30 min</button>
            <button onClick={() => accion("liberar_apartado", { p_apartado_id: a.id })} className="min-h-11 rounded-[10px] border border-[#DDD7CB] text-sm">Liberar</button>
          </div>
        </Tarjeta>
      ))}
      <span className="text-xs text-[#6B6559]">Para vender un apartado, elige el evento en Nueva venta y toca el asiento naranja en el mapa.</span>
    </>
  );
}

type Compromiso = { venta_id: string; folio_interno: string; funcion_id: string; compromiso_id: string; zona: string; cantidad: number; asignados: number; faltan: number; precio_unitario_cent: number; monto_pendiente_cent: number; fecha_compromiso: string | null };
type Disponible = { id: string; seccion: string | null; fila: string | null; asiento: string | null; costo_cent: number };

function PorConseguir({ version, recargar, texto }: { version: number; recargar: () => void; texto: string }) {
  const { datos, error, setError } = useCarga(async () => {
    const filas = await consulta(db().from("v_por_conseguir").select("*")) as Compromiso[];
    if (filas.length === 0) return [];
    const ventas = await consulta(db().from("ventas").select(SELECT_VENTA).in("id", filas.map((f) => f.venta_id))) as unknown as VentaDetalle[];
    const porId = new Map(ventas.map((v) => [v.id, v]));
    // La más reciente primero: el folio V-xxxxx crece con cada venta registrada.
    return filas.map((f) => ({ ...f, venta: porId.get(f.venta_id)! }))
      .sort((a, b) => b.folio_interno.localeCompare(a.folio_interno));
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
      {datos.filter((d) => coincideVenta(texto, d.venta) || coincide(texto, d.zona)).map((d) => (
        <Tarjeta key={d.compromiso_id} className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-2">
            <span className="flex flex-col gap-0.5">
              <span className="text-[15px] font-semibold">{d.venta.funciones.eventos.nombre}</span>
              <span className="text-xs text-[#6B6559]">{d.zona} · faltan {d.faltan} de {d.cantidad} · {quien(d.venta)}</span>
            </span>
            {d.fecha_compromiso && <span className="whitespace-nowrap rounded-md bg-[#F0ECE4] px-2 py-1 text-[11px] font-semibold text-[#6B6559]">Entregar {fechaCorta(`${d.fecha_compromiso}T12:00:00Z`)}</span>}
          </div>
          <span className="text-xs text-[#6B6559]">Meta de compra: hasta <Monto cent={d.precio_unitario_cent} className="font-semibold text-[#1B1814]" /> por boleto para no perder.</span>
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
                  <Monto cent={b.costo_cent} className="text-xs text-[#6B6559]" />
                </label>
              ))}
              <div className="grid grid-cols-2 gap-2">
                <button onClick={asignar} disabled={asignando.elegidos.size === 0} className="min-h-11 rounded-[10px] bg-[#B3262B] text-sm font-semibold text-white disabled:opacity-40">Asignar {asignando.elegidos.size}</button>
                <button onClick={() => setAsignando(null)} className="min-h-11 rounded-[10px] border border-[#DDD7CB] text-sm">Cancelar</button>
              </div>
            </div>
          ) : (
            <button onClick={() => abrir(d)} className="min-h-11 rounded-[10px] bg-[#B3262B] text-sm font-semibold text-white">Asignar boletos</button>
          )}
        </Tarjeta>
      ))}
    </>
  );
}
