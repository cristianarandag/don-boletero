"use client";

import { useEffect, useMemo, useState } from "react";
import { consulta, db, rpc } from "@/lib/datos";
import { fechaCorta, fechaHoraCorta } from "@/lib/fechas";
import { Aviso, Campo, Cargando, Chip, Monto, Pantalla, Segmentado, Tarjeta, claseInput } from "@/components/ui";
import { esApertura } from "@/lib/finanzas";
import { hoyMty } from "@/lib/fechas";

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
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [cerrados, setCerrados] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);
  const [ahora] = useState(() => Date.now());
  const [editando, setEditando] = useState<string | null>(null);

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
                <span className={`text-xs ${paso ? "font-semibold text-[#8A3E06]" : "text-[#5C6066]"}`}>{f.recinto} · {fechaHoraCorta(f.fecha_hora)}{paso ? " · ya pasó" : ""}</span>
              </span>
              <span className="flex items-start gap-2">
                <span className="flex flex-col items-end gap-0.5">
                  <span className="text-sm font-bold">{disponibles} <span className="font-normal text-[#5C6066]">disp. de {f.boletos.length}</span></span>
                  <Monto cent={costo} className="text-xs text-[#5C6066]" />
                </span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5C6066" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true" className={`mt-0.5 transition-transform ${expandido ? "rotate-180" : ""}`}><path d="M6 9l6 6 6-6" /></svg>
              </span>
            </button>

            {expandido && [...grupos.entries()].map(([clave, g]) => {
              const disp = g.boletos.filter((b) => b.estado === "disponible").length;
              const zonasDelGrupo = [...new Set(g.boletos.map(zona))];
              return (
                <div key={clave} className="flex flex-col gap-1.5 border-t border-[#EEECE6] pt-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-[13px] font-semibold">{g.titulo}</span>
                      {g.detalle && <span className="text-[11px] text-[#5C6066]">{g.detalle}</span>}
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="rounded-md bg-[#E6F4EE] px-1.5 py-0.5 text-xs font-semibold text-[#084D3A]">{disp} de {g.boletos.length}</span>
                      {vista === "orden" && editando !== clave && (
                        <button onClick={() => setEditando(clave)} className="min-h-8 px-1 text-xs font-semibold text-[#0B6B50]">Editar</button>
                      )}
                    </span>
                  </div>
                  {vista === "orden" && editando === clave && (
                    <EditarCompra compraId={clave} onCerrar={(cambio) => { setEditando(null); if (cambio) setVersion((v) => v + 1); }} />
                  )}
                  {zonasDelGrupo.map((z) => (
                    <div key={z} className="flex flex-wrap items-center gap-1">
                      {vista === "orden" && <span className="mr-1 text-xs text-[#5C6066]">{z}</span>}
                      {g.boletos.filter((b) => zona(b) === z).sort(porAsiento).map((b) => (
                        <span key={b.id} title={`${b.estado.replace("_", " ")} · costo $${(b.costo_cent / 100).toFixed(2)}`}
                          className={`min-w-8 rounded-md px-1.5 py-0.5 text-center text-xs font-semibold ${COLOR[b.estado] ?? ""}`}>
                          {b.asiento ?? "·"}
                        </span>
                      ))}
                    </div>
                  ))}
                  {vista === "zona" && (
                    <span className="text-[11px] text-[#5C6066]">
                      {[...new Set(g.boletos.map((b) => b.correo ?? b.proveedor ?? "sin cuenta"))].join(" · ")}
                    </span>
                  )}
                </div>
              );
            })}

            {expandido && paso && disponibles > 0 && (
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

type Compra = { folio_externo: string | null; cuenta_id: string | null; tarjeta_id: string | null; fecha_real: string; notas: string | null; plataforma_id: string | null; folio_interno: string };

/** Edita los datos de una compra que no cambian su costo ni sus boletos: orden, cuenta, tarjeta, fecha y notas. */
function EditarCompra({ compraId, onCerrar }: { compraId: string; onCerrar: (cambio: boolean) => void }) {
  const [compra, setCompra] = useState<Compra | null>(null);
  const [cuentas, setCuentas] = useState<{ id: string; identificador: string | null; correos: { email: string } | null }[]>([]);
  const [tarjetas, setTarjetas] = useState<{ id: string; alias: string; ultimos_4: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const c = await consulta(db().from("compras").select("folio_interno, folio_externo, cuenta_id, tarjeta_id, fecha_real, notas, plataforma_id").eq("id", compraId).single()) as Compra;
        setCompra(c);
        if (c.plataforma_id) {
          setCuentas(await consulta(db().from("cuentas_plataforma").select("id, identificador, correos(email)").eq("plataforma_id", c.plataforma_id).order("creado_en")) as unknown as typeof cuentas);
        }
        setTarjetas(await consulta(db().from("tarjetas").select("id, alias, ultimos_4").order("alias")));
      } catch (e) { setError((e as Error).message); }
    })();
  }, [compraId]);

  async function guardar() {
    if (!compra) return;
    setGuardando(true);
    try {
      await consulta(db().from("compras").update({
        folio_externo: compra.folio_externo?.trim() || null,
        cuenta_id: compra.cuenta_id || null,
        tarjeta_id: compra.tarjeta_id || null,
        fecha_real: compra.fecha_real,
        notas: compra.notas?.trim() || null,
      }).eq("id", compraId).select("id"));
      onCerrar(true);
    } catch (e) { setError((e as Error).message); setGuardando(false); }
  }

  if (!compra) return error ? <Aviso tono="error">{error}</Aviso> : <Cargando />;
  const cambiar = (k: keyof Compra, v: string) => setCompra({ ...compra, [k]: v });
  return (
    <div className="flex flex-col gap-2.5 rounded-xl bg-[#F4F3EF] p-2.5">
      <span className="text-xs font-semibold">Editar compra {compra.folio_interno}</span>
      <Campo etiqueta="Orden de compra (folio externo)" id={`fo-${compraId}`}>
        <input id={`fo-${compraId}`} className={claseInput} value={compra.folio_externo ?? ""} onChange={(e) => cambiar("folio_externo", e.target.value)} autoCapitalize="characters" />
      </Campo>
      {compra.plataforma_id && (
        <Campo etiqueta="Cuenta (correo)" id={`cu-${compraId}`}>
          <select id={`cu-${compraId}`} className={claseInput} value={compra.cuenta_id ?? ""} onChange={(e) => cambiar("cuenta_id", e.target.value)}>
            <option value="">Sin cuenta</option>
            {cuentas.map((c) => <option key={c.id} value={c.id}>{c.correos?.email ?? c.identificador ?? "Cuenta"}</option>)}
          </select>
        </Campo>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Tarjeta" id={`ta-${compraId}`}>
          <select id={`ta-${compraId}`} className={claseInput} value={compra.tarjeta_id ?? ""} onChange={(e) => cambiar("tarjeta_id", e.target.value)}>
            <option value="">Sin tarjeta</option>
            {tarjetas.map((t) => <option key={t.id} value={t.id}>{t.alias} ·· {t.ultimos_4}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Fecha real" id={`fe-${compraId}`}>
          <input id={`fe-${compraId}`} type="date" max={hoyMty()} className={`${claseInput} campo-fecha`} value={compra.fecha_real} onChange={(e) => cambiar("fecha_real", e.target.value)} />
        </Campo>
      </div>
      {esApertura(compra.fecha_real) && <span className="text-[11px] text-[#8A3E06]">Cuenta el 1 de enero de 2027 (apertura).</span>}
      <Campo etiqueta="Notas" id={`no-${compraId}`}>
        <input id={`no-${compraId}`} className={claseInput} value={compra.notas ?? ""} onChange={(e) => cambiar("notas", e.target.value)} />
      </Campo>
      <span className="text-[11px] text-[#5C6066]">El costo y los asientos se corrigen con la opción Corregir (próximamente). Cada cambio queda registrado.</span>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => onCerrar(false)} className="min-h-11 rounded-xl border border-[#DAD8D1] bg-white text-sm">Cancelar</button>
        <button onClick={guardar} disabled={guardando} className="min-h-11 rounded-xl bg-[#0B6B50] text-sm font-semibold text-white disabled:opacity-50">Guardar</button>
      </div>
    </div>
  );
}
