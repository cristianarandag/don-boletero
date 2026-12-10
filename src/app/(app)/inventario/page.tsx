"use client";

import { useEffect, useMemo, useState } from "react";
import { consulta, db, rpc } from "@/lib/datos";
import { fechaCorta, fechaHoraCorta } from "@/lib/fechas";
import { Aviso, Cargando, Chip, Monto, Pantalla, Segmentado, Tarjeta, claseInput } from "@/components/ui";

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
  disponible: "bg-[#E6F4EE] text-[#084D3A]",
  apartado: "bg-[#FFF4E8] text-[#8A3E06]",
  vendido: "bg-[#EEECE6] text-[#5C6066]",
  no_vendido: "bg-[#FDECEC] text-[#8A1C1C]",
};

const normal = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const zona = (b: { seccion: string | null; fila: string | null }) =>
  [b.seccion, b.fila && `fila ${b.fila}`].filter(Boolean).join(" · ") || "General";
const porAsiento = (a: Fila, b: Fila) =>
  zona(a).localeCompare(zona(b), "es", { numeric: true }) || Number(a.asiento) - Number(b.asiento);

export default function Inventario() {
  const [estados, setEstados] = useState<Set<string>>(new Set(["disponible", "apartado"]));
  const [vista, setVista] = useState<"zona" | "orden">("orden");
  const [texto, setTexto] = useState("");
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);
  const [ahora] = useState(() => Date.now());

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
  function alternarAbierto(id: string) {
    const s = new Set(abierto);
    if (s.has(id)) s.delete(id); else s.add(id);
    setAbierto(s);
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

        return (
          <Tarjeta key={id} className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <span className="flex flex-col gap-0.5">
                <span className="text-[15px] font-semibold">{f.evento}</span>
                <span className={`text-xs ${paso ? "font-semibold text-[#8A3E06]" : "text-[#5C6066]"}`}>{f.recinto} · {fechaHoraCorta(f.fecha_hora)}{paso ? " · ya pasó" : ""}</span>
              </span>
              <span className="flex flex-col items-end gap-0.5">
                <span className="text-sm font-bold">{f.boletos.length}</span>
                <Monto cent={costo} className="text-xs text-[#5C6066]" />
              </span>
            </div>

            {[...grupos.entries()].map(([clave, g]) => {
              const llave = `${id}:${clave}`;
              const disp = g.boletos.filter((b) => b.estado === "disponible").length;
              const zonas = vista === "orden" ? [...new Set(g.boletos.map(zona))].join(", ") : "";
              return (
                <div key={clave} className="border-t border-[#EEECE6] pt-2">
                  <button onClick={() => alternarAbierto(llave)} aria-expanded={abierto.has(llave)} className="flex w-full items-start justify-between gap-2 text-left">
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-[13px] font-semibold">{g.titulo}</span>
                      {g.detalle && <span className="text-[11px] text-[#5C6066]">{g.detalle}</span>}
                      {zonas && <span className="text-[11px] text-[#5C6066]">{zonas}</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 text-xs">
                      <span className="rounded-md bg-[#E6F4EE] px-1.5 py-0.5 font-semibold text-[#084D3A]">{disp} disp.</span>
                      <span className="text-[#5C6066]">de {g.boletos.length}</span>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#5C6066" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true" className={abierto.has(llave) ? "rotate-180" : ""}><path d="M6 9l6 6 6-6" /></svg>
                    </span>
                  </button>
                  {abierto.has(llave) && (
                    <div className="mt-2 flex flex-col gap-1.5">
                      {[...new Set(g.boletos.map(zona))].map((z) => (
                        <div key={z} className="flex flex-col gap-1">
                          {vista === "orden" && <span className="text-[11px] font-semibold text-[#5C6066]">{z}</span>}
                          <div className="flex flex-wrap gap-1">
                            {g.boletos.filter((b) => zona(b) === z).sort(porAsiento).map((b) => (
                              <span key={b.id} title={`${b.estado.replace("_", " ")} · costo $${(b.costo_cent / 100).toFixed(2)}`}
                                className={`min-w-9 rounded-md px-1.5 py-1 text-center text-xs font-semibold ${COLOR[b.estado] ?? ""}`}>
                                {b.asiento ?? "·"}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                      {vista === "zona" && (
                        <span className="text-[11px] text-[#5C6066]">
                          {[...new Set(g.boletos.map((b) => b.correo ?? b.proveedor ?? "sin cuenta"))].join(" · ")}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {paso && disponibles > 0 && (
              <button onClick={() => cerrar(id, f.evento, disponibles)} className="min-h-11 rounded-[10px] border border-[#C2570C] text-sm font-semibold text-[#8A3E06]">
                Marcar {disponibles} como no vendidos
              </button>
            )}
          </Tarjeta>
        );
      })}
      <span className="text-[11px] text-[#5C6066]">Verde = disponible · naranja = apartado · gris = vendido · rojo = no vendido.</span>
    </Pantalla>
  );
}
