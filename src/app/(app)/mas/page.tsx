"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { db } from "@/lib/datos";
import { descargarRespaldo, diasDesdeRespaldo } from "@/lib/respaldo";
import { Aviso, Pantalla, Tarjeta } from "@/components/ui";
import { TarjetaAvisos } from "@/components/Avisos";

const ROLES: Record<string, string> = {
  administrador: "Administrador", compras: "Compras", ventas: "Ventas", finanzas: "Finanzas", consulta: "Consulta",
};

export default function Mas() {
  const router = useRouter();
  const [respaldo, setRespaldo] = useState<{ estado: "listo" | "bajando" | "hecho" | "error"; texto: string }>({ estado: "listo", texto: "" });
  const [dias, setDias] = useState<number | null>(null);
  const [perfil, setPerfil] = useState<{ nombre: string; rol: string; email: string; activo: boolean } | null>(null);

  useEffect(() => {
    (async () => {
      const { data: { user } } = await db().auth.getUser();
      if (!user) return;
      const { data } = await db().from("perfiles").select("nombre, rol, activo").eq("usuario_id", user.id).single();
      setPerfil({ nombre: data?.nombre ?? "", rol: data?.rol ?? "", email: user.email ?? "", activo: !!data?.activo });
    })();
  }, []);

  useEffect(() => setDias(diasDesdeRespaldo()), []);

  async function respaldar() {
    setRespaldo({ estado: "bajando", texto: "Preparando…" });
    try {
      const n = await descargarRespaldo((t) => setRespaldo({ estado: "bajando", texto: `Leyendo ${t.replace("_", " ")}…` }));
      setRespaldo({ estado: "hecho", texto: `Listo: ${n.toLocaleString("es-MX")} registros. Guárdalo en Archivos, iCloud Drive o mándatelo por correo.` });
      setDias(0);
    } catch (e) {
      setRespaldo({ estado: "error", texto: (e as Error).message });
    }
  }

  async function salir() {
    await db().auth.signOut();
    try { localStorage.removeItem("inicio:v1"); } catch { /* nada */ }
    router.replace("/login");
    router.refresh();
  }

  return (
    <Pantalla titulo="Más">
      {perfil && (
        <Tarjeta className="flex flex-col gap-0.5">
          <span className="text-[15px] font-semibold">{perfil.nombre}</span>
          <span className="text-xs text-[#6B6559]">{perfil.email} · {ROLES[perfil.rol] ?? "Sin rol"}</span>
        </Tarjeta>
      )}
      {perfil && !perfil.activo && (
        <Aviso tono="alerta">Tu usuario está pendiente de aprobación. Hasta que el administrador lo active no verás datos.</Aviso>
      )}
      {perfil && perfil.activo && perfil.rol === "consulta" && (
        <Aviso tono="alerta">Tu usuario es de solo consulta. El administrador puede cambiar tu rol.</Aviso>
      )}
      {perfil?.activo && (
        <Tarjeta className="flex flex-col py-1">
          {[
            { href: "/calendario", titulo: "Calendario", detalle: "Eventos, compras, ventas, cobros y vencimientos por día" },
            { href: "/reportes", titulo: "Reportes", detalle: "Gráficas de inversión, ventas, resultado y rentabilidad por evento" },
            { href: "/contactos", titulo: "Contactos", detalle: "Clientes y proveedores, historial y saldos" },
            { href: "/gastos", titulo: "Gastos", detalle: "Administrativos y otros gastos del negocio" },
            { href: "/tarjetas", titulo: "Tarjetas", detalle: "Cortes, pagos próximos y cuánto debes" },
            { href: "/lineas", titulo: "Líneas", detalle: "Recargas y recordatorios" },
            { href: "/eventos", titulo: "Eventos", detalle: "Editar nombres, recintos y fechas; juntar duplicados" },
            { href: "/cuentas", titulo: "Cuentas", detalle: "Correos, códigos y boletos en cada cuenta" },
            { href: "/excel", titulo: "Excel", detalle: "Exportar todo e importar compras anteriores" },
            ...(perfil.rol === "administrador" ? [{ href: "/usuarios", titulo: "Usuarios", detalle: "Aprobar accesos y cambiar roles" },
              { href: "/auditoria", titulo: "Auditoría", detalle: "Quién cambió qué y cuándo" }] : []),
          ].map((l) => (
            <Link key={l.href} href={l.href} className="flex items-center justify-between gap-2 border-b border-[#F0ECE4] py-3 last:border-0">
              <span className="flex flex-col gap-0.5"><span className="text-[15px] font-semibold">{l.titulo}</span><span className="text-xs text-[#6B6559]">{l.detalle}</span></span>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6B6559" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </Link>
          ))}
        </Tarjeta>
      )}
      {perfil?.activo && (
        <Tarjeta className="flex flex-col gap-2">
          <span className="text-sm font-semibold">Respaldo de tus datos</span>
          <span className="text-[13px] leading-relaxed text-[#6B6559]">
            Descarga un archivo con todas tus compras, ventas, boletos, pagos y catálogos. Hazlo al menos una vez por semana y guárdalo fuera del teléfono.
            {dias === null ? " Todavía no has descargado ninguno en este dispositivo." : dias === 0 ? " Último respaldo: hoy." : ` Último respaldo: hace ${dias} ${dias === 1 ? "día" : "días"}.`}
          </span>
          {respaldo.texto && <Aviso tono={respaldo.estado === "error" ? "error" : respaldo.estado === "hecho" ? "bien" : "neutro"}>{respaldo.texto}</Aviso>}
          <button onClick={respaldar} disabled={respaldo.estado === "bajando"} className="min-h-12 rounded-xl bg-[#1B1814] text-[15px] font-semibold text-white disabled:opacity-50">
            {respaldo.estado === "bajando" ? "Descargando…" : "Descargar respaldo"}
          </button>
        </Tarjeta>
      )}
      {perfil?.activo && <TarjetaAvisos rol={perfil.rol} />}
      <Tarjeta className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">Instalar en el iPhone</span>
        <span className="text-[13px] leading-relaxed text-[#6B6559]">
          Abre esta página en Safari, toca el botón Compartir y elige “Agregar a pantalla de inicio”.
        </span>
      </Tarjeta>
      <button onClick={salir} className="min-h-12 rounded-2xl border border-[#DDD7CB] bg-white text-[15px] font-semibold text-[#8A1C1C]">Cerrar sesión</button>
    </Pantalla>
  );
}
