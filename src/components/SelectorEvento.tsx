"use client";

import { useEffect, useState } from "react";
import { consulta, db, rpc, type Funcion } from "@/lib/datos";
import { fechaHoraCorta } from "@/lib/fechas";
import { Aviso, Campo, Chip, claseInput } from "./ui";

type EventoBuscado = { evento_id: string; nombre: string; recinto: string };
type FuncionFila = { id: string; fecha_hora: string };

/** Busca un evento (tolerante a acentos y abreviaturas), elige la función o da de alta uno nuevo sin salir. */
export function SelectorEvento({ valor, onCambio }: { valor: Funcion | null; onCambio: (f: Funcion | null) => void }) {
  const [texto, setTexto] = useState("");
  const [resultados, setResultados] = useState<EventoBuscado[]>([]);
  const [recientes, setRecientes] = useState<EventoBuscado[]>([]);
  const [evento, setEvento] = useState<(EventoBuscado & { recinto_id: string }) | null>(null);
  const [funciones, setFunciones] = useState<FuncionFila[]>([]);
  const [nuevaFecha, setNuevaFecha] = useState("");
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    consulta(db().from("eventos").select("id, nombre, recintos(nombre)").order("actualizado_en", { ascending: false }).limit(6))
      .then((filas) => setRecientes((filas as unknown as { id: string; nombre: string; recintos: { nombre: string } }[])
        .map((f) => ({ evento_id: f.id, nombre: f.nombre, recinto: f.recintos?.nombre ?? "" }))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (texto.trim().length < 2) { setResultados([]); return; }
    const t = setTimeout(() => {
      rpc<EventoBuscado[]>("buscar_eventos", { p_texto: texto }).then(setResultados).catch(() => setResultados([]));
    }, 200);
    return () => clearTimeout(t);
  }, [texto]);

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
      const f = await consulta(db().from("funciones").insert({ evento_id: evento.evento_id, fecha_hora: new Date(nuevaFecha).toISOString() })
        .select("id, fecha_hora").single()) as FuncionFila;
      setFunciones((x) => [...x, f]);
      setNuevaFecha("");
      elegirFuncion(f);
    } catch (e) { setError((e as Error).message); }
  }

  if (valor) {
    return (
      <div className="flex items-center justify-between rounded-xl border-2 border-[#0B6B50] bg-white px-3 py-2.5">
        <span className="flex flex-col">
          <span className="text-base font-semibold">{valor.evento}</span>
          <span className="text-xs text-[#5C6066]">{valor.recinto} · {fechaHoraCorta(valor.fecha_hora)}</span>
        </span>
        <button type="button" onClick={() => { onCambio(null); setEvento(null); }} className="min-h-11 text-[13px] font-semibold text-[#0B6B50]">Cambiar</button>
      </div>
    );
  }

  if (creando) return <AltaEvento onCancelar={() => setCreando(false)} onCreado={(f) => { setCreando(false); onCambio(f); }} nombreInicial={texto} />;

  if (evento) {
    return (
      <div className="flex flex-col gap-2 rounded-xl bg-white p-3">
        <div className="flex items-center justify-between">
          <span className="text-[15px] font-semibold">{evento.nombre} <span className="font-normal text-[#5C6066]">· {evento.recinto}</span></span>
          <button type="button" onClick={() => setEvento(null)} className="min-h-11 text-[13px] font-semibold text-[#0B6B50]">Cambiar</button>
        </div>
        <span className="text-xs text-[#5C6066]">¿Qué fecha?</span>
        <div className="flex flex-wrap gap-1.5">
          {funciones.map((f) => <Chip key={f.id} onClick={() => elegirFuncion(f)}>{fechaHoraCorta(f.fecha_hora)}</Chip>)}
        </div>
        <div className="flex gap-2">
          <input type="datetime-local" aria-label="Nueva fecha" className={claseInput} value={nuevaFecha} onChange={(e) => setNuevaFecha(e.target.value)} />
          <button type="button" onClick={agregarFecha} disabled={!nuevaFecha} className="min-h-12 shrink-0 rounded-xl bg-[#16181B] px-3 text-sm font-semibold text-white disabled:opacity-40">Agregar</button>
        </div>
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
          {texto.trim().length < 2 && <span className="px-3 pt-2 text-[11px] text-[#5C6066]">Recientes</span>}
          {lista.map((e) => (
            <button key={e.evento_id} type="button" onClick={() => elegirEvento(e)} className="flex min-h-11 flex-col items-start border-b border-[#EEECE6] px-3 py-2 text-left last:border-0">
              <span className="text-[15px] font-semibold">{e.nombre}</span>
              <span className="text-xs text-[#5C6066]">{e.recinto}</span>
            </button>
          ))}
        </div>
      )}
      <button type="button" onClick={() => setCreando(true)} className="self-start text-[13px] font-semibold text-[#0B6B50] min-h-9">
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
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    consulta(db().from("recintos").select("id, nombre, ciudad").order("nombre")).then(setRecintos).catch(() => {});
  }, []);

  async function crear() {
    setError(null);
    if (!nombre.trim() || !fecha || (!recintoId && !recintoNuevo.trim())) { setError("Faltan nombre, recinto o fecha."); return; }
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
      const f = await consulta(db().from("funciones").insert({ evento_id: ev.id, fecha_hora: new Date(fecha).toISOString() }).select("id, fecha_hora").single()) as FuncionFila;
      onCreado({ id: f.id, fecha_hora: f.fecha_hora, evento_id: ev.id, evento: nombre.trim(), recinto: rnombre, recinto_id: rid });
    } catch (e) { setError((e as Error).message); setGuardando(false); }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl bg-white p-3">
      <span className="text-[15px] font-semibold">Evento nuevo</span>
      <Campo etiqueta="Nombre" id="ev-nombre"><input id="ev-nombre" className={claseInput} value={nombre} onChange={(e) => setNombre(e.target.value)} /></Campo>
      <Campo etiqueta="Recinto" id="ev-recinto">
        <select id="ev-recinto" className={claseInput} value={recintoId} onChange={(e) => setRecintoId(e.target.value)}>
          <option value="">+ Recinto nuevo</option>
          {recintos.map((r) => <option key={r.id} value={r.id}>{r.nombre}{r.ciudad ? ` · ${r.ciudad}` : ""}</option>)}
        </select>
      </Campo>
      {!recintoId && (
        <div className="grid grid-cols-[2fr_1fr] gap-2">
          <input aria-label="Nombre del recinto" placeholder="Estadio BBVA" className={claseInput} value={recintoNuevo} onChange={(e) => setRecintoNuevo(e.target.value)} />
          <input aria-label="Ciudad" className={claseInput} value={ciudad} onChange={(e) => setCiudad(e.target.value)} />
        </div>
      )}
      <Campo etiqueta="Fecha y hora" id="ev-fecha"><input id="ev-fecha" type="datetime-local" className={claseInput} value={fecha} onChange={(e) => setFecha(e.target.value)} /></Campo>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCancelar} className="min-h-12 rounded-xl border border-[#DAD8D1] text-sm">Cancelar</button>
        <button type="button" onClick={crear} disabled={guardando} className="min-h-12 rounded-xl bg-[#16181B] text-sm font-semibold text-white disabled:opacity-50">Crear y usar</button>
      </div>
    </div>
  );
}

function confirmarDuplicado(nombre: string) {
  return window.confirm(`Ya existe "${nombre}". ¿Crear de todos modos un evento nuevo?`);
}
