import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/** Renueva la sesión de Supabase y manda al login a quien no haya iniciado sesión. */
export async function proxy(request: NextRequest) {
  let respuesta = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (lista) => {
          lista.forEach(({ name, value }) => request.cookies.set(name, value));
          respuesta = NextResponse.next({ request });
          lista.forEach(({ name, value, options }) => respuesta.cookies.set(name, value, options));
        },
      },
    },
  );

  // getClaims valida la sesión con la firma del token, sin viajar al servidor de Supabase
  // en cada página (antes getUser hacía una consulta extra en cada navegación).
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ? data.claims : null;

  const enLogin = request.nextUrl.pathname.startsWith("/login");
  if (!user && !enLogin) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (user && enLogin) {
    return NextResponse.redirect(new URL("/", request.url));
  }
  return respuesta;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icon.svg|sw.js|icono-|favicon-|logo.png|manifest.webmanifest|favicon.ico).*)"],
};
