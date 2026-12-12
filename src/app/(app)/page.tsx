"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { consulta, db, rpc } from "@/lib/datos";
import { diasHasta, fechaLarga, hoyEstadistico, hoyMty, inicioDeAnio, primeroDeMes } from "@/lib/fechas";
import { diasDelMes, estadoRecuperacion, promedioDiarioMes, proyeccionMensual } from "@/lib/finanzas";
import { Aviso, Cargando, Monto, Tarjeta } from "@/components/ui";
import { diasDesdeRespaldo } from "@/lib/respaldo";
import { periodos } from "@/lib/tarjetas";

type Resumen = {
  inversion_cent: number; ventas_cent: number; gastos_cent: number; resultado_cent: number;
  recuperacion_pct: number | null; margen_pct: number | null; dias: number; promedio_diario_cent: number;
};

type Datos = {
  anual: Resumen;
  realizadoMes: number;
  sinVenderCent: number;
  sinVenderN: number;
  porConseguirCent: number;
  porConseguirN: number;
  porCobrarCent: number;
  porCobrarN: number;
  porEntregar: { n: number; proxima?: { folio_interno: string; fecha_evento: string; boletos_por_entregar: number } };
  apartadosRevision: number;
  cobrosVencidos: number;
  porCerrar: { funcion_id: string; evento: string; disponibles: number; costo_cent: number }[];
  recargas: { numero: string; proxima_recarga: string }[];
  pagosTarjeta: { alias: string; pago: string; totalCent: number }[];
};

async function cargar(hoy: string): Promise<Datos> {
  // Todo en paralelo: una sola espera en lugar de ~15 viajes seguidos al servidor.
  const limiteRecarga = new Date(Date.parse(`${hoyMty()}T00:00:00Z`) + 2 * 86_400_000).toISOString().slice(0, 10);
  const [
    [anual], realizadoMes, sinVenderCent, { count: sinVenderN }, porConseguir, porCobrar, porEntregar, porCerrar,
    recargas, pagosTarjeta, apartadosRevision,
  ] = await Promise.all([
    rpc<Resumen[]>("resumen_financiero", { p_desde: inicioDeAnio(hoy), p_hasta: hoy }),
    rpc<number>("margen_realizado", { p_desde: primeroDeMes(hoy), p_hasta: hoy }),
    rpc<number>("costo_inventario_sin_vender"),
    db().from("boletos").select("id", { count: "exact", head: true }).in("estado", ["disponible", "apartado", "no_vendido"]),
    consulta(db().from("v_por_conseguir").select("faltan, monto_pendiente_cent")),
    consulta(db().from("v_cuentas_por_cobrar").select("saldo_cent, dias_atraso")),
    consulta(db().from("v_por_entregar").select("folio_interno, fecha_evento, boletos_por_entregar").order("fecha_evento")),
    consulta(db().from("v_funciones_por_cerrar").select("funcion_id, evento, disponibles, costo_cent").order("fecha_hora")),
    // Recargas que vencen en los próximos 2 días (o ya vencidas).
    consulta(db().from("lineas").select("numero, proxima_recarga").eq("estado", "activa")
      .lte("proxima_recarga", limiteRecarga).order("proxima_recarga")).catch(() => []) as Promise<{ numero: string; proxima_recarga: string }[]>,
    pagosDeTarjeta(),
    // Los apartados vencidos pasan a revisión (también lo hace el servidor cada hora) y luego se cuentan.
    rpc("revisar_apartados").catch(() => 0)
      .then(() => db().from("apartados").select("id", { count: "exact", head: true }).eq("estado", "en_revision"))
      .then((r) => r.count ?? 0),
  ]);
  return {
    anual,
    realizadoMes,
    sinVenderCent,
    sinVenderN: sinVenderN ?? 0,
    porConseguirCent: porConseguir.reduce((s, r) => s + r.monto_pendiente_cent, 0),
    porConseguirN: porConseguir.reduce((s, r) => s + r.faltan, 0),
    porCobrarCent: porCobrar.reduce((s, r) => s + r.saldo_cent, 0),
    porCobrarN: porCobrar.length,
    porEntregar: { n: porEntregar.length, proxima: porEntregar[0] },
    apartadosRevision,
    cobrosVencidos: porCobrar.filter((r) => (r.dias_atraso ?? 0) > 0).length,
    porCerrar,
    recargas,
    pagosTarjeta,
  };
}

/** Pagos de tarjeta no marcados que vencen en los próximos 7 días o ya vencieron. */
async function pagosDeTarjeta(): Promise<Datos["pagosTarjeta"]> {
  const out: Datos["pagosTarjeta"] = [];
  try {
    const [tjs, cs, ps] = await Promise.all([
      consulta(db().from("tarjetas").select("id, alias, dia_corte, dia_limite").not("dia_corte", "is", null).not("dia_limite", "is", null)) as
        Promise<{ id: string; alias: string; dia_corte: number; dia_limite: number }[]>,
      consulta(db().from("compras").select("tarjeta_id, fecha_real, costo_total_cent, gastos_directos_cent").not("tarjeta_id", "is", null).eq("estado", "confirmada")) as
        Promise<{ tarjeta_id: string; fecha_real: string; costo_total_cent: number; gastos_directos_cent: number }[]>,
      consulta(db().from("tarjeta_pagos").select("tarjeta_id, fecha_corte")) as Promise<{ tarjeta_id: string; fecha_corte: string }[]>,
    ]);
    const limitePago = new Date(Date.parse(`${hoyMty()}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
    for (const t of tjs) {
      const pers = periodos(cs.filter((c) => c.tarjeta_id === t.id).map((c) => ({ fecha_real: c.fecha_real, total_cent: c.costo_total_cent + c.gastos_directos_cent })), t.dia_corte, t.dia_limite);
      for (const p of pers) {
        if (p.pago && p.corte < hoyMty() && p.pago <= limitePago && !ps.some((x) => x.tarjeta_id === t.id && x.fecha_corte === p.corte)) {
          out.push({ alias: t.alias, pago: p.pago, totalCent: p.totalCent });
        }
      }
    }
  } catch { /* sin permiso o sin tarjetas */ }
  return out.sort((a, b) => a.pago.localeCompare(b.pago));
}

// Última versión del inicio guardada en este dispositivo: se muestra al instante mientras llega la nueva.
const CLAVE_CACHE = "inicio:v1";
function leerCache(hoy: string): Datos | null {
  try {
    const c = JSON.parse(localStorage.getItem(CLAVE_CACHE) ?? "null") as { hoy: string; datos: Datos } | null;
    return c && c.hoy === hoy ? c.datos : null;
  } catch { return null; }
}
function guardarCache(hoy: string, datos: Datos) {
  try { localStorage.setItem(CLAVE_CACHE, JSON.stringify({ hoy, datos })); } catch { /* sin espacio */ }
}

export default function Inicio() {
  const hoy = hoyEstadistico();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [privado, setPrivado] = useState(false);
  const [diasRespaldo, setDiasRespaldo] = useState<number | null>(0);
  const [actualizando, setActualizando] = useState(false);

  useEffect(() => {
    setPrivado(localStorage.getItem("privado") === "1");
    setDiasRespaldo(diasDesdeRespaldo());
    const guardado = leerCache(hoy);
    if (guardado) { setDatos(guardado); setActualizando(true); }
    cargar(hoy)
      .then((d) => { setDatos(d); guardarCache(hoy, d); })
      .catch((e) => { if (!guardado) setError(e.message); })
      .finally(() => setActualizando(false));
  }, [hoy]);

  useEffect(() => {
    if (privado) document.documentElement.setAttribute("data-privado", "");
    else document.documentElement.removeAttribute("data-privado");
  }, [privado]);

  function alternarPrivado() {
    const nuevo = !privado;
    setPrivado(nuevo);
    localStorage.setItem("privado", nuevo ? "1" : "0");
  }

  const anio = Number(hoy.slice(0, 4));
  const mes = Number(hoy.slice(5, 7));
  const antesDeArranque = hoyMty() < "2027-01-01";

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col pb-28">
      <header className="flex items-center justify-between px-4 pt-5 pb-3">
        <div className="flex items-center gap-3">
          <img src="/icono-192.png" alt="" width={40} height={40} className="h-10 w-10 rounded-xl" />
          <div>
          <p className="text-[13px] text-[#6B6559] first-letter:uppercase">{fechaLarga(hoyMty())}{actualizando && <span className="normal-case"> · actualizando…</span>}</p>
          <h1 className="text-[24px] font-bold tracking-[-0.02em]">Inicio</h1>
          </div>
        </div>
        <button
          onClick={alternarPrivado}
          aria-label="Modo privacidad"
          aria-pressed={privado}
          className={`flex h-11 w-11 items-center justify-center rounded-full border border-[#DDD7CB] ${privado ? "bg-[#1B1814] text-white" : "bg-white text-[#1B1814]"}`}
        >
          {privado ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 3l18 18M10.6 6.1A10 10 0 0122 12a17 17 0 01-3 3.6M6.6 6.6A17 17 0 002 12s3.6 6 10 6a9.6 9.6 0 004.4-1" /></svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
          )}
        </button>
      </header>

      <div className="flex flex-col gap-3 px-4">
        {error && <Aviso tono="error">{error}</Aviso>}
        {!datos && !error && <Cargando />}
        {datos && (() => {
          const a = datos.anual;
          const rec = estadoRecuperacion(a.ventas_cent, a.inversion_cent);
          const pct = a.recuperacion_pct ?? 0;
          const promMes = promedioDiarioMes(datos.realizadoMes, anio, mes, hoy);
          return (
            <>
              {antesDeArranque && (
                <Aviso tono="alerta">Arranque 2027: todo lo que registres en diciembre cuenta el 1 de enero de 2027.</Aviso>
              )}

              <section className="flex flex-col gap-3.5 rounded-[20px] border border-[#E7E2D8] bg-white p-[18px]">
                <div className="flex flex-col gap-1">
                  <span className="text-[13px] font-medium text-[#6B6559]">Resultado global {anio} · criterio de recuperación</span>
                  <Monto cent={a.resultado_cent} className={`text-[38px] font-bold leading-tight tracking-[-0.03em] ${a.resultado_cent >= 0 ? "text-[#1B1814]" : "text-[#A3232A]"}`} />
                  <span className="text-[13px] text-[#6B6559]">
                    Ventas <Monto cent={a.ventas_cent} /> − Inversión <Monto cent={a.inversion_cent} /> − Gastos <Monto cent={a.gastos_cent} />
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-[13px] font-semibold">
                    <span>Recuperación de inversión</span>
                    <span className={`num privado rounded-full px-2 py-0.5 text-xs ${pct >= 100 ? "bg-[#EAF3EE] text-[#2F6B45]" : "bg-[#F6ECE6] text-[#8A4426]"}`}>{a.recuperacion_pct == null ? "No aplica" : `${a.recuperacion_pct}%`}</span>
                  </div>
                  <div className="flex h-1.5 gap-[3px] overflow-hidden rounded-full bg-[#F0ECE4]" aria-hidden="true">
                    <div className="rounded-full bg-[#A95435]" style={{ width: `${Math.min(100, pct > 100 ? (100 / pct) * 100 : pct)}%` }} />
                    {pct > 100 && <div className="rounded-full bg-[#2F6B45]" style={{ width: `${100 - (100 / pct) * 100}%` }} />}
                  </div>
                  <span className="text-xs text-[#6B6559]">
                    {rec.estado === "no_aplica" && "Sin inversión registrada todavía."}
                    {rec.estado === "en_proceso" && <>Faltan <Monto cent={rec.faltaCent} /> para recuperar la inversión.</>}
                    {rec.estado === "recuperada" && "Inversión recuperada."}
                    {rec.estado === "excedente" && <>Inversión recuperada · excedente de <Monto cent={rec.excedenteCent} />.</>}
                    {" "}No es efectivo cobrado.
                  </span>
                </div>
              </section>

              <div className="grid grid-cols-2 gap-2.5">
                <Tarjeta className="flex flex-col gap-1">
                  <span className="text-xs text-[#6B6559]">Promedio diario del año</span>
                  <Monto cent={a.promedio_diario_cent} className="text-[22px] font-bold" />
                  <span className="text-[11px] text-[#6B6559]">Resultado ÷ {a.dias} {a.dias === 1 ? "día" : "días"}</span>
                </Tarjeta>
                <Tarjeta className="flex flex-col gap-1">
                  <span className="text-xs text-[#6B6559]">Margen sobre ventas</span>
                  <span className="num privado text-[22px] font-bold">{a.margen_pct == null ? "No aplica" : `${a.margen_pct}%`}</span>
                  <span className="text-[11px] text-[#6B6559]">Resultado ÷ ventas</span>
                </Tarjeta>
              </div>

              <Tarjeta className="flex flex-col gap-2.5">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-[15px] font-semibold first-letter:uppercase">
                    {new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${hoy}T00:00:00Z`))}
                  </h2>
                  <span className="text-xs text-[#6B6559]">{Number(hoy.slice(8))} de {diasDelMes(anio, mes)} días</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="flex flex-col gap-0.5"><span className="text-[11px] text-[#6B6559]">Margen realizado</span><Monto cent={datos.realizadoMes} className="text-base font-bold" /></div>
                  <div className="flex flex-col gap-0.5"><span className="text-[11px] text-[#6B6559]">Promedio diario</span><Monto cent={Math.round(promMes)} className="text-base font-bold" /></div>
                  <div className="flex flex-col gap-0.5"><span className="text-[11px] text-[#6B6559]">Cierre estimado</span><Monto cent={proyeccionMensual(promMes, anio, mes)} className="text-base font-bold text-[#6B6559]" /></div>
                </div>
                <span className="text-[11px] leading-snug text-[#6B6559]">
                  Ventas del mes menos el costo de esos boletos y los gastos. La inversión del mes no se resta aquí; ya cuenta en el resultado global.
                </span>
              </Tarjeta>

              <div className="grid grid-cols-2 gap-2.5">
                <Link href="/inventario" className="flex flex-col gap-1 rounded-2xl bg-[#F6ECE6] p-3.5">
                  <span className="text-xs font-semibold text-[#8A4426]">Inventario sin vender</span>
                  <Monto cent={datos.sinVenderCent} className="text-lg font-bold" />
                  <span className="text-[11px] text-[#6B5246]">Costo · {datos.sinVenderN} boletos</span>
                </Link>
                <Link href="/ventas?tab=conseguir" className="flex flex-col gap-1 rounded-2xl bg-[#FBF1DE] p-3.5">
                  <span className="text-xs font-semibold text-[#8A5A0B]">Vendido por conseguir</span>
                  <Monto cent={datos.porConseguirCent} className="text-lg font-bold" />
                  <span className="text-[11px] text-[#6B5A3C]">Fuera del resultado · {datos.porConseguirN} boletos</span>
                </Link>
                <Link href="/ventas?tab=cobrar" className="flex flex-col gap-1 rounded-2xl bg-[#EAF3EE] p-3.5">
                  <span className="text-xs font-semibold text-[#2F6B45]">Por cobrar</span>
                  <Monto cent={datos.porCobrarCent} className="text-lg font-bold" />
                  <span className="text-[11px] text-[#4F5B53]">{datos.porCobrarN} {datos.porCobrarN === 1 ? "venta" : "ventas"}</span>
                </Link>
                <Link href="/gastos" className="flex flex-col gap-1 rounded-2xl bg-[#FBECEC] p-3.5">
                  <span className="text-xs font-semibold text-[#A3232A]">Gastos del año</span>
                  <Monto cent={a.gastos_cent} className="text-lg font-bold" />
                  <span className="text-[11px] text-[#6B4E4E]">Recargas y otros</span>
                </Link>
              </div>

              <Tarjeta className="flex flex-col py-1.5">
                <h2 className="mt-2 mb-1 text-[15px] font-semibold">Pendientes</h2>
                {datos.porEntregar.n === 0 && datos.apartadosRevision === 0 && datos.cobrosVencidos === 0 && datos.porCerrar.length === 0 && datos.recargas.length === 0 && datos.pagosTarjeta.length === 0 && diasRespaldo !== null && diasRespaldo < 7 && (
                  <p className="py-2.5 text-sm text-[#6B6559]">Nada pendiente por ahora.</p>
                )}
                {datos.porEntregar.n > 0 && (
                  <Pendiente href="/ventas?tab=entregar" alerta titulo={`${datos.porEntregar.n} ${datos.porEntregar.n === 1 ? "venta" : "ventas"} por entregar`}
                    detalle={datos.porEntregar.proxima ? `La más próxima: ${datos.porEntregar.proxima.folio_interno} · ${datos.porEntregar.proxima.boletos_por_entregar} boletos · evento ${diasHasta(datos.porEntregar.proxima.fecha_evento) <= 0 ? "hoy o pasado" : `en ${diasHasta(datos.porEntregar.proxima.fecha_evento)} días`}` : undefined} />
                )}
                {datos.apartadosRevision > 0 && (
                  <Pendiente href="/ventas?tab=apartados" alerta titulo={`${datos.apartadosRevision} ${datos.apartadosRevision === 1 ? "apartado vencido" : "apartados vencidos"} · en revisión`} detalle="Confírmalos, extiéndelos o libéralos" />
                )}
                {(diasRespaldo === null || diasRespaldo >= 7) && (
                  <Pendiente href="/mas" titulo={diasRespaldo === null ? "Descarga tu primer respaldo" : `Último respaldo hace ${diasRespaldo} días`}
                    detalle="Más › Descargar respaldo. Guárdalo fuera del teléfono." />
                )}
                {datos.pagosTarjeta.map((p) => (
                  <Pendiente key={`${p.alias}-${p.pago}`} href="/tarjetas" alerta
                    titulo={`Pago de tarjeta ${p.alias} · ${fechaCortaISO(p.pago)}`}
                    detalle={`Compras del periodo: ${(p.totalCent / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN" })}`} />
                ))}
                {datos.recargas.length > 0 && (
                  <Pendiente href="/lineas" titulo={`${datos.recargas.length} ${datos.recargas.length === 1 ? "línea por recargar" : "líneas por recargar"}`}
                    detalle={datos.recargas.slice(0, 3).map((r) => `${r.numero} · ${fechaCortaISO(r.proxima_recarga)}`).join(", ")} />
                )}
                {datos.porCerrar.map((f) => (
                  <Pendiente key={f.funcion_id} href="/inventario" alerta
                    titulo={`${f.evento} ya pasó: ${f.disponibles} ${f.disponibles === 1 ? "boleto" : "boletos"} sin vender`}
                    detalle="Confírmalos como no vendidos en Inventario cuando ya no los vayas a vender" />
                ))}
                {datos.cobrosVencidos > 0 && (
                  <Pendiente href="/ventas?tab=cobrar" alerta titulo={`${datos.cobrosVencidos} ${datos.cobrosVencidos === 1 ? "cobro vencido" : "cobros vencidos"}`} detalle="Revisa las cuentas por cobrar" />
                )}
              </Tarjeta>
            </>
          );
        })()}
      </div>
    </main>
  );
}

function fechaCortaISO(f: string) {
  return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${f}T00:00:00Z`));
}

function Pendiente({ href, titulo, detalle, alerta }: { href: string; titulo: string; detalle?: string; alerta?: boolean }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 border-b border-[#F0ECE4] py-2.5 last:border-0">
      <span className={`h-2 w-2 shrink-0 rounded-full ${alerta ? "bg-[#B3262B]" : "bg-[#E3A73B]"}`} />
      <span className="flex flex-1 flex-col gap-0.5">
        <span className="text-sm font-medium">{titulo}</span>
        {detalle && <span className="text-xs text-[#6B6559]">{detalle}</span>}
      </span>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9A9387" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="shrink-0"><path d="M9 6l6 6-6 6" /></svg>
    </Link>
  );
}
