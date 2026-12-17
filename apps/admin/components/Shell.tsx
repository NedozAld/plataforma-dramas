"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { AdminContext, type AdminMe, Loading, ToastProvider } from "./ui";

const NAV: { href: string; label: string; perm?: string }[] = [
  { href: "/", label: "Resumen", perm: "analytics.view" },
  { href: "/dramas", label: "Dramas" },
  { href: "/multimedia", label: "Multimedia", perm: "media.upload" },
  { href: "/portada", label: "Portada", perm: "drama.feature" },
  { href: "/taxonomia", label: "Géneros y categorías", perm: "taxonomy.manage" },
  { href: "/publicidad", label: "Publicidad", perm: "ads.view" },
  { href: "/usuarios", label: "Usuarios", perm: "user.view" },
  { href: "/auditoria", label: "Auditoría", perm: "audit.view" },
  { href: "/ajustes", label: "Ajustes", perm: "settings.update" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<AdminMe | null | undefined>(undefined);
  const isLogin = pathname === "/login";

  useEffect(() => {
    if (isLogin) return;
    api<AdminMe>("/v1/admin/auth/me").then(setMe, () => {
      setMe(null);
      router.replace(`/login?volver=${encodeURIComponent(pathname)}`);
    });
    // Solo al montar o al volver del login: el resto de navegación conserva la sesión.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLogin]);

  if (isLogin) return <ToastProvider>{children}</ToastProvider>;
  if (!me) return <Loading />;

  const nav = NAV.filter((n) => !n.perm || me.permissions.includes(n.perm));
  const active = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  async function logout() {
    await api("/v1/admin/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  }

  return (
    <AdminContext.Provider value={me}>
      <ToastProvider>
        <div className="flex min-h-dvh">
          <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line/60 bg-night/60 p-4 lg:flex">
            <Link href="/" className="mb-8 flex items-center gap-2 px-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-coral font-black text-ink">T</span>
              <span className="font-extrabold">Tramia <span className="font-semibold text-mist">Admin</span></span>
            </Link>
            <nav className="flex flex-1 flex-col gap-1">
              {nav.map((n) => (
                <Link key={n.href} href={n.href} className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${active(n.href) ? "bg-coral/15 text-coral" : "text-mist hover:bg-white/5 hover:text-white"}`}>
                  {n.label}
                </Link>
              ))}
            </nav>
            <div className="border-t border-line/60 pt-4 text-sm">
              <p className="truncate font-semibold">{me.displayName}</p>
              <p className="truncate text-xs text-mist">{me.roles.join(", ")}</p>
              <button onClick={logout} className="mt-3 text-xs font-bold text-mist hover:text-coral">Cerrar sesión</button>
            </div>
          </aside>
          <div className="min-w-0 flex-1">
            <nav className="flex gap-1 overflow-x-auto border-b border-line/60 p-2 lg:hidden">
              {nav.map((n) => (
                <Link key={n.href} href={n.href} className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold ${active(n.href) ? "bg-coral/15 text-coral" : "text-mist"}`}>
                  {n.label}
                </Link>
              ))}
            </nav>
            <main className="mx-auto max-w-6xl p-4 sm:p-8">{children}</main>
          </div>
        </div>
      </ToastProvider>
    </AdminContext.Provider>
  );
}
