"use client";

import { useEffect, useState } from "react";
import { consulta, db } from "@/lib/datos";
import { fechaCorta, hoyMty } from "@/lib/fechas";
import { Aviso, Campo, Cargando, Chip, Pantalla, Tarjeta, claseInput } from "@/components/ui";
import { SelectorLinea } from "@/components/SelectorLinea";

type Cuenta = {
  id: string; plataforma_id: string; plataforma: string; correo: string | null; identificador: string | null;
  linea_id: string | null; linea: string | null; estado: string; estado_codigos: string; ultima_prueba: string | null;
  disponibles: number; apartados: number; compras: number; correo_id: string | null;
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
  const [abierto, setAbierto] = useState<string | null>(null);      // correo desplegado
  const [cuentaAbierta, setCuentaAbierta] = useState<string | null>(null); // plataforma desplegada
  const [nuevoCorreo, setNuevoCorreo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    consulta(db().from("v_cuentas_resumen").select("*").order("correo").order("plataforma"))
      .then((c) => setCuentas(c as Cuenta[])).catch((e) => setError(e.message));
  }, [version]);

  const t = normal(texto.trim());
  const pasaFiltro = (c: Cuenta) =>
    filtro === "todas" || (filtro === "problemas" && (c.estado_codigos !== "normal" || c.estado !== "activa")) || (filtro === "sinTelefono" && !c.linea_id);

  // Un correo con todas sus plataformas.
  const grupos = new Map<string, { clave: string; correo: string; correoId: string | null; cuentas: Cuenta[] }>();
  for (const c of cuentas ?? []) {
    const clave = c.correo_id ?? `sin-correo-${c.id}`;
    if (!grupos.has(clave)) grupos.set(clave, { clave, correo: c.correo ?? c.identificador ?? "Cuenta sin correo", correoId: c.correo_id, cuentas: [] });
    grupos.get(clave)!.cuentas.push(c);
  }
  const visibles = [...grupos.values()].filter((g) =>
    (!t || normal(`${g.correo} ${g.cuentas.map((c) => `${c.plataforma} ${c.linea ?? ""} ${c.identificador ?? ""}`).join(" ")}`).includes(t)) &&
    g.cuentas.some(pasaFiltro));
  const sinTelefono = (cuentas ?? []).filter((c) => !c.linea_id && c.estado === "activa").length;

  return (
    <Pantalla titulo="Cuentas" cerrarA="/mas">
      <div className="flex gap-2">
        <input aria-label="Buscar cuenta" placeholder="Busca por correo, plataforma o teléfono" className={claseInput} value={texto} onChange={(e) => setTexto(e.target.value)} />
        <button onClick={() => setNuevoCorreo(!nuevoCorreo)} className="min-h-12 shrink-0 rounded-xl bg-[#16181B] px-3 text-sm font-semibold text-white">+ Correo</button>
      </div>
      {nuevoCorreo && <AgregarPlataformas onListo={() => { setNuevoCorreo(false); setVersion((v) => v + 1); }} onCancelar={() => setNuevoCorreo(false)} />}
      <div className="flex flex-wrap gap-1.5">
        <Chip activo={filtro === "todas"} onClick={() => setFiltro("todas")}>Todas</Chip>
        <Chip activo={filtro === "sinTelefono"} onClick={() => setFiltro("sinTelefono")}>Sin teléfono</Chip>
        <Chip activo={filtro === "problemas"} onClick={() => setFiltro("problemas")}>Con problemas o sin probar</Chip>
      </div>
      {sinTelefono > 0 && filtro !== "sinTelefono" && (
        <Aviso tono="alerta">{sinTelefono} {sinTelefono === 1 ? "cuenta no tiene" : "cuentas no tienen"} teléfono ligado. Abre el correo, toca la plataforma y elige su número.</Aviso>
      )}
      <span className="text-[11px] text-[#5C6066]">Cada correo muestra en qué plataformas lo tienes. Nunca se guardan contraseñas ni códigos.</span>
      {error && <Aviso tono="error">{error}</Aviso>}
      {!cuentas && !error && <Cargando />}
      {cuentas && visibles.length === 0 && <Aviso>{cuentas.length === 0 ? "Todavía no hay cuentas." : "Ninguna cuenta coincide."}</Aviso>}
      {visibles.map((g) => {
        const disp = g.cuentas.reduce((s, c) => s + c.disponibles, 0);
        return (
          <Tarjeta key={g.clave} className="flex flex-col gap-2">
            <button onClick={() => setAbierto(abierto === g.clave ? null : g.clave)} aria-expanded={abierto === g.clave} className="flex flex-col gap-1.5 text-left">
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 truncate text-[15px] font-semibold">{g.correo}</span>
                <span className="shrink-0 text-xs text-[#5C6066]">{disp} disp.</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {g.cuentas.map((c) => {
                  const cod = CODIGOS[c.estado_codigos] ?? CODIGOS.pendiente_prueba;
                  return (
                    <span key={c.id} className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${c.estado !== "activa" ? "bg-[#EEECE6] text-[#5C6066] line-through" : cod.clase}`}>
                      {c.plataforma}{!c.linea_id ? " · sin tel." : ""}
                    </span>
                  );
                })}
              </div>
            </button>
            {abierto === g.clave && (
              <div className="flex flex-col gap-2 border-t border-[#EEECE6] pt-2">
                {g.cuentas.map((c) => {
                  const cod = CODIGOS[c.estado_codigos] ?? CODIGOS.pendiente_prueba;
                  return (
                    <div key={c.id} className="flex flex-col gap-2 rounded-xl bg-[#F4F3EF] p-2.5">
                      <button onClick={() => setCuentaAbierta(cuentaAbierta === c.id ? null : c.id)} aria-expanded={cuentaAbierta === c.id} className="flex items-start justify-between gap-2 text-left">
                        <span className="flex flex-col gap-0.5">
                          <span className="text-sm font-semibold">{c.plataforma}{c.estado !== "activa" ? ` · ${c.estado}` : ""}</span>
                          <span className="text-xs text-[#5C6066]">
                            {c.linea ? `Tel. ${c.linea}` : "Sin teléfono"} · {c.disponibles} disp.{c.apartados ? ` · ${c.apartados} apart.` : ""}
                            {c.ultima_prueba ? ` · probada ${fechaCorta(`${c.ultima_prueba}T12:00:00Z`)}` : ""}
                          </span>
                        </span>
                        <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${cod.clase}`}>{cod.texto}</span>
                      </button>
                      {cuentaAbierta === c.id && <Ficha c={c} onCambio={() => setVersion((v) => v + 1)} />}
                    </div>
                  );
                })}
                {g.correoId && (
                  <AgregarPlataformas correo={g.correo} correoId={g.correoId} yaTiene={g.cuentas.map((c) => c.plataforma_id)}
                    telefonoSugerido={g.cuentas.find((c) => c.linea_id)?.linea_id ?? ""}
                    onListo={() => setVersion((v) => v + 1)} />
                )}
              </div>
            )}
          </Tarjeta>
        );
      })}
    </Pantalla>
  );
}

/**
 * Da de alta un correo nuevo con varias plataformas a la vez, o agrega plataformas a un correo existente.
 * Cada plataforma lleva su teléfono (por default el mismo para todas).
 */
function AgregarPlataformas({ correo, correoId, yaTiene = [], telefonoSugerido = "", onListo, onCancelar }: {
  correo?: string; correoId?: string; yaTiene?: string[]; telefonoSugerido?: string; onListo: () => void; onCancelar?: () => void;
}) {
  const [abierto, setAbierto] = useState(!correoId);
  const [email, setEmail] = useState("");
  const [plataformas, setPlataformas] = useState<{ id: string; nombre: string }[]>([]);
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [lineaId, setLineaId] = useState(telefonoSugerido);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    consulta(db().from("plataformas").select("id, nombre").eq("activa", true).in("uso", ["compra", "ambas"]).order("nombre"))
      .then((p) => setPlataformas((p as { id: string; nombre: string }[]).filter((x) => !yaTiene.includes(x.id)))).catch(() => {});
  }, [yaTiene.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  async function guardar() {
    setError(null);
    if (elegidas.size === 0) { setError("Elige al menos una plataforma."); return; }
    if (!lineaId) { setError("Elige o escribe el teléfono."); return; }
    setGuardando(true);
    try {
      let id = correoId;
      if (!id) {
        const e = email.trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { setError("Escribe un correo válido."); setGuardando(false); return; }
        const existente = await consulta(db().from("correos").select("id").eq("email", e).maybeSingle()) as { id: string } | null;
        id = existente?.id ?? (await consulta(db().from("correos").insert({ email: e }).select("id").single()) as { id: string }).id;
      }
      const ya = await consulta(db().from("cuentas_plataforma").select("plataforma_id").eq("correo_id", id)) as { plataforma_id: string }[];
      const nuevas = [...elegidas].filter((p) => !ya.some((x) => x.plataforma_id === p));
      if (nuevas.length) {
        await consulta(db().from("cuentas_plataforma").insert(nuevas.map((p) => ({ plataforma_id: p, correo_id: id, linea_id: lineaId }))).select("id"));
      }
      setElegidas(new Set()); setAbierto(!!correoId ? false : true); setGuardando(false);
      onListo();
    } catch (e) { setError((e as Error).message); setGuardando(false); }
  }

  if (!abierto) {
    return plataformas.length > 0
      ? <button onClick={() => setAbierto(true)} className="min-h-9 self-start text-xs font-semibold text-[#0B6B50]">+ Agregar otra plataforma a este correo</button>
      : null;
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-[#DAD8D1] bg-white p-2.5">
      <span className="text-[13px] font-semibold">{correoId ? `Agregar plataformas a ${correo}` : "Correo nuevo"}</span>
      {!correoId && (
        <input aria-label="Correo" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" placeholder="correo@ejemplo.com"
          className={claseInput} value={email} onChange={(e) => setEmail(e.target.value)} />
      )}
      <span className="text-xs text-[#5C6066]">¿En qué plataformas tienes cuenta con este correo?</span>
      <div className="flex flex-wrap gap-1.5">
        {plataformas.map((p) => (
          <Chip key={p.id} activo={elegidas.has(p.id)} onClick={() => { const s = new Set(elegidas); if (s.has(p.id)) s.delete(p.id); else s.add(p.id); setElegidas(s); }}>{p.nombre}</Chip>
        ))}
      </div>
      <Campo etiqueta="Teléfono de estas cuentas" id={`np-${correoId ?? "nuevo"}`}>
        <SelectorLinea id={`np-${correoId ?? "nuevo"}`} valor={lineaId} onCambio={setLineaId} plataformaId={[...elegidas][0] ?? ""} />
      </Campo>
      <span className="text-[11px] text-[#5C6066]">Si alguna plataforma usa otro número, cámbialo después en esa plataforma.</span>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => { setAbierto(false); onCancelar?.(); }} className="min-h-11 rounded-xl border border-[#DAD8D1] text-sm">Cancelar</button>
        <button onClick={guardar} disabled={guardando} className="min-h-11 rounded-xl bg-[#0B6B50] text-sm font-semibold text-white disabled:opacity-50">Guardar</button>
      </div>
    </div>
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
