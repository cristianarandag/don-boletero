"use client";

import { useRef, type InputHTMLAttributes } from "react";
import { claseInput } from "./ui";

const DOMINIOS = ["gmail.com", "hotmail.com", "outlook.com"];

/** Sugerencias de dominio al escribir la @ (lógica pura, probada). */
export function sugerenciasCorreo(valor: string): string[] {
  const at = valor.indexOf("@");
  if (at < 1 || valor.indexOf("@", at + 1) >= 0) return [];
  const usuario = valor.slice(0, at).trim();
  const dominio = valor.slice(at + 1).trim().toLowerCase();
  if (!usuario || DOMINIOS.includes(dominio)) return [];
  return DOMINIOS.filter((d) => d.startsWith(dominio)).map((d) => `${usuario}@${d}`);
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  valor: string;
  onCambio: (v: string) => void;
  /** Se llama al tocar una sugerencia (por ejemplo, para buscar si ese correo ya existe). */
  onElegir?: (v: string) => void;
};

/** Campo de correo que, al escribir la @, sugiere gmail, hotmail y outlook. */
export function CampoCorreo({ valor, onCambio, onElegir, className, ...resto }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const sugerencias = sugerenciasCorreo(valor);
  return (
    <div className="flex flex-col gap-1.5">
      <input ref={ref} type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
        className={className ?? claseInput} value={valor} onChange={(e) => onCambio(e.target.value.replace(/\s/g, ""))} {...resto} />
      {sugerencias.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {sugerencias.map((s) => (
            <button key={s} type="button"
              // onMouseDown evita que el campo pierda el foco antes de elegir
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onCambio(s); onElegir?.(s); ref.current?.blur(); }}
              className="min-h-9 rounded-full bg-[#EEECE6] px-3 text-[13px] text-[#16181B]">
              <span className="text-[#5C6066]">@</span>{s.split("@")[1]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
