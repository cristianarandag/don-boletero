"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { consulta, db, rpc } from "@/lib/datos";
import { hoyMty } from "@/lib/fechas";
import { formatoMXN } from "@/lib/finanzas";
import { periodos } from "@/lib/tarjetas";
import { Aviso, Cargando, Monto, Pantalla, Tarjeta } from "@/components/ui";

type Tipo = "evento" | "compra" | "venta" | "cobro" | "recarga" | "tarjeta" | "apartado";
type Item = { fecha: string; tipo: Tipo; titulo: string; detalle?: string; monto?: number; href?: string };

const TIPOS: Record<Tipo, { texto: string; color: string }> = {
  evento: { texto: "Evento", color: "#6a4ce2" },
  compra: { texto: "Compra", color: "#257de0" },
  venta: { texto: "Venta", color: "#00b894" },
  cobro: { texto: "Cobro", color: "#f2a600" },
  recarga: { texto: "Recarga", color: "#5C6066" },
  tarjeta: { texto: "Pago de tarjeta", color: "#f47230" },
  apartado: { texto: "Apartado vencido", color: "#C2570C" },
};

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS = ["L", "M", "M", "J", "V", "S", "D"];
const iso = (a: number, m: number, d: number) => `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const mtyFecha = (ts: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Monterrey" }).format(new Date(ts));
const mtyHora = (ts: string) => new Intl.DateTimeFormat("es-MX", { hour: "numeric", minute: "2-digit", timeZone: "America/Monterrey" }).format(new Date(ts));

export default function Calendario() {
  const hoy = hoyMty();
  const [anio, setAnio] = useState(Number(hoy.slice(0, 4)));
  const [mes, setMes] = useState(Number(hoy.slice(5, 7)));
  const [dia, setDia] = useState(hoy);
  const [items, setItems] = useState<Item[] | null>(null);
  const [resultados, setResultados] = useState<Map<string, { dia: number; promedio: number }>>(new Map());
  const [error, setError] = useState<string | null>(null);

  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const desde = iso(anio, mes, 1), hasta = iso(anio, mes, ultimo);

  useEffect(() => {
    setItems(null);
    (async () => {
      try {
        const lista: Item[] = [];
        const desdeTs = new Date(`${desde}T00:00:00-06:00`).toISOString(), hastaTs = new Date(`${hasta}T23:59:59-06:00`).toISOString();
        const fs = await consulta(db().from("funciones").select("id, fecha_hora, eventos(nombre, recintos(nombre))").gte("fecha_hora", desdeTs).lte("fecha_hora", hastaTs)) as unknown as
          { id: string; fecha_hora: string; eventos: { nombre: string; recintos: { nombre: string } } }[];
        fs.forEach((f) => lista.push({ fecha: mtyFecha(f.fecha_hora), tipo: "evento", titulo: f.eventos.nombre, detalle: `${f.eventos.recintos.nombre} · ${mtyHora(f.fecha_hora)}`, href: `/inventario?q=${encodeURIComponent(f.eventos.nombre)}` }));

        const cs = await consulta(db().from("compras").select("folio_interno, fecha_real, costo_total_cent, gastos_directos_cent, funciones(eventos(nombre))").eq("estado", "confirmada").gte("fecha_real", desde).lte("fecha_real", hasta)) as unknown as
          { folio_interno: string; fecha_real: string; costo_total_cent: number; gastos_directos_cent: number; funciones: { eventos: { nombre: string } } }[];
        cs.forEach((c) => lista.push({ fecha: c.fecha_real, tipo: "compra", titulo: c.funciones.eventos.nombre, detalle: c.folio_interno, monto: c.costo_total_cent + c.gastos_directos_cent, href: `/inventario?q=${encodeURIComponent(c.folio_interno)}` }));

        const vs = await consulta(db().from("ventas").select("folio_interno, fecha_real, total_neto_cent, comprador_nombre, contactos(nombre), plataformas(nombre), funciones(eventos(nombre))").in("estado", ["confirmada", "por_conseguir"]).gte("fecha_real", desde).lte("fecha_real", hasta)) as unknown as
          { folio_interno: string; fecha_real: string; total_neto_cent: number; comprador_nombre: string | null; contactos: { nombre: string } | null; plataformas: { nombre: string } | null; funciones: { eventos: { nombre: string } } }[];
        vs.forEach((v) => lista.push({ fecha: v.fecha_real, tipo: "venta", titulo: v.funciones.eventos.nombre, detalle: [v.folio_interno, v.contactos?.nombre ?? v.plataformas?.nombre, v.comprador_nombre].filter(Boolean).join(" · "), monto: v.total_neto_cent, href: "/ventas?tab=todas" }));

        const cobros = await consulta(db().from("v_cuentas_por_cobrar").select("folio_interno, saldo_cent, vence_cobro").gte("vence_cobro", desde).lte("vence_cobro", hasta));
        cobros.forEach((c) => lista.push({ fecha: c.vence_cobro, tipo: "cobro", titulo: `Vence saldo ${c.folio_interno}`, monto: c.saldo_cent, href: "/ventas?tab=cobrar" }));

        const ls = await consulta(db().from("lineas").select("numero, proxima_recarga, importe_cent").eq("estado", "activa").gte("proxima_recarga", desde).lte("proxima_recarga", hasta));
        ls.forEach((l) => lista.push({ fecha: l.proxima_recarga, tipo: "recarga", titulo: `Recargar ${l.numero}`, monto: l.importe_cent ?? undefined, href: "/lineas" }));

        const aps = await consulta(db().from("apartados").select("vence_en, boletos(seccion, fila, asiento, funciones(eventos(nombre)))").in("estado", ["activo", "en_revision"]).gte("vence_en", desdeTs).lte("vence_en", hastaTs)) as unknown as
          { vence_en: string; boletos: { seccion: string | null; fila: string | null; asiento: string | null; funciones: { eventos: { nombre: string } } } }[];
        aps.forEach((a) => lista.push({ fecha: mtyFecha(a.vence_en), tipo: "apartado", titulo: `Vence apartado · ${a.boletos.funciones.eventos.nombre}`, detalle: [a.boletos.seccion, a.boletos.fila && `fila ${a.boletos.fila}`, a.boletos.asiento].filter(Boolean).join(" · "), href: "/ventas?tab=apartados" }));

        // Pagos de tarjeta calculados por corte (no marcados como pagados).
        const tjs = await consulta(db().from("tarjetas").select("id, alias, dia_corte, dia_limite").not("dia_corte", "is", null).not("dia_limite", "is", null)) as { id: string; alias: string; dia_corte: number; dia_limite: number }[];
        if (tjs.length) {
          const cts = await consulta(db().from("compras").select("tarjeta_id, fecha_real, costo_total_cent, gastos_directos_cent").in("tarjeta_id", tjs.map((t) => t.id)).eq("estado", "confirmada")) as
            { tarjeta_id: string; fecha_real: string; costo_total_cent: number; gastos_directos_cent: number }[];
          const pagados = await consulta(db().from("tarjeta_pagos").select("tarjeta_id, fecha_corte")) as { tarjeta_id: string; fecha_corte: string }[];
          for (const t of tjs) {
            periodos(cts.filter((c) => c.tarjeta_id === t.id).map((c) => ({ fecha_real: c.fecha_real, total_cent: c.costo_total_cent + c.gastos_directos_cent })), t.dia_corte, t.dia_limite)
              .filter((p) => p.pago && p.pago >= desde && p.pago <= hasta && !pagados.some((x) => x.tarjeta_id === t.id && x.fecha_corte === p.corte))
              .forEach((p) => lista.push({ fecha: p.pago!, tipo: "tarjeta", titulo: `Pagar ${t.alias}`, monto: p.totalCent, href: "/tarjetas" }));
          }
        }
        setItems(lista);

        // Resultado del día y promedio acumulado (por fecha estadística, desde el 1 de enero de 2027).
        if (hasta >= "2027-01-01") {
          const inicio = desde < "2027-01-01" ? "2027-01-01" : `${anio}-01-01`;
          const serie = await rpc<{ fecha: string; resultado_dia_cent: number; promedio_diario_cent: number }[]>("serie_diaria", { p_desde: inicio, p_hasta: hasta });
          setResultados(new Map(serie.filter((s) => s.fecha >= desde).map((s) => [s.fecha, { dia: s.resultado_dia_cent, promedio: Number(s.promedio_diario_cent) }])));
        } else setResultados(new Map());
      } catch (e) { setError((e as Error).message); }
    })();
  }, [desde, hasta, anio]);

  const porDia = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const i of items ?? []) m.set(i.fecha, [...(m.get(i.fecha) ?? []), i]);
    return m;
  }, [items]);

  function moverMes(n: number) {
    const t = anio * 12 + (mes - 1) + n;
    setAnio(Math.floor(t / 12)); setMes((t % 12) + 1);
    setDia(iso(Math.floor(t / 12), (t % 12) + 1, 1));
  }

  const primerDiaSemana = (new Date(Date.UTC(anio, mes - 1, 1)).getUTCDay() + 6) % 7; // lunes = 0
  const celdas = [...Array(primerDiaSemana).fill(null), ...Array.from({ length: ultimo }, (_, i) => iso(anio, mes, i + 1))];
  const delDia = porDia.get(dia) ?? [];
  const resDia = resultados.get(dia);

  return (
    <Pantalla titulo="Calendario" cerrarA="/mas">
      <div className="flex items-center justify-between">
        <button onClick={() => moverMes(-1)} aria-label="Mes anterior" className="flex h-11 w-11 items-center justify-center rounded-full bg-white">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
        <span className="text-base font-semibold first-letter:uppercase">{MESES[mes - 1]} {anio}</span>
        <button onClick={() => moverMes(1)} aria-label="Mes siguiente" className="flex h-11 w-11 items-center justify-center rounded-full bg-white">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>
      </div>
      {error && <Aviso tono="error">{error}</Aviso>}
      <Tarjeta className="p-2">
        <div className="grid grid-cols-7 gap-1 text-center">
          {DIAS.map((d, i) => <span key={i} className="py-1 text-[11px] font-semibold text-[#5C6066]">{d}</span>)}
          {celdas.map((f, i) => {
            if (!f) return <span key={`v${i}`} />;
            const its = porDia.get(f) ?? [];
            const tipos = [...new Set(its.map((x) => x.tipo))];
            const sel = f === dia;
            return (
              <button key={f} onClick={() => setDia(f)} aria-pressed={sel} aria-label={`${Number(f.slice(8))}, ${its.length} movimientos`}
                className={`flex min-h-12 flex-col items-center gap-1 rounded-lg py-1 ${sel ? "bg-[#16181B] text-white" : f === hoy ? "bg-[#E6F4EE]" : ""}`}>
                <span className="text-[13px] font-semibold">{Number(f.slice(8))}</span>
                <span className="flex flex-wrap justify-center gap-0.5">
                  {tipos.slice(0, 4).map((tp) => <span key={tp} className="h-1.5 w-1.5 rounded-full" style={{ background: TIPOS[tp].color }} />)}
                </span>
              </button>
            );
          })}
        </div>
      </Tarjeta>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {(Object.keys(TIPOS) as Tipo[]).map((tp) => (
          <span key={tp} className="flex items-center gap-1 text-[11px] text-[#5C6066]"><span className="h-2 w-2 rounded-full" style={{ background: TIPOS[tp].color }} />{TIPOS[tp].texto}</span>
        ))}
      </div>

      {!items && !error && <Cargando />}
      {items && (
        <Tarjeta className="flex flex-col gap-2">
          <h2 className="text-[15px] font-semibold first-letter:uppercase">
            {new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${dia}T00:00:00Z`))}
          </h2>
          {resDia && (
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F4F3EF] p-2.5 text-xs text-[#5C6066]">
              <span className="flex flex-col">Resultado del día<Monto cent={resDia.dia} className="text-sm font-bold text-[#16181B]" /></span>
              <span className="flex flex-col">Promedio diario acumulado<Monto cent={Math.round(resDia.promedio)} className="text-sm font-bold text-[#16181B]" /></span>
            </div>
          )}
          {delDia.length === 0 && <span className="text-sm text-[#5C6066]">Sin movimientos este día.</span>}
          {delDia.map((x, i) => (
            <Link key={i} href={x.href ?? "#"} className="flex items-center gap-2.5 border-t border-[#EEECE6] pt-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: TIPOS[x.tipo].color }} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-semibold">{x.titulo}</span>
                <span className="truncate text-xs text-[#5C6066]">{TIPOS[x.tipo].texto}{x.detalle ? ` · ${x.detalle}` : ""}</span>
              </span>
              {x.monto != null && <Monto cent={x.monto} className="shrink-0 text-sm font-semibold" />}
            </Link>
          ))}
          <span className="text-[11px] text-[#5C6066]">Compras y ventas aparecen en su fecha real; el resultado y el promedio usan la fecha estadística.</span>
        </Tarjeta>
      )}
      {items && <span className="text-xs text-[#5C6066]">Total del mes: {items.filter((i) => i.tipo === "compra").length} compras ({formatoMXN(items.filter((i) => i.tipo === "compra").reduce((s, i) => s + (i.monto ?? 0), 0))}) · {items.filter((i) => i.tipo === "venta").length} ventas ({formatoMXN(items.filter((i) => i.tipo === "venta").reduce((s, i) => s + (i.monto ?? 0), 0))})</span>}
    </Pantalla>
  );
}
