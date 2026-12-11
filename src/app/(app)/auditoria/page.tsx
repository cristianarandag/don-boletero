"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { rpc } from "@/lib/datos";
import { agruparDetalle, resumir, type Operacion } from "@/lib/auditoria";
import { Aviso, Cargando, Pantalla, Tarjeta } from "@/components/ui";

const TIPOS: { id: string; texto: string; tablas: string[] | null }[] = [
  { id: "todo", texto: "Todo", tablas: null },
  { id: "ventas", texto: "Ventas", tablas: ["ventas", "venta_boletos", "venta_compromisos", "apartados"] },
  { id: "compras", texto: "Compras", tablas: ["compras", "boletos"] },
  { id: "dinero", texto: "Cobros y gastos", tablas: ["pagos", "gastos", "tarjeta_pagos", "ajustes"] },
  { id: "usuarios", texto: "Usuarios", tablas: ["perfiles"] },
  { id: "catalogos", texto: "Catálogos", tablas: ["recintos", "eventos", "funciones", "contactos", "plataformas", "correos", "lineas", "tarjetas", "cuentas_plataforma", "cuenta_incidencias"] },
];
const POR_PAGINA = 40;

type Usuario = { usuario_id: string; nombre: string };

export default function Auditoria() {
  return <Suspense fallback={<Cargando />}><Bitacora /></Suspense>;
}

function Bitacora() {
  const params = useSearchParams();
  const registro = params.get("registro");
  const titulo = params.get("titulo");
  const [tipo, setTipo] = useState("todo");
  const [usuario, setUsuario] = useState("");
  const [buscar, setBuscar] = useState("");
  const [buscarFinal, setBuscarFinal] = useState("");
  const [ops, setOps] = useState<Operacion[] | null>(null);
  const [hayMas, setHayMas] = useState(false);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [abierto, setAbierto] = useState<number | null>(null);

  useEffect(() => { rpc<Usuario[]>("listar_usuarios").then(setUsuarios).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(() => setBuscarFinal(buscar.trim()), 350); return () => clearTimeout(t); }, [buscar]);

  const cargar = useCallback(async (antesDe: number | null) => {
    const r = await rpc<Operacion[]>("bitacora", {
      p_usuario: usuario || null,
      p_tablas: TIPOS.find((t) => t.id === tipo)?.tablas ?? null,
      p_buscar: buscarFinal || null,
      p_registro: registro,
      p_antes_de: antesDe,
      p_limite: POR_PAGINA,
    });
    setHayMas(r.length === POR_PAGINA);
    return r;
  }, [usuario, tipo, buscarFinal, registro]);

  useEffect(() => {
    let vivo = true;
    setError(null);
    cargar(null).then((r) => { if (vivo) setOps(r); }).catch((e) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [cargar]);

  async function verMas() {
    if (!ops?.length) return;
    setCargandoMas(true);
    try { const r = await cargar(ops[ops.length - 1].ultimo); setOps([...ops, ...r]); }
    catch (e) { setError((e as Error).message); }
    setCargandoMas(false);
  }

  // Agrupa por día
  const dias: { dia: string; ops: Operacion[] }[] = [];
  for (const o of ops ?? []) {
    const d = new Date(o.fecha).toLocaleDateString("es-MX", { timeZone: "America/Monterrey", weekday: "long", day: "numeric", month: "long", year: "numeric" });
    if (dias.at(-1)?.dia !== d) dias.push({ dia: d, ops: [] });
    dias.at(-1)!.ops.push(o);
  }

  return (
    <Pantalla titulo={registro ? `Historial ${titulo ?? ""}`.trim() : "Auditoría"} cerrarA={registro ? (params.get("volver")?.startsWith("/") ? params.get("volver")! : "/mas") : "/mas"}>
      {!registro && (
        <Tarjeta className="flex flex-col gap-2.5">
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar folio, nombre, asiento…" type="search"
            className="min-h-11 rounded-xl border border-[#DAD8D1] bg-white px-3 text-[15px]" />
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
            {TIPOS.map((t) => (
              <button key={t.id} onClick={() => setTipo(t.id)}
                className={`min-h-9 shrink-0 rounded-full px-3 text-[13px] font-semibold ${tipo === t.id ? "bg-[#16181B] text-white" : "bg-[#EEECE6] text-[#3D4045]"}`}>
                {t.texto}
              </button>
            ))}
          </div>
          {usuarios.length > 1 && (
            <select value={usuario} onChange={(e) => setUsuario(e.target.value)} className="min-h-11 rounded-xl border border-[#DAD8D1] bg-white px-3 text-[15px]">
              <option value="">Todos los usuarios</option>
              {usuarios.map((u) => <option key={u.usuario_id} value={u.usuario_id}>{u.nombre}</option>)}
            </select>
          )}
        </Tarjeta>
      )}

      {error && <Aviso tono="error">{error}</Aviso>}
      {!ops && !error && <Cargando />}
      {ops && ops.length === 0 && <Aviso>No hay movimientos con esos filtros.</Aviso>}

      {dias.map((d) => (
        <div key={d.dia} className="flex flex-col gap-1.5">
          <span className="px-1 text-xs font-semibold uppercase tracking-wide text-[#5C6066]">{d.dia}</span>
          <Tarjeta className="flex flex-col py-1">
            {d.ops.map((o) => {
              const abiertoAqui = abierto === o.grupo;
              const hora = new Date(o.fecha).toLocaleTimeString("es-MX", { timeZone: "America/Monterrey", hour: "2-digit", minute: "2-digit" });
              return (
                <div key={o.grupo} className="border-b border-[#EEECE6] last:border-0">
                  <button onClick={() => setAbierto(abiertoAqui ? null : o.grupo)} className="flex w-full items-start gap-3 py-2.5 text-left">
                    <span className="w-11 shrink-0 pt-0.5 text-xs tabular-nums text-[#5C6066]">{hora}</span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[14px] font-semibold leading-snug">{resumir(o)}</span>
                      <span className="text-xs text-[#5C6066]">{o.nombre ?? (o.usuario ? "Usuario eliminado" : "Sistema (automático)")}</span>
                    </span>
                    <span className={`pt-0.5 text-[#5C6066] transition-transform ${abiertoAqui ? "rotate-180" : ""}`} aria-hidden>⌄</span>
                  </button>
                  {abiertoAqui && (
                    <div className="mb-2.5 ml-14 flex flex-col gap-2.5">
                      {agruparDetalle(o.cambios).map((g, i) => (
                        <div key={i} className="flex flex-col gap-1">
                          <span className="text-xs font-semibold">{g.titulo}</span>
                          {g.filas.length === 0 && <span className="text-xs text-[#5C6066]">Sin datos visibles</span>}
                          {g.filas.map((f, j) => (
                            <span key={j} className="text-xs leading-relaxed text-[#3D4045]">
                              <span className="text-[#5C6066]">{f.campo}: </span>{f.texto}
                            </span>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </Tarjeta>
        </div>
      ))}

      {hayMas && (
        <button onClick={verMas} disabled={cargandoMas} className="min-h-11 rounded-xl border border-[#DAD8D1] bg-white text-[15px] font-semibold disabled:opacity-50">
          {cargandoMas ? "Cargando…" : "Ver más"}
        </button>
      )}
      {!registro && (
        <span className="px-1 text-center text-xs text-[#5C6066]">La bitácora registra cada cambio con quién y cuándo. Nadie puede editarla ni borrarla.</span>
      )}
    </Pantalla>
  );
}
