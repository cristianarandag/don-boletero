"use client";

import { useEffect, useState } from "react";
import { db } from "./datos";

let cache: Promise<string | null> | null = null;

/** Rol del usuario actual (se consulta una vez por sesión de la página). */
export function useRol(): string | null {
  const [rol, setRol] = useState<string | null>(null);
  useEffect(() => {
    cache ??= (async () => {
      const { data: { user } } = await db().auth.getUser();
      if (!user) return null;
      const { data } = await db().from("perfiles").select("rol").eq("usuario_id", user.id).single();
      return (data?.rol as string) ?? null;
    })();
    cache.then(setRol).catch(() => setRol(null));
  }, []);
  return rol;
}
