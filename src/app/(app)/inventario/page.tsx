"use client";

import { useEffect, useMemo, useState } from "react";
import { consulta, db, rpc } from "@/lib/datos";
import { fechaCorta, fechaHoraCorta } from "@/lib/fechas";
import { Aviso, Cargando, Chip, Monto, Pantalla, Segmentado, Tarjeta, claseInput } from "@/components/ui";
import { EditarCompra } from "@/components/EditarCompra";
import { formatoMXN } from "@/lib/finanzas";
import { useRol } from "@/lib/rol";
import Link from "next/link";

type Fila = {
  id: string; estado: string; seccion: string | null; fila: string | null; asiento: string | null; costo_cent: number;
  funcion_id: string; fecha_hora: string; evento: string; recinto: string;
  compra_id: string; compra_folio: string; folio_externo: string | null; fecha_compra: string;
  plataforma: string | null; correo: string | null; proveedor: string | null;
};

const FILTROS = [
  { id: "disponible", texto: "Disponibles" },
  { id: "apartado", texto: "Apartados" },
  { id: "vendido", texto: "Vendidos" },
  { id: "no_vendido", texto: "No vendidos" },
] as const;

const COLOR: Record<string, string> = {
  disponible: "bg-[#EAF3EE] text-[#084D3A]",
  apartado: "bg-[#FBF1DE] text-[#8A5A0B]",
  vendido: "bg-[#FBECEC] text-[#A3232A]",
  no_vendido: "bg-[#EDE8DE] text-[#4A4540] line-through",
};

const normal = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const zona = (b: { seccion: string | null; fila: string | null }) =>
  [b.seccion, b.fila && `fila ${b.fila}`].filter(Boolean).join(" · ") || "General";
/** "$1,239.00" si todos cuestan igual; "$1,239.00 a $1,239.01" si varían por el reparto. */
function costoUnitario(bs: { costo_cent: number }[]) {
  const min = Math.min(...bs.map((b) => b.costo_cent)), max = Math.max(...bs.map((b) => b.costo_cent));
  return min === max ? formatoMXN(min) : `${formatoMXN(min)} a ${formatoMXN(max)}`;
}

const porAsiento = (a: Fila, b: Fila) =>
  zona(a).localeCompare(zona(b), "es", { numeric: true }) || Number(a.asiento) - Number(b.asiento);

export default function Inventario() {
  const esAdmin = useRol() === "administrador";
  const [estados, setEstados] = useState<Set<string>>(new Set(["disponible", "apartado"]));
  const [vista, setVista] = useState<"zona" | "orden">("orden");
  const [texto, setTexto] = useState("");
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [cerrados, setCerrados] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);
  const [ahora] = useState(() => Date.now());
  const [editando, setEditando] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) { setTexto(q); setEstados(new Set(["disponible", "apartado", "vendido", "no_vendido"])); }
  }, []);

  useEffect(() => {
    setFilas(null);
    consulta(db().from("v_inventario")
      .select("id, estado, seccion, fila, asiento, costo_cent, funcion_id, fecha_hora, evento, recinto, compra_id, compra_folio, folio_externo, fecha_compra, plataforma, correo, proveedor")
      .in("estado", [...estados]).order("fecha_hora").limit(3000))
      .then((f) => setFilas(f as Fila[])).catch((e) => setError(e.message));
  }, [estados, version]);

  const funciones = useMemo(() => {
    if (!filas) return [];
    const t = normal(texto.trim());
    const m = new Map<string, { evento: string; recinto: string; fecha_hora: string; boletos: Fila[] }>();
    for (const f of filas) {
      const buscable = normal(`${f.evento} ${f.recinto} ${f.seccion ?? ""} ${f.fila ?? ""} ${f.compra_folio} ${f.folio_externo ?? ""} ${f.correo ?? ""} ${f.plataforma ?? ""}`);
      if (t && !buscable.includes(t)) continue;
      if (!m.has(f.funcion_id)) m.set(f.funcion_id, { evento: f.evento, recinto: f.recinto, fecha_hora: f.fecha_hora, boletos: [] });
      m.get(f.funcion_id)!.boletos.push(f);
    }
    return [...m.entries()];
  }, [filas, texto]);

  function alternarEstado(id: string) {
    const s = new Set(estados);
    if (s.has(id)) s.delete(id); else s.add(id);
    if (s.size) setEstados(s);
  }
  function alternarEvento(id: string, expandido: boolean) {
    const ab = new Set(abiertos), ce = new Set(cerrados);
    if (expandido) { ab.delete(id); ce.add(id); } else { ce.delete(id); ab.add(id); }
    setAbiertos(ab); setCerrados(ce);
  }

  async function cerrar(funcionId: string, evento: string, n: number) {
    if (!window.confirm(`¿Marcar como no vendidos los ${n} boletos disponibles de ${evento}? Úsalo solo cuando ya no los vayas a vender. No cambia tu resultado: su costo ya está en la inversión.`)) return;
    try { await rpc("cerrar_funcion", { p_funcion_id: funcionId }); setVersion((v) => v + 1); }
    catch (e) { setError((e as Error).message); }
  }

  return (
    <Pantalla titulo="Inventario">
      <input aria-label="Buscar" placeholder="Busca evento, sección, correo o folio" className={claseInput} value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div className="flex flex-wrap gap-1.5">
        {FILTROS.map((f) => <Chip key={f.id} activo={estados.has(f.id)} onClick={() => alternarEstado(f.id)}>{f.texto}</Chip>)}
      </div>
      <Segmentado etiquetaAccesible="Agrupar por" opciones={[{ valor: "orden", texto: "Por orden y correo" }, { valor: "zona", texto: "Por zona" }]} valor={vista} onCambio={setVista} />
      {error && <Aviso tono="error">{error}</Aviso>}
      {!filas && !error && <Cargando />}
      {filas && funciones.length === 0 && <Aviso>No hay boletos con esos filtros.</Aviso>}

      {funciones.map(([id, f]) => {
        const costo = f.boletos.reduce((s, b) => s + b.costo_cent, 0);
        const disponibles = f.boletos.filter((b) => b.estado === "disponible").length;
        const paso = new Date(f.fecha_hora).getTime() < ahora;

        // Grupos: por orden de compra (con plataforma, correo y folios) o por zona.
        const grupos = new Map<string, { titulo: string; detalle: string; boletos: Fila[] }>();
        for (const b of f.boletos) {
          const clave = vista === "orden" ? b.compra_id : zona(b);
          if (!grupos.has(clave)) {
            grupos.set(clave, vista === "orden"
              ? {
                  titulo: b.correo ?? b.proveedor ?? "Sin cuenta registrada",
                  detalle: [b.plataforma, b.folio_externo ? `orden ${b.folio_externo}` : null, b.compra_folio, `comprada ${fechaCorta(`${b.fecha_compra}T12:00:00Z`)}`].filter(Boolean).join(" · "),
                  boletos: [],
                }
              : { titulo: zona(b), detalle: "", boletos: [] });
          }
          grupos.get(clave)!.boletos.push(b);
        }

        const expandido = cerrados.has(id) ? false : abiertos.has(id) || texto.trim() !== "";
        return (
          <Tarjeta key={id} className="flex flex-col gap-2">
            <button onClick={() => alternarEvento(id, expandido)} aria-expanded={expandido} className="flex items-start justify-between gap-2 text-left">
              <span className="flex flex-col gap-0.5">
                <span className="text-[15px] font-semibold">{f.evento}</span>
                <span className={`text-xs ${paso ? "font-semibold text-[#8A5A0B]" : "text-[#6B6559]"}`}>{f.recinto} · {fechaHoraCorta(f.fecha_hora)}{paso ? " · ya pasó" : ""}</span>
              </span>
              <span className="flex items-start gap-2">
                <span className="flex flex-col items-end gap-0.5">
                  <span className="text-sm font-bold">{disponibles} <span className="font-normal text-[#6B6559]">disp. de {f.boletos.length}</span></span>
                  <Monto cent={costo} className="text-xs text-[#6B6559]" />
                </span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6B6559" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true" className={`mt-0.5 transition-transform ${expandido ? "rotate-180" : ""}`}><path d="M6 9l6 6 6-6" /></svg>
              </span>
            </button>
            <BarraEstados boletos={f.boletos} />

            {expandido && [...grupos.entries()].map(([clave, g]) => {
              const disp = g.boletos.filter((b) => b.estado === "disponible").length;
              const zonasDelGrupo = [...new Set(g.boletos.map(zona))];
              return (
                <div key={clave} className="flex flex-col gap-1.5 border-t border-[#F0ECE4] pt-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-[13px] font-semibold">{g.titulo}</span>
                      {g.detalle && <span className="text-[11px] text-[#6B6559]">{g.detalle}</span>}
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="rounded-md bg-[#EAF3EE] px-1.5 py-0.5 text-xs font-semibold text-[#084D3A]">{disp} de {g.boletos.length}</span>
                      {vista === "orden" && editando !== clave && (
                        <span className="flex gap-2">
                          {esAdmin && (
                            <Link href={`/auditoria?registro=${clave}&titulo=${encodeURIComponent(g.boletos[0]?.compra_folio ?? "")}&volver=/inventario`}
                              className="min-h-8 px-1 text-xs font-semibold text-[#6B6559]">Historial</Link>
                          )}
                          <button onClick={() => setEditando(clave)} className="min-h-8 px-1 text-xs font-semibold text-[#B3262B]">Editar</button>
                        </span>
                      )}
                    </span>
                  </div>
                  <span className="num privado text-xs font-semibold text-[#1B1814]">Costo {costoUnitario(g.boletos)} c/u</span>
                  {vista === "orden" && editando === clave && (
                    <EditarCompra compraId={clave} onCancelar={() => setEditando(null)} onListo={() => { setEditando(null); setVersion((v) => v + 1); }} />
                  )}
                  {zonasDelGrupo.map((z) => (
                    <div key={z} className="flex flex-wrap items-center gap-1">
                      {vista === "orden" && <span className="mr-1 text-xs text-[#6B6559]">{z}</span>}
                      {g.boletos.filter((b) => zona(b) === z).sort(porAsiento).map((b) => (
                        <span key={b.id} title={`${b.estado.replace("_", " ")} · costo $${(b.costo_cent / 100).toFixed(2)}`}
                          className={`min-w-8 rounded-md px-1.5 py-0.5 text-center text-xs font-semibold ${COLOR[b.estado] ?? ""}`}>
                          {b.asiento ?? "·"}
                        </span>
                      ))}
                    </div>
                  ))}
                  {vista === "zona" && (
                    <span className="text-[11px] text-[#6B6559]">
                      {[...new Set(g.boletos.map((b) => b.correo ?? b.proveedor ?? "sin cuenta"))].join(" · ")}
                    </span>
                  )}
                </div>
              );
            })}

            {expandido && paso && disponibles > 0 && (
              <button onClick={() => cerrar(id, f.evento, disponibles)} className="min-h-11 rounded-[10px] border border-[#E3A73B] text-sm font-semibold text-[#8A5A0B]">
                Marcar {disponibles} como no vendidos
              </button>
            )}
          </Tarjeta>
        );
      })}
      <span className="text-[11px] text-[#6B6559]">Verde = disponible · naranja = apartado · gris = vendido · rojo = no vendido.</span>
    </Pantalla>
  );
}

/** Barra delgada: vendidos (rojo), apartados (mostaza) y libres (verde) de un evento. */
function BarraEstados({ boletos }: { boletos: { estado: string }[] }) {
  const n = (e: string) => boletos.filter((b) => b.estado === e).length;
  const partes = [
    { k: "vendido", c: "bg-[#B3262B]" }, { k: "apartado", c: "bg-[#E3A73B]" },
    { k: "disponible", c: "bg-[#2F6B45]" }, { k: "no_vendido", c: "bg-[#B9B2A5]" },
  ].map((p) => ({ ...p, v: n(p.k) })).filter((p) => p.v > 0);
  if (!boletos.length) return null;
  return (
    <div className="flex h-1 gap-[2px] overflow-hidden rounded-full bg-[#F0ECE4]" aria-hidden="true">
      {partes.map((p) => <span key={p.k} className={`rounded-full ${p.c}`} style={{ flex: p.v }} />)}
    </div>
  );
}
