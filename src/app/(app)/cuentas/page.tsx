"use client";

import { useEffect, useState } from "react";
import { consulta, db } from "@/lib/datos";
import { fechaCorta, hoyMty } from "@/lib/fechas";
import { Aviso, Campo, Cargando, Chip, Pantalla, Tarjeta, claseInput } from "@/components/ui";
import { SelectorLinea } from "@/components/SelectorLinea";

type Cuenta = {
  id: string; plataforma_id: string; plataforma: string; correo: string | null; identificador: string | null;
  linea_id: string | null; linea: string | null; estado: string; estado_codigos: string; ultima_prueba: string | null;
  disponibles: number; apartados: number; compras: number;
};

const CODIGOS: Record<string, { texto: string; clase: string }> = {
  normal: { texto: "Recibe códigos", clase: "bg-[#E6F4EE] text-[#084D3A]" },
  intermitente: { texto: "Intermitente", clase: "bg-[#FFF4E8] text-[#8A3E06]" },
  no_recibe: { texto: "No recibe códigos", clase: "bg-[#FDECEC] text-[#8A1C1C]" },
  pendiente_prueba: { texto: "Pendiente de prueba", clase: "bg-[#EEECE6] text-[#5C6066]" },
};

const normal = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

export default function Cuentas() {
  const [cuentas, setCuentas] = useState<Cuenta[] | null>(null);
  const [texto, setTexto] = useState("");
  const [filtro, setFiltro] = useState<"todas" | "problemas" | "sinTelefono">("todas");
  const [abierta, setAbierta] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    consulta(db().from("v_cuentas_resumen").select("*").order("correo"))
      .then((c) => setCuentas(c as Cuenta[])).catch((e) => setError(e.message));
  }, [version]);

  const t = normal(texto.trim());
  const visibles = (cuentas ?? []).filter((c) =>
    (!t || normal(`${c.correo ?? ""} ${c.plataforma} ${c.identificador ?? ""} ${c.linea ?? ""}`).includes(t)) &&
    (filtro === "todas" || (filtro === "problemas" && (c.estado_codigos !== "normal" || c.estado !== "activa")) || (filtro === "sinTelefono" && !c.linea_id)));
  const sinTelefono = (cuentas ?? []).filter((c) => !c.linea_id && c.estado === "activa").length;

  return (
    <Pantalla titulo="Cuentas" cerrarA="/mas">
      <input aria-label="Buscar cuenta" placeholder="Busca por correo, plataforma o línea" className={claseInput} value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div className="flex flex-wrap gap-1.5">
        <Chip activo={filtro === "todas"} onClick={() => setFiltro("todas")}>Todas</Chip>
        <Chip activo={filtro === "sinTelefono"} onClick={() => setFiltro("sinTelefono")}>Sin teléfono</Chip>
        <Chip activo={filtro === "problemas"} onClick={() => setFiltro("problemas")}>Con problemas o sin probar</Chip>
      </div>
      {sinTelefono > 0 && filtro !== "sinTelefono" && (
        <Aviso tono="alerta">{sinTelefono} {sinTelefono === 1 ? "cuenta no tiene" : "cuentas no tienen"} teléfono ligado. Ábrela y elige o escribe su número.</Aviso>
      )}
      <span className="text-[11px] text-[#5C6066]">Las cuentas nuevas se agregan desde Nueva compra. Nunca se guardan contraseñas ni códigos.</span>
      {error && <Aviso tono="error">{error}</Aviso>}
      {!cuentas && !error && <Cargando />}
      {cuentas && visibles.length === 0 && <Aviso>{cuentas.length === 0 ? "Todavía no hay cuentas." : "Ninguna cuenta coincide."}</Aviso>}
      {visibles.map((c) => {
        const cod = CODIGOS[c.estado_codigos] ?? CODIGOS.pendiente_prueba;
        return (
          <Tarjeta key={c.id} className={`flex flex-col gap-2 ${c.estado !== "activa" ? "opacity-60" : ""}`}>
            <button onClick={() => setAbierta(abierta === c.id ? null : c.id)} aria-expanded={abierta === c.id} className="flex items-start justify-between gap-2 text-left">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-[15px] font-semibold">{c.correo ?? c.identificador ?? "Cuenta"}</span>
                <span className="text-xs text-[#5C6066]">
                  {[c.plataforma, c.linea && `línea ${c.linea}`, c.estado !== "activa" && c.estado].filter(Boolean).join(" · ")}
                </span>
                <span className="text-[11px] text-[#5C6066]">
                  {c.disponibles} disponibles{c.apartados ? ` · ${c.apartados} apartados` : ""} · {c.compras} compras
                  {c.ultima_prueba ? ` · probada ${fechaCorta(`${c.ultima_prueba}T12:00:00Z`)}` : ""}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${cod.clase}`}>{cod.texto}</span>
                {!c.linea_id && <span className="rounded-md bg-[#FFF4E8] px-1.5 py-0.5 text-[11px] font-semibold text-[#8A3E06]">Sin teléfono</span>}
              </span>
            </button>
            {abierta === c.id && <Ficha c={c} onCambio={() => setVersion((v) => v + 1)} />}
          </Tarjeta>
        );
      })}
    </Pantalla>
  );
}

type Incidencia = { id: number; estado_codigos: string; nota: string | null; fecha: string };

function Ficha({ c, onCambio }: { c: Cuenta; onCambio: () => void }) {
  const [lineaId, setLineaId] = useState(c.linea_id ?? "");
  const [estado, setEstado] = useState(c.estado);
  const [identificador, setIdentificador] = useState(c.identificador ?? "");
  const [historial, setHistorial] = useState<Incidencia[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    consulta(db().from("cuenta_incidencias").select("id, estado_codigos, nota, fecha").eq("cuenta_id", c.id).order("creado_en", { ascending: false }).limit(10))
      .then((h) => setHistorial(h as Incidencia[])).catch(() => {});
  }, [c.id]);

  async function probar(resultado: string) {
    try {
      await consulta(db().from("cuentas_plataforma").update({ estado_codigos: resultado, ultima_prueba: hoyMty() }).eq("id", c.id).select("id"));
      const nota = resultado !== "normal" ? window.prompt("¿Quieres anotar qué pasó? (opcional)") : null;
      if (nota?.trim()) {
        const [ultima] = await consulta(db().from("cuenta_incidencias").select("id").eq("cuenta_id", c.id).order("creado_en", { ascending: false }).limit(1)) as { id: number }[];
        if (ultima) await consulta(db().from("cuenta_incidencias").update({ nota: nota.trim() }).eq("id", ultima.id).select("id"));
      }
      onCambio();
    } catch (e) { setError((e as Error).message); }
  }

  async function guardar() {
    try {
      await consulta(db().from("cuentas_plataforma").update({ linea_id: lineaId || null, estado, identificador: identificador.trim() || null }).eq("id", c.id).select("id"));
      onCambio();
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-[#EEECE6] pt-2.5">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-[#5C6066]">Prueba de códigos de hoy</span>
        <div className="grid grid-cols-3 gap-1.5">
          <button onClick={() => probar("normal")} className="min-h-10 rounded-lg bg-[#E6F4EE] text-xs font-semibold text-[#084D3A]">Llegó</button>
          <button onClick={() => probar("intermitente")} className="min-h-10 rounded-lg bg-[#FFF4E8] text-xs font-semibold text-[#8A3E06]">Tardó / a veces</button>
          <button onClick={() => probar("no_recibe")} className="min-h-10 rounded-lg bg-[#FDECEC] text-xs font-semibold text-[#8A1C1C]">No llegó</button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Teléfono ligado" id={`cl-${c.id}`}>
          <SelectorLinea id={`cl-${c.id}`} valor={lineaId} onCambio={setLineaId} plataformaId={c.plataforma_id} cuentaId={c.id} />
        </Campo>
        <Campo etiqueta="Estado de la cuenta" id={`ce-${c.id}`}>
          <select id={`ce-${c.id}`} className={claseInput} value={estado} onChange={(e) => setEstado(e.target.value)}>
            <option value="activa">Activa</option><option value="bloqueada">Bloqueada</option><option value="baja">Dada de baja</option>
          </select>
        </Campo>
      </div>
      <Campo etiqueta="Nombre o identificador" id={`ci-${c.id}`}>
        <input id={`ci-${c.id}`} className={claseInput} value={identificador} onChange={(e) => setIdentificador(e.target.value)} />
      </Campo>
      {error && <Aviso tono="error">{error}</Aviso>}
      <button onClick={guardar} className="min-h-11 rounded-xl bg-[#0B6B50] text-sm font-semibold text-white">Guardar cambios</button>
      {historial.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#5C6066]">Historial de pruebas</span>
          {historial.map((h) => (
            <span key={h.id} className="text-xs">
              {fechaCorta(`${h.fecha}T12:00:00Z`)} · {CODIGOS[h.estado_codigos]?.texto ?? h.estado_codigos}{h.nota ? ` · ${h.nota}` : ""}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
