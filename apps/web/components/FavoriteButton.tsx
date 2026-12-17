"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, ClientApiError } from "@/lib/client";

export function FavoriteButton({ dramaId }: { dramaId: string }) {
  const router = useRouter();
  const [fav, setFav] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ favorite: boolean }>(`/v1/me/favorites/${dramaId}`).then((r) => setFav(r.favorite), () => setFav(false));
  }, [dramaId]);

  async function toggle() {
    setBusy(true);
    try {
      const r = await api<{ favorite: boolean }>(`/v1/me/favorites/${dramaId}`, { method: fav ? "DELETE" : "PUT" });
      setFav(r.favorite);
    } catch (e) {
      if (e instanceof ClientApiError && e.status === 401) router.push(`/entrar?volver=${encodeURIComponent(location.pathname)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={toggle}
      disabled={busy || fav === null}
      aria-pressed={!!fav}
      className="inline-flex items-center gap-2 rounded-full bg-white/10 px-5 py-3 font-bold transition hover:bg-white/20 disabled:opacity-60"
    >
      <svg viewBox="0 0 24 24" className={`h-5 w-5 ${fav ? "text-coral" : ""}`} fill={fav ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2 0 3.4 1.1 4.3 2.4.9-1.3 2.3-2.4 4.3-2.4 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" />
      </svg>
      {fav ? "En mi lista" : "Mi lista"}
    </button>
  );
}
