import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import Link from "next/link";
import { Header } from "@/components/Header";
import { Logo } from "@/components/Logo";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Tramia · Una historia en cada latido", template: "%s · Tramia" },
  description: "Microdramas y series cortas en español. Capítulos de pocos minutos, gratis.",
};

export const viewport: Viewport = { themeColor: "#14101A" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={jakarta.variable}>
      <body className="flex min-h-dvh flex-col font-sans">
        <Header />
        <main className="flex-1">{children}</main>
        <footer className="mt-16 border-t border-white/5 py-10 text-sm text-mist">
          <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <Logo className="h-7" />
              <p>Una historia en cada latido.</p>
            </div>
            <nav className="flex flex-wrap gap-x-5 gap-y-2">
              <Link href="/catalogo" className="hover:text-white">Catálogo</Link>
              <Link href="/legal/terminos" className="hover:text-white">Términos</Link>
              <Link href="/legal/privacidad" className="hover:text-white">Privacidad</Link>
              <Link href="/legal/cookies" className="hover:text-white">Cookies</Link>
            </nav>
          </div>
        </footer>
      </body>
    </html>
  );
}
