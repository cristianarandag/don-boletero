"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { consulta, db, rpc } from "@/lib/datos";
import { fechaEvento } from "@/lib/fechas";
import { useRol } from "@/lib/rol";
import { Aviso, Campo, Cargando, Pantalla, Tarjeta, claseInput } from "@/components/ui";

type Funcion = { id: string; fecha_hora: string; estado: string };
type Evento = {
  id: string; nombre: string; artista: string | null; tipo: string; recinto_id: string; alias: string[];
  recintos: { nombre: string } | null; funciones: Funcion[];
};
type Recinto = { id: string; nombre: string; ciudad: string };

const ESTADOS: Record<string, string> = { programada: "Programada", pospuesta: "Pospuesta", cancelada: "Cancelada", realizada: "Realizada" };
const ZONA = "America/Monterrey";

/** Partes de fecha y hora en Monterrey, para los campos del formulario. */
function partes(iso: string) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  return { fecha: `${g("year")}-${g("month")}-${g("day")}`, hora: `${g("hour")}:${g("minute")}` };
}
/** Fecha y hora de Monterrey → ISO (Monterrey no tiene horario de verano: UTC−6). */
const aISO = (fecha: string, hora: string) => new Date(`${fecha}T${hora || "21:00"}:00-06:00`).toISOString();

export default function Eventos() {
  return <Suspense fallback={<Cargando />}><ListaEventos /></Suspense>;
}

function ListaEventos() {
  const params = useSearchParams();
  const router = useRouter();
  const abiertoId = params.get("id");
  const rol = useRol();
  const puedeEditar = rol === "administrador" || rol === "compras" || rol === "ventas";
  const [eventos, setEventos] = useState<Evento[] | null>(null);
  const [recintos, setRecintos] = useState<Recinto[]>([]);
  const [texto, setTexto] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    consulta(db().from("eventos").select("id, nombre, artista, tipo, recinto_id, alias, recintos(nombre), funciones(id, fecha_hora, estado)").order("nombre"))
      .then((e) => setEventos(e as unknown as Evento[])).catch((e) => setError(e.message));
    consulta(db().from("recintos").select("id, nombre, ciudad").order("nombre")).then(setRecintos).catch(() => {});
  }, [version]);

  const normal = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const t = normal(texto.trim());
  const visibles = (eventos ?? [])
    .filter((e) => e.id === abiertoId || !t || normal(`${e.nombre} ${e.artista ?? ""} ${e.alias.join(" ")} ${e.recintos?.nombre ?? ""}`).includes(t))
    .map((e) => ({ ...e, funciones: [...e.funciones].sort((a, b) => a.fecha_hora.localeCompare(b.fecha_hora)) }))
    .sort((a, b) => (b.id === abiertoId ? 1 : 0) - (a.id === abiertoId ? 1 : 0)
      || (proxima(a) ?? "9999").localeCompare(proxima(b) ?? "9999") || a.nombre.localeCompare(b.nombre));

  // Posibles duplicados: mismo nombre (sin acentos) en el mismo recinto.
  const repetidos = new Set<string>();
  const vistos = new Map<string, string>();
  for (const e of eventos ?? []) {
    const k = `${normal(e.nombre).replace(/[^a-z0-9]/g, "")}|${e.recinto_id}`;
    if (vistos.has(k)) { repetidos.add(e.id); repetidos.add(vistos.get(k)!); } else vistos.set(k, e.id);
  }

  return (
    <Pantalla titulo="Eventos" cerrarA="/mas">
      <input aria-label="Buscar evento" placeholder="Busca por nombre, artista o recinto" className={claseInput} value={texto} onChange={(e) => setTexto(e.target.value)} />
      {error && <Aviso tono="error">{error}</Aviso>}
      {aviso && <Aviso tono="bien">{aviso}</Aviso>}
      {repetidos.size > 0 && !t && (
        <Aviso tono="alerta">Hay eventos con el mismo nombre en el mismo recinto (marcados como “posible duplicado”). Si son el mismo, ábrelo y usa “Juntar con otro evento”.</Aviso>
      )}
      {!eventos && !error && <Cargando />}
      {eventos && visibles.length === 0 && <Aviso>No hay eventos con esa búsqueda.</Aviso>}
      {visibles.map((e) => (
        <FichaEvento key={e.id} e={e} recintos={recintos} eventos={eventos ?? []} duplicado={repetidos.has(e.id)} puedeEditar={puedeEditar}
          abierto={e.id === abiertoId}
          onAbrir={(abrir) => router.replace(abrir ? `/eventos?id=${e.id}` : "/eventos", { scroll: false })}
          onCambio={(msg) => { if (msg) setAviso(msg); setVersion((v) => v + 1); }} />
      ))}
    </Pantalla>
  );
}

function proxima(e: Evento) {
  const ahora = new Date(Date.now() - 6 * 3_600_000).toISOString();
  return e.funciones.find((f) => f.estado !== "cancelada" && f.fecha_hora >= ahora)?.fecha_hora ?? null;
}

function FichaEvento({ e, recintos, eventos, duplicado, puedeEditar, abierto, onAbrir, onCambio }: {
  e: Evento; recintos: Recinto[]; eventos: Evento[]; duplicado: boolean; puedeEditar: boolean; abierto: boolean;
  onAbrir: (abrir: boolean) => void; onCambio: (msg?: string) => void;
}) {
  const sig = proxima(e);
  return (
    <Tarjeta className="flex flex-col gap-2">
      <button onClick={() => onAbrir(!abierto)} className="flex items-start justify-between gap-2 text-left">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[15px] font-semibold">{e.nombre}</span>
          <span className="truncate text-xs text-[#5C6066]">{e.recintos?.nombre}{e.alias.length ? ` · también: ${e.alias.join(", ")}` : ""}</span>
          {duplicado && <span className="text-[11px] font-semibold text-[#8A3E06]">Posible duplicado</span>}
        </span>
        <span className="shrink-0 text-right text-xs">
          {sig ? <span className="font-semibold">{fechaEvento(sig).split(" · ")[0]}</span> : <span className="text-[#5C6066]">{e.funciones.length ? "Ya pasó" : "Sin fecha"}</span>}
          <span className="block text-[#5C6066]">{e.funciones.length} {e.funciones.length === 1 ? "fecha" : "fechas"}</span>
        </span>
      </button>
      {abierto && (puedeEditar
        ? <EditarEvento e={e} recintos={recintos} eventos={eventos} onCambio={onCambio} onCerrar={() => onAbrir(false)} />
        : <span className="text-xs text-[#5C6066]">Con tu rol solo puedes ver los eventos.</span>)}
    </Tarjeta>
  );
}

function EditarEvento({ e, recintos, eventos, onCambio, onCerrar }: {
  e: Evento; recintos: Recinto[]; eventos: Evento[]; onCambio: (msg?: string) => void; onCerrar: () => void;
}) {
  const [nombre, setNombre] = useState(e.nombre);
  const [artista, setArtista] = useState(e.artista ?? "");
  const [recintoId, setRecintoId] = useState(e.recinto_id);
  const [alias, setAlias] = useState(e.alias.join(", "));
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [nuevaFecha, setNuevaFecha] = useState("");
  const [nuevaHora, setNuevaHora] = useState("21:00");
  const [juntar, setJuntar] = useState(false);
  const [destino, setDestino] = useState("");

  async function hacer(f: () => Promise<string | void>) {
    setError(null); setOcupado(true);
    try { const m = await f(); onCambio(m || undefined); }
    catch (x) { setError((x as Error).message); }
    setOcupado(false);
  }

  const guardar = () => hacer(async () => {
    if (!nombre.trim()) throw new Error("El nombre no puede quedar vacío.");
    await consulta(db().from("eventos").update({
      nombre: nombre.trim(), artista: artista.trim() || null, recinto_id: recintoId,
      alias: alias.split(",").map((a) => a.trim()).filter(Boolean),
    }).eq("id", e.id).select("id"));
    return `Evento “${nombre.trim()}” actualizado.`;
  });

  const agregarFecha = () => hacer(async () => {
    if (!nuevaFecha) throw new Error("Elige la fecha.");
    await consulta(db().from("funciones").insert({ evento_id: e.id, fecha_hora: aISO(nuevaFecha, nuevaHora) }).select("id"));
    setNuevaFecha("");
    return `Fecha agregada: ${fechaEvento(aISO(nuevaFecha, nuevaHora))}.`;
  });

  const juntarCon = () => hacer(async () => {
    const d = eventos.find((x) => x.id === destino);
    if (!d) throw new Error("Elige con qué evento juntarlo.");
    if (!window.confirm(`Las fechas, compras y ventas de “${e.nombre}” pasarán a “${d.nombre}” (${d.recintos?.nombre}) y “${e.nombre}” dejará de existir como evento aparte. ¿Continuar?`)) return;
    const n = await rpc<number>("fusionar_eventos", { p_origen: e.id, p_destino: d.id });
    onCerrar();
    return `Listo: ${n} ${n === 1 ? "fecha pasó" : "fechas pasaron"} a “${d.nombre}”.`;
  });

  const candidatos = eventos.filter((x) => x.id !== e.id)
    .sort((a, b) => Number(b.recinto_id === e.recinto_id) - Number(a.recinto_id === e.recinto_id) || a.nombre.localeCompare(b.nombre));

  return (
    <div className="flex flex-col gap-3 border-t border-[#EEECE6] pt-3">
      <Campo etiqueta="Nombre del evento" id={`en-${e.id}`}>
        <input id={`en-${e.id}`} className={claseInput} value={nombre} onChange={(x) => setNombre(x.target.value)} />
      </Campo>
      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Artista (opcional)" id={`ea-${e.id}`}>
          <input id={`ea-${e.id}`} className={claseInput} value={artista} onChange={(x) => setArtista(x.target.value)} />
        </Campo>
        <Campo etiqueta="Recinto" id={`er-${e.id}`}>
          <select id={`er-${e.id}`} className={claseInput} value={recintoId} onChange={(x) => setRecintoId(x.target.value)}>
            {recintos.map((r) => <option key={r.id} value={r.id}>{r.nombre}{r.ciudad ? ` · ${r.ciudad}` : ""}</option>)}
          </select>
        </Campo>
      </div>
      <Campo etiqueta="Otros nombres para buscarlo (separados por coma)" id={`es-${e.id}`}>
        <input id={`es-${e.id}`} placeholder="BSB, Backstreet" className={claseInput} value={alias} onChange={(x) => setAlias(x.target.value)} />
      </Campo>
      <button onClick={guardar} disabled={ocupado} className="min-h-11 rounded-xl bg-[#0B6B50] text-sm font-semibold text-white disabled:opacity-50">Guardar cambios</button>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-[#5C6066]">Fechas</span>
        {e.funciones.length === 0 && <span className="text-xs text-[#5C6066]">Este evento no tiene fechas.</span>}
        {e.funciones.map((f) => <FilaFuncion key={f.id} f={f} onCambio={onCambio} />)}
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <input aria-label="Nueva fecha" type="date" className={`${claseInput} campo-fecha`} value={nuevaFecha} onChange={(x) => setNuevaFecha(x.target.value)} />
          <input aria-label="Hora" type="time" className={`${claseInput} campo-fecha w-28`} value={nuevaHora} onChange={(x) => setNuevaHora(x.target.value)} />
        </div>
        <button onClick={agregarFecha} disabled={ocupado || !nuevaFecha} className="min-h-10 rounded-xl border border-[#DAD8D1] bg-white text-sm font-semibold disabled:opacity-40">+ Agregar fecha</button>
      </div>

      <div className="flex flex-col gap-1.5">
        {!juntar ? (
          <button onClick={() => setJuntar(true)} className="min-h-9 self-start text-xs font-semibold text-[#8A3E06]">Juntar con otro evento (duplicado)</button>
        ) : (
          <>
            <span className="text-xs leading-relaxed text-[#5C6066]">Si lo capturaste dos veces, elige el evento que se queda. Todo lo de este pasa a ese; si coinciden fecha y hora, se unen en una sola.</span>
            <select aria-label="Evento que se queda" className={claseInput} value={destino} onChange={(x) => setDestino(x.target.value)}>
              <option value="">Elige el evento que se queda…</option>
              {candidatos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre} · {c.recintos?.nombre}{c.funciones[0] ? ` · ${fechaEvento([...c.funciones].sort((a, b) => a.fecha_hora.localeCompare(b.fecha_hora))[0].fecha_hora).split(" · ")[0]}` : ""}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setJuntar(false)} className="min-h-10 rounded-xl border border-[#DAD8D1] bg-white text-sm">Cancelar</button>
              <button onClick={juntarCon} disabled={ocupado || !destino} className="min-h-10 rounded-xl bg-[#8A3E06] text-sm font-semibold text-white disabled:opacity-40">Juntar</button>
            </div>
          </>
        )}
      </div>
      {error && <Aviso tono="error">{error}</Aviso>}
    </div>
  );
}

function FilaFuncion({ f, onCambio }: { f: Funcion; onCambio: (msg?: string) => void }) {
  const inicial = partes(f.fecha_hora);
  const [editando, setEditando] = useState(false);
  const [fecha, setFecha] = useState(inicial.fecha);
  const [hora, setHora] = useState(inicial.hora);
  const [estado, setEstado] = useState(f.estado);
  const [error, setError] = useState<string | null>(null);

  async function guardar() {
    setError(null);
    try {
      await consulta(db().from("funciones").update({ fecha_hora: aISO(fecha, hora), estado }).eq("id", f.id).select("id"));
      setEditando(false);
      onCambio("Fecha actualizada.");
    } catch (x) {
      const m = (x as Error).message;
      setError(/duplicate|unique/.test(m) ? "Este evento ya tiene esa fecha y hora." : m);
    }
  }

  if (!editando) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg bg-[#F4F3EF] px-2.5 py-2">
        <span className={`text-[13px] ${f.estado === "cancelada" ? "text-[#8B8F95] line-through" : ""}`}>
          {fechaEvento(f.fecha_hora)}{f.estado !== "programada" ? <span className="ml-1 text-xs text-[#8A3E06] no-underline"> · {ESTADOS[f.estado]}</span> : null}
        </span>
        <button onClick={() => setEditando(true)} className="shrink-0 text-xs font-semibold text-[#0B6B50]">Editar</button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-[#F4F3EF] p-2.5">
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <input aria-label="Fecha" type="date" className={`${claseInput} campo-fecha`} value={fecha} onChange={(x) => setFecha(x.target.value)} />
        <input aria-label="Hora" type="time" className={`${claseInput} campo-fecha w-28`} value={hora} onChange={(x) => setHora(x.target.value)} />
      </div>
      <select aria-label="Estado de la fecha" className={claseInput} value={estado} onChange={(x) => setEstado(x.target.value)}>
        {Object.entries(ESTADOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      {estado === "pospuesta" && <span className="text-[11px] text-[#5C6066]">Si ya tiene fecha nueva, cámbiala arriba y déjala como Programada.</span>}
      {error && <span className="text-xs text-[#8A1C1C]">{error}</span>}
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => { setEditando(false); setFecha(inicial.fecha); setHora(inicial.hora); setEstado(f.estado); }} className="min-h-10 rounded-xl border border-[#DAD8D1] bg-white text-sm">Cancelar</button>
        <button onClick={guardar} className="min-h-10 rounded-xl bg-[#16181B] text-sm font-semibold text-white">Guardar</button>
      </div>
    </div>
  );
}
