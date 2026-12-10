"use client";

import { useEffect, useMemo, useState } from "react";
import { consulta, db } from "@/lib/datos";
import { fechaHoraCorta } from "@/lib/fechas";
import { Aviso, Cargando, Chip, Monto, Pantalla, Tarjeta, claseInput } from "@/components/ui";

type Fila = {
  id: string; estado: string; seccion: string | null; fila: string | null; asiento: string | null; costo_cent: number;
  funcion_id: string; fecha_hora: string; evento: string; recinto: string; compra_folio: string;
};

const FILTROS = [
  { id: "disponible", texto: "Disponibles" },
  { id: "apartado", texto: "Apartados" },
  { id: "vendido", texto: "Vendidos" },
  { id: "no_vendido", texto: "No vendidos" },
] as const;

export default function Inventario() {
  const [estados, setEstados] = useState<Set<string>>(new Set(["disponible", "apartado"]));
  const [texto, setTexto] = useState("");
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);

  useEffect(() => {
    setFilas(null);
    consulta(db().from("v_inventario").select("id, estado, seccion, fila, asiento, costo_cent, funcion_id, fecha_hora, evento, recinto, compra_folio")
      .in("estado", [...estados]).order("fecha_hora").limit(2000))
      .then((f) => setFilas(f as Fila[])).catch((e) => setError(e.message));
  }, [estados]);

  const funciones = useMemo(() => {
    if (!filas) return [];
    const t = texto.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
    const m = new Map<string, { evento: string; recinto: string; fecha_hora: string; boletos: Fila[] }>();
    for (const f of filas) {
      const buscable = `${f.evento} ${f.recinto} ${f.seccion ?? ""} ${f.fila ?? ""} ${f.compra_folio}`.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
      if (t && !buscable.includes(t)) continue;
      if (!m.has(f.funcion_id)) m.set(f.funcion_id, { evento: f.evento, recinto: f.recinto, fecha_hora: f.fecha_hora, boletos: [] });
      m.get(f.funcion_id)!.boletos.push(f);
    }
    return [...m.entries()];
  }, [filas, texto]);

  function alternar(id: string) {
    const s = new Set(estados);
    if (s.has(id)) s.delete(id); else s.add(id);
    if (s.size) setEstados(s);
  }

  return (
    <Pantalla titulo="Inventario">
      <input aria-label="Buscar" placeholder="Busca evento, sección, fila o folio" className={claseInput} value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div className="flex flex-wrap gap-1.5">
        {FILTROS.map((f) => <Chip key={f.id} activo={estados.has(f.id)} onClick={() => alternar(f.id)}>{f.texto}</Chip>)}
      </div>
      {error && <Aviso tono="error">{error}</Aviso>}
      {!filas && !error && <Cargando />}
      {filas && funciones.length === 0 && <Aviso>No hay boletos con esos filtros.</Aviso>}
      {funciones.map(([id, f]) => {
        const grupos = new Map<string, Fila[]>();
        for (const b of f.boletos) {
          const k = [b.seccion, b.fila && `fila ${b.fila}`].filter(Boolean).join(" · ") || "General";
          grupos.set(k, [...(grupos.get(k) ?? []), b]);
        }
        const costo = f.boletos.reduce((s, b) => s + b.costo_cent, 0);
        return (
          <Tarjeta key={id} className="flex flex-col gap-2">
            <button onClick={() => setAbierto(abierto === id ? null : id)} className="flex items-start justify-between gap-2 text-left">
              <span className="flex flex-col gap-0.5">
                <span className="text-[15px] font-semibold">{f.evento}</span>
                <span className="text-xs text-[#5C6066]">{f.recinto} · {fechaHoraCorta(f.fecha_hora)}</span>
              </span>
              <span className="flex flex-col items-end gap-0.5">
                <span className="text-sm font-bold">{f.boletos.length}</span>
                <Monto cent={costo} className="text-xs text-[#5C6066]" />
              </span>
            </button>
            {abierto === id && [...grupos].map(([k, bs]) => (
              <div key={k} className="flex flex-col gap-1 border-t border-[#EEECE6] pt-2">
                <span className="text-[13px] font-semibold">{k} <span className="font-normal text-[#5C6066]">· {bs.length}</span></span>
                <div className="flex flex-wrap gap-1">
                  {bs.sort((a, b) => Number(a.asiento) - Number(b.asiento)).map((b) => (
                    <span key={b.id} title={`${b.compra_folio} · costo ${(b.costo_cent / 100).toFixed(2)}`}
                      className={`min-w-9 rounded-md px-1.5 py-1 text-center text-xs font-semibold ${b.estado === "disponible" ? "bg-[#E6F4EE] text-[#084D3A]" : b.estado === "apartado" ? "bg-[#FFF4E8] text-[#8A3E06]" : "bg-[#EEECE6] text-[#5C6066]"}`}>
                      {b.asiento ?? "·"}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </Tarjeta>
        );
      })}
    </Pantalla>
  );
}
