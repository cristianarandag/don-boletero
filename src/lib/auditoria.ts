/**
 * Convierte las entradas crudas de la bitácora en frases legibles ("Registró venta V-00012").
 * Lógica pura para poder probarla.
 */
import { formatoMXN } from "./finanzas";

export type Cambio = {
  tabla: string; accion: "INSERT" | "UPDATE" | "DELETE"; registro: string | null; folio: string | null; nombre?: string | null;
  campos?: Record<string, [unknown, unknown]> | null; datos?: Record<string, unknown> | null;
};
export type Operacion = { grupo: number; ultimo: number; fecha: string; usuario: string | null; nombre: string | null; cambios: Cambio[] };

export const TABLAS: Record<string, { uno: string; varios: string }> = {
  ventas: { uno: "venta", varios: "ventas" },
  compras: { uno: "compra", varios: "compras" },
  pagos: { uno: "cobro", varios: "cobros" },
  gastos: { uno: "gasto", varios: "gastos" },
  apartados: { uno: "apartado", varios: "apartados" },
  boletos: { uno: "boleto", varios: "boletos" },
  venta_boletos: { uno: "boleto asignado", varios: "boletos asignados" },
  venta_compromisos: { uno: "boleto por conseguir", varios: "boletos por conseguir" },
  ajustes: { uno: "ajuste", varios: "ajustes" },
  tarjetas: { uno: "tarjeta", varios: "tarjetas" },
  tarjeta_pagos: { uno: "pago de tarjeta", varios: "pagos de tarjeta" },
  cuentas_plataforma: { uno: "cuenta", varios: "cuentas" },
  cuenta_incidencias: { uno: "incidencia de cuenta", varios: "incidencias de cuenta" },
  perfiles: { uno: "usuario", varios: "usuarios" },
  recintos: { uno: "recinto", varios: "recintos" },
  eventos: { uno: "evento", varios: "eventos" },
  funciones: { uno: "fecha de evento", varios: "fechas de evento" },
  contactos: { uno: "contacto", varios: "contactos" },
  plataformas: { uno: "plataforma", varios: "plataformas" },
  correos: { uno: "correo", varios: "correos" },
  lineas: { uno: "línea", varios: "líneas" },
};

const PRIORIDAD = ["perfiles", "ventas", "compras", "pagos", "gastos", "tarjeta_pagos", "apartados", "lineas", "tarjetas",
  "cuentas_plataforma", "cuenta_incidencias", "contactos", "eventos", "funciones", "recintos", "plataformas", "correos",
  "ajustes", "venta_compromisos", "venta_boletos", "boletos"];

export const CAMPOS: Record<string, string> = {
  estado: "Estado", estado_entrega: "Entrega", notas: "Notas", folio_externo: "Folio externo", fecha_real: "Fecha",
  costo_total_cent: "Costo", gastos_directos_cent: "Gastos directos", total_neto_cent: "Total", monto_cent: "Monto",
  costo_cent: "Costo", precio_asignado_cent: "Precio", vence_cobro: "Vence cobro", vence_en: "Vence", nombre: "Nombre",
  rol: "Rol", activo: "Acceso", seccion: "Sección", fila: "Fila", asiento: "Asiento", comprador_nombre: "Comprador",
  comprador_correo: "Correo del comprador", comprador_telefono: "Teléfono del comprador", telefono: "Teléfono",
  proxima_recarga: "Próxima recarga", ultima_recarga: "Última recarga", importe_cent: "Importe", alias: "Alias",
  dia_corte: "Día de corte", dia_limite: "Día límite", limite_cent: "Límite", fecha_hora: "Fecha del evento",
  descripcion: "Descripción", tipo: "Tipo", motivo: "Motivo", email: "Correo", numero: "Número", uso: "Uso",
  detalle: "Detalle", canal: "Canal", fecha_corte: "Corte", pagado_en: "Pagado el", es_cliente: "Cliente",
  es_proveedor: "Proveedor", contacto_extra: "Otro contacto", banco: "Banco", ultimos_4: "Terminación",
};

const OCULTOS = /(^id$|_id$|^txid$|^fecha_estadistica$|^es_apertura$|^folio_interno$|^usuario_id$|^creado_por$)/;

export function valor(campo: string, v: unknown): string {
  if (v == null || v === "") return "—";
  if (typeof v === "boolean") return campo === "activo" ? (v ? "con acceso" : "sin acceso") : v ? "sí" : "no";
  if (campo.endsWith("_cent") && typeof v === "number") return formatoMXN(v);
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
    return new Date(v).toLocaleString("es-MX", { timeZone: "America/Monterrey", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) { const [a, m, d] = v.split("-"); return `${d}/${m}/${a}`; }
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return Object.entries(o).filter(([, x]) => x != null && x !== "").map(([k, x]) => `${CAMPOS[k] ?? k}: ${valor(k, x)}`).join(" · ");
  }
  return String(v).replace(/_/g, " ");
}

/** Campos que cambiaron, ya con etiqueta y formato, sin ids internos. */
export function camposVisibles(c: Cambio): { campo: string; antes: string; despues: string }[] {
  if (!c.campos) return [];
  return Object.entries(c.campos).filter(([k]) => !OCULTOS.test(k))
    .map(([k, [a, d]]) => ({ campo: CAMPOS[k] ?? k.replace(/_/g, " "), antes: valor(k, a), despues: valor(k, d) }));
}

/** Datos principales de un alta o una baja. */
export function datosVisibles(c: Cambio): { campo: string; valor: string }[] {
  if (!c.datos) return [];
  return Object.entries(c.datos).filter(([k, v]) => !OCULTOS.test(k) && v != null && v !== "" && !(typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length))
    .map(([k, v]) => ({ campo: CAMPOS[k] ?? k.replace(/_/g, " "), valor: valor(k, v) }));
}

const nombreDe = (c: Cambio) => (c.nombre ? ` ${c.nombre}` : "");

/** Frase de una operación completa, a partir de su cambio más importante. */
export function resumir(op: Operacion): string {
  const cambios = op.cambios;
  const principal = [...cambios].sort((a, b) => idx(a.tabla) - idx(b.tabla))[0];
  if (!principal) return "Sin cambios";
  const t = TABLAS[principal.tabla] ?? { uno: principal.tabla, varios: principal.tabla };
  const folio = principal.folio ? ` ${principal.folio}` : "";
  const mismos = cambios.filter((c) => c.tabla === principal.tabla && c.accion === principal.accion);
  const n = mismos.length;

  if (principal.tabla === "perfiles" && principal.accion === "UPDATE") {
    const camp = principal.campos ?? {};
    if (camp.activo && camp.activo[1] === true) return `Aprobó a ${nombreUsuario(principal)}${camp.rol ? ` como ${valor("rol", camp.rol[1])}` : ""}`;
    if (camp.activo && camp.activo[1] === false) return `Desactivó a ${nombreUsuario(principal)}`;
    if (camp.rol) return `Cambió el rol de ${nombreUsuario(principal)}: ${valor("rol", camp.rol[0])} → ${valor("rol", camp.rol[1])}`;
    return `Editó al usuario ${nombreUsuario(principal)}`;
  }
  if (principal.tabla === "perfiles" && principal.accion === "INSERT") return `Nueva cuenta de usuario:${nombreDe(principal)}`;

  if (principal.accion === "UPDATE" && principal.campos?.estado) {
    const nuevo = String(principal.campos.estado[1]);
    if (nuevo === "anulada" || nuevo === "anulado") return `Anuló ${t.uno}${folio}`;
    if (principal.tabla === "boletos") return `${n} ${n === 1 ? "boleto pasó" : "boletos pasaron"} a ${valor("estado", nuevo)}${folio}`;
    if (principal.tabla === "apartados") {
      const verbo = nuevo === "liberado" ? "Liberó" : nuevo === "en_revision" ? "Venció" : nuevo === "convertido" ? "Vendió" : "Actualizó";
      return `${verbo} ${n} ${n === 1 ? "apartado" : "apartados"}${folio}`;
    }
    return `Cambió ${t.uno}${folio} a ${valor("estado", nuevo)}`;
  }

  if (principal.accion === "INSERT") {
    if (principal.tabla === "pagos") {
      const m = (principal.datos as { monto_cent?: number } | null)?.monto_cent;
      return `Registró cobro${m != null ? ` de ${formatoMXN(m)}` : ""}${folio ? ` en${folio}` : ""}`;
    }
    if (principal.tabla === "apartados") return `Apartó ${n} ${n === 1 ? "boleto" : "boletos"}`;
    if (n > 1) return `Registró ${n} ${t.varios}`;
    return `Registró ${t.uno}${folio || nombreDe(principal)}`;
  }
  if (principal.accion === "DELETE") return `Quitó ${n > 1 ? `${n} ${t.varios}` : t.uno + (folio || nombreDe(principal))}`;
  const lista = camposVisibles(principal).map((x) => x.campo.toLowerCase());
  return `Editó ${t.uno}${folio || nombreDe(principal)}${lista.length ? ` (${lista.slice(0, 3).join(", ")}${lista.length > 3 ? "…" : ""})` : ""}`;
}

function nombreUsuario(c: Cambio): string {
  return c.nombre || "un usuario";
}

const idx = (t: string) => { const i = PRIORIDAD.indexOf(t); return i < 0 ? 99 : i; };

/** Agrupa los cambios repetidos de boletos para no mostrar una lista larguísima. */
export function agruparDetalle(cambios: Cambio[]): { titulo: string; filas: { campo: string; texto: string }[] }[] {
  const out: { titulo: string; filas: { campo: string; texto: string }[] }[] = [];
  const masivos = new Map<string, Cambio[]>();
  for (const c of cambios) {
    if (c.tabla === "boletos" || c.tabla === "venta_boletos" || c.tabla === "boleto_movimientos") {
      const k = `${c.tabla}|${c.accion}|${JSON.stringify(camposVisibles(c).map((x) => [x.campo, x.antes, x.despues]))}`;
      masivos.set(k, [...(masivos.get(k) ?? []), c]);
      continue;
    }
    const t = TABLAS[c.tabla]?.uno ?? c.tabla;
    const verbo = c.accion === "INSERT" ? "Alta de" : c.accion === "DELETE" ? "Baja de" : "Cambio en";
    out.push({
      titulo: `${verbo} ${t}${c.folio ? ` ${c.folio}` : nombreDe(c)}`,
      filas: c.accion === "UPDATE"
        ? camposVisibles(c).map((x) => ({ campo: x.campo, texto: `${x.antes} → ${x.despues}` }))
        : datosVisibles(c).map((x) => ({ campo: x.campo, texto: x.valor })),
    });
  }
  for (const grupo of masivos.values()) {
    const c = grupo[0];
    const t = TABLAS[c.tabla] ?? { uno: c.tabla, varios: c.tabla };
    const asientos = grupo.map((g) => {
      const f = (g.datos ?? Object.fromEntries(Object.entries(g.campos ?? {}).map(([k, v]) => [k, v[1]]))) as Record<string, unknown>;
      return [f.seccion, f.fila, f.asiento].filter(Boolean).join("-");
    }).filter(Boolean);
    const verbo = c.accion === "INSERT" ? "Alta de" : c.accion === "DELETE" ? "Baja de" : "Cambio en";
    out.push({
      titulo: `${verbo} ${grupo.length} ${grupo.length === 1 ? t.uno : t.varios}${c.folio ? ` ${c.folio}` : ""}`,
      filas: [
        ...(c.accion === "UPDATE" ? camposVisibles(c).map((x) => ({ campo: x.campo, texto: `${x.antes} → ${x.despues}` })) : []),
        ...(asientos.length ? [{ campo: "Asientos", texto: asientos.length > 12 ? `${asientos.slice(0, 12).join(", ")} y ${asientos.length - 12} más` : asientos.join(", ") }] : []),
      ],
    });
  }
  return out;
}
