"use client";

import { db } from "./datos";
import { hoyMty } from "./fechas";

/** Todas las tablas del negocio, en orden de dependencia (para poder restaurarlas en ese orden). */
export const TABLAS_RESPALDO = [
  "perfiles", "recintos", "secciones_recinto", "filas_recinto", "eventos", "funciones", "contactos",
  "plataformas", "correos", "lineas", "cuentas_plataforma", "tarjetas", "compras", "boletos",
  "boleto_movimientos", "ventas", "venta_compromisos", "venta_boletos", "pagos", "apartados",
  "gastos", "ajustes", "audit_log",
] as const;

const POR_PAGINA = 1000;
export const CLAVE_ULTIMO_RESPALDO = "ultimo_respaldo";

async function leerTabla(tabla: string): Promise<unknown[]> {
  const filas: unknown[] = [];
  for (let desde = 0; ; desde += POR_PAGINA) {
    const { data, error } = await db().from(tabla).select("*").range(desde, desde + POR_PAGINA - 1);
    if (error) throw new Error(`No se pudo leer ${tabla}: ${error.message}`);
    filas.push(...(data ?? []));
    if (!data || data.length < POR_PAGINA) return filas;
  }
}

/** Descarga todas las tablas en un archivo JSON. Devuelve cuántos registros se guardaron. */
export async function descargarRespaldo(onAvance?: (tabla: string) => void): Promise<number> {
  const tablas: Record<string, unknown[]> = {};
  let total = 0;
  for (const t of TABLAS_RESPALDO) {
    onAvance?.(t);
    tablas[t] = await leerTabla(t);
    total += tablas[t].length;
  }
  const contenido = JSON.stringify({ app: "Don Boletero", version: 1, generado: new Date().toISOString(), tablas }, null, 1);
  const url = URL.createObjectURL(new Blob([contenido], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `don-boletero-respaldo-${hoyMty()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  localStorage.setItem(CLAVE_ULTIMO_RESPALDO, hoyMty());
  return total;
}

/** Días desde el último respaldo descargado en este dispositivo (null si nunca). */
export function diasDesdeRespaldo(): number | null {
  const f = localStorage.getItem(CLAVE_ULTIMO_RESPALDO);
  if (!f) return null;
  return Math.round((Date.parse(`${hoyMty()}T00:00:00Z`) - Date.parse(`${f}T00:00:00Z`)) / 86_400_000);
}
