import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Don Boletero",
    short_name: "Don Boletero",
    description: "Gestión de compraventa de boletos",
    lang: "es-MX",
    start_url: "/",
    display: "standalone",
    background_color: "#F1EBDE",
    theme_color: "#F4F3EF",
    icons: [
      { src: "/icono-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icono-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icono-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
