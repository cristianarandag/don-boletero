"use client";

import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { consulta, db, rpc } from "@/lib/datos";
import { hoyEstadistico, hoyMty, inicioDeAnio, primeroDeMes } from "@/lib/fechas";
import { formatoMXN } from "@/lib/finanzas";
import { Aviso, Cargando, Chip, Monto, Pantalla, Segmentado, Tarjeta } from "@/components/ui";

// Paleta validada (referencia del sistema de gráficas): slot 1 azul, slot 2 naranja.
const AZUL = "#257de0";
const NARANJA = "#f47230";
const TINTA2 = "#5C6066";
const REJILLA = "#EEECE6";

type Dia = { fecha: string; inversion_cent: number; ventas_cent: number; gastos_cent: number; resultado_dia_cent: number; resultado_acumulado_cent: number; promedio_diario_cent: number };
type Evento = { evento_id: string; evento: string; recinto: string; inversion_cent: number; ventas_cent: number; costo_sin_vender_cent: number; sin_vender: number; vendidos: number; gastos_cent: number; resultado_cent: number };

const pesos = (cent: number) => formatoMXN(cent).replace(/\.00$/, "");
const compacto = (cent: number) => new Intl.NumberFormat("es-MX", { notation: "compact", maximumFractionDigits: 1 }).format(cent / 100);
const diaCorto = (f: string) => new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${f}T00:00:00Z`));

export default function Reportes() {
  const [porReal, setPorReal] = useState<"estadistica" | "real">("estadistica");
  const [periodo, setPeriodo] = useState<"mes" | "anio" | "todo">("todo");
  const [serie, setSerie] = useState<Dia[] | null>(null);
  const [eventos, setEventos] = useState<Evento[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const real = porReal === "real";
  const hasta = real ? hoyMty() : hoyEstadistico();
  const inicioTodo = real ? "2026-12-01" : "2027-01-01";
  const desde = periodo === "mes" ? primeroDeMes(hasta) : periodo === "anio" ? inicioDeAnio(hasta) : inicioTodo;
  const desdeValido = desde < inicioTodo ? inicioTodo : desde;

  useEffect(() => {
    setSerie(null);
    rpc<Dia[]>("serie_diaria", { p_desde: desdeValido, p_hasta: hasta, p_por_fecha_real: real }).then(setSerie).catch((e) => setError(e.message));
  }, [desdeValido, hasta, real]);

  useEffect(() => {
    consulta(db().from("v_rentabilidad_evento").select("*")).then((e) => setEventos((e as Evento[]).sort((a, b) => b.resultado_cent - a.resultado_cent))).catch((e) => setError(e.message));
  }, []);

  const acumulado = useMemo(() => (serie ?? []).reduce<{ fecha: string; Inversión: number; Ventas: number; resultado: number; promedio: number }[]>((arr, d) => {
    const previo = arr.at(-1);
    arr.push({
      fecha: d.fecha,
      Inversión: (previo?.Inversión ?? 0) + d.inversion_cent,
      Ventas: (previo?.Ventas ?? 0) + d.ventas_cent,
      resultado: d.resultado_acumulado_cent,
      promedio: Math.round(d.promedio_diario_cent),
    });
    return arr;
  }, []), [serie]);
  const ultimo = acumulado.at(-1);

  return (
    <Pantalla titulo="Reportes" cerrarA="/mas">
      <Segmentado etiquetaAccesible="Tipo de fecha" opciones={[{ valor: "estadistica", texto: "Fecha estadística" }, { valor: "real", texto: "Fecha real" }]} valor={porReal} onCambio={setPorReal} />
      <div className="flex gap-1.5">
        <Chip activo={periodo === "mes"} onClick={() => setPeriodo("mes")}>Este mes</Chip>
        <Chip activo={periodo === "anio"} onClick={() => setPeriodo("anio")}>Este año</Chip>
        <Chip activo={periodo === "todo"} onClick={() => setPeriodo("todo")}>Desde el inicio</Chip>
      </div>
      {!real && hoyMty() < "2027-01-01" && <Aviso tono="alerta">Por fecha estadística todo lo de diciembre cuenta el 1 de enero de 2027, así que las gráficas tienen un solo día. Cambia a Fecha real para ver diciembre día por día.</Aviso>}
      {error && <Aviso tono="error">{error}</Aviso>}
      {!serie && !error && <Cargando />}

      {serie && ultimo && (
        <>
          <Tarjeta className="privado flex flex-col gap-2">
            <h2 className="text-[15px] font-semibold">Inversión y ventas acumuladas</h2>
            <span className="text-xs text-[#5C6066]">{diaCorto(desdeValido)} a {diaCorto(hasta)} · Ventas <Monto cent={ultimo.Ventas} /> · Inversión <Monto cent={ultimo.Inversión} /></span>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={acumulado} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={REJILLA} vertical={false} />
                  <XAxis dataKey="fecha" tickFormatter={diaCorto} tick={{ fontSize: 11, fill: TINTA2 }} axisLine={false} tickLine={false} minTickGap={24} />
                  <YAxis tickFormatter={compacto} tick={{ fontSize: 11, fill: TINTA2 }} axisLine={false} tickLine={false} width={44} />
                  <Tooltip formatter={(v) => pesos(Number(v))} labelFormatter={(l) => diaCorto(String(l))} />
                  <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="Inversión" stroke={AZUL} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                  <Line type="monotone" dataKey="Ventas" stroke={NARANJA} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <span className="text-[11px] text-[#5C6066]">Cuando la línea de ventas pasa a la de inversión, la inversión está recuperada.</span>
          </Tarjeta>

          <Tarjeta className="privado flex flex-col gap-2">
            <h2 className="text-[15px] font-semibold">Resultado acumulado</h2>
            <span className="text-xs text-[#5C6066]">Al {diaCorto(hasta)}: <Monto cent={ultimo.resultado} className="font-semibold text-[#16181B]" /></span>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={acumulado} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={REJILLA} vertical={false} />
                  <XAxis dataKey="fecha" tickFormatter={diaCorto} tick={{ fontSize: 11, fill: TINTA2 }} axisLine={false} tickLine={false} minTickGap={24} />
                  <YAxis tickFormatter={compacto} tick={{ fontSize: 11, fill: TINTA2 }} axisLine={false} tickLine={false} width={44} />
                  <Tooltip formatter={(v) => [pesos(Number(v)), "Resultado"]} labelFormatter={(l) => diaCorto(String(l))} />
                  <Line type="monotone" dataKey="resultado" stroke={AZUL} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Tarjeta>

          <Tarjeta className="privado flex flex-col gap-2">
            <h2 className="text-[15px] font-semibold">Promedio diario</h2>
            <span className="text-xs text-[#5C6066]">Resultado acumulado entre días transcurridos. Hoy: <Monto cent={ultimo.promedio} className="font-semibold text-[#16181B]" /></span>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={acumulado} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={REJILLA} vertical={false} />
                  <XAxis dataKey="fecha" tickFormatter={diaCorto} tick={{ fontSize: 11, fill: TINTA2 }} axisLine={false} tickLine={false} minTickGap={24} />
                  <YAxis tickFormatter={compacto} tick={{ fontSize: 11, fill: TINTA2 }} axisLine={false} tickLine={false} width={44} />
                  <Tooltip formatter={(v) => [pesos(Number(v)), "Promedio diario"]} labelFormatter={(l) => diaCorto(String(l))} />
                  <Line type="monotone" dataKey="promedio" stroke={AZUL} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Tarjeta>
        </>
      )}

      {eventos && eventos.length > 0 && (
        <Tarjeta className="privado flex flex-col gap-2">
          <h2 className="text-[15px] font-semibold">Resultado por evento</h2>
          <span className="text-xs text-[#5C6066]">Ventas del evento menos todo lo invertido en él y sus gastos. Azul gana, naranja pierde (todavía).</span>
          <div style={{ height: Math.max(120, eventos.length * 36) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={eventos} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }} barCategoryGap={8}>
                <CartesianGrid stroke={REJILLA} horizontal={false} />
                <XAxis type="number" tickFormatter={compacto} tick={{ fontSize: 11, fill: TINTA2 }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="evento" width={110} tick={{ fontSize: 11, fill: "#16181B" }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(v) => [pesos(Number(v)), "Resultado"]} />
                <Bar dataKey="resultado_cent" radius={[0, 4, 4, 0]} maxBarSize={18}>
                  {eventos.map((e) => <Cell key={e.evento_id} fill={e.resultado_cent >= 0 ? AZUL : NARANJA} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-col">
            {eventos.map((e) => (
              <div key={e.evento_id} className="flex flex-col gap-0.5 border-t border-[#EEECE6] py-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-[#16181B]">{e.evento}</span>
                  <Monto cent={e.resultado_cent} className={`font-bold ${e.resultado_cent < 0 ? "text-[#8A3E06]" : "text-[#16181B]"}`} />
                </div>
                <span className="text-[#5C6066]">
                  Invertido {pesos(e.inversion_cent)} · Vendido {pesos(e.ventas_cent)} ({e.vendidos}) · Sin vender {pesos(e.costo_sin_vender_cent)} ({e.sin_vender})
                  {e.gastos_cent ? ` · Gastos ${pesos(e.gastos_cent)}` : ""}
                </span>
              </div>
            ))}
          </div>
        </Tarjeta>
      )}
    </Pantalla>
  );
}
