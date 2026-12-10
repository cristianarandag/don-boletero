"use client";

import { clienteSupabase } from "./supabase/cliente";

let cliente: ReturnType<typeof clienteSupabase> | null = null;
export function db() {
  cliente ??= clienteSupabase();
  return cliente;
}

/** Llama una función de Postgres y lanza el mensaje de error en español si falla. */
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw new Error(traducirError(error.message));
  return data as T;
}

export async function consulta<T>(promesa: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await promesa;
  if (error) throw new Error(traducirError(error.message));
  return data as T;
}

function traducirError(m: string): string {
  if (m.includes("boletos_asiento_unico")) return "Alguno de esos asientos ya está registrado en esta función.";
  if (m.includes("compras_folio_externo_unico")) return "Ese folio externo ya está registrado en otra compra de la misma plataforma.";
  if (m.includes("cuentas_linea_unica_por_plataforma")) return "Ese teléfono ya está ligado a otra cuenta de esta plataforma. En otra plataforma sí se puede usar.";
  if (m.includes("row-level security")) return "Tu usuario no tiene permiso para esta operación.";
  if (m.includes("permission denied")) return "Tu usuario no tiene permiso para esta operación.";
  return m;
}

export type Funcion = { id: string; fecha_hora: string; evento_id: string; evento: string; recinto: string; recinto_id: string };
