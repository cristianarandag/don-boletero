import type { Metadata, Viewport } from "next";
import { RegistrarSW } from "@/components/RegistrarSW";
import "./globals.css";

export const metadata: Metadata = {
  title: "Don Boletero",
  description: "Gestión de compraventa de boletos",
  icons: { icon: "/favicon-32.png", apple: "/icono-180.png" },
  appleWebApp: { capable: true, title: "Don Boletero", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#F4F3EF",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-MX" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}<RegistrarSW /></body>
    </html>
  );
}
