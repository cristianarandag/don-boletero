"use client";

import { useEffect, useState } from "react";
import { consulta, db } from "@/lib/datos";
import { fechaCorta } from "@/lib/fechas";
import { Aviso, Cargando, Chip, Monto, Pantalla, Tarjeta, claseInput } from "@/components/ui";

type Contacto = {
  id: string; nombre: string; telefono: string | null; contacto_extra: string | null; notas: string | null;
  es_cliente: boolean; es_proveedor: boolean;
  compras: number; compras_cent: number; ventas: number; ventas_cent: number; saldo_cent: number; ultima_operacion: string | null;
};

const normal = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

export default function Contactos() {
  const [lista, setLista] = useState<Contacto[] | null>(null);
  const [texto, setTexto] = useState("");
  const [filtro, setFiltro] = useState<"todos" | "clientes" | "proveedores" | "saldo">("todos");
  const [abierto, setAbierto] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    consulta(db().from("v_contactos_resumen").select("*").order("nombre"))
      .then((c) => setLista(c as Contacto[])).catch((e) => setError(e.message));
  }, [version]);

  async function nuevo() {
    const nombre = window.prompt("Nombre del contacto");
    if (!nombre?.trim()) return;
    const telefono = window.prompt("Teléfono (opcional)") ?? "";
    try {
      const c = await consulta(db().from("contactos").insert({ nombre: nombre.trim(), telefono: telefono.trim() || null }).select("id").single()) as { id: string };
      setAbierto(c.id); setVersion((v) => v + 1);
    } catch (e) { setError((e as Error).message); }
  }

  const t = normal(texto.trim());
  const visibles = (lista ?? []).filter((c) =>
    (!t || normal(`${c.nombre} ${c.telefono ?? ""} ${c.contacto_extra ?? ""}`).includes(t)) &&
    (filtro === "todos" || (filtro === "clientes" && c.es_cliente) || (filtro === "proveedores" && c.es_proveedor) || (filtro === "saldo" && c.saldo_cent > 0)));

  return (
    <Pantalla titulo="Contactos" cerrarA="/mas">
      <div className="flex gap-2">
        <input aria-label="Buscar contacto" placeholder="Busca por nombre o teléfono" className={claseInput} value={texto} onChange={(e) => setTexto(e.target.value)} />
        <button onClick={nuevo} className="min-h-12 shrink-0 rounded-xl bg-[#16181B] px-3 text-sm font-semibold text-white">+ Nuevo</button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Chip activo={filtro === "todos"} onClick={() => setFiltro("todos")}>Todos</Chip>
        <Chip activo={filtro === "clientes"} onClick={() => setFiltro("clientes")}>Clientes</Chip>
        <Chip activo={filtro === "proveedores"} onClick={() => setFiltro("proveedores")}>Proveedores</Chip>
        <Chip activo={filtro === "saldo"} onClick={() => setFiltro("saldo")}>Con saldo</Chip>
      </div>
      {error && <Aviso tono="error">{error}</Aviso>}
      {!lista && !error && <Cargando />}
      {lista && visibles.length === 0 && <Aviso>{lista.length === 0 ? "Todavía no tienes contactos." : "Ningún contacto coincide."}</Aviso>}
      {visibles.map((c) => (
        <Tarjeta key={c.id} className="flex flex-col gap-2">
          <button onClick={() => setAbierto(abierto === c.id ? null : c.id)} aria-expanded={abierto === c.id} className="flex items-start justify-between gap-2 text-left">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[15px] font-semibold">{c.nombre}</span>
              <span className="text-xs text-[#5C6066]">
                {[c.es_cliente && "Cliente", c.es_proveedor && "Proveedor", c.telefono].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs text-[#5C6066]">
              {c.saldo_cent > 0 && <span className="rounded-md bg-[#FFF4E8] px-1.5 py-0.5 font-semibold text-[#8A3E06]">Debe <Monto cent={c.saldo_cent} /></span>}
              <span>{c.ventas} ventas · {c.compras} compras</span>
            </span>
          </button>
          {abierto === c.id && <Ficha c={c} onCambio={() => setVersion((v) => v + 1)} />}
        </Tarjeta>
      ))}
    </Pantalla>
  );
}

type Operacion = { id: string; folio_interno: string; fecha_real: string; total: number; evento: string; detalle?: string };

function Ficha({ c, onCambio }: { c: Contacto; onCambio: () => void }) {
  const [editando, setEditando] = useState(false);
  const [nombre, setNombre] = useState(c.nombre);
  const [telefono, setTelefono] = useState(c.telefono ?? "");
  const [extra, setExtra] = useState(c.contacto_extra ?? "");
  const [notas, setNotas] = useState(c.notas ?? "");
  const [esCliente, setEsCliente] = useState(c.es_cliente);
  const [esProveedor, setEsProveedor] = useState(c.es_proveedor);
  const [ventas, setVentas] = useState<Operacion[] | null>(null);
  const [compras, setCompras] = useState<Operacion[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const v = await consulta(db().from("ventas").select("id, folio_interno, fecha_real, total_neto_cent, estado, funciones(eventos(nombre))")
          .eq("contacto_id", c.id).in("estado", ["confirmada", "por_conseguir"]).order("fecha_real", { ascending: false })) as unknown as
          { id: string; folio_interno: string; fecha_real: string; total_neto_cent: number; estado: string; funciones: { eventos: { nombre: string } } }[];
        const saldos = await consulta(db().from("v_cuentas_por_cobrar").select("venta_id, saldo_cent").eq("contacto_id", c.id));
        const saldo = new Map(saldos.map((s) => [s.venta_id, s.saldo_cent as number]));
        setVentas(v.map((x) => ({ id: x.id, folio_interno: x.folio_interno, fecha_real: x.fecha_real, total: x.total_neto_cent, evento: x.funciones.eventos.nombre,
          detalle: saldo.get(x.id) ? `debe ${(saldo.get(x.id)! / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN" })}` : x.estado === "por_conseguir" ? "por conseguir" : undefined })));
        const k = await consulta(db().from("compras").select("id, folio_interno, fecha_real, costo_total_cent, gastos_directos_cent, funciones(eventos(nombre))")
          .eq("contacto_id", c.id).eq("estado", "confirmada").order("fecha_real", { ascending: false })) as unknown as
          { id: string; folio_interno: string; fecha_real: string; costo_total_cent: number; gastos_directos_cent: number; funciones: { eventos: { nombre: string } } }[];
        setCompras(k.map((x) => ({ id: x.id, folio_interno: x.folio_interno, fecha_real: x.fecha_real, total: x.costo_total_cent + x.gastos_directos_cent, evento: x.funciones.eventos.nombre })));
      } catch (e) { setError((e as Error).message); }
    })();
  }, [c.id]);

  async function guardar() {
    if (!nombre.trim()) { setError("El nombre no puede quedar vacío."); return; }
    try {
      await consulta(db().from("contactos").update({
        nombre: nombre.trim(), telefono: telefono.trim() || null, contacto_extra: extra.trim() || null, notas: notas.trim() || null,
        es_cliente: esCliente, es_proveedor: esProveedor,
      }).eq("id", c.id).select("id"));
      setEditando(false); onCambio();
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-[#EEECE6] pt-2.5">
      {editando ? (
        <div className="flex flex-col gap-2">
          <input aria-label="Nombre" className={claseInput} value={nombre} onChange={(e) => setNombre(e.target.value)} />
          <input aria-label="Teléfono" placeholder="Teléfono" type="tel" inputMode="tel" className={claseInput} value={telefono} onChange={(e) => setTelefono(e.target.value)} />
          <input aria-label="Otro contacto" placeholder="Otro contacto (correo, Instagram…)" className={claseInput} value={extra} onChange={(e) => setExtra(e.target.value)} />
          <input aria-label="Notas" placeholder="Notas" className={claseInput} value={notas} onChange={(e) => setNotas(e.target.value)} />
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={esCliente} onChange={(e) => setEsCliente(e.target.checked)} /> Cliente</label>
            <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={esProveedor} onChange={(e) => setEsProveedor(e.target.checked)} /> Proveedor</label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setEditando(false)} className="min-h-11 rounded-xl border border-[#DAD8D1] text-sm">Cancelar</button>
            <button onClick={guardar} className="min-h-11 rounded-xl bg-[#0B6B50] text-sm font-semibold text-white">Guardar</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1 text-[13px]">
          {c.telefono && <a href={`tel:${c.telefono}`} className="font-semibold text-[#0B6B50]">Llamar {c.telefono}</a>}
          {c.contacto_extra && <span>{c.contacto_extra}</span>}
          {c.notas && <span className="text-[#5C6066]">{c.notas}</span>}
          <span className="text-[#5C6066]">Le has vendido <Monto cent={c.ventas_cent} className="font-semibold text-[#16181B]" /> y comprado <Monto cent={c.compras_cent} className="font-semibold text-[#16181B]" />.</span>
          <button onClick={() => setEditando(true)} className="min-h-9 self-start text-xs font-semibold text-[#0B6B50]">Editar datos</button>
        </div>
      )}
      {error && <Aviso tono="error">{error}</Aviso>}
      <Historial titulo="Ventas a este cliente" datos={ventas} />
      {(c.es_proveedor || (compras?.length ?? 0) > 0) && <Historial titulo="Compras a este proveedor" datos={compras} />}
    </div>
  );
}

function Historial({ titulo, datos }: { titulo: string; datos: Operacion[] | null }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-[#5C6066]">{titulo}</span>
      {!datos && <span className="text-xs text-[#5C6066]">Cargando…</span>}
      {datos && datos.length === 0 && <span className="text-xs text-[#5C6066]">Ninguna.</span>}
      {datos?.map((o) => (
        <div key={o.id} className="flex items-center justify-between gap-2 text-[13px]">
          <span className="min-w-0 truncate">{o.evento} <span className="text-[#5C6066]">· {o.folio_interno} · {fechaCorta(`${o.fecha_real}T12:00:00Z`)}{o.detalle ? ` · ${o.detalle}` : ""}</span></span>
          <Monto cent={o.total} className="shrink-0 font-semibold" />
        </div>
      ))}
    </div>
  );
}
