"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { PublicUser } from "@tramia/contracts";
import { api } from "@/lib/client";
import { Logo } from "./Logo";

const NAV = [
  { href: "/", label: "Inicio" },
  { href: "/catalogo", label: "Catálogo" },
  { href: "/mi-lista", label: "Mi lista" },
];

export function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null | undefined>(undefined);
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    api<PublicUser>("/v1/auth/me").then(setUser, () => setUser(null));
  }, [pathname]);

  if (pathname.startsWith("/ver/")) return null; // el reproductor ocupa toda la pantalla

  async function logout() {
    await api("/v1/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-40 border-b border-white/5 bg-ink/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4">
        <Link href="/" aria-label="Tramia, inicio">
          <Logo className="h-8" />
        </Link>
        <nav className="hidden gap-1 md:flex">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold transition ${
                (n.href === "/" ? pathname === "/" : pathname.startsWith(n.href)) ? "bg-white/10 text-white" : "text-mist hover:text-white"
              }`}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <form
          className="ml-auto hidden w-full max-w-xs sm:block"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) router.push(`/catalogo?q=${encodeURIComponent(q.trim())}`);
          }}
        >
          <label className="sr-only" htmlFor="buscar">Buscar dramas</label>
          <input
            id="buscar"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar dramas…"
            className="w-full rounded-full border border-line bg-night px-4 py-2 text-sm placeholder:text-mist/70 focus:border-coral focus:outline-none"
          />
        </form>
        <div className="relative ml-auto sm:ml-0">
          {user === undefined ? (
            <span className="block h-9 w-24" />
          ) : user ? (
            <>
              <button
                onClick={() => setMenu((m) => !m)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-lavender font-bold text-ink"
                aria-label="Menú de la cuenta"
              >
                {user.displayName.slice(0, 1).toUpperCase()}
              </button>
              {menu && (
                <div className="absolute right-0 mt-2 w-52 rounded-xl border border-line bg-night p-2 shadow-xl" onMouseLeave={() => setMenu(false)}>
                  <p className="truncate px-3 py-2 text-sm text-mist">{user.email}</p>
                  <Link href="/mi-lista" className="block rounded-lg px-3 py-2 text-sm hover:bg-white/5" onClick={() => setMenu(false)}>Mi lista</Link>
                  <button onClick={logout} className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-white/5">Cerrar sesión</button>
                </div>
              )}
            </>
          ) : (
            <Link href={`/entrar?volver=${encodeURIComponent(pathname)}`} className="rounded-full bg-coral px-4 py-2 text-sm font-bold text-ink hover:bg-coral-dark">
              Entrar
            </Link>
          )}
        </div>
      </div>
      <nav className="flex gap-1 overflow-x-auto px-4 pb-2 md:hidden no-scrollbar">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className="shrink-0 rounded-full px-3 py-1 text-sm font-semibold text-mist">
            {n.label}
          </Link>
        ))}
        <Link href="/catalogo" className="shrink-0 rounded-full px-3 py-1 text-sm font-semibold text-mist">Buscar</Link>
      </nav>
    </header>
  );
}
