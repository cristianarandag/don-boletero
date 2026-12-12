"use client";

import { useEffect, useState } from "react";
import { consulta, db } from "@/lib/datos";
import { claseInput } from "./ui";

type Linea = { id: string; numero: string; compania: string | null };

/**
 * Elige el teléfono (línea) de una cuenta, o da de alta uno nuevo escribiendo el número.
 * Un teléfono solo puede estar en una cuenta por plataforma: los ya usados en esa plataforma aparecen bloqueados.
 */
export function SelectorLinea({ valor, onCambio, id, plataformaId, cuentaId }:
  { valor: string; onCambio: (lineaId: string) => void; id: string; plataformaId: string; cuentaId?: string }) {
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [nueva, setNueva] = useState(false);
  const [numero, setNumero] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ocupadas, setOcupadas] = useState<Map<string, string>>(new Map()); // línea → cuenta que ya la usa

  useEffect(() => {
    consulta(db().from("lineas").select("id, numero, compania").order("numero")).then((l) => setLineas(l as Linea[])).catch(() => {});
  }, []);

  useEffect(() => {
    if (!plataformaId) return;
    consulta(db().from("cuentas_plataforma").select("id, linea_id, identificador, correos(email)").eq("plataforma_id", plataformaId).not("linea_id", "is", null))
      .then((cs) => setOcupadas(new Map((cs as unknown as { id: string; linea_id: string; identificador: string | null; correos: { email: string } | null }[])
        .filter((c) => c.id !== cuentaId).map((c) => [c.linea_id, c.correos?.email ?? c.identificador ?? "otra cuenta"]))))
      .catch(() => {});
  }, [plataformaId, cuentaId]);

  // Si el teléfono sugerido ya lo usa otra cuenta de esta plataforma, se quita para que elija otro.
  useEffect(() => {
    if (valor && ocupadas.has(valor)) onCambio("");
  }, [valor, ocupadas, onCambio]);

  async function guardar() {
    setError(null);
    const limpio = numero.replace(/\D/g, "");
    if (limpio.length !== 10) { setError("El número debe tener 10 dígitos."); return; }
    try {
      // Una línea puede servir para varias cuentas: si ya existe, se reutiliza.
      const existente = lineas.find((l) => l.numero === limpio)
        ?? await consulta(db().from("lineas").select("id, numero, compania").eq("numero", limpio).maybeSingle()) as Linea | null;
      if (existente && ocupadas.has(existente.id)) {
        setError(`Ese teléfono ya está en ${ocupadas.get(existente.id)} en esta plataforma.`); return;
      }
      const linea = existente ?? await consulta(db().from("lineas").insert({ numero: limpio }).select("id, numero, compania").single()) as Linea;
      if (!lineas.some((l) => l.id === linea.id)) setLineas((x) => [...x, linea].sort((a, b) => a.numero.localeCompare(b.numero)));
      onCambio(linea.id); setNueva(false); setNumero("");
    } catch (e) { setError((e as Error).message); }
  }

  if (nueva) {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex gap-2">
          <input id={id} aria-label="Número de teléfono" type="tel" inputMode="numeric" placeholder="10 dígitos" className={claseInput} value={numero}
            onChange={(e) => setNumero(e.target.value)} autoFocus />
          <button type="button" onClick={guardar} className="min-h-12 shrink-0 rounded-xl bg-[#16181B] px-3 text-sm font-semibold text-white">Usar</button>
        </div>
        {error && <span className="text-xs text-[#8A1C1C]">{error}</span>}
        <button type="button" onClick={() => setNueva(false)} className="self-start text-xs text-[#5C6066]">Cancelar</button>
      </div>
    );
  }

  return (
    <select id={id} className={claseInput} value={valor} onChange={(e) => {
      if (e.target.value === "+") { setNueva(true); return; }
      onCambio(e.target.value);
    }}>
      <option value="">Elige el teléfono…</option>
      {lineas.map((l) => (
        <option key={l.id} value={l.id} disabled={ocupadas.has(l.id)}>
          {l.numero}{l.compania ? ` · ${l.compania}` : ""}{ocupadas.has(l.id) ? ` · ya en ${ocupadas.get(l.id)}` : ""}
        </option>
      ))}
      <option value="+">+ Nuevo número</option>
    </select>
  );
}
