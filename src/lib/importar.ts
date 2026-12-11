/**
 * Lee las filas de la hoja de compras (ya convertidas a valores simples) y las deja listas
 * para la función importar_compras. No toca la base: solo interpreta y valida el formato.
 */
import { interpretarAsientos } from "./asientos";

export type FilaCompra = {
  evento: string; recinto: string; fecha_funcion: string; fecha_compra: string; plataforma: string;
  folio?: string; correo?: string; seccion?: string; fila?: string; asientos?: string[]; cantidad?: number;
  costo_total_cent: number; notas?: string;
};

export type Leida = { renglon: number; datos: FilaCompra | null; error: string | null; texto: string };

export const COLUMNAS = [
  "Evento", "Recinto", "Fecha del evento", "Hora", "Fecha de compra", "Plataforma", "Folio", "Correo",
  "Sección", "Fila", "Asientos", "Cantidad", "Costo total", "Notas",
] as const;

type Clave = "evento" | "recinto" | "fecha_evento" | "hora" | "fecha_compra" | "plataforma" | "folio" | "correo"
  | "seccion" | "fila" | "asientos" | "cantidad" | "costo" | "notas";

const SINONIMOS: Record<Clave, string[]> = {
  evento: ["evento", "artista", "concierto"],
  recinto: ["recinto", "lugar", "estadio", "sede"],
  fecha_evento: ["fecha del evento", "fecha evento", "fecha de evento", "fecha funcion", "fecha de la funcion", "funcion"],
  hora: ["hora", "hora del evento", "hora evento"],
  fecha_compra: ["fecha de compra", "fecha compra", "comprado", "fecha"],
  plataforma: ["plataforma", "ticketera", "boletera"],
  folio: ["folio", "orden", "orden de compra", "folio externo", "numero de orden"],
  correo: ["correo", "email", "cuenta", "correo de compra"],
  seccion: ["seccion", "zona"],
  fila: ["fila"],
  asientos: ["asientos", "asiento", "lugares"],
  cantidad: ["cantidad", "boletos", "num boletos", "numero de boletos"],
  costo: ["costo total", "costo", "total", "importe", "precio total"],
  notas: ["notas", "comentarios", "observaciones"],
};

export const normalizarTexto = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** Encuentra en qué columna está cada dato, con los nombres que la gente suele usar. */
export function mapearEncabezados(encabezados: unknown[]): Partial<Record<Clave, number>> {
  const mapa: Partial<Record<Clave, number>> = {};
  const norm = encabezados.map((e) => normalizarTexto(String(e ?? "")));
  for (const clave of Object.keys(SINONIMOS) as Clave[]) {
    for (const s of SINONIMOS[clave]) {
      const i = norm.findIndex((n, j) => n === s && !Object.values(mapa).includes(j));
      if (i >= 0) { mapa[clave] = i; break; }
    }
  }
  return mapa;
}

const dosDigitos = (n: number) => String(n).padStart(2, "0");

/** Fecha en texto AAAA-MM-DD desde un Date de Excel, un número de serie o texto dd/mm/aaaa. */
export function leerFecha(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return `${v.getUTCFullYear()}-${dosDigitos(v.getUTCMonth() + 1)}-${dosDigitos(v.getUTCDate())}`;
  }
  if (typeof v === "number") {
    const d = new Date(Math.round((v - 25569) * 86_400_000));
    return leerFecha(d);
  }
  const t = String(v).trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${dosDigitos(+m[2])}-${dosDigitos(+m[3])}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) {
    const anio = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const [dia, mes] = [+m[1], +m[2]];
    if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
    return `${anio}-${dosDigitos(mes)}-${dosDigitos(dia)}`;
  }
  return null;
}

/** Hora HH:MM desde un Date de Excel, una fracción de día o texto ("21:00", "9:30 pm"). */
export function leerHora(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) return `${dosDigitos(v.getUTCHours())}:${dosDigitos(v.getUTCMinutes())}`;
  if (typeof v === "number") {
    const min = Math.round((v % 1) * 1440);
    return `${dosDigitos(Math.floor(min / 60) % 24)}:${dosDigitos(min % 60)}`;
  }
  const m = String(v).trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/);
  if (!m) return null;
  let h = +m[1];
  const mins = m[2] ? +m[2] : 0;
  if (m[3]?.startsWith("p") && h < 12) h += 12;
  if (m[3]?.startsWith("a") && h === 12) h = 0;
  if (h > 23 || mins > 59) return null;
  return `${dosDigitos(h)}:${dosDigitos(mins)}`;
}

const texto = (v: unknown) => (v == null ? "" : v instanceof Date ? (leerFecha(v) ?? "") : String(v).trim());

/** Convierte las filas de la hoja (la primera es el encabezado) en compras para importar. */
export function interpretarHojaCompras(filas: unknown[][]): { leidas: Leida[]; faltan: string[] } {
  const inicio = filas.slice(0, 20).findIndex((f) => mapearEncabezados(f).evento != null);
  if (inicio < 0) return { leidas: [], faltan: ["Evento"] };
  const mapa = mapearEncabezados(filas[inicio]);
  const obligatorias: [Clave, string][] = [["evento", "Evento"], ["recinto", "Recinto"], ["fecha_evento", "Fecha del evento"],
    ["fecha_compra", "Fecha de compra"], ["plataforma", "Plataforma"], ["costo", "Costo total"]];
  const faltan = obligatorias.filter(([c]) => mapa[c] == null).map(([, n]) => n);
  if (faltan.length) return { leidas: [], faltan };
  if (mapa.asientos == null && mapa.cantidad == null) return { leidas: [], faltan: ["Asientos o Cantidad"] };

  const leidas: Leida[] = [];
  filas.slice(inicio + 1).forEach((fila, k) => {
    const celda = (c: Clave) => (mapa[c] == null ? undefined : fila[mapa[c]!]);
    if (fila.every((c) => texto(c) === "")) return;
    const renglon = inicio + k + 2;
    const resumen = [texto(celda("evento")), texto(celda("seccion")), texto(celda("asientos"))].filter(Boolean).join(" · ");
    const mal = (error: string): Leida => ({ renglon, datos: null, error, texto: resumen });

    const evento = texto(celda("evento"));
    const recinto = texto(celda("recinto"));
    const plataforma = texto(celda("plataforma"));
    if (!evento) return leidas.push(mal("Falta el evento"));
    if (!recinto) return leidas.push(mal("Falta el recinto"));
    if (!plataforma) return leidas.push(mal("Falta la plataforma"));

    const fechaEv = leerFecha(celda("fecha_evento"));
    if (!fechaEv) return leidas.push(mal("Fecha del evento no válida (usa dd/mm/aaaa)"));
    let hora = leerHora(celda("hora"));
    const crudoEv = celda("fecha_evento");
    if (!hora && crudoEv instanceof Date && (crudoEv.getUTCHours() || crudoEv.getUTCMinutes())) hora = leerHora(crudoEv);
    if (celda("hora") != null && texto(celda("hora")) !== "" && !hora) return leidas.push(mal("Hora no válida (usa 21:00)"));
    const fechaCompra = leerFecha(celda("fecha_compra"));
    if (!fechaCompra) return leidas.push(mal("Fecha de compra no válida (usa dd/mm/aaaa)"));

    const crudoCosto = celda("costo");
    let costo: number;
    try {
      costo = typeof crudoCosto === "number" ? Math.round(crudoCosto * 100) : Math.round(Number(texto(crudoCosto).replace(/[^0-9.-]/g, "")) * 100);
      if (texto(crudoCosto) === "" || !Number.isFinite(costo) || costo < 0) throw new Error();
    } catch { return leidas.push(mal("Costo total no válido")); }

    const crudoAsientos = texto(celda("asientos"));
    const asientos = crudoAsientos ? interpretarAsientos(crudoAsientos) : null;
    if (crudoAsientos && !asientos) return leidas.push(mal(`No entiendo los asientos "${crudoAsientos}" (usa 5-10 o 5,6,9)`));
    const crudoCantidad = texto(celda("cantidad"));
    const cantidad = crudoCantidad ? Number(crudoCantidad) : undefined;
    if (cantidad != null && (!Number.isInteger(cantidad) || cantidad < 1)) return leidas.push(mal("Cantidad no válida"));
    if (!asientos && !cantidad) return leidas.push(mal("Indica los asientos o la cantidad"));
    if (asientos && cantidad && asientos.length !== cantidad) {
      return leidas.push(mal(`Los asientos son ${asientos.length} pero la cantidad dice ${cantidad}`));
    }

    const opcional = (c: Clave) => texto(celda(c)) || undefined;
    leidas.push({
      renglon, error: null, texto: resumen,
      datos: {
        evento, recinto, plataforma,
        fecha_funcion: `${fechaEv}T${hora ?? "20:00"}`,
        fecha_compra: fechaCompra,
        folio: opcional("folio"), correo: opcional("correo"), seccion: opcional("seccion"), fila: opcional("fila"),
        ...(asientos ? { asientos } : { cantidad }),
        costo_total_cent: costo,
        notas: opcional("notas"),
      },
    });
  });
  return { leidas, faltan: [] };
}
