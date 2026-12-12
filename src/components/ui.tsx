"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

export function Pantalla({ titulo, children, cerrarA }: { titulo: string; children: ReactNode; cerrarA?: string }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col pb-28">
      <header className="flex items-center gap-2 px-4 pt-5 pb-3">
        {cerrarA && (
          <Link href={cerrarA} aria-label="Cerrar" className="flex h-11 w-11 items-center justify-center rounded-full">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </Link>
        )}
        <h1 className={`text-[22px] font-bold tracking-[-0.02em] ${cerrarA ? "flex-1 text-center pr-11" : ""}`}>{titulo}</h1>
      </header>
      <div className="flex flex-col gap-3.5 px-4">{children}</div>
    </main>
  );
}

export function Tarjeta({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-[#E7E2D8] bg-white p-3.5 ${className}`}>{children}</div>;
}

export function Etiqueta({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="text-xs font-semibold text-[#6B6559]">
      {children}
    </label>
  );
}

export function Campo({ etiqueta, id, children, ayuda }: { etiqueta: string; id?: string; children: ReactNode; ayuda?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Etiqueta htmlFor={id}>{etiqueta}</Etiqueta>
      {children}
      {ayuda && <span className="text-xs text-[#6B6559]">{ayuda}</span>}
    </div>
  );
}

export const claseInput =
  "min-h-12 w-full rounded-xl border border-[#DDD7CB] bg-white px-3 text-base text-[#1B1814] outline-none focus:border-[#B3262B] focus:ring-2 focus:ring-[#B3262B]/15";

export function Segmentado<T extends string>({
  opciones, valor, onCambio, etiquetaAccesible,
}: { opciones: { valor: T; texto: string }[]; valor: T; onCambio: (v: T) => void; etiquetaAccesible: string }) {
  return (
    <div role="radiogroup" aria-label={etiquetaAccesible} className="grid rounded-xl bg-[#EDE8DE] p-[3px]" style={{ gridTemplateColumns: `repeat(${opciones.length}, minmax(0, 1fr))` }}>
      {opciones.map((o) => (
        <button
          key={o.valor}
          type="button"
          role="radio"
          aria-checked={valor === o.valor}
          onClick={() => onCambio(o.valor)}
          className={`min-h-10 rounded-[9px] px-2 text-sm ${valor === o.valor ? "bg-white font-semibold text-[#1B1814]" : "text-[#6B6559]"}`}
        >
          {o.texto}
        </button>
      ))}
    </div>
  );
}

export function Chip({ activo, onClick, children }: { activo?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={!!activo}
      className={`min-h-9 rounded-full px-3 text-[13px] ${activo ? "border border-[#B3262B] bg-[#FBECEC] font-semibold text-[#A3232A]" : "border border-[#DDD7CB] bg-white text-[#1B1814]"}`}
    >
      {children}
    </button>
  );
}

export function BotonPrincipal({ children, disabled, onClick, type = "button" }: { children: ReactNode; disabled?: boolean; onClick?: () => void; type?: "button" | "submit" }) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className="min-h-[52px] w-full rounded-2xl bg-[#B3262B] text-base font-semibold text-white active:bg-[#9A1F24] disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export function Aviso({ tono = "neutro", children }: { tono?: "neutro" | "alerta" | "bien" | "error"; children: ReactNode }) {
  const estilos = {
    neutro: "bg-[#F0ECE4] text-[#3D4045]",
    alerta: "bg-[#FBF1DE] text-[#8A5A0B]",
    bien: "bg-[#EAF3EE] text-[#084D3A]",
    error: "bg-[#FDECEC] text-[#8A1C1C]",
  }[tono];
  return <div role={tono === "error" ? "alert" : undefined} className={`rounded-xl px-3 py-2.5 text-[13px] leading-snug ${estilos}`}>{children}</div>;
}

export function Cargando() {
  return <p className="py-8 text-center text-sm text-[#6B6559]">Cargando…</p>;
}

const pestañas = [
  { href: "/", texto: "Inicio", icono: <path d="M3 11l9-7 9 7v9H3z" /> },
  { href: "/inventario", texto: "Inventario", icono: <path d="M3 8h18v3a2 2 0 000 4v3H3v-3a2 2 0 000-4z" /> },
  { href: "/ventas", texto: "Ventas", icono: <path d="M4 17l6-6 4 4 6-7" /> },
  { href: "/mas", texto: "Más", icono: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></> },
];

export function BarraNavegacion() {
  const ruta = usePathname();
  const item = (p: (typeof pestañas)[number]) => {
    const activa = p.href === "/" ? ruta === "/" : ruta.startsWith(p.href);
    return (
      <Link key={p.href} href={p.href} className={`flex min-h-11 flex-col items-center justify-center gap-0.5 text-[11px] ${activa ? "font-semibold text-[#B3262B]" : "text-[#6B6559]"}`}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{p.icono}</svg>
        {p.texto}
      </Link>
    );
  };
  return (
    <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-[#DDD7CB] bg-white pb-[max(env(safe-area-inset-bottom),12px)] pt-2">
      <div className="mx-auto grid max-w-md grid-cols-5 items-center">
        {item(pestañas[0])}
        {item(pestañas[1])}
        <MenuCaptura />
        {item(pestañas[2])}
        {item(pestañas[3])}
      </div>
    </nav>
  );
}

/** Botón + con el menú de captura rápida. Se cierra al elegir, al tocar fuera o al cambiar de pantalla. */
function MenuCaptura() {
  const [abierto, setAbierto] = useState(false);
  const ruta = usePathname();
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => setAbierto(false), [ruta]);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener("pointerdown", fuera);
    return () => document.removeEventListener("pointerdown", fuera);
  }, [abierto]);

  const cerrar = () => setAbierto(false);
  return (
    <div ref={caja} className="relative justify-self-center">
      <button type="button" aria-label="Captura rápida" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)}
        className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-[#B3262B]">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"
          className={`transition-transform ${abierto ? "rotate-45" : ""}`}><path d="M12 5v14M5 12h14" /></svg>
      </button>
      {abierto && (
        <div className="absolute bottom-16 left-1/2 flex w-56 -translate-x-1/2 flex-col overflow-hidden rounded-2xl bg-white shadow-lg ring-1 ring-black/5">
          <Link href="/compra" onClick={cerrar} className="px-4 py-3.5 text-[15px] font-semibold">Nueva compra</Link>
          <Link href="/venta" onClick={cerrar} className="border-t border-[#F0ECE4] px-4 py-3.5 text-[15px] font-semibold">Nueva venta</Link>
          <Link href="/venta?por_conseguir=1" onClick={cerrar} className="border-t border-[#F0ECE4] px-4 py-3.5 text-[15px]">Vender sin boletos</Link>
        </div>
      )}
    </div>
  );
}

/** Muestra un importe en pesos; en modo privacidad se difumina. */
export function Monto({ cent, className = "" }: { cent: number | null | undefined; className?: string }) {
  const texto = cent == null ? "—" : new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: Math.abs(cent) % 100 === 0 ? 0 : 2 }).format(cent / 100);
  return <span className={`num privado ${className}`}>{texto}</span>;
}
