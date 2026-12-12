"use client";

import Link from "next/link";
import { CampoCorreo } from "@/components/CampoCorreo";
import { useEffect, useMemo, useState } from "react";
import { consulta, db, rpc, type Funcion } from "@/lib/datos";
import { hoyMty } from "@/lib/fechas";
import { aCentavos, esApertura, formatoMXN, prorratear } from "@/lib/finanzas";
import { SelectorEvento } from "@/components/SelectorEvento";
import { SelectorLinea } from "@/components/SelectorLinea";
import { interpretarAsientos } from "@/lib/asientos";
import { Aviso, BotonPrincipal, Campo, Chip, Pantalla, Segmentado, Tarjeta, claseInput } from "@/components/ui";

type Opcion = { id: string; nombre: string };
type Tarjeta = { id: string; banco: string; alias: string; ultimos_4: string };
type Cuenta = { id: string; identificador: string | null; correos: { email: string } | null };
/** Correo registrado en otras plataformas, que se puede ligar a esta al guardar. */
type CorreoOtro = { id: string; email: string; lineaSugerida: string | null; en: string[] };

export default function NuevaCompra() {
  const [funcion, setFuncion] = useState<Funcion | null>(null);
  const [plataformas, setPlataformas] = useState<Opcion[]>([]);
  const [contactos, setContactos] = useState<Opcion[]>([]);
  const [tarjetas, setTarjetas] = useState<Tarjeta[]>([]);
  const [origen, setOrigen] = useState(""); // id de plataforma o "contacto"
  const [contactoId, setContactoId] = useState("");
  const [tarjetaId, setTarjetaId] = useState("");
  const [seccion, setSeccion] = useState("");
  const [fila, setFila] = useState("");
  const [asientos, setAsientos] = useState("");
  const [sinNumerar, setSinNumerar] = useState(false);
  const [cantidad, setCantidad] = useState("1");
  const [modoCosto, setModoCosto] = useState<"total" | "unitario">("total");
  const [costo, setCosto] = useState("");
  const [gastos, setGastos] = useState("");
  const [fecha, setFecha] = useState(hoyMty());
  const [folio, setFolio] = useState("");
  const [secciones, setSecciones] = useState<string[]>([]);
  const [filas, setFilas] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [guardada, setGuardada] = useState<string | null>(null);
  const [nuevaTarjeta, setNuevaTarjeta] = useState(false);
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [cuentaId, setCuentaId] = useState("");
  const [nuevaCuenta, setNuevaCuenta] = useState(false);
  const [otrosCorreos, setOtrosCorreos] = useState<CorreoOtro[]>([]);
  const [correoALigar, setCorreoALigar] = useState<CorreoOtro | null>(null);
  const [lineaALigar, setLineaALigar] = useState("");

  useEffect(() => {
    consulta(db().from("plataformas").select("id, nombre").eq("activa", true).in("uso", ["compra", "ambas"]).order("nombre")).then((p) => {
      setPlataformas(p);
      setOrigen((o) => o || p.find((x) => x.nombre === "Ticketmaster")?.id || p[0]?.id || "");
    });
    consulta(db().from("contactos").select("id, nombre").eq("es_proveedor", true).order("nombre")).then(setContactos).catch(() => {});
    cargarTarjetas();
  }, []);

  function cargarTarjetas(elegir?: string) {
    consulta(db().from("tarjetas").select("id, banco, alias, ultimos_4").order("alias")).then((t) => {
      setTarjetas(t);
      if (elegir) setTarjetaId(elegir);
    }).catch(() => {});
  }

  function cargarCuentas(plataformaId: string, elegir?: string) {
    setCorreoALigar(null);
    if (!plataformaId || plataformaId === "contacto") { setCuentas([]); setCuentaId(""); setOtrosCorreos([]); return; }
    // Correos que ya existen en otras plataformas y aún no en esta: se ofrecen como sugerencia.
    consulta(db().from("correos").select("id, email, cuentas_plataforma(plataforma_id, linea_id, estado, plataformas(nombre))").order("email"))
      .then((cs) => {
        type Fila = { id: string; email: string; cuentas_plataforma: { plataforma_id: string; linea_id: string | null; estado: string; plataformas: { nombre: string } | null }[] };
        setOtrosCorreos((cs as unknown as Fila[])
          .filter((c) => !c.cuentas_plataforma.some((x) => x.plataforma_id === plataformaId))
          .map((c) => ({
            id: c.id, email: c.email,
            lineaSugerida: c.cuentas_plataforma.find((x) => x.linea_id && x.estado === "activa")?.linea_id ?? c.cuentas_plataforma.find((x) => x.linea_id)?.linea_id ?? null,
            en: c.cuentas_plataforma.map((x) => x.plataformas?.nombre ?? "").filter(Boolean),
          })));
      }).catch(() => setOtrosCorreos([]));
    consulta(db().from("cuentas_plataforma").select("id, identificador, correos(email)")
      .eq("plataforma_id", plataformaId).eq("estado", "activa").order("creado_en"))
      .then((c) => {
        const lista = c as unknown as Cuenta[];
        setCuentas(lista);
        const ultima = localStorage.getItem(`cuenta:${plataformaId}`);
        setCuentaId(elegir ?? (lista.some((x) => x.id === ultima) ? ultima! : ""));
      }).catch(() => {});
  }
  useEffect(() => { cargarCuentas(origen); setNuevaCuenta(false); }, [origen]);

  useEffect(() => {
    if (!funcion) return;
    consulta(db().from("secciones_recinto").select("seccion").eq("recinto_id", funcion.recinto_id).order("usos", { ascending: false }).limit(12))
      .then((s) => setSecciones(s.map((x) => x.seccion))).catch(() => {});
  }, [funcion]);

  useEffect(() => {
    if (!funcion || !seccion) { setFilas([]); return; }
    consulta(db().from("filas_recinto").select("fila").eq("recinto_id", funcion.recinto_id).eq("seccion", seccion).order("usos", { ascending: false }).limit(12))
      .then((f) => setFilas(f.map((x) => x.fila))).catch(() => {});
  }, [funcion, seccion]);

  const nombrePlataforma = plataformas.find((p) => p.id === origen)?.nombre ?? "esta plataforma";
  const lista = sinNumerar ? null : interpretarAsientos(asientos);
  const n = sinNumerar ? Math.max(0, Math.floor(Number(cantidad) || 0)) : lista?.length ?? 0;
  const costoCent = useMemo(() => { try { return costo ? aCentavos(costo) : null; } catch { return null; } }, [costo]);
  const gastosCent = useMemo(() => { try { return gastos ? aCentavos(gastos) : 0; } catch { return null; } }, [gastos]);
  const totalCent = costoCent == null || gastosCent == null || n === 0 ? null
    : (modoCosto === "total" ? costoCent : costoCent * n) + gastosCent;
  const reparto = totalCent != null && n > 0 && n <= 60 ? prorratear(totalCent, n) : null;

  async function guardar(estado: "confirmada" | "borrador") {
    setError(null);
    if (!funcion) return setError("Elige el evento.");
    if (n === 0) return setError(sinNumerar ? "Indica la cantidad de boletos." : "Escribe los asientos, por ejemplo 5-10 o 5,6,9.");
    if (costoCent == null) return setError("Escribe el costo.");
    if (gastosCent == null) return setError("Los gastos directos no son un importe válido.");
    if (origen === "contacto" && !contactoId) return setError("Elige el proveedor.");
    if (correoALigar && !lineaALigar) return setError(`Elige el teléfono de la cuenta de ${correoALigar.email} en esta plataforma.`);
    setGuardando(true);
    try {
      // Si eligió un correo de otra plataforma, primero se crea su cuenta en esta.
      let cuentaUsada = cuentaId;
      if (correoALigar && origen !== "contacto") {
        const ya = await consulta(db().from("cuentas_plataforma").select("id").eq("plataforma_id", origen).eq("correo_id", correoALigar.id).maybeSingle()) as { id: string } | null;
        cuentaUsada = ya?.id ?? (await consulta(db().from("cuentas_plataforma")
          .insert({ plataforma_id: origen, correo_id: correoALigar.id, linea_id: lineaALigar }).select("id").single()) as { id: string }).id;
        setCuentaId(cuentaUsada);
        setCorreoALigar(null);
        cargarCuentas(origen, cuentaUsada);
      }
      const id = await rpc<string>("registrar_compra", {
        p: {
          funcion_id: funcion.id,
          plataforma_id: origen !== "contacto" ? origen : undefined,
          contacto_id: origen === "contacto" ? contactoId : undefined,
          tarjeta_id: tarjetaId || undefined,
          cuenta_id: origen !== "contacto" && cuentaUsada ? cuentaUsada : undefined,
          fecha_real: fecha,
          folio_externo: folio.trim() || undefined,
          seccion: seccion.trim() || undefined,
          fila: fila.trim() || undefined,
          ...(sinNumerar ? { cantidad: n } : { asientos: lista }),
          ...(modoCosto === "total" ? { costo_total_cent: costoCent } : { costo_unitario_cent: costoCent }),
          gastos_directos_cent: gastosCent,
          estado,
        },
      });
      if (cuentaUsada && origen !== "contacto") localStorage.setItem(`cuenta:${origen}`, cuentaUsada);
      const c = await consulta(db().from("compras").select("folio_interno").eq("id", id).single()) as { folio_interno: string };
      setGuardada(`${c.folio_interno}${estado === "borrador" ? " (borrador)" : ""}`);
    } catch (e) {
      setError((e as Error).message);
    }
    setGuardando(false);
  }

  function otraDelMismoEvento() {
    setGuardada(null); setAsientos(""); setCosto(""); setGastos(""); setFolio(""); setCantidad("1");
  }
  function nuevaCompra() {
    otraDelMismoEvento(); setFuncion(null); setSeccion(""); setFila("");
  }

  if (guardada) {
    return (
      <Pantalla titulo="Compra guardada" cerrarA="/">
        <Aviso tono="bien">Compra {guardada}: {n} {n === 1 ? "boleto" : "boletos"} por {totalCent != null ? formatoMXN(totalCent) : ""}.</Aviso>
        <div className="flex flex-col gap-2">
          <BotonPrincipal onClick={otraDelMismoEvento}>Otra compra del mismo evento</BotonPrincipal>
          <button type="button" onClick={() => setGuardada(null)} className="min-h-12 rounded-2xl border border-[#DAD8D1] bg-white text-[15px] font-semibold">Duplicar esta compra</button>
          <button type="button" onClick={nuevaCompra} className="min-h-12 rounded-2xl border border-[#DAD8D1] bg-white text-[15px]">Nueva compra</button>
          <Link href="/inventario" className="flex min-h-12 items-center justify-center text-[15px] font-semibold text-[#0B6B50]">Ver inventario</Link>
        </div>
      </Pantalla>
    );
  }

  return (
    <Pantalla titulo="Nueva compra" cerrarA="/">
      <Campo etiqueta="Evento y función"><SelectorEvento valor={funcion} onCambio={setFuncion} /></Campo>

      <Campo etiqueta="Dónde compraste" id="origen">
        <select id="origen" className={`${claseInput} font-semibold`} value={origen} onChange={async (e) => {
          if (e.target.value === "+") {
            const nombre = window.prompt("Nombre de la plataforma");
            if (nombre?.trim()) {
              try {
                const p = await consulta(db().from("plataformas").insert({ nombre: nombre.trim(), uso: "compra" }).select("id, nombre").single()) as Opcion;
                setPlataformas((x) => [...x, p]); setOrigen(p.id);
              } catch (err) { setError((err as Error).message); }
            }
            return;
          }
          setOrigen(e.target.value);
        }}>
          <optgroup label="Plataformas">
            {plataformas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            <option value="+">+ Agregar plataforma</option>
          </optgroup>
          <optgroup label="Persona">
            <option value="contacto">Un proveedor de mis contactos</option>
          </optgroup>
        </select>
      </Campo>

      {origen && origen !== "contacto" && (
        <Campo etiqueta="Cuenta (correo) con la que compraste" id="cuenta">
          <select id="cuenta" className={claseInput} value={nuevaCuenta ? "+" : correoALigar ? `correo:${correoALigar.id}` : cuentaId} onChange={(e) => {
            const v = e.target.value;
            if (v === "+") { setNuevaCuenta(true); setCorreoALigar(null); return; }
            setNuevaCuenta(false);
            if (v.startsWith("correo:")) {
              const c = otrosCorreos.find((x) => `correo:${x.id}` === v) ?? null;
              setCorreoALigar(c); setLineaALigar(c?.lineaSugerida ?? ""); setCuentaId("");
              return;
            }
            setCorreoALigar(null); setCuentaId(v);
          }}>
            <option value="">{cuentas.length || otrosCorreos.length ? "Elige la cuenta…" : "Sin cuentas registradas"}</option>
            {cuentas.length > 0 && (
              <optgroup label={`Cuentas de ${nombrePlataforma}`}>
                {cuentas.map((c) => <option key={c.id} value={c.id}>{c.correos?.email ?? c.identificador ?? "Cuenta"}{c.identificador && c.correos ? ` · ${c.identificador}` : ""}</option>)}
              </optgroup>
            )}
            {otrosCorreos.length > 0 && (
              <optgroup label={`Tus otros correos (se ligan a ${nombrePlataforma})`}>
                {otrosCorreos.map((c) => <option key={c.id} value={`correo:${c.id}`}>{c.email}</option>)}
              </optgroup>
            )}
            <option value="+">+ Agregar correo nuevo</option>
          </select>
        </Campo>
      )}
      {correoALigar && origen !== "contacto" && (
        <Tarjeta className="flex flex-col gap-2.5">
          <span className="text-[13px] leading-relaxed">
            <b>{correoALigar.email}</b> ya está en {correoALigar.en.join(", ") || "otra plataforma"}. Al guardar la compra queda ligado también a <b>{nombrePlataforma}</b>.
          </span>
          <Campo etiqueta={`Teléfono de esta cuenta en ${nombrePlataforma}`} id="ligar-linea">
            <SelectorLinea id="ligar-linea" valor={lineaALigar} onCambio={setLineaALigar} plataformaId={origen} />
          </Campo>
          {correoALigar.lineaSugerida && lineaALigar === correoALigar.lineaSugerida && (
            <span className="text-[11px] text-[#5C6066]">Sugerimos el mismo teléfono que usa este correo en otra plataforma.</span>
          )}
        </Tarjeta>
      )}
      {nuevaCuenta && origen !== "contacto" && (
        <AltaCuenta plataformaId={origen} plataforma={plataformas.find((p) => p.id === origen)?.nombre ?? ""}
          onListo={(id) => { setNuevaCuenta(false); cargarCuentas(origen, id); }} onCancelar={() => setNuevaCuenta(false)} />
      )}

      {origen === "contacto" && (
        <Campo etiqueta="Proveedor" id="proveedor">
          <select id="proveedor" className={claseInput} value={contactoId} onChange={async (e) => {
            if (e.target.value === "+") {
              const nombre = window.prompt("Nombre del proveedor");
              if (nombre?.trim()) {
                const c = await consulta(db().from("contactos").insert({ nombre: nombre.trim(), es_proveedor: true, es_cliente: false }).select("id, nombre").single()) as Opcion;
                setContactos((x) => [...x, c]); setContactoId(c.id);
              }
              return;
            }
            setContactoId(e.target.value);
          }}>
            <option value="">Elige…</option>
            {contactos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            <option value="+">+ Nuevo proveedor</option>
          </select>
        </Campo>
      )}

      <div className="grid grid-cols-3 gap-2">
        <Campo etiqueta="Sección" id="sec"><input id="sec" className={`${claseInput} font-semibold`} value={seccion} onChange={(e) => setSeccion(e.target.value.toUpperCase())} autoCapitalize="characters" /></Campo>
        <Campo etiqueta="Fila" id="fila"><input id="fila" className={`${claseInput} font-semibold`} value={fila} onChange={(e) => setFila(e.target.value.toUpperCase())} autoCapitalize="characters" /></Campo>
        {sinNumerar
          ? <Campo etiqueta="Cantidad" id="cant"><input id="cant" inputMode="numeric" className={`${claseInput} font-semibold`} value={cantidad} onChange={(e) => setCantidad(e.target.value)} /></Campo>
          : <Campo etiqueta="Asientos" id="asi"><input id="asi" placeholder="1-2" className={`${claseInput} font-semibold`} value={asientos} onChange={(e) => setAsientos(e.target.value)} inputMode="text" autoComplete="off" autoCorrect="off" spellCheck={false} /></Campo>}
      </div>

      {!sinNumerar && (
        <span className="-mt-2 text-[11px] text-[#5C6066]">
          Asientos: un rango como 1-2 o 5-10, o separados por comas como 1,3,5.
          {asientos.trim() && (interpretarAsientos(asientos) ? ` Son ${interpretarAsientos(asientos)!.length} boletos.` : " No se entiende ese formato.")}
        </span>
      )}

      {(secciones.length > 0 || filas.length > 0) && (
        <Tarjeta className="flex flex-col gap-2 py-2.5">
          {secciones.length > 0 && <>
            <span className="text-[11px] text-[#5C6066]">Secciones guardadas en {funcion?.recinto}</span>
            <div className="flex flex-wrap gap-1.5">{secciones.map((s) => <Chip key={s} activo={s === seccion} onClick={() => setSeccion(s)}>{s}</Chip>)}</div>
          </>}
          {filas.length > 0 && <>
            <span className="text-[11px] text-[#5C6066]">Filas usadas en {seccion}</span>
            <div className="flex flex-wrap gap-1.5">{filas.map((f) => <Chip key={f} activo={f === fila} onClick={() => setFila(f)}>{f}</Chip>)}</div>
          </>}
        </Tarjeta>
      )}

      <label className="flex min-h-8 items-center gap-2.5 text-sm">
        <input type="checkbox" className="h-5 w-5" checked={sinNumerar} onChange={(e) => setSinNumerar(e.target.checked)} /> Sin asiento numerado
      </label>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <label htmlFor="costo" className="text-xs font-semibold text-[#5C6066]">Costo</label>
          <div className="w-44"><Segmentado etiquetaAccesible="Tipo de costo" opciones={[{ valor: "total", texto: "Total" }, { valor: "unitario", texto: "Por boleto" }]} valor={modoCosto} onCambio={setModoCosto} /></div>
        </div>
        <div className="grid grid-cols-[2fr_1fr] gap-2">
          <input id="costo" inputMode="decimal" placeholder="$0.00" className={`${claseInput} num text-xl font-bold`} value={costo} onChange={(e) => setCosto(e.target.value)} />
          <input aria-label="Gastos directos" inputMode="decimal" placeholder="+ $0" className={`${claseInput} num`} value={gastos} onChange={(e) => setGastos(e.target.value)} />
        </div>
        <span className="text-[11px] text-[#5C6066]">El segundo campo es para gastos directos de la compra (cargos de servicio, envío).</span>
      </div>

      {reparto && totalCent != null && (
        <Tarjeta className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-semibold">Se crearán {n} boletos</span>
            <span className="text-xs font-semibold text-[#0B6B50]">Cuadra ✓</span>
          </div>
          {!sinNumerar && lista && n <= 24 && (
            <div className="grid grid-cols-3 gap-1.5">
              {lista.map((a, i) => (
                <div key={a} className="flex flex-col gap-0.5 rounded-lg bg-[#F4F3EF] py-1.5 text-center">
                  <span className="text-[13px] font-bold">Asiento {a}</span>
                  <span className="num text-xs text-[#5C6066]">{formatoMXN(reparto[i])}</span>
                </div>
              ))}
            </div>
          )}
          <span className="num text-xs text-[#5C6066]">{resumenReparto(reparto)} = {formatoMXN(totalCent)}</span>
        </Tarjeta>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Tarjeta" id="tarjeta">
          <select id="tarjeta" className={claseInput} value={tarjetaId} onChange={(e) => {
            if (e.target.value === "+") { setNuevaTarjeta(true); return; }
            setTarjetaId(e.target.value);
          }}>
            <option value="">Sin tarjeta</option>
            {tarjetas.map((t) => <option key={t.id} value={t.id}>{t.alias} ·· {t.ultimos_4}</option>)}
            <option value="+">+ Agregar tarjeta</option>
          </select>
        </Campo>
        <Campo etiqueta="Fecha real" id="fecha">
          <input id="fecha" type="date" className={claseInput} value={fecha} max={hoyMty()} onChange={(e) => setFecha(e.target.value)} />
        </Campo>
      </div>
      {nuevaTarjeta && <AltaTarjeta onListo={(id) => { setNuevaTarjeta(false); cargarTarjetas(id); }} onCancelar={() => setNuevaTarjeta(false)} />}
      {esApertura(fecha) && <Aviso tono="alerta">Operación de apertura: contará el 1 de enero de 2027. Su fecha real se conserva.</Aviso>}

      <Campo etiqueta="Folio externo (opcional)" id="folio">
        <input id="folio" placeholder="Número de orden de la plataforma" className={claseInput} value={folio} onChange={(e) => setFolio(e.target.value)} />
      </Campo>

      {error && <Aviso tono="error">{error}</Aviso>}
      <BotonPrincipal disabled={guardando} onClick={() => guardar("confirmada")}>
        {guardando ? "Guardando…" : `Guardar compra${totalCent != null ? ` · ${formatoMXN(totalCent)}` : ""}`}
      </BotonPrincipal>
      <button type="button" disabled={guardando} onClick={() => guardar("borrador")} className="min-h-11 text-sm text-[#5C6066]">Guardar como borrador</button>
    </Pantalla>
  );
}

function resumenReparto(r: number[]) {
  const grupos = new Map<number, number>();
  r.forEach((x) => grupos.set(x, (grupos.get(x) ?? 0) + 1));
  return [...grupos].map(([v, c]) => `${c} × ${formatoMXN(v)}`).join(" + ");
}

function AltaCuenta({ plataformaId, plataforma, onListo, onCancelar }: { plataformaId: string; plataforma: string; onListo: (id: string) => void; onCancelar: () => void }) {
  const [email, setEmail] = useState("");
  const [identificador, setIdentificador] = useState("");
  const [lineaId, setLineaId] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function guardar() {
    const correo = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) { setError("Escribe un correo válido."); return; }
    if (!lineaId) { setError("Elige o escribe el teléfono ligado a la cuenta."); return; }
    try {
      // Un correo puede usarse en varias plataformas: se reutiliza si ya existe.
      const existente = await consulta(db().from("correos").select("id").eq("email", correo).maybeSingle()) as { id: string } | null;
      const correoId = existente?.id ?? (await consulta(db().from("correos").insert({ email: correo }).select("id").single()) as { id: string }).id;
      const ya = await consulta(db().from("cuentas_plataforma").select("id").eq("plataforma_id", plataformaId).eq("correo_id", correoId).maybeSingle()) as { id: string } | null;
      if (ya) {
        await consulta(db().from("cuentas_plataforma").update({ linea_id: lineaId }).eq("id", ya.id).is("linea_id", null).select("id"));
        onListo(ya.id); return;
      }
      const c = await consulta(db().from("cuentas_plataforma").insert({ plataforma_id: plataformaId, correo_id: correoId, linea_id: lineaId, identificador: identificador.trim() || null })
        .select("id").single()) as { id: string };
      onListo(c.id);
    } catch (e) { setError((e as Error).message); }
  }
  // Si el correo ya existe en otra plataforma, sugiere el mismo teléfono.
  async function sugerirTelefono(valor: string) {
    if (lineaId || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(valor.trim())) return;
    const c = await consulta(db().from("correos").select("cuentas_plataforma(linea_id)").eq("email", valor.trim().toLowerCase()).maybeSingle()).catch(() => null) as
      { cuentas_plataforma: { linea_id: string | null }[] } | null;
    const tel = c?.cuentas_plataforma.find((x) => x.linea_id)?.linea_id;
    if (tel) setLineaId(tel);
  }

  return (
    <Tarjeta className="flex flex-col gap-2.5">
      <span className="text-sm font-semibold">Cuenta nueva de {plataforma}</span>
      <CampoCorreo aria-label="Correo" placeholder="correo@ejemplo.com" valor={email} onCambio={setEmail}
        onElegir={sugerirTelefono} onBlur={() => sugerirTelefono(email)} />
      <Campo etiqueta="Teléfono ligado a la cuenta" id="cuenta-linea">
        <SelectorLinea id="cuenta-linea" valor={lineaId} onCambio={setLineaId} plataformaId={plataformaId} />
      </Campo>
      <input aria-label="Identificador o nombre de la cuenta (opcional)" placeholder="Nombre o identificador (opcional)" className={claseInput} value={identificador} onChange={(e) => setIdentificador(e.target.value)} />
      <span className="text-[11px] text-[#5C6066]">Nunca se guardan contraseñas ni códigos. El número queda en Líneas para sus recargas.</span>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCancelar} className="min-h-11 rounded-xl border border-[#DAD8D1] text-sm">Cancelar</button>
        <button type="button" onClick={guardar} className="min-h-11 rounded-xl bg-[#16181B] text-sm font-semibold text-white">Guardar cuenta</button>
      </div>
    </Tarjeta>
  );
}

function AltaTarjeta({ onListo, onCancelar }: { onListo: (id: string) => void; onCancelar: () => void }) {
  const [alias, setAlias] = useState("");
  const [banco, setBanco] = useState("");
  const [ultimos, setUltimos] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function guardar() {
    if (!alias.trim() || !banco.trim() || !/^\d{4}$/.test(ultimos)) { setError("Escribe alias, banco y los últimos 4 dígitos."); return; }
    try {
      const t = await consulta(db().from("tarjetas").insert({ alias: alias.trim(), banco: banco.trim(), ultimos_4: ultimos }).select("id").single()) as { id: string };
      onListo(t.id);
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <Tarjeta className="flex flex-col gap-2.5">
      <span className="text-sm font-semibold">Tarjeta nueva</span>
      <div className="grid grid-cols-2 gap-2">
        <input aria-label="Alias" placeholder="Alias (BBVA oro)" className={claseInput} value={alias} onChange={(e) => setAlias(e.target.value)} />
        <input aria-label="Banco" placeholder="Banco" className={claseInput} value={banco} onChange={(e) => setBanco(e.target.value)} />
      </div>
      <input aria-label="Últimos 4 dígitos" placeholder="Últimos 4 dígitos" inputMode="numeric" maxLength={4} className={claseInput} value={ultimos} onChange={(e) => setUltimos(e.target.value.replace(/\D/g, ""))} />
      <span className="text-[11px] text-[#5C6066]">Día de corte y límite se completan después. No se guardan datos bancarios.</span>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCancelar} className="min-h-11 rounded-xl border border-[#DAD8D1] text-sm">Cancelar</button>
        <button type="button" onClick={guardar} className="min-h-11 rounded-xl bg-[#16181B] text-sm font-semibold text-white">Guardar tarjeta</button>
      </div>
    </Tarjeta>
  );
}
