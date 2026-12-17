import Link from "next/link";
import type { Metadata } from "next";
import type { DramaCard as Card, Paginated } from "@tramia/contracts";
import { ContinueWatching } from "@/components/ContinueWatching";
import { DramaCard } from "@/components/DramaCard";
import { apiGetOrNull, ApiError } from "@/lib/api";

export const metadata: Metadata = { title: "Mi lista" };

export default async function MyListPage() {
  let favorites: Paginated<Card> | null = null;
  try {
    favorites = await apiGetOrNull<Paginated<Card>>("/v1/me/favorites?pageSize=60", { withSession: true });
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 401)) throw e;
  }

  if (!favorites) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <h1 className="text-2xl font-extrabold">Tu lista</h1>
        <p className="mt-3 text-mist">Entra para guardar dramas y seguir viendo donde lo dejaste.</p>
        <Link href="/entrar?volver=/mi-lista" className="mt-6 inline-block rounded-full bg-coral px-6 py-3 font-bold text-ink">Entrar</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-10 py-8">
      <ContinueWatching />
      <section className="space-y-4 px-4">
        <h1 className="text-2xl font-extrabold">Mi lista</h1>
        {favorites.items.length === 0 ? (
          <p className="text-mist">Aún no has guardado ningún drama. Pulsa «Mi lista» en la ficha de uno.</p>
        ) : (
          <div className="grid grid-cols-3 gap-x-3 gap-y-6 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
            {favorites.items.map((d) => <DramaCard key={d.id} drama={d} />)}
          </div>
        )}
      </section>
    </div>
  );
}
