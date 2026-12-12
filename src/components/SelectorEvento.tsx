"use client";

import { useEffect, useState } from "react";
import { consulta, db, rpc, type Funcion } from "@/lib/datos";
import Link from "next/link";
import { fechaEvento, fechaHoraCorta } from "@/lib/fechas";
import { Aviso, Campo, Chip, claseInput } from "./ui";

type EventoBuscado = { evento_id: string; nombre: string; recinto: string };
type FuncionFila = { id: string; fecha_hora: string };
/** Un renglón de la lista: un evento en una fecha (o sin fecha todavía). */
type Renglon = EventoBuscado & { funcion: FuncionFila | null; pasada: boolean };

/** Expande cada evento en sus fechas: próximas primero (de la más cercana), luego las pasadas. */
async function conFechas(eventos: EventoBuscado[]): Promise<Renglon[]> {
  if (!eventos.length) return [];
  const fs = await consulta(db().from("funciones").select("id, fecha_hora, evento_id")
    .in("evento_id", eventos.map((e) => e.evento_id)).neq("estado", "cancelada").order("fecha_hora")) as (FuncionFila & { evento_id: string })[];
  const ahora = Date.now() - 6 * 3_600_000; // el evento de hoy cuenta como próximo
  const out: Renglon[] = [];
  for (const e of eventos) {
    const suyas = fs.filter((f) => f.evento_id === e.evento_id);
    if (!suyas.length) { out.push({ ...e, funcion: null, pasada: false }); continue; }
    const prox = suyas.filter((f) => Date.parse(f.fecha_hora) >= ahora);
    const pasadas = suyas.filter((f) => Date.parse(f.fecha_hora) < ahora).reverse();
    for (const f of [...prox, ...pasadas]) out.push({ ...e, funcion: { id: f.id, fecha_hora: f.fecha_hora }, pasada: Date.parse(f.fecha_hora) < ahora });
  }
  return out;
}

/** Busca un evento (tolerante a acentos y abreviaturas), elige la función o da de alta uno nuevo sin salir. */
export function SelectorEvento({ valor, onCambio }: { valor: Funcion | null; onCambio: (f: Funcion | null) => void }) {
  const [texto, setTexto] = useState("");
  const [resultados, setResultados] = useState<Renglon[]>([]);
  const [recientes, setRecientes] = useState<Renglon[]>([]);
  const [evento, setEvento] = useState<(EventoBuscado & { recinto_id: string }) | null>(null);
  const [funciones, setFunciones] = useState<FuncionFila[]>([]);
  const [nuevaFecha, setNuevaFecha] = useState("");
  const [nuevaHora, setNuevaHora] = useState("21:00");
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    consulta(db().from("eventos").select("id, nombre, recintos(nombre)").order("actualizado_en", { ascending: false }).limit(6))
      .then((filas) => conFechas((filas as unknown as { id: string; nombre: string; recintos: { nombre: string } }[])
        .map((f) => ({ evento_id: f.id, nombre: f.nombre, recinto: f.recintos?.nombre ?? "" }))))
      .then((r) => setRecientes(r.filter((x) => !x.pasada).slice(0, 8)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (texto.trim().length < 2) { setResultados([]); return; }
    const t = setTimeout(() => {
      rpc<EventoBuscado[]>("buscar_eventos", { p_texto: texto }).then(conFechas).then(setResultados).catch(() => setResultados([]));
    }, 200);
    return () => clearTimeout(t);
  }, [texto]);

  async function elegirRenglon(r: Renglon) {
    if (!r.funcion) return elegirEvento(r);
    const ev = await consulta(db().from("eventos").select("recinto_id").eq("id", r.evento_id).single()) as unknown as { recinto_id: string };
    const conRecinto = { evento_id: r.evento_id, nombre: r.nombre, recinto: r.recinto, recinto_id: ev.recinto_id };
    setEvento(conRecinto);
    setTexto("");
    elegirFuncion(r.funcion, conRecinto);
  }

  async function elegirEvento(e: EventoBuscado) {
    setError(null);
    const ev = await consulta(db().from("eventos").select("recinto_id").eq("id", e.evento_id).single());
    const fs = await consulta(db().from("funciones").select("id, fecha_hora").eq("evento_id", e.evento_id)
      .neq("estado", "cancelada").order("fecha_hora"));
    const conRecinto = { ...e, recinto_id: (ev as unknown as { recinto_id: string }).recinto_id };
    setEvento(conRecinto);
    setFunciones(fs);
    setTexto("");
    if (fs.length === 1) elegirFuncion(fs[0], conRecinto);
  }

  function elegirFuncion(f: FuncionFila, ev = evento!) {
    onCambio({ id: f.id, fecha_hora: f.fecha_hora, evento_id: ev.evento_id, evento: ev.nombre, recinto: ev.recinto, recinto_id: ev.recinto_id });
    // Para que salga primero en "recientes".
    db().from("eventos").update({ nombre: ev.nombre }).eq("id", ev.evento_id).then(() => {});
  }

  async function agregarFecha() {
    if (!evento || !nuevaFecha) return;
    try {
      const f = await consulta(db().from("funciones").insert({ evento_id: evento.evento_id, fecha_hora: aISO(nuevaFecha, nuevaHora) })
        .select("id, fecha_hora").single()) as FuncionFila;
      setFunciones((x) => [...x, f]);
      setNuevaFecha("");
      elegirFuncion(f);
    } catch (e) { setError((e as Error).message); }
  }

  if (valor) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-[#E7E2D8] bg-white p-3">
        <span className="flex h-[52px] w-12 shrink-0 flex-col items-center justify-center rounded-[10px] bg-[#FBECEC] text-[#A3232A]">
          <span className="text-[11px] font-semibold uppercase">{new Intl.DateTimeFormat("es-MX", { month: "short", timeZone: "America/Monterrey" }).format(new Date(valor.fecha_hora)).replace(".", "")}</span>
          <span className="text-xl font-bold leading-tight">{new Intl.DateTimeFormat("es-MX", { day: "numeric", timeZone: "America/Monterrey" }).format(new Date(valor.fecha_hora))}</span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-base font-semibold">{valor.evento}</span>
          <span className="text-xs text-[#6B6559]">{valor.recinto} · {fechaEvento(valor.fecha_hora).split(" · ")[0].split(" ")[0]} {fechaEvento(valor.fecha_hora).split(" · ")[1]}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end">
          <button type="button" onClick={() => { onCambio(null); setEvento(null); }} className="min-h-9 text-[13px] font-semibold text-[#B3262B]">Cambiar</button>
          <Link href={`/eventos?id=${valor.evento_id}`} className="min-h-7 text-xs text-[#6B6559]">Editar evento</Link>
        </span>
      </div>
    );
  }

  if (creando) return <AltaEvento onCancelar={() => setCreando(false)} onCreado={(f) => { setCreando(false); onCambio(f); }} nombreInicial={texto} />;

  if (evento) {
    return (
      <div className="flex flex-col gap-2 rounded-xl bg-white p-3">
        <div className="flex items-center justify-between">
          <span className="text-[15px] font-semibold">{evento.nombre} <span className="font-normal text-[#6B6559]">· {evento.recinto}</span></span>
          <button type="button" onClick={() => setEvento(null)} className="min-h-11 text-[13px] font-semibold text-[#B3262B]">Cambiar</button>
        </div>
        {funciones.length > 0 && <span className="text-xs text-[#6B6559]">¿Qué fecha?</span>}
        <div className="flex flex-wrap gap-1.5">
          {funciones.map((f) => <Chip key={f.id} onClick={() => elegirFuncion(f)}>{fechaHoraCorta(f.fecha_hora)}</Chip>)}
        </div>
        <span className="text-xs text-[#6B6559]">{funciones.length ? "¿Otra fecha?" : "Este evento aún no tiene fecha. Agrégala:"}</span>
        <FechaEvento fecha={nuevaFecha} hora={nuevaHora} onFecha={setNuevaFecha} onHora={setNuevaHora} idBase="nf" />
        <button type="button" onClick={agregarFecha} disabled={!nuevaFecha} className="min-h-12 rounded-xl bg-[#1B1814] px-3 text-sm font-semibold text-white disabled:opacity-40">Agregar fecha</button>
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    );
  }

  const lista = texto.trim().length >= 2 ? resultados : recientes;
  return (
    <div className="flex flex-col gap-1.5">
      <input
        aria-label="Buscar evento" placeholder="Busca el evento, por ejemplo bad bunny mty" className={claseInput}
        value={texto} onChange={(e) => setTexto(e.target.value)} autoComplete="off"
      />
      {lista.length > 0 && (
        <div className="flex flex-col overflow-hidden rounded-xl bg-white">
          {texto.trim().length < 2 && <span className="px-3 pt-2 text-[11px] text-[#6B6559]">Recientes</span>}
          {lista.map((e) => (
            <button key={`${e.evento_id}-${e.funcion?.id ?? "x"}`} type="button" onClick={() => elegirRenglon(e)}
              className="flex min-h-11 items-center justify-between gap-3 border-b border-[#F0ECE4] px-3 py-2 text-left last:border-0">
              <span className="flex min-w-0 flex-col items-start">
                <span className="text-[15px] font-semibold">{e.nombre}</span>
                <span className="truncate text-xs text-[#6B6559]">{e.recinto}</span>
              </span>
              <span className={`shrink-0 text-right text-xs font-semibold ${e.funcion ? (e.pasada ? "text-[#8B8F95]" : "text-[#1B1814]") : "text-[#8A5A0B]"}`}>
                {e.funcion ? fechaEvento(e.funcion.fecha_hora).split(" · ").map((t, i) => <span key={i} className={i ? "block font-normal text-[#6B6559]" : "block"}>{t}</span>) : "Sin fecha"}
              </span>
            </button>
          ))}
        </div>
      )}
      <button type="button" onClick={() => setCreando(true)} className="self-start text-[13px] font-semibold text-[#B3262B] min-h-9">
        + Crear evento nuevo{texto.trim() ? ` "${texto.trim()}"` : ""}
      </button>
    </div>
  );
}

function AltaEvento({ nombreInicial, onCreado, onCancelar }: { nombreInicial: string; onCreado: (f: Funcion) => void; onCancelar: () => void }) {
  const [nombre, setNombre] = useState(nombreInicial);
  const [recintos, setRecintos] = useState<{ id: string; nombre: string; ciudad: string }[]>([]);
  const [recintoId, setRecintoId] = useState("");
  const [recintoNuevo, setRecintoNuevo] = useState("");
  const [ciudad, setCiudad] = useState("Monterrey");
  const [fecha, setFecha] = useState("");
  const [hora, setHora] = useState("21:00");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    consulta(db().from("recintos").select("id, nombre, ciudad").order("nombre")).then(setRecintos).catch(() => {});
  }, []);

  async function crear() {
    setError(null);
    if (!nombre.trim()) { setError("Escribe el nombre del evento."); return; }
    if (!recintoId && !recintoNuevo.trim()) { setError("Escribe el nombre del recinto."); return; }
    if (!fecha) { setError("Falta la fecha del evento."); return; }
    setGuardando(true);
    try {
      // Antes de crear, revisa coincidencias para evitar duplicados.
      const parecidos = await rpc<{ nombre: string; similitud: number }[]>("buscar_eventos", { p_texto: nombre });
      const casiIgual = parecidos.find((p) => p.similitud > 0.6);
      if (casiIgual && !confirmarDuplicado(casiIgual.nombre)) { setGuardando(false); return; }

      let rid = recintoId;
      let rnombre = recintos.find((r) => r.id === recintoId)?.nombre ?? "";
      if (!rid) {
        const r = await consulta(db().from("recintos").insert({ nombre: recintoNuevo.trim(), ciudad: ciudad.trim() }).select("id, nombre").single()) as { id: string; nombre: string };
        rid = r.id; rnombre = r.nombre;
      }
      const ev = await consulta(db().from("eventos").insert({ nombre: nombre.trim(), recinto_id: rid }).select("id").single()) as { id: string };
      const f = await consulta(db().from("funciones").insert({ evento_id: ev.id, fecha_hora: aISO(fecha, hora) }).select("id, fecha_hora").single()) as FuncionFila;
      onCreado({ id: f.id, fecha_hora: f.fecha_hora, evento_id: ev.id, evento: nombre.trim(), recinto: rnombre, recinto_id: rid });
    } catch (e) { setError((e as Error).message); setGuardando(false); }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl bg-white p-3">
      <span className="text-[15px] font-semibold">Evento nuevo</span>
      <Campo etiqueta="Nombre del evento" id="ev-nombre"><input id="ev-nombre" className={claseInput} value={nombre} onChange={(e) => setNombre(e.target.value)} /></Campo>
      {recintos.length > 0 && (
        <Campo etiqueta="Recinto" id="ev-recinto">
          <select id="ev-recinto" className={claseInput} value={recintoId} onChange={(e) => setRecintoId(e.target.value)}>
            <option value="">+ Agregar un recinto nuevo</option>
            {recintos.map((r) => <option key={r.id} value={r.id}>{r.nombre}{r.ciudad ? ` · ${r.ciudad}` : ""}</option>)}
          </select>
        </Campo>
      )}
      {!recintoId && (
        <div className="flex flex-col gap-2 rounded-xl bg-[#F7F5F0] p-2.5">
          <span className="text-xs font-semibold text-[#1B1814]">{recintos.length ? "Recinto nuevo" : "Recinto · escribe el primero"}</span>
          <div className="grid grid-cols-[3fr_2fr] gap-2">
            <Campo etiqueta="Nombre del recinto" id="ev-rnombre">
              <input id="ev-rnombre" placeholder="Ej. Estadio BBVA" className={claseInput} value={recintoNuevo} onChange={(e) => setRecintoNuevo(e.target.value)} />
            </Campo>
            <Campo etiqueta="Ciudad" id="ev-ciudad">
              <input id="ev-ciudad" className={claseInput} value={ciudad} onChange={(e) => setCiudad(e.target.value)} />
            </Campo>
          </div>
          <span className="text-[11px] text-[#6B6559]">Se guarda al crear el evento y la próxima vez aparece en la lista.</span>
        </div>
      )}
      <FechaEvento fecha={fecha} hora={hora} onFecha={setFecha} onHora={setHora} idBase="ev" />
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCancelar} className="min-h-12 rounded-xl border border-[#DDD7CB] text-sm">Cancelar</button>
        <button type="button" onClick={crear} disabled={guardando} className="min-h-12 rounded-xl bg-[#1B1814] text-sm font-semibold text-white disabled:opacity-50">Crear y usar</button>
      </div>
    </div>
  );
}

function confirmarDuplicado(nombre: string) {
  return window.confirm(`Ya existe "${nombre}". ¿Crear de todos modos un evento nuevo?`);
}

/** Fecha del evento (obligatoria) y hora, con vista previa legible. */
function FechaEvento({ fecha, hora, onFecha, onHora, idBase }: {
  fecha: string; hora: string; onFecha: (v: string) => void; onHora: (v: string) => void; idBase: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-[3fr_2fr] gap-2">
        <Campo etiqueta="Fecha del evento" id={`${idBase}-fecha`}>
          <input id={`${idBase}-fecha`} type="date" required className={`${claseInput} campo-fecha ${fecha ? "" : "border-[#E3A73B]"}`} value={fecha} onChange={(e) => onFecha(e.target.value)} />
        </Campo>
        <Campo etiqueta="Hora" id={`${idBase}-hora`}>
          <input id={`${idBase}-hora`} type="time" className={`${claseInput} campo-fecha`} value={hora} onChange={(e) => onHora(e.target.value)} />
        </Campo>
      </div>
      <span className={`text-xs ${fecha ? "font-semibold text-[#2F6B45]" : "text-[#8A5A0B]"}`}>
        {fecha
          ? `Evento: ${new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${fecha}T00:00:00Z`))} · ${hora || "sin hora"}`
          : "Toca el campo para elegir la fecha del evento."}
      </span>
    </div>
  );
}

/** Fecha y hora locales (Monterrey) a ISO. */
function aISO(fecha: string, hora: string) {
  return new Date(`${fecha}T${hora || "21:00"}:00-06:00`).toISOString();
}
