/**
 * Motor financiero de Don Boletero (criterio de recuperación de inversión).
 *
 * Todos los importes se manejan en centavos enteros de MXN.
 * Resultado global = Ventas − Inversión − Gastos.
 * El costo de un boleto cuenta una sola vez, el día en que se compra.
 */

export const INICIO_FINANCIERO = "2027-01-01";

/** Fecha estadística: lo anterior al 1 de enero de 2027 cuenta ese día. Fechas ISO (AAAA-MM-DD). */
export function fechaEstadistica(fechaReal: string): string {
  return fechaReal < INICIO_FINANCIERO ? INICIO_FINANCIERO : fechaReal;
}

export function esApertura(fechaReal: string): boolean {
  return fechaReal < INICIO_FINANCIERO;
}

/** Reparte un total en n partes que suman exactamente el total; los primeros reciben el centavo sobrante. */
export function prorratear(totalCent: number, n: number): number[] {
  if (!Number.isInteger(totalCent) || totalCent < 0) throw new Error("El total debe ser un entero de centavos ≥ 0");
  if (!Number.isInteger(n) || n < 1) throw new Error("Debe haber al menos un boleto");
  const base = Math.floor(totalCent / n);
  const resto = totalCent - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < resto ? 1 : 0));
}

export function resultadoGlobal(t: { ventasCent: number; inversionCent: number; gastosCent: number }): number {
  return t.ventasCent - t.inversionCent - t.gastosCent;
}

/** Ventas / Inversión × 100, con 2 decimales. null si la inversión es cero ("No aplica"). */
export function recuperacionPct(ventasCent: number, inversionCent: number): number | null {
  if (inversionCent === 0) return null;
  return redondear2((ventasCent * 100) / inversionCent);
}

/** Resultado / Ventas × 100, con 2 decimales. null si no hay ventas. */
export function margenPct(resultadoCent: number, ventasCent: number): number | null {
  if (ventasCent === 0) return null;
  return redondear2((resultadoCent * 100) / ventasCent);
}

export type EstadoRecuperacion =
  | { estado: "no_aplica" }
  | { estado: "en_proceso"; faltaCent: number }
  | { estado: "recuperada" }
  | { estado: "excedente"; excedenteCent: number };

export function estadoRecuperacion(ventasCent: number, inversionCent: number): EstadoRecuperacion {
  if (inversionCent === 0) return { estado: "no_aplica" };
  if (ventasCent < inversionCent) return { estado: "en_proceso", faltaCent: inversionCent - ventasCent };
  if (ventasCent === inversionCent) return { estado: "recuperada" };
  return { estado: "excedente", excedenteCent: ventasCent - inversionCent };
}

/** Días naturales entre dos fechas ISO, ambas incluidas. */
export function diasNaturales(desde: string, hasta: string): number {
  const ms = Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

export function diasDelMes(anio: number, mes: number): number {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

/** Resultado acumulado / días naturales transcurridos (incluye días sin operaciones). */
export function promedioDiario(resultadoCent: number, dias: number): number {
  if (dias < 1) throw new Error("El periodo debe tener al menos un día");
  return redondear2(resultadoCent / dias);
}

/**
 * Promedio diario de un mes. En el mes en curso divide entre los días transcurridos;
 * en un mes cerrado, entre todos sus días.
 */
export function promedioDiarioMes(resultadoMesCent: number, anio: number, mes: number, hoy: string): number {
  const inicio = `${anio}-${String(mes).padStart(2, "0")}-01`;
  const total = diasDelMes(anio, mes);
  const fin = `${anio}-${String(mes).padStart(2, "0")}-${String(total).padStart(2, "0")}`;
  const dias = hoy >= fin ? total : diasNaturales(inicio, hoy);
  return promedioDiario(resultadoMesCent, dias);
}

/** Proyección de cierre mensual (estimación): promedio diario actual × días del mes. */
export function proyeccionMensual(promedioDiarioCent: number, anio: number, mes: number): number {
  return Math.round(promedioDiarioCent * diasDelMes(anio, mes));
}

export function redondear2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}

const formato = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });

export function formatoMXN(cent: number): string {
  return formato.format(cent / 100);
}

/** Convierte "$10,000.50" o "10000.5" a centavos enteros. */
export function aCentavos(texto: string): number {
  const limpio = texto.replace(/[^0-9.-]/g, "");
  const valor = Number(limpio);
  if (limpio === "" || !Number.isFinite(valor)) throw new Error(`Importe inválido: ${texto}`);
  return Math.round(valor * 100);
}
