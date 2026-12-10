"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { db } from "@/lib/datos";
import { Aviso, Pantalla, Tarjeta } from "@/components/ui";

const ROLES: Record<string, string> = {
  administrador: "Administrador", compras: "Compras", ventas: "Ventas", finanzas: "Finanzas", consulta: "Consulta",
};

export default function Mas() {
  const router = useRouter();
  const [perfil, setPerfil] = useState<{ nombre: string; rol: string; email: string; activo: boolean } | null>(null);

  useEffect(() => {
    (async () => {
      const { data: { user } } = await db().auth.getUser();
      if (!user) return;
      const { data } = await db().from("perfiles").select("nombre, rol, activo").eq("usuario_id", user.id).single();
      setPerfil({ nombre: data?.nombre ?? "", rol: data?.rol ?? "", email: user.email ?? "", activo: !!data?.activo });
    })();
  }, []);

  async function salir() {
    await db().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <Pantalla titulo="Más">
      {perfil && (
        <Tarjeta className="flex flex-col gap-0.5">
          <span className="text-[15px] font-semibold">{perfil.nombre}</span>
          <span className="text-xs text-[#5C6066]">{perfil.email} · {ROLES[perfil.rol] ?? "Sin rol"}</span>
        </Tarjeta>
      )}
      {perfil && !perfil.activo && (
        <Aviso tono="alerta">Tu usuario está pendiente de aprobación. Hasta que el administrador lo active no verás datos.</Aviso>
      )}
      {perfil && perfil.activo && perfil.rol === "consulta" && (
        <Aviso tono="alerta">Tu usuario es de solo consulta. El administrador puede cambiar tu rol.</Aviso>
      )}
      <Tarjeta className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">Próximamente (Fase 2 y 3)</span>
        <span className="text-[13px] leading-relaxed text-[#5C6066]">
          Contactos, cuentas de plataformas, líneas y recargas, tarjetas y sus pagos, gastos, calendario, reportes, Excel y administración de usuarios.
        </span>
      </Tarjeta>
      <Tarjeta className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">Instalar en el iPhone</span>
        <span className="text-[13px] leading-relaxed text-[#5C6066]">
          Abre esta página en Safari, toca el botón Compartir y elige “Agregar a pantalla de inicio”.
        </span>
      </Tarjeta>
      <button onClick={salir} className="min-h-12 rounded-2xl border border-[#DAD8D1] bg-white text-[15px] font-semibold text-[#8A1C1C]">Cerrar sesión</button>
    </Pantalla>
  );
}
