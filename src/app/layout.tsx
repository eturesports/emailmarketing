import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

// La letra de texto y de interfaz de eturesports.com.
const geist = Geist({ subsets: ["latin", "latin-ext"], variable: "--font-geist", display: "swap" });

export const metadata: Metadata = {
  title: {
    default: "Eture Mailer",
    template: "%s · Eture Mailer",
  },
  description:
    "Plataforma de email marketing de Eture Sports: campañas personalizadas enviadas por Resend o Google Workspace.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
  // Para que el fondo llegue bajo la isla y la barra de inicio del iPhone.
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={geist.variable}>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
