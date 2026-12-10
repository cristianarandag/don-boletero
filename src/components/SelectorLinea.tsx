"use client";

import { useEffect, useState } from "react";
import { consulta, db } from "@/lib/datos";
import { claseInput } from "./ui";

type Linea = { id: string; numero: string; compania: string | null };

/** Elige el teléfono (línea) de una cuenta, o da de alta uno nuevo escribiendo el número. */
export function SelectorLinea({ valor, onCambio, id }: { valor: string; onCambio: (lineaId: string) => void; id: string }) {
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [nueva, setNueva] = useState(false);
  const [numero, setNumero] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    consulta(db().from("lineas").select("id, numero, compania").order("numero")).then((l) => setLineas(l as Linea[])).catch(() => {});
  }, []);

  async function guardar() {
    setError(null);
    const limpio = numero.replace(/\D/g, "");
    if (limpio.length !== 10) { setError("El número debe tener 10 dígitos."); return; }
    try {
      // Una línea puede servir para varias cuentas: si ya existe, se reutiliza.
      const existente = lineas.find((l) => l.numero === limpio)
        ?? await consulta(db().from("lineas").select("id, numero, compania").eq("numero", limpio).maybeSingle()) as Linea | null;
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
      {lineas.map((l) => <option key={l.id} value={l.id}>{l.numero}{l.compania ? ` · ${l.compania}` : ""}</option>)}
      <option value="+">+ Nuevo número</option>
    </select>
  );
}
