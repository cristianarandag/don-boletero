"use client";

import { useEffect, useState } from "react";
import { db, rpc } from "@/lib/datos";
import { fechaCorta } from "@/lib/fechas";
import { Aviso, Cargando, Pantalla, Tarjeta } from "@/components/ui";

type Usuario = {
  usuario_id: string; nombre: string; correo: string | null; rol: string; activo: boolean;
  creado_en: string; ultimo_acceso: string | null;
};

const ROLES: { valor: string; texto: string; detalle: string }[] = [
  { valor: "administrador", texto: "Administrador", detalle: "Todo, incluidos usuarios" },
  { valor: "compras", texto: "Compras", detalle: "Registra compras e inventario" },
  { valor: "ventas", texto: "Ventas", detalle: "Registra ventas, cobros y entregas" },
  { valor: "finanzas", texto: "Finanzas", detalle: "Pagos, gastos, tarjetas y reportes" },
  { valor: "consulta", texto: "Consulta", detalle: "Solo puede ver" },
];

export default function Usuarios() {
  const [usuarios, setUsuarios] = useState<Usuario[] | null>(null);
  const [yo, setYo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    db().auth.getUser().then(({ data }) => setYo(data.user?.id ?? null));
  }, []);

  useEffect(() => {
    rpc<Usuario[]>("listar_usuarios").then(setUsuarios).catch((e) => setError(e.message));
  }, [version]);

  async function guardar(u: Usuario, rol: string, activo: boolean, mensaje: string) {
    setError(null); setAviso(null); setGuardando(u.usuario_id);
    try {
      await rpc("actualizar_usuario", { p_usuario: u.usuario_id, p_rol: rol, p_activo: activo });
      setAviso(mensaje);
      setVersion((v) => v + 1);
    } catch (e) { setError((e as Error).message); }
    setGuardando(null);
  }

  const pendientes = usuarios?.filter((u) => !u.activo) ?? [];

  return (
    <Pantalla titulo="Usuarios" cerrarA="/mas">
      {error && <Aviso tono="error">{error}</Aviso>}
      {aviso && <Aviso tono="bien">{aviso}</Aviso>}
      {!usuarios && !error && <Cargando />}
      {usuarios && pendientes.length > 0 && (
        <Aviso tono="alerta">
          {pendientes.length === 1 ? "Hay 1 usuario sin acceso." : `Hay ${pendientes.length} usuarios sin acceso.`} Elige su rol y toca Aprobar.
        </Aviso>
      )}
      {usuarios?.map((u) => (
        <FichaUsuario key={u.usuario_id} u={u} soyYo={u.usuario_id === yo} ocupado={guardando === u.usuario_id} onGuardar={guardar} />
      ))}
      <Tarjeta className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">¿Cómo entra alguien nuevo?</span>
        <span className="text-[13px] leading-relaxed text-[#5C6066]">
          Pídele que abra la app y toque “Crear cuenta”. Aparecerá aquí como pendiente y no verá ningún dato hasta que lo apruebes.
        </span>
      </Tarjeta>
    </Pantalla>
  );
}

function FichaUsuario({ u, soyYo, ocupado, onGuardar }: {
  u: Usuario; soyYo: boolean; ocupado: boolean;
  onGuardar: (u: Usuario, rol: string, activo: boolean, mensaje: string) => void;
}) {
  const [rol, setRol] = useState(u.rol === "consulta" && !u.activo ? "ventas" : u.rol);
  const cambioRol = rol !== u.rol;
  const nombreRol = (r: string) => ROLES.find((x) => x.valor === r)?.texto ?? r;

  return (
    <Tarjeta className="flex flex-col gap-2.5">
      <div className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[15px] font-semibold">{u.nombre}{soyYo && <span className="font-normal text-[#5C6066]"> · tú</span>}</span>
          <span className="truncate text-xs text-[#5C6066]">{u.correo ?? "Sin correo"}</span>
          <span className="text-xs text-[#5C6066]">
            Alta {fechaCorta(u.creado_en)}{u.ultimo_acceso ? ` · último acceso ${fechaCorta(u.ultimo_acceso)}` : " · nunca ha entrado"}
          </span>
        </span>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${u.activo ? "bg-[#E6F4EE] text-[#084D3A]" : "bg-[#FFF4E8] text-[#8A3E06]"}`}>
          {u.activo ? nombreRol(u.rol) : "Pendiente"}
        </span>
      </div>

      {soyYo ? (
        <span className="text-xs text-[#5C6066]">No puedes cambiar tu propio rol ni desactivarte. Otro administrador tendría que hacerlo.</span>
      ) : (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-[#5C6066]">Rol</span>
            <select value={rol} onChange={(e) => setRol(e.target.value)} disabled={ocupado}
              className="min-h-11 rounded-xl border border-[#DAD8D1] bg-white px-3 text-[15px]">
              {ROLES.map((r) => <option key={r.valor} value={r.valor}>{r.texto} — {r.detalle}</option>)}
            </select>
          </label>
          <div className="flex gap-2">
            {!u.activo && (
              <button disabled={ocupado} onClick={() => onGuardar(u, rol, true, `${u.nombre} aprobado como ${nombreRol(rol)}.`)}
                className="min-h-11 flex-1 rounded-xl bg-[#0B6B50] text-[15px] font-semibold text-white disabled:opacity-50">
                {ocupado ? "Guardando…" : "Aprobar"}
              </button>
            )}
            {u.activo && cambioRol && (
              <button disabled={ocupado} onClick={() => onGuardar(u, rol, true, `${u.nombre} ahora es ${nombreRol(rol)}.`)}
                className="min-h-11 flex-1 rounded-xl bg-[#16181B] text-[15px] font-semibold text-white disabled:opacity-50">
                {ocupado ? "Guardando…" : "Guardar rol"}
              </button>
            )}
            {u.activo && (
              <button disabled={ocupado}
                onClick={() => { if (window.confirm(`¿Desactivar a ${u.nombre}? Dejará de ver datos hasta que lo vuelvas a aprobar.`)) onGuardar(u, u.rol, false, `${u.nombre} desactivado.`); }}
                className="min-h-11 flex-1 rounded-xl border border-[#DAD8D1] bg-white text-[15px] font-semibold text-[#8A1C1C] disabled:opacity-50">
                Desactivar
              </button>
            )}
          </div>
        </>
      )}
    </Tarjeta>
  );
}
