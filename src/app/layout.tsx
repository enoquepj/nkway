import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { ToastProvider } from "@/components/ui";

export const metadata: Metadata = {
  title: { default: "NKWAY — ERP e PDV", template: "%s · NKWAY" },
  description:
    "Sistema de gestão para pequenos negócios: PDV offline-first, DAV, NFC-e/NF-e simulada, entrada por XML, estoque com kardex e financeiro.",
  /** Etapa 4 · Fase 1: manifest completo para instalação PWA/TWA (ícones e atalhos). */
  manifest: "/manifest.webmanifest",
  applicationName: "NKWAY",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "NKWAY" },
  icons: {
    icon: [{ url: "/icons/icon.svg", type: "image/svg+xml" }, { url: "/icons/icon.png", sizes: "512x512", type: "image/png" }],
    apple: [{ url: "/icons/icon.png", sizes: "512x512", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0284c7",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
