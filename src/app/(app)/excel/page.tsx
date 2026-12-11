"use client";

import { useEffect, useRef, useState } from "react";
import { db, rpc } from "@/lib/datos";
import { descargarPlantilla, exportarTodo, leerArchivo } from "@/lib/excel";
import { formatoMXN } from "@/lib/finanzas";
import { interpretarHojaCompras, type Leida } from "@/lib/importar";
import { Aviso, Pantalla, Tarjeta } from "@/components/ui";

type Resultado = { fila: number; estado: "nueva" | "duplicada" | "error" | "importada"; mensaje?: string; folio?: string; boletos?: number };
type Renglon = Leida & { revision?: Resultado };

const ETIQUETA: Record<string, { texto: string; clase: string }> = {
  nueva: { texto: "Nueva", clase: "bg-[#E6F4EE] text-[#084D3A]" },
  importada: { texto: "Importada", clase: "bg-[#E6F4EE] text-[#084D3A]" },
  duplicada: { texto: "Ya existe", clase: "bg-[#EEECE6] text-[#3D4045]" },
  error: { texto: "Error", clase: "bg-[#FDECEC] text-[#8A1C1C]" },
};

export default function Excel() {
  const [rol, setRol] = useState<string | null>(null);
  const [exportando, setExportando] = useState<string | null>(null);
  const [avisoExport, setAvisoExport] = useState<{ tono: "bien" | "error"; texto: string } | null>(null);
  const [archivo, setArchivo] = useState<string | null>(null);
  const [renglones, setRenglones] = useState<Renglon[] | null>(null);
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (async () => {
      const { data: { user } } = await db().auth.getUser();
      if (!user) return;
      const { data } = await db().from("perfiles").select("rol").eq("usuario_id", user.id).single();
      setRol(data?.rol ?? null);
    })();
  }, []);
  const puedeImportar = rol === "administrador" || rol === "compras";

  async function exportar() {
    setAvisoExport(null); setExportando("Preparando…");
    try {
      const n = await exportarTodo((t) => setExportando(`Leyendo ${t}…`));
      setAvisoExport({ tono: "bien", texto: `Listo: ${n.toLocaleString("es-MX")} registros en 10 hojas. Ábrelo en Excel, Numbers o Google Sheets.` });
    } catch (e) { setAvisoExport({ tono: "error", texto: (e as Error).message }); }
    setExportando(null);
  }

  async function elegir(f: File | undefined) {
    if (!f) return;
    setError(null); setHecho(null); setRenglones(null); setArchivo(f.name);
    if (!/\.xlsx$/i.test(f.name)) { setError("Sube un archivo .xlsx (Excel). Si lo tienes en Numbers o Google Sheets, expórtalo como Excel."); return; }
    setTrabajando("Leyendo el archivo…");
    try {
      const { leidas, faltan } = interpretarHojaCompras(await leerArchivo(f));
      if (faltan.length) throw new Error(`No encuentro estas columnas: ${faltan.join(", ")}. Usa la plantilla.`);
      if (!leidas.length) throw new Error("La hoja no tiene compras.");
      if (leidas.length > 2000) throw new Error("Son más de 2000 filas; divide el archivo.");
      setTrabajando("Revisando duplicados…");
      const validas = leidas.filter((l) => l.datos);
      const revision = validas.length ? await rpc<Resultado[]>("importar_compras", { p_filas: validas.map((l) => l.datos), p_aplicar: false }) : [];
      let k = 0;
      setRenglones(leidas.map((l) => (l.datos ? { ...l, revision: revision[k++] } : l)));
    } catch (e) { setError((e as Error).message); }
    setTrabajando(null);
    if (entrada.current) entrada.current.value = "";
  }

  const nuevas = renglones?.filter((r) => r.revision?.estado === "nueva") ?? [];
  const totalNuevas = nuevas.reduce((s, r) => s + (r.datos?.costo_total_cent ?? 0), 0);

  async function importar() {
    if (!renglones || !nuevas.length) return;
    setError(null); setTrabajando("Guardando compras…");
    try {
      const res = await rpc<Resultado[]>("importar_compras", { p_filas: nuevas.map((r) => r.datos), p_aplicar: true });
      const ok = res.filter((r) => r.estado === "importada");
      const mapa = new Map(nuevas.map((r, i) => [r.renglon, res[i]]));
      setRenglones(renglones.map((r) => (mapa.has(r.renglon) ? { ...r, revision: mapa.get(r.renglon) } : r)));
      setHecho(`${ok.length} ${ok.length === 1 ? "compra importada" : "compras importadas"}${ok.length ? ` (${ok[0].folio}${ok.length > 1 ? ` a ${ok[ok.length - 1].folio}` : ""})` : ""}.${ok.length < res.length ? ` ${res.length - ok.length} no se pudieron guardar; revisa abajo.` : ""}`);
    } catch (e) { setError((e as Error).message); }
    setTrabajando(null);
  }

  const cuenta = (estado: string) => renglones?.filter((r) => (r.revision?.estado ?? "error") === estado).length ?? 0;

  return (
    <Pantalla titulo="Excel" cerrarA="/mas">
      <Tarjeta className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Exportar</span>
        <span className="text-[13px] leading-relaxed text-[#5C6066]">
          Un archivo con compras, ventas, inventario, resultados por evento, clientes, proveedores, cuentas por cobrar, tarjetas y gastos.
        </span>
        {avisoExport && <Aviso tono={avisoExport.tono}>{avisoExport.texto}</Aviso>}
        <button onClick={exportar} disabled={!!exportando} className="min-h-12 rounded-xl bg-[#16181B] text-[15px] font-semibold text-white disabled:opacity-50">
          {exportando ?? "Descargar Excel"}
        </button>
      </Tarjeta>

      {puedeImportar && (
        <Tarjeta className="flex flex-col gap-2">
          <span className="text-sm font-semibold">Importar compras</span>
          <span className="text-[13px] leading-relaxed text-[#5C6066]">
            Para cargar compras anteriores de golpe. Llena la plantilla (una fila por orden), súbela y revisa la vista previa antes de guardar. Las que ya existen no se duplican.
          </span>
          <div className="flex gap-2">
            <button onClick={() => descargarPlantilla().catch((e) => setError(e.message))}
              className="min-h-12 flex-1 rounded-xl border border-[#DAD8D1] bg-white text-[15px] font-semibold">
              Plantilla
            </button>
            <label className={`flex min-h-12 flex-1 cursor-pointer items-center justify-center rounded-xl bg-[#0B6B50] text-[15px] font-semibold text-white ${trabajando ? "pointer-events-none opacity-50" : ""}`}>
              Subir archivo
              <input ref={entrada} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only"
                onChange={(e) => elegir(e.target.files?.[0])} />
            </label>
          </div>
          {trabajando && <Aviso>{trabajando}</Aviso>}
          {error && <Aviso tono="error">{error}</Aviso>}
          {hecho && <Aviso tono="bien">{hecho}</Aviso>}
        </Tarjeta>
      )}

      {renglones && (
        <>
          <Tarjeta className="flex flex-col gap-2">
            <span className="truncate text-sm font-semibold">{archivo}</span>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[["Nuevas", cuenta("nueva") + cuenta("importada"), "text-[#0B6B50]"], ["Ya existen", cuenta("duplicada"), "text-[#3D4045]"], ["Con error", cuenta("error"), "text-[#8A1C1C]"]].map(([t, n, c]) => (
                <div key={t as string} className="rounded-xl bg-[#F4F3EF] py-2">
                  <div className={`text-xl font-bold ${c}`}>{n as number}</div>
                  <div className="text-xs text-[#5C6066]">{t as string}</div>
                </div>
              ))}
            </div>
            {nuevas.length > 0 && !hecho && (
              <button onClick={importar} disabled={!!trabajando} className="min-h-12 rounded-xl bg-[#0B6B50] text-[15px] font-semibold text-white disabled:opacity-50">
                Importar {nuevas.length} {nuevas.length === 1 ? "compra" : "compras"} · {formatoMXN(totalNuevas)}
              </button>
            )}
            {nuevas.length === 0 && !hecho && <Aviso tono="alerta">No hay compras nuevas que importar. Corrige los errores en el archivo y vuelve a subirlo.</Aviso>}
          </Tarjeta>

          <Tarjeta className="flex flex-col py-1">
            {renglones.map((r) => {
              const estado = r.revision?.estado ?? "error";
              const d = r.datos;
              return (
                <div key={r.renglon} className="flex flex-col gap-0.5 border-b border-[#EEECE6] py-2.5 last:border-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-[14px] font-semibold">
                      <span className="font-normal text-[#5C6066]">Fila {r.renglon} · </span>{d?.evento ?? r.texto ?? "—"}
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${ETIQUETA[estado].clase}`}>
                      {estado === "importada" && r.revision?.folio ? r.revision.folio : ETIQUETA[estado].texto}
                    </span>
                  </div>
                  {d && (
                    <span className="text-xs text-[#5C6066]">
                      {d.plataforma}{d.folio ? ` · ${d.folio}` : ""} · {[d.seccion, d.fila && `fila ${d.fila}`].filter(Boolean).join(" ")}
                      {d.asientos ? ` · ${d.asientos.length > 6 ? `${d.asientos[0]}–${d.asientos[d.asientos.length - 1]}` : d.asientos.join(", ")}` : ""}
                      {` · ${d.asientos?.length ?? d.cantidad} bol. · ${formatoMXN(d.costo_total_cent)}`}
                    </span>
                  )}
                  {(r.error || r.revision?.mensaje) && (
                    <span className={`text-xs ${estado === "error" ? "text-[#8A1C1C]" : estado === "duplicada" ? "text-[#3D4045]" : "text-[#8A3E06]"}`}>
                      {r.error ?? r.revision?.mensaje}
                    </span>
                  )}
                </div>
              );
            })}
          </Tarjeta>
        </>
      )}
    </Pantalla>
  );
}
