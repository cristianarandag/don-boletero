"use client";

import type { Workbook, Worksheet } from "exceljs";
import { db } from "./datos";
import { hoyMty } from "./fechas";
import { COLUMNAS } from "./importar";

const POR_PAGINA = 1000;
const MONEDA = '"$"#,##0.00';
const FECHA = "dd/mm/yyyy";
const FECHA_HORA = "dd/mm/yyyy hh:mm";

async function libro(): Promise<Workbook> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Don Boletero";
  wb.created = new Date();
  return wb;
}

async function todo<T>(tabla: string, columnas: string, orden?: string): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += POR_PAGINA) {
    let q = db().from(tabla).select(columnas).range(desde, desde + POR_PAGINA - 1);
    if (orden) q = q.order(orden);
    const { data, error } = await q;
    if (error) throw new Error(`No se pudo leer ${tabla}: ${error.message}`);
    filas.push(...((data ?? []) as T[]));
    if (!data || data.length < POR_PAGINA) return filas;
  }
}

// Las fechas sin hora se guardan como medianoche UTC para que Excel muestre el mismo día.
const dia = (f: string | null | undefined) => (f ? new Date(`${f.slice(0, 10)}T00:00:00Z`) : null);
// Las fechas con hora se pasan a la hora de Monterrey, escrita como si fuera UTC (Excel no maneja zonas).
const fechaHora = (iso: string | null | undefined) => {
  if (!iso) return null;
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Monterrey", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  return new Date(`${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}:00Z`);
};
const pesos = (c: number | null | undefined) => (c == null ? null : c / 100);

type Col = { titulo: string; ancho?: number; formato?: string };

function hoja(wb: Workbook, nombre: string, columnas: Col[], filas: unknown[][]): Worksheet {
  const ws = wb.addWorksheet(nombre, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = columnas.map((c) => ({ header: c.titulo, width: c.ancho ?? Math.max(12, c.titulo.length + 2), style: c.formato ? { numFmt: c.formato } : {} }));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF16181B" } };
  ws.addRows(filas);
  if (filas.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };
  return ws;
}

async function descargar(wb: Workbook, nombre: string) {
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const ESTADOS: Record<string, string> = {
  confirmada: "Confirmada", borrador: "Borrador", anulada: "Anulada", por_conseguir: "Por conseguir",
  disponible: "Disponible", apartado: "Apartado", vendido: "Vendido", cancelado: "Cancelado", no_vendido: "No vendido",
  pendiente: "Pendiente", parcial: "Parcial", entregada: "Entregada", confirmado: "Confirmado", anulado: "Anulado",
  recarga: "Recarga", administrativo: "Administrativo", otro: "Otro", perdida: "Pérdida", directa: "Directa", plataforma: "Plataforma",
};
const est = (s: string | null | undefined) => (s ? ESTADOS[s] ?? s : "");

type Funcion = { fecha_hora: string; eventos: { nombre: string; recintos: { nombre: string } | null } | null } | null;

/** Libro con compras, ventas, inventario, resultados, clientes, proveedores, por cobrar, tarjetas y gastos. */
export async function exportarTodo(onAvance?: (t: string) => void): Promise<number> {
  const wb = await libro();
  let total = 0;
  const funcionCols = "funciones(fecha_hora, eventos(nombre, recintos(nombre)))";

  onAvance?.("compras");
  type Compra = {
    folio_interno: string; folio_externo: string | null; fecha_real: string; estado: string; es_apertura: boolean;
    costo_total_cent: number; gastos_directos_cent: number; notas: string | null;
    detalle: { seccion?: string; fila?: string; asientos?: string[]; cantidad?: number };
    funciones: Funcion; plataformas: { nombre: string } | null; contactos: { nombre: string } | null;
    cuentas_plataforma: { correos: { email: string } | null } | null; tarjetas: { alias: string; ultimos_4: string } | null;
  };
  const compras = await todo<Compra>("compras",
    `folio_interno, folio_externo, fecha_real, estado, es_apertura, costo_total_cent, gastos_directos_cent, notas, detalle, ${funcionCols}, plataformas(nombre), contactos(nombre), cuentas_plataforma(correos(email)), tarjetas(alias, ultimos_4)`,
    "fecha_real");
  hoja(wb, "Compras", [
    { titulo: "Folio" }, { titulo: "Fecha de compra", formato: FECHA }, { titulo: "Evento", ancho: 28 }, { titulo: "Recinto", ancho: 22 },
    { titulo: "Fecha del evento", formato: FECHA_HORA, ancho: 17 }, { titulo: "Plataforma / proveedor", ancho: 20 }, { titulo: "Folio externo", ancho: 16 },
    { titulo: "Correo", ancho: 26 }, { titulo: "Tarjeta" }, { titulo: "Sección" }, { titulo: "Fila" }, { titulo: "Asientos", ancho: 16 },
    { titulo: "Boletos" }, { titulo: "Costo", formato: MONEDA }, { titulo: "Gastos directos", formato: MONEDA }, { titulo: "Costo total", formato: MONEDA },
    { titulo: "Estado" }, { titulo: "Apertura 2026" }, { titulo: "Notas", ancho: 30 },
  ], compras.map((c) => [
    c.folio_interno, dia(c.fecha_real), c.funciones?.eventos?.nombre, c.funciones?.eventos?.recintos?.nombre, fechaHora(c.funciones?.fecha_hora),
    c.plataformas?.nombre ?? c.contactos?.nombre, c.folio_externo, c.cuentas_plataforma?.correos?.email,
    c.tarjetas ? `${c.tarjetas.alias} ·${c.tarjetas.ultimos_4}` : null, c.detalle?.seccion, c.detalle?.fila, c.detalle?.asientos?.join(", "),
    c.detalle?.asientos?.length ?? c.detalle?.cantidad, pesos(c.costo_total_cent), pesos(c.gastos_directos_cent),
    pesos(c.costo_total_cent + c.gastos_directos_cent), est(c.estado), c.es_apertura ? "Sí" : "No", c.notas,
  ]));
  total += compras.length;

  onAvance?.("ventas");
  type Venta = {
    folio_interno: string; folio_externo: string | null; fecha_real: string; estado: string; estado_entrega: string; canal: string;
    total_neto_cent: number; vence_cobro: string | null; comprador_nombre: string | null; comprador_correo: string | null;
    comprador_telefono: string | null; notas: string | null; es_apertura: boolean;
    funciones: Funcion; plataformas: { nombre: string } | null; contactos: { nombre: string } | null;
    venta_boletos: { activo: boolean; precio_asignado_cent: number; boletos: { seccion: string | null; fila: string | null; asiento: string | null; costo_cent: number } | null }[];
    pagos: { monto_cent: number; anulado: boolean }[];
  };
  const ventas = await todo<Venta>("ventas",
    `folio_interno, folio_externo, fecha_real, estado, estado_entrega, canal, total_neto_cent, vence_cobro, comprador_nombre, comprador_correo, comprador_telefono, notas, es_apertura, ${funcionCols}, plataformas(nombre), contactos(nombre), venta_boletos(activo, precio_asignado_cent, boletos(seccion, fila, asiento, costo_cent)), pagos(monto_cent, anulado)`,
    "fecha_real");
  const ventaPorFolio = new Map(ventas.map((v) => [v.folio_interno, v]));
  hoja(wb, "Ventas", [
    { titulo: "Folio" }, { titulo: "Fecha de venta", formato: FECHA }, { titulo: "Evento", ancho: 28 }, { titulo: "Fecha del evento", formato: FECHA_HORA, ancho: 17 },
    { titulo: "Canal" }, { titulo: "Plataforma / cliente", ancho: 20 }, { titulo: "Folio externo", ancho: 16 }, { titulo: "Comprador", ancho: 20 },
    { titulo: "Correo / teléfono", ancho: 24 }, { titulo: "Boletos" }, { titulo: "Asientos", ancho: 22 }, { titulo: "Venta neta", formato: MONEDA },
    { titulo: "Costo de lo vendido", formato: MONEDA }, { titulo: "Margen", formato: MONEDA }, { titulo: "Cobrado", formato: MONEDA },
    { titulo: "Saldo", formato: MONEDA }, { titulo: "Vence cobro", formato: FECHA }, { titulo: "Estado" }, { titulo: "Entrega" },
    { titulo: "Apertura 2026" }, { titulo: "Notas", ancho: 30 },
  ], ventas.map((v) => {
    const activos = v.venta_boletos.filter((b) => b.activo);
    const costo = activos.reduce((s, b) => s + (b.boletos?.costo_cent ?? 0), 0);
    const cobrado = v.pagos.filter((p) => !p.anulado).reduce((s, p) => s + p.monto_cent, 0);
    const asientos = activos.map((b) => [b.boletos?.seccion, b.boletos?.fila, b.boletos?.asiento].filter(Boolean).join("-")).join(", ");
    return [
      v.folio_interno, dia(v.fecha_real), v.funciones?.eventos?.nombre, fechaHora(v.funciones?.fecha_hora), est(v.canal),
      v.plataformas?.nombre ?? v.contactos?.nombre, v.folio_externo, v.comprador_nombre, v.comprador_correo ?? v.comprador_telefono,
      activos.length, asientos, pesos(v.total_neto_cent), activos.length ? pesos(costo) : null,
      activos.length ? pesos(v.total_neto_cent - costo) : null, pesos(cobrado),
      v.estado === "anulada" ? 0 : pesos(v.total_neto_cent - cobrado), dia(v.vence_cobro), est(v.estado), est(v.estado_entrega),
      v.es_apertura ? "Sí" : "No", v.notas,
    ];
  }));
  total += ventas.length;

  onAvance?.("inventario");
  type Boleto = {
    estado: string; seccion: string | null; fila: string | null; asiento: string | null; costo_cent: number; fecha_hora: string;
    evento: string; recinto: string; compra_folio: string; plataforma: string | null; correo: string | null;
    folio_externo: string | null; fecha_compra: string; proveedor: string | null;
  };
  const boletos = await todo<Boleto>("v_inventario",
    "estado, seccion, fila, asiento, costo_cent, fecha_hora, evento, recinto, compra_folio, plataforma, correo, folio_externo, fecha_compra, proveedor",
    "fecha_hora");
  hoja(wb, "Inventario", [
    { titulo: "Evento", ancho: 28 }, { titulo: "Recinto", ancho: 22 }, { titulo: "Fecha del evento", formato: FECHA_HORA, ancho: 17 },
    { titulo: "Sección" }, { titulo: "Fila" }, { titulo: "Asiento" }, { titulo: "Estado" }, { titulo: "Costo", formato: MONEDA },
    { titulo: "Compra" }, { titulo: "Fecha de compra", formato: FECHA }, { titulo: "Plataforma / proveedor", ancho: 20 },
    { titulo: "Folio externo", ancho: 16 }, { titulo: "Correo", ancho: 26 },
  ], boletos.map((b) => [
    b.evento, b.recinto, fechaHora(b.fecha_hora), b.seccion, b.fila, b.asiento, est(b.estado), pesos(b.costo_cent),
    b.compra_folio, dia(b.fecha_compra), b.plataforma ?? b.proveedor, b.folio_externo, b.correo,
  ]));
  total += boletos.length;

  onAvance?.("resultados");
  type Rent = {
    evento: string; recinto: string; primera_fecha: string | null; inversion_cent: number; ventas_cent: number; costo_vendido_cent: number;
    vendidos: number; costo_sin_vender_cent: number; sin_vender: number; gastos_cent: number; resultado_cent: number;
  };
  const rent = await todo<Rent>("v_rentabilidad_evento", "*", "primera_fecha");
  hoja(wb, "Resultados por evento", [
    { titulo: "Evento", ancho: 28 }, { titulo: "Recinto", ancho: 22 }, { titulo: "Fecha", formato: FECHA_HORA, ancho: 17 },
    { titulo: "Inversión", formato: MONEDA }, { titulo: "Ventas", formato: MONEDA }, { titulo: "Boletos vendidos" },
    { titulo: "Costo de lo vendido", formato: MONEDA }, { titulo: "Margen realizado", formato: MONEDA },
    { titulo: "Boletos sin vender" }, { titulo: "Costo sin vender", formato: MONEDA }, { titulo: "Gastos del evento", formato: MONEDA },
    { titulo: "Resultado (ventas − inversión − gastos)", formato: MONEDA, ancho: 22 },
  ], rent.map((r) => [
    r.evento, r.recinto, fechaHora(r.primera_fecha), pesos(r.inversion_cent), pesos(r.ventas_cent), r.vendidos,
    pesos(r.costo_vendido_cent), pesos(r.ventas_cent - r.costo_vendido_cent), r.sin_vender, pesos(r.costo_sin_vender_cent),
    pesos(r.gastos_cent), pesos(r.resultado_cent),
  ]));

  onAvance?.("contactos");
  type Contacto = {
    nombre: string; telefono: string | null; contacto_extra: string | null; es_cliente: boolean; es_proveedor: boolean; notas: string | null;
    compras: number; compras_cent: number; ventas: number; ventas_cent: number; saldo_cent: number; ultima_operacion: string | null;
  };
  const contactos = await todo<Contacto>("v_contactos_resumen", "*", "nombre");
  hoja(wb, "Clientes", [
    { titulo: "Nombre", ancho: 24 }, { titulo: "Teléfono", ancho: 14 }, { titulo: "Otro contacto", ancho: 22 }, { titulo: "Ventas" },
    { titulo: "Total vendido", formato: MONEDA }, { titulo: "Saldo por cobrar", formato: MONEDA }, { titulo: "Última operación", formato: FECHA },
    { titulo: "Notas", ancho: 30 },
  ], contactos.filter((c) => c.es_cliente).map((c) => [
    c.nombre, c.telefono, c.contacto_extra, c.ventas, pesos(c.ventas_cent), pesos(c.saldo_cent), dia(c.ultima_operacion), c.notas,
  ]));
  hoja(wb, "Proveedores", [
    { titulo: "Nombre", ancho: 24 }, { titulo: "Teléfono", ancho: 14 }, { titulo: "Otro contacto", ancho: 22 }, { titulo: "Compras" },
    { titulo: "Total comprado", formato: MONEDA }, { titulo: "Última operación", formato: FECHA }, { titulo: "Notas", ancho: 30 },
  ], contactos.filter((c) => c.es_proveedor).map((c) => [
    c.nombre, c.telefono, c.contacto_extra, c.compras, pesos(c.compras_cent), dia(c.ultima_operacion), c.notas,
  ]));
  total += contactos.length;

  onAvance?.("cuentas por cobrar");
  type Cxc = { folio_interno: string; fecha_real: string; total_neto_cent: number; cobrado_cent: number; saldo_cent: number; vence_cobro: string | null; dias_atraso: number };
  const cxc = await todo<Cxc>("v_cuentas_por_cobrar", "folio_interno, fecha_real, total_neto_cent, cobrado_cent, saldo_cent, vence_cobro, dias_atraso", "fecha_real");
  hoja(wb, "Por cobrar", [
    { titulo: "Venta" }, { titulo: "Fecha", formato: FECHA }, { titulo: "Cliente / plataforma", ancho: 22 }, { titulo: "Evento", ancho: 28 },
    { titulo: "Total", formato: MONEDA }, { titulo: "Cobrado", formato: MONEDA }, { titulo: "Saldo", formato: MONEDA },
    { titulo: "Vence", formato: FECHA }, { titulo: "Días de atraso" },
  ], cxc.map((c) => {
    const v = ventaPorFolio.get(c.folio_interno);
    return [c.folio_interno, dia(c.fecha_real), v?.contactos?.nombre ?? v?.plataformas?.nombre, v?.funciones?.eventos?.nombre,
      pesos(c.total_neto_cent), pesos(c.cobrado_cent), pesos(c.saldo_cent), dia(c.vence_cobro), c.dias_atraso || null];
  }));

  onAvance?.("tarjetas");
  type Tarjeta = { banco: string; alias: string; ultimos_4: string; dia_corte: number | null; dia_limite: number | null; limite_cent: number | null; tarjeta_pagos: { fecha_corte: string; monto_cent: number; pagado_en: string }[] };
  const tarjetas = await todo<Tarjeta>("tarjetas", "banco, alias, ultimos_4, dia_corte, dia_limite, limite_cent, tarjeta_pagos(fecha_corte, monto_cent, pagado_en)", "alias");
  hoja(wb, "Tarjetas", [
    { titulo: "Tarjeta", ancho: 18 }, { titulo: "Banco", ancho: 16 }, { titulo: "Terminación" }, { titulo: "Día de corte" }, { titulo: "Día límite de pago" },
    { titulo: "Límite de crédito", formato: MONEDA }, { titulo: "Corte pagado", formato: FECHA }, { titulo: "Monto pagado", formato: MONEDA },
    { titulo: "Pagado el", formato: FECHA },
  ], tarjetas.flatMap((t) => {
    const base = [t.alias, t.banco, t.ultimos_4, t.dia_corte, t.dia_limite, pesos(t.limite_cent)];
    if (!t.tarjeta_pagos.length) return [[...base, null, null, null]];
    return [...t.tarjeta_pagos].sort((a, b) => a.fecha_corte.localeCompare(b.fecha_corte))
      .map((p) => [...base, dia(p.fecha_corte), pesos(p.monto_cent), dia(p.pagado_en)]);
  }));

  onAvance?.("gastos");
  type Gasto = { tipo: string; descripcion: string | null; fecha_real: string; monto_cent: number; estado: string; funciones: Funcion; lineas: { numero: string } | null };
  const gastos = await todo<Gasto>("gastos", `tipo, descripcion, fecha_real, monto_cent, estado, ${funcionCols}, lineas(numero)`, "fecha_real");
  hoja(wb, "Gastos", [
    { titulo: "Fecha", formato: FECHA }, { titulo: "Tipo" }, { titulo: "Descripción", ancho: 30 }, { titulo: "Evento", ancho: 24 },
    { titulo: "Línea", ancho: 14 }, { titulo: "Monto", formato: MONEDA }, { titulo: "Estado" },
  ], gastos.map((g) => [
    dia(g.fecha_real), est(g.tipo), g.descripcion, g.funciones?.eventos?.nombre, g.lineas?.numero, pesos(g.monto_cent), est(g.estado),
  ]));
  total += gastos.length;

  await descargar(wb, `don-boletero-${hoyMty()}.xlsx`);
  return total;
}

/** Plantilla para importar compras, con una fila de ejemplo y las instrucciones. */
export async function descargarPlantilla() {
  const wb = await libro();
  const ws = hoja(wb, "Compras", COLUMNAS.map((t) => ({
    titulo: t,
    ancho: { Evento: 26, Recinto: 22, Correo: 26, Notas: 28, Asientos: 14, Plataforma: 16, Folio: 16 }[t as string] ?? 14,
  })), [["Luis Miguel", "Estadio GNP Seguros", "15/03/2027", "21:00", "20/11/2026", "Ticketmaster", "40-12345/MXC",
    "compras@correo.com", "GNP 1", "12", "5-8", "", 12000, "Borra esta fila de ejemplo"]]);
  ws.getColumn(3).numFmt = "@"; ws.getColumn(4).numFmt = "@"; ws.getColumn(5).numFmt = "@";
  ws.getColumn(13).numFmt = MONEDA;
  const ins = wb.addWorksheet("Instrucciones");
  ins.getColumn(1).width = 110;
  [
    "Una fila por compra (una orden). Llena la hoja Compras y súbela en Más › Excel.",
    "Obligatorios: Evento, Recinto, Fecha del evento, Fecha de compra, Plataforma, Costo total, y Asientos o Cantidad.",
    "Fechas como dd/mm/aaaa. Hora como 21:00; si no la pones se usa 20:00.",
    "Asientos: 5-8 para un rango o 5,6,9 sueltos. Si no están numerados, deja Asientos vacío y pon la Cantidad.",
    "Costo total: lo que pagaste por toda la orden (con cargos). Se reparte entre los boletos.",
    "La Plataforma debe existir en la app como plataforma de compra (Ticketmaster, Superboletos, etc.).",
    "Si el evento, el recinto o la fecha no existen, se crean. El correo se liga a la cuenta de esa plataforma.",
    "Compras con fecha anterior al 01/01/2027 quedan como apertura (cuentan desde el 1 de enero de 2027).",
    "Antes de guardar verás una vista previa. No se duplican compras: se omite cualquier fila con un folio ya registrado en la misma plataforma o con asientos que ya existen en esa función.",
  ].forEach((t, i) => { ins.getCell(`A${i + 1}`).value = `${i + 1}. ${t}`; ins.getCell(`A${i + 1}`).alignment = { wrapText: true }; });
  await descargar(wb, "don-boletero-plantilla-compras.xlsx");
}

/** Lee la primera hoja con encabezado "Evento" y la devuelve como filas de valores simples. */
export async function leerArchivo(archivo: File): Promise<unknown[][]> {
  const wb = await libro();
  await wb.xlsx.load(await archivo.arrayBuffer());
  const hojas = wb.worksheets;
  const elegida = hojas.find((h) => /compra/i.test(h.name)) ?? hojas[0];
  if (!elegida) throw new Error("El archivo no tiene hojas.");
  const filas: unknown[][] = [];
  elegida.eachRow({ includeEmpty: true }, (row, n) => {
    const valores: unknown[] = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => { valores[col - 1] = simple(cell.value); });
    filas[n - 1] = valores;
  });
  return Array.from(filas, (f) => f ?? []);
}

function simple(v: unknown): unknown {
  if (v == null) return null;
  if (v instanceof Date || typeof v !== "object") return v;
  const o = v as Record<string, unknown>;
  if ("result" in o) return simple(o.result);
  if ("richText" in o && Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((r) => r.text).join("");
  if ("text" in o) return simple(o.text);
  if ("error" in o) return null;
  return String(v);
}
