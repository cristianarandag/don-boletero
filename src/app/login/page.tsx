"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { clienteSupabase } from "@/lib/supabase/cliente";
import { Aviso, BotonPrincipal, Campo, Segmentado, claseInput } from "@/components/ui";

export default function Login() {
  const router = useRouter();
  const [modo, setModo] = useState<"entrar" | "registro">("entrar");
  const [email, setEmail] = useState("");
  const [clave, setClave] = useState("");
  const [nombre, setNombre] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMensaje(null);
    setEnviando(true);
    const supabase = clienteSupabase();
    if (modo === "entrar") {
      const { error } = await supabase.auth.signInWithPassword({ email, password: clave });
      if (error) {
        setError(error.message === "Email not confirmed"
          ? "Tu correo aún no está confirmado. Revisa tu bandeja de entrada."
          : "Correo o contraseña incorrectos.");
      } else {
        router.replace("/");
        router.refresh();
      }
    } else {
      const { data, error } = await supabase.auth.signUp({
        email, password: clave,
        options: { data: { nombre }, emailRedirectTo: `${window.location.origin}/` },
      });
      if (error) setError(error.message);
      else if (data.session) { router.replace("/"); router.refresh(); }
      else setMensaje("Cuenta creada. Confirma tu correo con el enlace que te enviamos y luego entra.");
    }
    setEnviando(false);
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-5 py-10">
      <div className="flex flex-col items-center gap-3">
        <img src="/logo.png" alt="Don Boletero" width={240} className="mx-auto h-auto w-60 rounded-2xl" />
        <h1 className="sr-only">Don Boletero</h1>
      </div>
      <Segmentado
        etiquetaAccesible="Modo"
        opciones={[{ valor: "entrar", texto: "Entrar" }, { valor: "registro", texto: "Crear cuenta" }]}
        valor={modo}
        onCambio={setModo}
      />
      <form onSubmit={enviar} className="flex flex-col gap-3.5">
        {modo === "registro" && (
          <Campo etiqueta="Tu nombre" id="nombre">
            <input id="nombre" className={claseInput} value={nombre} onChange={(e) => setNombre(e.target.value)} required autoComplete="name" />
          </Campo>
        )}
        <Campo etiqueta="Correo" id="email">
          <input id="email" type="email" className={claseInput} value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" inputMode="email" />
        </Campo>
        <Campo etiqueta="Contraseña" id="clave" ayuda={modo === "registro" ? "Mínimo 6 caracteres." : undefined}>
          <input id="clave" type="password" className={claseInput} value={clave} onChange={(e) => setClave(e.target.value)} required minLength={6}
            autoComplete={modo === "entrar" ? "current-password" : "new-password"} />
        </Campo>
        {error && <Aviso tono="error">{error}</Aviso>}
        {mensaje && <Aviso tono="bien">{mensaje}</Aviso>}
        <BotonPrincipal type="submit" disabled={enviando}>{enviando ? "Un momento…" : modo === "entrar" ? "Entrar" : "Crear cuenta"}</BotonPrincipal>
      </form>
    </main>
  );
}
