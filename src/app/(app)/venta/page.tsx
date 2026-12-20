"use client";

import Link from "next/link";
import { CampoCorreo } from "@/components/CampoCorreo";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { consulta, db, rpc, type Funcion } from "@/lib/datos";
import { hoyMty } from "@/lib/fechas";
import { aCentavos, esApertura, formatoMXN } from "@/lib/finanzas";
import { SelectorEvento } from "@/components/SelectorEvento";
import { Aviso, BotonPrincipal, Campo, Pantalla, Segmentado, Tarjeta, claseInput } from "@/components/ui";

type Boleto = {
  id: string; seccion: string | null; fila: string | null; asiento: string | null; costo_cent: number;
  estado: "disponible" | "apartado"; compra_id: string; compra_folio: string; correo: string | null; proveedor: string | null;
};
type Grupo = { clave: string; seccion: string | null; fila: string | null; disponibles: Boleto[]; apartados: Boleto[] };
type Opcion = { id: string; nombre: string };

const num = (a: string | null) => (a && /^\d+$/.test(a) ? Number(a) : Number.MAX_SAFE_INTEGER);

function etiquetaGrupo(g: { seccion: string | null; fila: string | null }) {
  if (!g.seccion && !g.fila) return "General sin numerar";
  return [g.seccion, g.fila ? `fila ${g.fila}` : null].filter(Boolean).join(" · ");
}

export default function NuevaVenta() {
  return <Suspense><VentaContenido /></Suspense>;
}

function VentaContenido() {
  const porConseguirParam = useSearchParams().get("por_conseguir");
  const [funcion, setFuncion] = useState<Funcion | null>(null);
  const [sinBoletos, setSinBoletos] = useState(false);
  const [boletos, setBoletos] = useState<Boleto[]>([]);
  const [elegidos, setElegidos] = useState<Set<string>>(new Set());
  const [compradorNombre, setCompradorNombre] = useState("");
  const [compradorDato, setCompradorDato] = useState("");
  const [usarTelefono, setUsarTelefono] = useState(false);
  const [canal, setCanal] = useState<"directa" | "plataforma">("directa");
  const [contactos, setContactos] = useState<Opcion[]>([]);
  const [plataformas, setPlataformas] = useState<Opcion[]>([]);
  const [contactoId, setContactoId] = useState("");
  const [plataformaId, setPlataformaId] = useState("");
  const [modoPrecio, setModoPrecio] = useState<"total" | "unitario">("total");
  const [precio, setPrecio] = useState("");
  const [pago, setPago] = useState<"completo" | "credito" | "abono">("credito"); // Por defecto el pago queda pendiente hasta que lo marques
  const [abono, setAbono] = useState("");
  const [vence, setVence] = useState("");
  const [entrega, setEntrega] = useState<"pendiente" | "entregada">("pendiente");
  const [fecha, setFecha] = useState(hoyMty());
  const [folio, setFolio] = useState("");
  const [apartarMin, setApartarMin] = useState<string | null>(null);
  // Venta por conseguir
  const [zona, setZona] = useState("");
  const [cantidadPC, setCantidadPC] = useState("1");
  const [fechaCompromiso, setFechaCompromiso] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [hecho, setHecho] = useState<string | null>(null);

  // Las plataformas no dan abonos: o ya pagaron o está pendiente.
  useEffect(() => { if (canal === "plataforma" && pago === "abono") setPago("credito"); }, [canal, pago]);

  useEffect(() => {
    consulta(db().from("contactos").select("id, nombre").eq("es_cliente", true).order("nombre")).then(setContactos).catch(() => {});
    consulta(db().from("plataformas").select("id, nombre").eq("activa", true).in("uso", ["venta", "ambas"]).order("nombre")).then(setPlataformas).catch(() => {});
  }, []);

  useEffect(() => { if (porConseguirParam) setSinBoletos(true); }, [porConseguirParam]);

  function cargarBoletos(f: Funcion | null) {
    setElegidos(new Set()); setBoletos([]);
    if (!f) return;
    consulta(db().from("v_inventario").select("id, seccion, fila, asiento, costo_cent, estado, compra_id, compra_folio, correo, proveedor")
      .eq("funcion_id", f.id).in("estado", ["disponible", "apartado"]))
      .then((b) => setBoletos(b as unknown as Boleto[])).catch((e) => setError(e.message));
  }
  useEffect(() => cargarBoletos(funcion), [funcion]);

  const grupos = useMemo<Grupo[]>(() => {
    const m = new Map<string, Grupo>();
    for (const b of boletos) {
      const clave = `${b.seccion ?? ""}|${b.fila ?? ""}`;
      if (!m.has(clave)) m.set(clave, { clave, seccion: b.seccion, fila: b.fila, disponibles: [], apartados: [] });
      (b.estado === "disponible" ? m.get(clave)!.disponibles : m.get(clave)!.apartados).push(b);
    }
    return [...m.values()].sort((a, b) => etiquetaGrupo(a).localeCompare(etiquetaGrupo(b), "es", { numeric: true }));
  }, [boletos]);

  const seleccion = useMemo<Boleto[]>(() => boletos.filter((b) => elegidos.has(b.id)), [boletos, elegidos]);

  const costoSel = seleccion.reduce((s, b) => s + b.costo_cent, 0);
  const precioCent = useMemo(() => { try { return precio ? aCentavos(precio) : null; } catch { return null; } }, [precio]);
  const nVenta = sinBoletos ? Math.max(0, Math.floor(Number(cantidadPC) || 0)) : seleccion.length;
  const totalCent = precioCent == null ? null : modoPrecio === "total" ? precioCent : precioCent * nVenta;

  function elegirPlataforma(p: Opcion) {
    setPlataformaId(p.id);
    // En Boletomóvil el comprador se identifica por teléfono.
    const telefono = p.nombre.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").includes("boletomovil");
    if (telefono !== usarTelefono) { setUsarTelefono(telefono); setCompradorDato(""); }
  }

  function comprador() {
    if (canal !== "plataforma") return {};
    return {
      comprador_nombre: compradorNombre.trim() || undefined,
      [usarTelefono ? "comprador_telefono" : "comprador_correo"]: compradorDato.trim() || undefined,
    };
  }

  function alternar(b: Boleto) {
    const e = new Set(elegidos);
    if (e.has(b.id)) e.delete(b.id); else e.add(b.id);
    setElegidos(e);
  }
  function todosDeZona(g: Grupo, marcar: boolean) {
    const e = new Set(elegidos);
    for (const b of g.disponibles) { if (marcar) e.add(b.id); else e.delete(b.id); }
    setElegidos(e);
  }

  async function nuevoContacto() {
    const nombre = window.prompt("Nombre del cliente");
    if (!nombre?.trim()) return;
    const telefono = window.prompt("Teléfono (opcional)") ?? "";
    try {
      const c = await consulta(db().from("contactos").insert({ nombre: nombre.trim(), telefono: telefono.trim() || null }).select("id, nombre").single()) as Opcion;
      setContactos((x) => [...x, c].sort((a, b) => a.nombre.localeCompare(b.nombre))); setContactoId(c.id);
    } catch (e) { setError((e as Error).message); }
  }

  function validarComun(): string | null {
    if (!funcion) return "Elige el evento.";
    if (canal === "directa" && !contactoId) return "Elige el cliente.";
    if (canal === "plataforma" && !plataformaId) return "Elige la plataforma.";
    if (totalCent == null) return "Escribe el precio.";
    return null;
  }

  async function confirmar() {
    setError(null);
    const e = validarComun() ?? (seleccion.length === 0 ? "Elige cuántos boletos vendiste." : null);
    if (e) return setError(e);
    let abonoCent: number | undefined;
    if (pago === "abono") {
      try { abonoCent = aCentavos(abono); } catch { return setError("Escribe el abono."); }
    }
    setGuardando(true);
    try {
      const id = await rpc<string>("registrar_venta", {
        p: {
          funcion_id: funcion!.id, canal,
          contacto_id: canal === "directa" ? contactoId : undefined,
          plataforma_id: canal === "plataforma" ? plataformaId : undefined,
          fecha_real: fecha, folio_externo: folio.trim() || undefined, ...comprador(),
          boleto_ids: seleccion.map((b) => b.id),
          total_neto_cent: totalCent,
          pago, abono_cent: abonoCent,
          vence_cobro: pago !== "completo" && vence ? vence : undefined,
          estado_entrega: entrega,
        },
      });
      const v = await consulta(db().from("ventas").select("folio_interno").eq("id", id).single()) as { folio_interno: string };
      setHecho(`Venta ${v.folio_interno}: ${seleccion.length} ${seleccion.length === 1 ? "boleto" : "boletos"} por ${formatoMXN(totalCent!)}.`);
    } catch (err) {
      setError((err as Error).message);
      cargarBoletos(funcion); // por si otro los vendió
    }
    setGuardando(false);
  }

  async function apartar() {
    setError(null);
    if (seleccion.length === 0) return setError("Elige los boletos a apartar.");
    setGuardando(true);
    try {
      await rpc("apartar", {
        p_boleto_ids: seleccion.map((b) => b.id),
        p_minutos: apartarMin === "indefinido" ? null : Number(apartarMin),
        p_contacto_id: contactoId || null,
      });
      setHecho(`${seleccion.length} ${seleccion.length === 1 ? "boleto apartado" : "boletos apartados"}${apartarMin === "indefinido" ? " sin vencimiento" : ` por ${apartarMin} minutos`}.`);
    } catch (err) { setError((err as Error).message); }
    setGuardando(false);
  }

  async function venderSinBoletos() {
    setError(null);
    const e = validarComun() ?? (!zona.trim() ? "Indica la zona comprometida." : nVenta < 1 ? "Indica la cantidad." : null);
    if (e) return setError(e);
    setGuardando(true);
    try {
      const precioUnit = modoPrecio === "unitario" ? precioCent! : Math.round(totalCent! / nVenta);
      if (modoPrecio === "total" && precioUnit * nVenta !== totalCent) {
        setGuardando(false);
        return setError(`El total no se divide exacto entre ${nVenta}. Usa precio por boleto.`);
      }
      let abonoPorConseguir: number | undefined;
      if (pago === "abono") {
        try { abonoPorConseguir = aCentavos(abono); } catch { setGuardando(false); return setError("Escribe el abono."); }
      }
      await rpc("registrar_venta_por_conseguir", {
        p: {
          funcion_id: funcion!.id, canal,
          contacto_id: canal === "directa" ? contactoId : undefined,
          plataforma_id: canal === "plataforma" ? plataformaId : undefined,
          fecha_real: fecha, folio_externo: folio.trim() || undefined, ...comprador(),
          pago, abono_cent: abonoPorConseguir, vence_cobro: pago !== "completo" && vence ? vence : undefined,
          compromisos: [{ zona: zona.trim(), cantidad: nVenta, precio_unitario_cent: precioUnit, fecha_compromiso: fechaCompromiso || undefined }],
        },
      });
      setHecho(`Venta por conseguir registrada: ${nVenta} ${nVenta === 1 ? "boleto" : "boletos"} en ${zona.trim()}. No suma al resultado hasta que asignes los boletos.`);
    } catch (err) { setError((err as Error).message); }
    setGuardando(false);
  }

  if (hecho) {
    return (
      <Pantalla titulo="Listo" cerrarA="/">
        <Aviso tono="bien">{hecho}</Aviso>
        <BotonPrincipal onClick={() => { setHecho(null); setPrecio(""); setAbono(""); setPago("credito"); setFolio(""); setCompradorNombre(""); setCompradorDato(""); setApartarMin(null); cargarBoletos(funcion); }}>Otra venta del mismo evento</BotonPrincipal>
        <Link href="/ventas" className="flex min-h-12 items-center justify-center text-[15px] font-semibold text-[#B3262B]">Ir a ventas</Link>
      </Pantalla>
    );
  }

  const perdida = !sinBoletos && totalCent != null && seleccion.length > 0 && totalCent < costoSel;

  return (
    <Pantalla titulo={sinBoletos ? "Vender sin boletos" : "Nueva venta"} cerrarA="/">
      <Campo etiqueta="Evento y función"><SelectorEvento valor={funcion} onCambio={setFuncion} /></Campo>

      {!sinBoletos && funcion && (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-semibold text-[#6B6559]">Boletos disponibles</span>
            <span className="text-xs font-semibold text-[#B3262B]">{seleccion.length} de {boletos.filter((b) => b.estado === "disponible").length}</span>
          </div>
          {grupos.length === 0 && <Aviso>No hay boletos disponibles en esta función.</Aviso>}
          {grupos.length > 0 && (
            <Tarjeta className="flex flex-col gap-3">
              {grupos.map((g) => {
                const todos = [...g.disponibles, ...g.apartados].sort((a, b) => num(a.asiento) - num(b.asiento));
                const marcados = g.disponibles.filter((b) => elegidos.has(b.id)).length;
                const costos = g.disponibles.map((b) => b.costo_cent);
                return (
                  <div key={g.clave} className="flex flex-col gap-1.5 border-b border-[#F0ECE4] pb-3 last:border-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[13px] font-semibold">{etiquetaGrupo(g)}
                        <span className="font-normal text-[#6B6559]"> · {g.disponibles.length} disp.{costos.length ? ` · ${formatoMXN(Math.min(...costos))} c/u` : ""}</span>
                      </span>
                      {g.disponibles.length > 1 && (
                        <button type="button" onClick={() => todosDeZona(g, marcados < g.disponibles.length)} className="min-h-8 shrink-0 text-xs font-semibold text-[#B3262B]">
                          {marcados < g.disponibles.length ? "Todos" : "Ninguno"}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-6 gap-1.5">
                      {todos.map((b) => {
                        const sel = elegidos.has(b.id);
                        return (
                          <button key={b.id} type="button" onClick={() => alternar(b)} aria-pressed={sel}
                            aria-label={`Asiento ${b.asiento ?? "sin número"}${b.estado === "apartado" ? ", apartado" : ""}`}
                            className={`min-h-11 rounded-[10px] text-[15px] font-semibold ${sel ? "bg-[#B3262B] text-white" : b.estado === "apartado" ? "border border-dashed border-[#E3A73B] bg-[#FBF1DE] text-[#8A5A0B]" : "border border-[#DDD7CB] bg-white"}`}>
                            {b.asiento ?? "·"}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              <span className="text-[11px] text-[#6B6559]">Toca los asientos que vendiste. Naranja = apartado: si lo eliges, la venta confirma ese apartado.</span>
            </Tarjeta>
          )}
          {seleccion.length > 0 && (
            <div className="flex flex-col gap-1.5 rounded-xl bg-[#EAF3EE] p-3 text-[#084D3A]">
              <span className="text-xs">Se venderán estos {seleccion.length} boletos</span>
              <span className="text-[15px] font-bold">{describirSeleccion(seleccion)}</span>
              <span className="text-xs">Transferir desde: {[...new Set(seleccion.map((b) => b.correo ?? b.proveedor ?? "cuenta sin registrar"))].join(", ")}</span>
            </div>
          )}
        </div>
      )}

      {sinBoletos && (
        <>
          <Aviso tono="alerta">Venta confirmada antes de tener los boletos. No suma al resultado hasta que los asignes, y queda la alerta de compra pendiente.</Aviso>
          <div className="grid grid-cols-[2fr_1fr] gap-2">
            <Campo etiqueta="Zona comprometida" id="zona"><input id="zona" placeholder="NA18" className={claseInput} value={zona} onChange={(e) => setZona(e.target.value.toUpperCase())} /></Campo>
            <Campo etiqueta="Cantidad" id="cpc"><input id="cpc" inputMode="numeric" className={claseInput} value={cantidadPC} onChange={(e) => setCantidadPC(e.target.value)} /></Campo>
          </div>
          <Campo etiqueta="Fecha compromiso (opcional)" id="fcom"><input id="fcom" type="date" className={claseInput} value={fechaCompromiso} onChange={(e) => setFechaCompromiso(e.target.value)} /></Campo>
        </>
      )}

      <Campo etiqueta="Cliente o plataforma">
        <Segmentado etiquetaAccesible="Canal" opciones={[{ valor: "directa", texto: "Cliente" }, { valor: "plataforma", texto: "Plataforma" }]} valor={canal} onCambio={setCanal} />
        {canal === "directa" ? (
          <div className="flex gap-2">
            <select aria-label="Cliente" className={claseInput} value={contactoId} onChange={(e) => setContactoId(e.target.value)}>
              <option value="">Elige al cliente…</option>
              {contactos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
            <button type="button" onClick={nuevoContacto} className="min-h-12 shrink-0 rounded-xl border border-[#DDD7CB] bg-white px-3 text-sm">+ Nuevo</button>
          </div>
        ) : (
          <>
          <select aria-label="Plataforma" className={claseInput} value={plataformaId} onChange={async (e) => {
            if (e.target.value === "+") {
              const nombre = window.prompt("Nombre de la plataforma de venta (por ejemplo Viagogo o Stadibox)");
              if (nombre?.trim()) {
                try {
                  const p = await consulta(db().from("plataformas").insert({ nombre: nombre.trim(), uso: "venta" }).select("id, nombre").single()) as Opcion;
                  setPlataformas((x) => [...x, p].sort((a, b) => a.nombre.localeCompare(b.nombre))); elegirPlataforma(p);
                } catch (err) { setError((err as Error).message); }
              }
              return;
            }
            const p = plataformas.find((x) => x.id === e.target.value);
            if (p) elegirPlataforma(p); else setPlataformaId("");
          }}>
            <option value="">Elige la plataforma de venta…</option>
            {plataformas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            <option value="+">+ Agregar plataforma</option>
          </select>
          <Campo etiqueta="Orden de venta" id="orden-venta">
            <input id="orden-venta" placeholder="Número de orden de la plataforma" className={claseInput} value={folio} onChange={(e) => setFolio(e.target.value)} autoCapitalize="characters" />
          </Campo>
          <div className="flex flex-col gap-2 rounded-xl bg-[#F7F5F0] p-2.5">
            <span className="text-xs font-semibold text-[#1B1814]">Comprador</span>
            <input aria-label="Nombre del comprador" placeholder="Nombre del comprador" className={claseInput} value={compradorNombre} onChange={(e) => setCompradorNombre(e.target.value)} autoComplete="off" />
            {usarTelefono ? (
              <input aria-label="Teléfono del comprador" placeholder="Teléfono del comprador" type="tel" inputMode="tel" className={claseInput} value={compradorDato} onChange={(e) => setCompradorDato(e.target.value)} autoComplete="off" />
            ) : (
              <CampoCorreo aria-label="Correo del comprador" placeholder="Correo del comprador" valor={compradorDato} onCambio={setCompradorDato} />
            )}
            <button type="button" onClick={() => { setUsarTelefono(!usarTelefono); setCompradorDato(""); }} className="min-h-8 self-start text-xs font-semibold text-[#B3262B]">
              {usarTelefono ? "Usar correo en lugar de teléfono" : "Usar teléfono en lugar de correo"}
            </button>
          </div>
          </>
        )}
      </Campo>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <label htmlFor="precio" className="text-xs font-semibold text-[#6B6559]">{canal === "plataforma" ? "Ingreso neto esperado" : "Precio"}</label>
          <div className="w-44"><Segmentado etiquetaAccesible="Tipo de precio" opciones={[{ valor: "total", texto: "Total" }, { valor: "unitario", texto: "Por boleto" }]} valor={modoPrecio} onCambio={setModoPrecio} /></div>
        </div>
        <input id="precio" inputMode="decimal" placeholder="$0.00" className={`${claseInput} num text-xl font-bold`} value={precio} onChange={(e) => setPrecio(e.target.value)} />
        {!sinBoletos && seleccion.length > 0 && totalCent != null && (
          <div className={`flex justify-between rounded-xl px-3 py-2.5 text-[13px] ${perdida ? "bg-[#FDECEC] text-[#8A1C1C]" : "bg-[#EAF3EE] text-[#084D3A]"}`}>
            <span>Costo de estos {seleccion.length}: <span className="num">{formatoMXN(costoSel)}</span></span>
            <span className="num font-bold">{totalCent - costoSel >= 0 ? "+" : ""}{formatoMXN(totalCent - costoSel)}</span>
          </div>
        )}
        {perdida && <span className="text-xs text-[#8A1C1C]">Vendes por debajo del costo. Puedes continuar.</span>}
      </div>

      <Campo etiqueta={canal === "plataforma" ? "¿Ya te pagó la plataforma?" : "Pago"}
        ayuda={pago === "completo" ? undefined : "Aparecerá en Ventas › Por cobrar hasta que registres el pago."}>
          {canal === "plataforma"
            ? <Segmentado etiquetaAccesible="Pago" opciones={[{ valor: "completo", texto: "Ya me pagó" }, { valor: "credito", texto: "Pendiente" }]} valor={pago === "abono" ? "credito" : pago} onCambio={setPago} />
            : <Segmentado etiquetaAccesible="Pago" opciones={[{ valor: "completo", texto: "Completo" }, { valor: "credito", texto: "Crédito" }, { valor: "abono", texto: "Con abono" }]} valor={pago} onCambio={setPago} />}
          {pago !== "completo" && (
            <div className="grid grid-cols-2 gap-2">
              {pago === "abono" && <input aria-label="Abono hoy" placeholder="Abono hoy" inputMode="decimal" className={`${claseInput} num`} value={abono} onChange={(e) => setAbono(e.target.value)} />}
              <input aria-label={canal === "plataforma" ? "Fecha en que esperas el pago" : "El saldo vence"} type="date" className={`${claseInput} campo-fecha`} value={vence} onChange={(e) => setVence(e.target.value)} />
            </div>
          )}
      </Campo>
      {canal === "plataforma" && <span className="text-xs text-[#6B6559]">Solo el ingreso neto que esperas recibir; no hace falta desglosar comisiones.</span>}

      {!sinBoletos && (
        <Campo etiqueta="Entrega" ayuda={entrega === "pendiente" ? "Aparecerá en Ventas › Por entregar hasta que la marques." : undefined}>
          <Segmentado etiquetaAccesible="Entrega" opciones={[{ valor: "pendiente", texto: "Pendiente de entrega" }, { valor: "entregada", texto: "Ya entregados" }]} valor={entrega} onCambio={setEntrega} />
        </Campo>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Fecha real de venta" id="fventa"><input id="fventa" type="date" className={claseInput} value={fecha} max={hoyMty()} onChange={(e) => setFecha(e.target.value)} /></Campo>
        {canal === "directa" && <Campo etiqueta="Folio externo" id="folio"><input id="folio" placeholder="Opcional" className={claseInput} value={folio} onChange={(e) => setFolio(e.target.value)} /></Campo>}
      </div>
      {esApertura(fecha) && <Aviso tono="alerta">Operación de apertura: contará el 1 de enero de 2027.</Aviso>}

      {error && <Aviso tono="error">{error}</Aviso>}

      {sinBoletos ? (
        <BotonPrincipal disabled={guardando} onClick={venderSinBoletos}>{guardando ? "Guardando…" : "Registrar venta por conseguir"}</BotonPrincipal>
      ) : (
        <>
          <BotonPrincipal disabled={guardando} onClick={confirmar}>
            {guardando ? "Guardando…" : `Confirmar venta${totalCent != null ? ` · ${formatoMXN(totalCent)}` : ""}`}
          </BotonPrincipal>
          {apartarMin === null ? (
            <button type="button" onClick={() => setApartarMin("30")} className="min-h-11 text-sm text-[#6B6559]">Apartar en lugar de vender</button>
          ) : (
            <Tarjeta className="flex flex-col gap-2">
              <span className="text-sm font-semibold">Apartar {seleccion.length} boletos</span>
              <Segmentado etiquetaAccesible="Duración" opciones={[{ valor: "15", texto: "15 min" }, { valor: "30", texto: "30 min" }, { valor: "60", texto: "60 min" }, { valor: "indefinido", texto: "Sin límite" }]}
                valor={["15", "30", "60", "indefinido"].includes(apartarMin) ? apartarMin : "30"} onCambio={setApartarMin} />
              <span className="text-[11px] text-[#6B6559]">Al vencer pasa a revisión; nunca se libera solo.</span>
              <button type="button" onClick={apartar} disabled={guardando} className="min-h-11 rounded-xl bg-[#1B1814] text-sm font-semibold text-white disabled:opacity-50">Apartar</button>
            </Tarjeta>
          )}
          <button type="button" onClick={() => setSinBoletos(true)} className="rounded-xl border border-dashed border-[#DDD7CB] bg-white p-3 text-left">
            <span className="block text-sm font-semibold">¿Aún no tienes los boletos?</span>
            <span className="text-xs text-[#6B6559]">Vender sin boletos: queda como venta por conseguir</span>
          </button>
        </>
      )}
    </Pantalla>
  );
}

function describirSeleccion(sel: Boleto[]) {
  const m = new Map<string, string[]>();
  for (const b of sel) {
    const k = etiquetaGrupo(b);
    m.set(k, [...(m.get(k) ?? []), b.asiento ?? ""]);
  }
  return [...m].map(([k, as]) => {
    const nums = as.filter(Boolean).sort((a, b) => num(a) - num(b));
    return nums.length ? `${k} · ${nums.length === 1 ? "asiento" : "asientos"} ${nums.join(", ")}` : `${k} · ${as.length}`;
  }).join(" | ");
}
