"use client";

import { useEffect } from "react";

/** Registra el service worker en cada visita (archivos guardados y avisos push). */
export function RegistrarSW() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }, []);
  return null;
}
